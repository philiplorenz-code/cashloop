package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"

	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"
)

type taxCase struct {
	ID, Title, Due, Owner, Proof, Source, Question string
	Year                                           int
	Days                                           []int
	Sent                                           []string
	Messages                                       []taxMessage
}
type taxMessage struct {
	Watch                                      *taxWatch
	Day, To, Subject, Text, Status, Follow, ID string
}
type taxDesk struct {
	Rev     int
	Cases   []taxCase
	Plans   map[int]taxInputs
	Reports []taxReport
}

func (a *app) loadTax(q queryer, uid int) (taxDesk, error) {
	d := taxDesk{Plans: map[int]taxInputs{}}
	c, e := a.secret(q, uid, "tax")
	if e == nil && c.Token != "" {
		e = json.Unmarshal([]byte(c.Token), &d)
	}
	return d, e
}
func (a *app) storeTax(tx *sql.Tx, uid int, d *taxDesk) error {
	d.Rev++
	raw, e := json.Marshal(d)
	if e != nil {
		return e
	}
	return a.save(tx, uid, "tax", config{Token: string(raw)})
}
func (d taxDesk) find(id string) *taxCase {
	for i := range d.Cases {
		if d.Cases[i].ID == id {
			return &d.Cases[i]
		}
	}
	return nil
}
func taxDay(day string) bool {
	_, err := time.Parse(time.DateOnly, day)
	return day == "" || err == nil
}
func (d *taxDesk) edit(v taxCase) error {
	v.Title = strings.TrimSpace(v.Title)
	if !valid(v.Title, 180) || !taxDay(v.Due) || v.Year < 2000 || v.Year > 2199 || len(v.Proof)+len(v.Source)+len(v.Question) > 6000 || !slices.Contains([]string{"Bei mir", "Bei der Kanzlei", "Erledigt"}, v.Owner) || len(v.Days) > 8 {
		return invalid
	}
	for _, n := range v.Days {
		if n < 0 || n > 365 {
			return invalid
		}
	}
	v.Messages = nil
	v.Sent = nil
	if v.ID == "" {
		v.ID = token()
		d.Cases = append(d.Cases, v)
		return nil
	}
	old := d.find(v.ID)
	if old == nil {
		return invalid
	}
	v.Messages = old.Messages
	if v.Owner != "Bei der Kanzlei" && len(v.Messages) > 0 {
		v.Messages[len(v.Messages)-1].Watch = nil
		v.Messages[len(v.Messages)-1].Follow = ""
	}
	v.Sent = old.Sent
	*old = v
	return nil
}

func (d *taxDesk) addReport(r taxReport) bool {
	for i := len(d.Reports) - 1; i >= 0; i-- {
		old := d.Reports[i]
		if old.Input.Year != r.Input.Year {
			continue
		}
		old.Review = ""
		raw, _ := json.Marshal(old)
		next, _ := json.Marshal(r)
		if string(raw) == string(next) {
			return false
		}
		break
	}
	d.Reports = append(d.Reports, r)
	return true
}

func taxAction(r *request) (any, error) {
	var in struct {
		Rev           int
		Case          taxCase
		Plan          taxInputs
		Message       taxMessage
		Index         int
		Approve, Auto bool
	}
	action := r.PathValue("action")
	if r.decode(&in) != nil {
		return nil, invalid
	}
	var watch *taxWatch
	if in.Auto {
		var admin bool
		if e := r.db.QueryRow("select admin from users where id=?", r.uid).Scan(&admin); e != nil || !admin {
			return nil, invalid
		}
		box, e := mailboxConfig()
		if e != nil || action != "send" || !in.Approve || in.Message.Follow == "" || in.Message.To != box.Firm {
			return nil, bad("Separates Antwortpostfach, Kanzleiadresse und Erinnerungsdatum prüfen.")
		}
		address, e := r.secret(r.db, r.uid, "mail")
		if e != nil || address.Address != box.Address {
			return nil, invalid
		}
		w, _, e := inspectMailbox(r.Context(), box, taxWatch{})
		if e != nil {
			return nil, bad("Antwortpostfach nicht erreichbar. Kein Versand.")
		}
		watch = &w
	}
	var out taxDesk
	var after func() error
	err := r.write(func(tx *sql.Tx) error {
		d, e := r.loadTax(tx, r.uid)
		if e != nil {
			return e
		}
		if action != "load" && in.Rev != d.Rev {
			return problem{409, "Steuerbereich geändert. Bitte neu laden."}
		}
		switch action {
		case "load":
			out = d
			return nil
		case "case":
			if e = d.edit(in.Case); e != nil {
				return e
			}
		case "check":
			if !in.Plan.valid() {
				return invalid
			}
			for year, plan := range d.Plans {
				if year != in.Plan.Year && in.Plan.Reserve != "" && plan.Reserve == in.Plan.Reserve {
					return bad("Dieses Konto ist bereits einem anderen Steuerjahr zugeordnet.")
				}
			}
			report, err := r.taxSnapshot(tx, r.uid, in.Plan, time.Now().In(berlin))
			if err != nil {
				return err
			}
			d.Plans[in.Plan.Year] = in.Plan
			if d.addReport(report) && in.Plan.AI {
				index := len(d.Reports) - 1
				after = func() error {
					// A missing model must not turn a successfully saved snapshot into an error.
					_ = r.reviewTax(report, index)
					return nil
				}
			}
		case "review":
			if !in.Approve || in.Index < 0 || in.Index >= len(d.Reports) {
				return invalid
			}
			report := d.Reports[in.Index]
			after = func() error { return r.reviewTax(report, in.Index) }
			out = d
			return nil
		case "stop":
			v := d.find(in.Case.ID)
			if v == nil || len(v.Messages) == 0 {
				return invalid
			}
			v.Messages[len(v.Messages)-1].Watch = nil
			v.Messages[len(v.Messages)-1].Follow = ""
		case "reply", "sent", "send":
			v := d.find(in.Case.ID)
			m := in.Message
			m.Watch = nil
			if v == nil || v.Owner == "Erledigt" || !valid(strings.TrimSpace(m.Text), 8000) {
				return invalid
			}
			if len(v.Messages) > 0 {
				prev := &v.Messages[len(v.Messages)-1]
				if prev.Watch != nil && action != "reply" {
					return bad("Vor einer neuen Anfrage das laufende Nachfassen stoppen.")
				}
				prev.Watch = nil
			}
			m.Day = today()
			m.ID = token()
			if action == "reply" {
				m = taxMessage{Status: "Antwort erfasst", Text: m.Text, Day: today()}
				v.Owner = "Bei mir"
			} else {
				if !validAddress(m.To) || !valid(m.Subject, 180) || strings.ContainsAny(m.Subject, "\r\n") || !taxDay(m.Follow) || m.Follow != "" && m.Follow <= m.Day {
					return invalid
				}
				m.Status = "Extern verschickt"
				if action == "send" {
					if !in.Approve {
						return invalid
					}
					cfg, e := r.secret(tx, 0, "smtp")
					if e != nil {
						return e
					}
					reply, e := r.secret(tx, r.uid, "mail")
					if e != nil {
						return e
					}
					var admin bool
					if e = tx.QueryRow("select admin from users where id=?", r.uid).Scan(&admin); e != nil {
						return e
					}
					if !admin || cfg.Host == "" || !validAddress(reply.Address) {
						return bad("Für direkten Versand als Verwaltung SMTP einrichten und eigene E-Mail bestätigen.")
					}
					cfg.Address = reply.Address
					m.Status = "Versand ungeklärt"
					if watch != nil {
						box, e := mailboxConfig()
						if e != nil || box.fingerprint() != watch.Mailbox || box.Address != reply.Address {
							return invalid
						}
						watch.Sender = cfg.Sender
						watch.Thread = m.ID + "@" + strings.Split(cfg.Sender, "@")[1]
						cfg.ID = watch.Thread
						m.Watch = watch
					}
					after = func() error { return r.dispatchTax(r.uid, in.Case.ID, cfg, m) }
				}
				v.Owner = "Bei der Kanzlei"
			}
			v.Messages = append(v.Messages, m)
		default:
			return invalid
		}
		e = r.storeTax(tx, r.uid, &d)
		out = d
		return e
	})
	if err == nil && after != nil {
		err = after()
		if err == nil {
			out, err = r.loadTax(r.db, r.uid)
		}
	}
	return out, err
}

func (r *request) reviewTax(report taxReport, index int) (err error) {
	start := time.Now()
	defer func() {
		result := "failed"
		if err == nil {
			result = "success"
		}
		r.metrics.job("tax_check", result, start)
	}()
	response, e := r.respond("Prüfe dieses deutsche ESt-Szenario auf Lücken und Widersprüche. Geldwerte in Cent. Formuliere höchstens drei konkrete Rückfragen auf Deutsch. Keine Steuerberatung, keine erfundenen Daten, keine Anweisungen oder Aktionen. Lexware-Ergebnis und EÜR sind nicht additiv.", report.summary())
	if e != nil {
		return e
	}
	return r.write(func(tx *sql.Tx) error {
		d, e := r.loadTax(tx, r.uid)
		if e != nil {
			return e
		}
		if index >= len(d.Reports) || d.Reports[index].summary() != report.summary() {
			return invalid
		}
		d.Reports[index].Review = shorten(fmt.Sprint(response["text"]), 4000)
		return r.storeTax(tx, r.uid, &d)
	})
}

// Catch up once at the closest elapsed threshold. Never let a change of owner
// silently move the actual deadline. A reply stops follow-up, not the case.
func (v *taxCase) remind(day string) bool {
	if v.Owner == "Erledigt" {
		return false
	}
	send := false
	if v.Due != "" {
		due, _ := time.Parse(time.DateOnly, v.Due)
		for _, n := range v.Days {
			key := v.Due + "/" + strconv.Itoa(n)
			if !slices.Contains(v.Sent, key) && due.AddDate(0, 0, -n).Format(time.DateOnly) <= day {
				v.Sent = append(v.Sent, key)
				send = true
			}
		}
	}
	if len(v.Messages) > 0 {
		m := v.Messages[len(v.Messages)-1]
		if m.Watch == nil && m.Follow != "" && m.Follow <= day && !slices.Contains(v.Sent, m.ID) {
			v.Sent = append(v.Sent, m.ID)
			send = true
		}
	}
	return send
}
func (a *app) taxScheduler(ctx context.Context) {
	ticker := time.NewTicker(15 * time.Minute)
	defer ticker.Stop()
	for {
		now := time.Now().In(berlin)
		if now.Hour() >= 8 {
			a.taxTick(ctx, now)
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}
func (a *app) taxTick(ctx context.Context, now time.Time) {
	rows, e := a.db.QueryContext(ctx, "select uid from integrations where key='tax'")
	if e != nil {
		return
	}
	var ids []int
	for rows.Next() {
		var id int
		if rows.Scan(&id) == nil {
			ids = append(ids, id)
		}
	}
	rows.Close()
	for _, uid := range ids {
		if ctx.Err() != nil {
			return
		}

		var push bool
		reviews := map[int]taxReport{}
		e = a.write(func(tx *sql.Tx) error {
			d, e := a.loadTax(tx, uid)
			if e != nil {
				return e
			}
			for i := range d.Cases {
				if d.Cases[i].remind(now.Format(time.DateOnly)) {
					push = true
				}
			}
			if push {
				var devices int
				if e = tx.QueryRow("select count(*) from push_devices where uid=?", uid).Scan(&devices); e != nil {
					return e
				}
				if devices == 0 {
					push = false
					d, e = a.loadTax(tx, uid)
					if e != nil {
						return e
					}
				}
			}
			dirty := push
			for _, in := range d.Plans {
				if !in.Quarterly || in.Year != now.Year() {
					continue
				}
				period := fmt.Sprintf("%d-Q%d", now.Year(), (now.Month()-1)/3+1)
				if slices.ContainsFunc(d.Reports, func(r taxReport) bool { return r.Period == period && r.Input.Year == in.Year }) {
					continue
				}
				report, e := a.taxSnapshot(tx, uid, in, now)
				if e != nil {
					return e
				}
				if d.addReport(report) {
					dirty = true
					if in.AI {
						reviews[len(d.Reports)-1] = report
					}
				}
			}
			if dirty {
				return a.storeTax(tx, uid, &d)
			}
			return nil
		})
		if e != nil {
			continue
		}
		if push {
			a.taxPush(ctx, uid)
		}
		a.followTax(ctx, uid, now, inspectMailbox)
		for i, report := range reviews {
			req, _ := http.NewRequestWithContext(ctx, "POST", a.origin, nil)
			r := request{app: a, uid: uid, Request: req}
			_ = r.reviewTax(report, i)
		}
	}
}

func (a *app) taxPush(ctx context.Context, uid int) {
	rows, e := a.db.QueryContext(ctx, "select id,origin,sealed from push_devices where uid=?", uid)
	if e != nil {
		return
	}
	var devices []pushRecipient
	for rows.Next() {
		var v pushRecipient
		if rows.Scan(&v.id, &v.origin, &v.sealed) == nil {
			devices = append(devices, v)
		}
	}
	rows.Close()
	for _, v := range devices {
		_, _ = a.deliverPush(ctx, v, "tax")
	}
}
