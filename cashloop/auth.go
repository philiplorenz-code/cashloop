package main

import (
	"database/sql"
	"errors"
	"net/http"
	"runtime/debug"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/alexedwards/argon2id"
	"github.com/mattn/go-sqlite3"
	"golang.org/x/text/cases"
)

func (r *request) authenticate() error {
	err := r.db.QueryRow("select uid from sessions where hash=? and expires>?", r.sid, time.Now().Unix()).Scan(&r.uid)
	if errors.Is(err, sql.ErrNoRows) {
		return problem{401, "Bitte erneut anmelden."}
	}
	if err != nil {
		return err
	}
	if exp := r.Header.Get("X-Cashloop-User"); exp != "" && exp != strconv.Itoa(r.uid) {
		return problem{401, "Profil gewechselt. Seite neu laden."}
	}
	return nil
}

const setupQuery = "select not exists(select 1 from users),exists(select 1 from bootstrap)"

func me(r *request) (any, error) {
	var name string
	var admin bool
	err := r.db.QueryRow("select name,admin from users join sessions on id=uid where hash=? and expires>?", r.sid, time.Now().Unix()).Scan(&name, &admin)
	if err == nil {
		return object{"name": name, "admin": admin}, nil
	}
	if err != sql.ErrNoRows {
		return nil, err
	}
	var first, protected bool
	err = r.db.QueryRow(setupQuery).Scan(&first, &protected)
	return object{"setup": first, "protected": protected}, err
}

const week = 7 * 86400

func (r *request) setCookie(value string, age int) {
	http.SetCookie(r.w, &http.Cookie{Name: "sid", Value: value, Path: "/", MaxAge: age, HttpOnly: true, SameSite: http.SameSiteLaxMode, Secure: strings.HasPrefix(r.site, "https:")})
}

func isUnique(err error) bool {
	var e sqlite3.Error
	return errors.As(err, &e) && e.ExtendedCode == sqlite3.ErrConstraintUnique
}

func hashPassword(password string) (string, error) {
	return argon2id.CreateHash(password, &argon2id.Params{Memory: 65536, Iterations: 3, Parallelism: 4, SaltLength: 16, KeyLength: 32})
}

func login(r *request) (any, error) {
	var b struct {
		Name, Password, Invite string
		Signup                 bool
	}
	if r.decode(&b) != nil || !valid(b.Name, 64) || !valid(b.Password, 256) || utf8.RuneCountInString(b.Password) < 12 {
		return nil, invalid
	}
	name := cases.Fold().String(strings.TrimSpace(b.Name))
	if utf8.RuneCountInString(name) < 2 {
		return nil, bad("Benutzername zu kurz.")
	}
	// Bound concurrent memory use during password hashing.
	r.logins.Lock()
	defer r.logins.Unlock()
	now := time.Now()
	for len(r.recent) > 0 && now.Sub(r.recent[0]) >= time.Minute {
		r.recent = r.recent[1:]
	}
	if len(r.recent) >= 12 {
		return nil, problem{429, "Bitte in einer Minute erneut versuchen."}
	}
	r.recent = append(r.recent, now)
	key := token()
	// Argon2id intentionally needs 64 MiB. A personal instance may sit idle
	// after login, so return this working memory to the OS after the transaction.
	hashed := false
	err := r.write(func(tx *sql.Tx) error {
		var uid int64
		if b.Signup {
			if name == demoName && r.demoHash != "" {
				return bad("Der Name ist für das Demo-Konto reserviert.")
			}
			var first, protected bool
			if e := tx.QueryRow(setupQuery).Scan(&first, &protected); e != nil {
				return e
			}
			if first && !protected && r.site != r.origin {
				return problem{403, "Erstes Konto direkt am Server einrichten."}
			}
			if !first || protected {
				q, msg := "delete from invites where hash=? and expires>unixepoch()", "Einladung ungültig oder abgelaufen."
				if first {
					q, msg = "delete from bootstrap where hash=?", "Einrichtungscode ungültig."
				}
				res, e := tx.Exec(q, digest(strings.TrimSpace(b.Invite)))
				if e != nil {
					return e
				}
				if n, _ := res.RowsAffected(); n != 1 {
					return bad(msg)
				}
			}
			hashed = true
			hash, e := hashPassword(b.Password)
			if e != nil {
				return e
			}
			res, e := tx.Exec("insert into users(name,password,admin) values(?,?,?)", name, hash, first)
			if isUnique(e) {
				return bad("Name bereits vergeben.")
			}
			if e != nil {
				return e
			}
			uid, e = res.LastInsertId()
			if e != nil {
				return e
			}
			if first {
				if e = r.insertDemo(tx); e != nil {
					return e
				}
			}
		} else {
			var hash string
			err := tx.QueryRow("select id,password from users where name=?", name).Scan(&uid, &hash)
			if err != nil && err != sql.ErrNoRows {
				return err
			}
			hashed = hash != ""
			ok, e := argon2id.ComparePasswordAndHash(b.Password, hash)
			if err != nil || e != nil || !ok {
				return bad("Anmeldung fehlgeschlagen.")
			}
		}
		if _, e := tx.Exec("delete from sessions where expires<=unixepoch()"); e != nil {
			return e
		}
		_, e := tx.Exec("insert into sessions values(?,?,?)", digest(key), uid, now.Unix()+week)
		return e
	})
	if hashed {
		debug.FreeOSMemory()
	}
	if err == nil {
		r.setCookie(key, week)
	}
	return object{"ok": true}, err
}

func logout(r *request) (any, error) {
	var input struct{ PushEndpoint string }
	discardDevice := r.decode(&input) == nil && validPushEndpoint(input.PushEndpoint)
	err := r.write(func(tx *sql.Tx) error {
		if discardDevice {
			if _, err := tx.Exec(`delete from push_devices where id=? and origin=?
				and uid=(select uid from sessions where hash=?)`,
				digest(input.PushEndpoint), r.site, r.sid); err != nil {
				return err
			}
		}
		_, err := tx.Exec("delete from sessions where hash=?", r.sid)
		return err
	})
	r.setCookie("", -1)
	return object{}, err
}

func access(r *request) (any, error) {
	var key *string
	action := r.PathValue("action")
	err := r.write(func(tx *sql.Tx) error {
		switch action {
		case "invite", "revoke":
			var admin bool
			if err := tx.QueryRow("select admin from users where id=?", r.uid).Scan(&admin); err != nil {
				return err
			}
			if !admin {
				return problem{403, "Keine Berechtigung"}
			}
			if _, e := tx.Exec("delete from invites"); e != nil {
				return e
			}
			if action == "invite" {
				v := token()
				key = &v
				_, e := tx.Exec("insert into invites values (?,unixepoch()+86400)", digest(v))
				return e
			}
			return nil
		case "create", "disable":
			var hash *string
			if action == "create" {
				v := token()
				key = &v
				h := digest(v)
				hash = &h
			}
			_, e := tx.Exec("update users set upload=? where id=?", hash, r.uid)
			return e
		default:
			return bad("Unbekannte Aktion.")
		}
	})
	return object{"key": key}, err
}

// Protect first registration before the HTTP listener becomes reachable.
func (a *app) protectSetup(code string) error {
	if len(code) < 32 || len(code) > 128 || strings.TrimSpace(code) != code {
		return errors.New("invalid setup code")
	}
	_, err := a.db.Exec("insert into bootstrap(hash) select ? where not exists(select 1 from users) and not exists(select 1 from bootstrap)", digest(code))
	return err
}
