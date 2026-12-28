package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
)

type bunqAccount struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	IBAN    string `json:"iban"`
	Balance int64  `json:"balance"`
}
type bunqState struct {
	Client, Secret, Site, State, SID, Access, Installation string
	Expires                                                int64
	Private                                                []byte
	Accounts                                               []bunqAccount
	Selected                                               []string
	Automatic                                              bool
	Last, Error                                            string
	Added                                                  int
	Since                                                  map[string]time.Time
}

var bunqLocks [64]sync.Mutex

func (a *app) loadBunq(uid int) (bunqState, error) {
	s := bunqState{Accounts: []bunqAccount{}, Selected: []string{}, Since: map[string]time.Time{}}
	c, e := a.secret(a.db, uid, "bunq")
	if e == nil && c.Token != "" {
		e = json.Unmarshal([]byte(c.Token), &s)
	}
	return s, e
}
func (a *app) saveBunq(q database, uid int, s bunqState) error {
	data, e := json.Marshal(s)
	if e != nil {
		return e
	}
	return a.save(q, uid, "bunq", config{Token: string(data)})
}
func bunqStatus(r *request) (any, error) {
	s, e := r.loadBunq(r.uid)
	if e != nil {
		return nil, e
	}
	for i, v := range s.Accounts {
		if len(v.IBAN) > 4 {
			s.Accounts[i].IBAN = "•••• " + v.IBAN[len(v.IBAN)-4:]
		}
	}
	return object{"configured": s.Client != "", "connected": s.Access != "", "accounts": s.Accounts, "selected": s.Selected, "automatic": s.Automatic, "last": s.Last, "lastError": s.Error, "added": s.Added}, nil
}

func bunqAction(r *request) (any, error) {
	l := &bunqLocks[r.uid%len(bunqLocks)]
	l.Lock()
	defer l.Unlock()
	action := r.PathValue("action")
	if action == "disconnect" {
		if _, e := r.db.Exec("delete from integrations where uid=? and key='bunq'", r.uid); e != nil {
			return nil, e
		}
		return bunqStatus(r)
	}
	origin, err := url.Parse(r.site)
	if err != nil || (origin.Scheme != "https" && !slices.Contains([]string{"127.0.0.1", "localhost", "::1"}, origin.Hostname())) {
		return nil, bad("Bitte Cashloop über HTTPS oder lokal auf dem Server öffnen.")
	}
	s, e := r.loadBunq(r.uid)
	if e != nil {
		return nil, e
	}
	switch action {
	case "setup":
		var v struct{ Client, Secret string }
		if r.decode(&v) != nil || !valid(strings.TrimSpace(v.Client), 512) || !valid(strings.TrimSpace(v.Secret), 1024) {
			return nil, invalid
		}
		if s.Access != "" {
			return nil, bad("Vor dem Wechsel bitte bunq trennen.")
		}
		s.Client, s.Secret, s.State = strings.TrimSpace(v.Client), strings.TrimSpace(v.Secret), ""
	case "authorize":
		if s.Client == "" || s.Access != "" {
			return nil, invalid
		}
		s.State, s.SID, s.Site, s.Expires = token(), r.sid, r.site, time.Now().Unix()+600
		if e = r.saveBunq(r.db, r.uid, s); e != nil {
			return nil, e
		}
		args := url.Values{"client_id": {s.Client}, "redirect_uri": {s.Site + "/auth/bunq"}, "response_type": {"code"}, "state": {s.State}}
		return object{"url": "https://oauth.bunq.com/auth?" + args.Encode()}, nil
	case "select":
		var v struct {
			Selected  []string
			Automatic bool
		}
		if s.Access == "" || r.decode(&v) != nil || v.Automatic && len(v.Selected) == 0 {
			return nil, invalid
		}
		selected := []string{}
		for _, acc := range s.Accounts {
			if slices.Contains(v.Selected, acc.ID) {
				selected = append(selected, acc.ID)
			}
		}
		if len(selected) != len(v.Selected) {
			return nil, invalid
		}
		s.Selected, s.Automatic = selected, v.Automatic
	case "accounts", "sync":
		if s.Access == "" || action == "sync" && len(s.Selected) == 0 {
			return nil, bad("Bitte bunq verbinden und Konten auswählen.")
		}
		if e = r.refreshBunq(r.Context(), r.uid, &s, action == "sync"); e != nil {
			return nil, e
		}
		return bunqStatus(r)
	default:
		return nil, invalid
	}
	if e = r.saveBunq(r.db, r.uid, s); e != nil {
		return nil, e
	}
	return bunqStatus(r)
}

func bunqCallback(r *request) (any, error) {
	l := &bunqLocks[r.uid%len(bunqLocks)]
	l.Lock()
	defer l.Unlock()
	s, e := r.loadBunq(r.uid)
	if e != nil {
		return nil, e
	}
	q := r.URL.Query()
	outcome := "error"
	if s.State != "" && s.State == q.Get("state") && s.SID == r.sid && s.Site == r.site && s.Expires > time.Now().Unix() {
		s.State, s.SID, s.Expires = "", "", 0
		if e = r.saveBunq(r.db, r.uid, s); e != nil {
			return nil, e
		}
		if valid(q.Get("code"), 2048) && s.exchange(r.Context(), q.Get("code")) == nil {
			if e = r.refreshBunq(r.Context(), r.uid, &s, false); e == nil {
				outcome = "ok"
			}
		}
	}
	http.Redirect(r.w, r.Request, "/?bunq="+outcome, http.StatusSeeOther)
	return nil, nil
}

func (a *app) refreshBunq(ctx context.Context, uid int, s *bunqState, syncPayments bool) error {
	ctx, cancel := context.WithTimeout(ctx, 100*time.Second)
	defer cancel()
	if e := a.fetchBunq(ctx, uid, s, syncPayments); e != nil {
		stored, err := a.loadBunq(uid)
		if err != nil {
			return err
		}
		stored.Access, stored.Private, stored.Installation = s.Access, s.Private, s.Installation
		stored.Error = "Abruf fehlgeschlagen. Bitte Freigabe und Kontoauswahl prüfen und erneut versuchen."
		if err = a.saveBunq(a.db, uid, stored); err != nil {
			return err
		}
		return bad(stored.Error)
	}
	return nil
}

func (a *app) fetchBunq(ctx context.Context, uid int, s *bunqState, syncPayments bool) error {
	session, e := s.session(ctx)
	if e != nil {
		return e
	}
	raw, e := session.list(ctx, "", time.Time{})
	if e != nil {
		return e
	}
	s.Accounts = []bunqAccount{}
	s.Error = ""
	own := map[string]bool{}
	for _, v := range raw {
		if v.Status != "ACTIVE" || v.Balance.Currency != "EUR" {
			continue
		}
		balance, e := cents(v.Balance.Value)
		if e != nil {
			return e
		}
		for _, alias := range v.Alias {
			iban := bunqIBAN(alias.Value)
			if alias.Type == "IBAN" && len(iban) >= 15 {
				own[digest(iban)] = true
				s.Accounts = append(s.Accounts, bunqAccount{strconv.FormatInt(v.ID, 10), fallback(v.Description, "bunq"), iban, balance})
				break
			}
		}
	}
	if !syncPayments {
		return a.saveBunq(a.db, uid, *s)
	}
	now := time.Now()
	var entries []booking
	for _, id := range s.Selected {
		idx := slices.IndexFunc(s.Accounts, func(v bunqAccount) bool { return v.ID == id })
		if idx < 0 {
			return errBunq
		}
		acc := s.Accounts[idx]
		start := now.In(berlin).AddDate(0, 0, -90)
		if last, ok := s.Since[id]; ok {
			start = last.AddDate(0, 0, -3)
		}
		payments, e := session.list(ctx, id, start)
		if e != nil {
			return e
		}
		for _, p := range payments {
			if p.Status != "" && p.Status != "COMPLETED" && p.Status != "SUCCESSFUL" {
				continue
			}
			if p.Amount.Currency != "EUR" {
				return errBunq
			}
			amount, e := cents(p.Amount.Value)
			if e != nil {
				return e
			}
			day, e := bunqDate(p.Created)
			if e != nil {
				return e
			}
			b := booking{id: digest("bunq:" + id + ":" + strconv.FormatInt(p.ID, 10)), day: day.Format(time.DateOnly), acct: digest(acc.IBAN), account: acc.Name, party: fallback(p.Party.Name, "Ohne Name"), category: "Unsortiert", amount: amount, bank: "bunq", kind: "bunq", purpose: p.Description}
			if iban := bunqIBAN(p.Party.IBAN); iban != "" {
				b.counterAcct = digest(iban)
				b.transfer = own[b.counterAcct]
			}
			entries = append(entries, b)
		}
		s.Since[id] = now
	}
	a.imports.Lock()
	defer a.imports.Unlock()
	if ctx.Err() != nil {
		return ctx.Err()
	}
	return a.write(func(tx *sql.Tx) error {
		added, e := insertBunq(tx, uid, entries)
		if e != nil {
			return e
		}
		for _, acc := range s.Accounts {
			if !slices.Contains(s.Selected, acc.ID) {
				continue
			}
			_, e = tx.Exec(`insert into bank_snapshots(uid,acct,day,account,balance) values(?,?,?,?,?)
    on conflict(uid,acct,day) do update set account=excluded.account,balance=excluded.balance`, uid, digest(acc.IBAN), now.In(berlin).Format(time.DateOnly), acc.Name, acc.Balance)
			if e != nil {
				return e
			}
		}
		s.Last, s.Added = now.UTC().Format(time.RFC3339), added
		return a.saveBunq(tx, uid, *s)
	})
}
func bunqIBAN(s string) string { return strings.ToUpper(strings.ReplaceAll(s, " ", "")) }
