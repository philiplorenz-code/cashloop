package main

import (
	"crypto/rand"
	"database/sql"
	"encoding/json"
	"errors"
	"math/big"
	"net/mail"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/fernet/fernet-go"
)

type config struct {
	URL      string  `json:"url,omitempty"`
	Token    string  `json:"token,omitempty"`
	Host     string  `json:"host,omitempty"`
	User     string  `json:"user,omitempty"`
	Sender   string  `json:"sender,omitempty"`
	Password string  `json:"password,omitempty"`
	Address  string  `json:"address,omitempty"`
	Code     string  `json:"code,omitempty"`
	Expires  float64 `json:"expires,omitempty"`
	ID       string  `json:"id,omitempty"`
	Client   string  `json:"client,omitempty"`
	Sub      string  `json:"sub,omitempty"`
	Access   string  `json:"access,omitempty"`
	Model    string  `json:"model,omitempty"`
	State    string  `json:"state,omitempty"`
	Nonce    string  `json:"nonce,omitempty"`
	Verifier string  `json:"verifier,omitempty"`
	SID      string  `json:"sid,omitempty"`
	Eligible bool    `json:"eligible,omitempty"`
}

func (a *app) secret(q queryer, uid int, key string) (config, error) {
	var c config
	var raw []byte
	err := q.QueryRow("select value from integrations where uid=? and key=?", uid, key).Scan(&raw)
	if err == sql.ErrNoRows {
		return c, nil
	}
	if err != nil {
		return c, err
	}
	data := fernet.VerifyAndDecrypt(raw, 0, []*fernet.Key{a.key})
	if data == nil {
		return c, errors.New("Verbindungsschlüssel ungültig")
	}
	err = json.Unmarshal(data, &c)
	return c, err
}

func (a *app) save(q database, uid int, key string, c config) error {
	data, e := json.Marshal(c)
	if e != nil {
		return e
	}
	raw, e := fernet.EncryptAndSign(data, a.key)
	if e != nil {
		return e
	}
	_, e = q.Exec("insert or replace into integrations values(?,?,?)", uid, key, raw)
	return e
}

func (r *request) local() bool { return strings.HasPrefix(r.site, "http://127.0.0.1:") }
func (r *request) status(q queryer) (object, error) {
	host, e := r.secret(q, 0, "host")
	if e != nil {
		return nil, e
	}
	address, e := r.secret(q, r.uid, "mail")
	if e != nil {
		return nil, e
	}
	var paper, smtp, ai, mcp, cockpit bool
	var deliveries string
	e = q.QueryRow(`select exists(select 1 from integrations where uid=? and key='paper'),
 exists(select 1 from integrations where uid=0 and key='smtp'),
 exists(select 1 from integrations where uid=? and key='ai'),
 exists(select 1 from mcp_tokens where uid=? and scope not in (?,?) and refresh_expires>unixepoch()),
 exists(select 1 from mcp_tokens where uid=? and scope in (?,?) and refresh_expires>unixepoch()),
 (select json_group_array(json_object('period',period,'status',status)) from
 (select period,status from delivery where uid=? order by rowid desc limit 4))`, r.uid, r.uid, r.uid, cockpitRead, cockpitInsights, r.uid, cockpitRead, cockpitInsights, r.uid).Scan(&paper, &smtp, &ai, &mcp, &cockpit, &deliveries)
	return object{"paper": paper, "paperHost": host.URL, "smtp": smtp, "verified": address.Address, "ai": ai, "local": r.local(), "deliveries": json.RawMessage(deliveries), "mcp": mcp, "cockpit": cockpit, "mcpURL": r.mcpURL()}, e
}

func validAddress(s string) bool {
	a, err := mail.ParseAddress(s)
	return err == nil && a.Address == s && !strings.ContainsAny(s, ",;<> \r\n")
}

func connect(r *request) (any, error) {
	var b config
	if r.decode(&b) != nil {
		return nil, invalid
	}
	action := r.PathValue("action")
	result := object{}
	var send func() error
	err := r.write(func(tx *sql.Tx) error {
		var admin bool
		if e := tx.QueryRow("select admin from users where id=?", r.uid).Scan(&admin); e != nil {
			return e
		}
		switch action {
		case "paper":
			base := strings.TrimRight(b.URL, "/")
			u, e := url.Parse(base)
			if e != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || u.ForceQuery || b.Token == "" {
				return bad("HTTPS-Adresse und Token benötigt.")
			}
			host, e := r.secret(tx, 0, "host")
			if e != nil {
				return e
			}
			if host.URL != base {
				if !admin {
					return bad("Server muss vom Admin eingerichtet werden.")
				}
				if _, e = tx.Exec("delete from integrations where key='paper'"); e != nil {
					return e
				}
				if e = r.save(tx, 0, "host", config{URL: base}); e != nil {
					return e
				}
			}
			return r.save(tx, r.uid, "paper", config{URL: base, Token: b.Token})
		case "ai-off", "paper-off", "mail-off":
			_, e := tx.Exec("delete from integrations where uid=? and key in (?, 'pending','verify')", r.uid, strings.TrimSuffix(action, "-off"))
			return e
		case "smtp":
			if !admin {
				return problem{403, "Keine Berechtigung"}
			}
			if !validAddress(b.Sender) || b.Host == "" || strings.ContainsAny(b.Host, "/ \r\n") || b.User == "" || b.Password == "" {
				return bad("SMTP-Zugang prüfen.")
			}
			return r.save(tx, 0, "smtp", config{Host: b.Host, User: b.User, Password: b.Password, Sender: b.Sender})
		case "verify":
			cfg, e := r.secret(tx, 0, "smtp")
			if e != nil {
				return e
			}
			if cfg.Host == "" {
				return bad("Zuerst SMTP einrichten.")
			}
			v, e := r.secret(tx, r.uid, "verify")
			if e != nil {
				return e
			}
			now := float64(time.Now().Unix())
			if v.Expires > now+540 {
				return bad("Bitte eine Minute warten.")
			}
			address := strings.TrimSpace(b.Address)
			if !validAddress(address) {
				return bad("E-Mail-Adresse prüfen.")
			}
			n, e := rand.Int(rand.Reader, big.NewInt(900000))
			if e != nil {
				return e
			}
			code := strconv.Itoa(int(n.Int64()) + 100000)
			// Do not hold a SQLite writer lock while waiting for the mail server.
			send = func() error {
				return r.send(cfg, address, "Cashloop · Adresse bestätigen", "<h2>Cashloop</h2>Dein Bestätigungscode ist <b>"+code+"</b>.", code)
			}
			return r.save(tx, r.uid, "verify", config{Address: address, Code: digest(code), Expires: now + 600})
		case "confirm":
			v, e := r.secret(tx, r.uid, "verify")
			if e != nil {
				return e
			}
			if _, e = tx.Exec("delete from integrations where uid=? and key='verify'", r.uid); e != nil {
				return e
			}
			if v.Expires < float64(time.Now().Unix()) || digest(b.Code) != v.Code {
				result["error"] = "Code ungültig. Bitte erneut anfordern."
				return nil
			}
			return r.save(tx, r.uid, "mail", config{Address: v.Address})
		case "ai":
			link, e := r.authorize(tx, b)
			result["url"] = link
			return e
		default:
			return bad("Unbekannte Verbindung.")
		}
	})
	if err == nil && send != nil && send() != nil {
		return nil, bad("Versand fehlgeschlagen. SMTP-Zugang prüfen.")
	}
	return result, err
}
