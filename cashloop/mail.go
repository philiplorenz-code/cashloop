package main

import (
	"context"
	"encoding/json"
	"fmt"
	"html"
	"strings"
	"time"

	"github.com/wneessen/go-mail"
)

func sendMail(c config, address, title, body, plain string) error {
	m := mail.NewMsg()
	if err := m.From(c.Sender); err != nil {
		return err
	}
	if err := m.To(address); err != nil {
		return err
	}
	if c.Address != "" {
		if err := m.ReplyTo(c.Address); err != nil {
			return err
		}
	}
	if c.ID != "" {
		m.SetMessageIDWithValue(c.ID)
	}
	if c.Sub != "" {
		m.SetGenHeader(mail.HeaderInReplyTo, "<"+c.Sub+">")
		m.SetGenHeader(mail.HeaderReferences, "<"+c.Sub+">")
	}
	m.Subject(title)
	m.SetBodyString(mail.TypeTextPlain, plain)
	m.AddAlternativeString(mail.TypeTextHTML, body)
	client, err := mail.NewClient(c.Host, mail.WithPort(465), mail.WithSSL(), mail.WithTimeout(12*time.Second), mail.WithSMTPAuth(mail.SMTPAuthAutoDiscover), mail.WithUsername(c.User), mail.WithPassword(c.Password))
	if err != nil {
		return err
	}
	return client.DialAndSend(m)
}

func eur(n int64) string {
	sign := ""
	if n < 0 {
		sign = "-"
		n = -n
	}
	return fmt.Sprintf("%s%d,%02d €", sign, n/100, n%100)
}

type digestSchedule struct {
	Origin                                     string
	Clock                                      string
	Monthly, Annual, Weekly, Amounts, Insights bool
}

func (a *app) report(uid int, period string, amounts bool) (string, string, error) {
	return a.digest(uid, period, digestSchedule{Amounts: amounts})
}

// A full date identifies Sunday's digest for the preceding seven complete
// booking days. Calendar reports instead follow the user's salary month.
func (a *app) digest(uid int, period string, schedule digestSchedule) (string, string, error) {
	weekly := len(period) == 10
	label, heading := period, "Dein Rückblick"
	origin := a.origin
	for _, trusted := range a.origins {
		if schedule.Origin == trusted {
			origin = trusted
		}
	}
	link := origin + "/?replay=" + period
	window := "(" + budgetMonth + ") like ?"
	args := []any{uid, today(), period + "%"}
	if weekly {
		end, err := time.Parse(time.DateOnly, period)
		if err != nil {
			return "", "", err
		}
		start := end.AddDate(0, 0, -7)
		heading = "Deine Woche"
		label = start.Format("02.01.2006") + " – " + end.AddDate(0, 0, -1).Format("02.01.2006") + " · nach Buchungstag"
		window = "b.day>=? and b.day<?"
		args = []any{uid, today(), start.Format(time.DateOnly), period}
		link = origin + "/"
	}
	var income, expenses, count int64
	if weekly || schedule.Amounts {
		err := a.db.QueryRow(`select coalesce(sum(max(b.amount,0)),0),coalesce(sum(max(-b.amount,0)),0),count(*)
   `+ledger+` left join bookings p on b.uid=p.uid and b.parent=p.id
   left join edits pe on p.uid=pe.uid and p.id=pe.id
   where b.uid=? and b.day<=? and b.original=0 and coalesce(e.transfer,b.transfer)=0
   and coalesce(pe.transfer,p.transfer,0)=0 and `+window, args...).Scan(&income, &expenses, &count)
		if err != nil {
			return "", "", err
		}
		if weekly && count == 0 {
			return "", "", nil
		}
	}
	text := "Dein Rückblick ist bereit."
	if schedule.Amounts && count > 0 {
		text = fmt.Sprintf("Einnahmen %s · Ausgaben %s · Saldo %s", eur(income), eur(expenses), eur(income-expenses))
	}
	var highlights, plain strings.Builder
	fmt.Fprintf(&plain, "%s · %s\n%s\n", heading, label, text)
	if !weekly && schedule.Amounts && schedule.Insights && count > 0 {
		items, err := a.insights(uid, period, today())
		if err != nil {
			return "", "", err
		}
		for _, item := range items[:min(len(items), 3)] {
			fmt.Fprintf(&highlights, `<div style="border-top:1px solid #e4e0ef;padding:16px 0"><strong>%s</strong><p>%s</p><span style="color:#5135aa">%s</span></div>`, html.EscapeString(item.Title), html.EscapeString(item.Body), html.EscapeString(item.Action))
			fmt.Fprintf(&plain, "\n%s\n%s\n%s\n", item.Title, item.Body, item.Action)
		}
	}
	body := fmt.Sprintf(`<html lang="de"><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="background:#efedf8;padding:12px;font-family:Arial,sans-serif;line-height:1.5">
 <table role="presentation" width="100%%" style="margin:auto;max-width:530px;background:white;border-radius:20px;border-spacing:0">
 <tr><td style="background:#28204b;border-radius:20px 20px 0 0;padding:20px;color:#dcff77;font-size:21px"><b>◎ cashloop</b></td></tr>
 <tr><td style="padding:20px;color:#212139"><p>%s</p><h1>%s</h1><p>%s</p>%s
 <p style="padding:18px 0"><a style="color:white;background:#6142da;border-radius:12px;padding:14px;text-decoration:none" href="%s">Cashloop öffnen →</a></p>
 <small>Nur importierte Daten. Abmelden unter Cashloop → Einstellungen → Mailversand.</small></td></tr></table></body></html>`, html.EscapeString(label), heading, html.EscapeString(text), highlights.String(), html.EscapeString(link))
	return body, plain.String() + "\n" + link + "\nAbmelden im Cashloop-Profil unter Mailversand.", nil
}

func (a *app) scheduler(ctx context.Context) {
	ticker := time.NewTicker(time.Minute)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case t := <-ticker.C:
			if now := t.In(berlin); now.Day() == 1 || now.Weekday() == time.Sunday {
				a.deliver(now)
			}
		}
	}
}

func (a *app) deliver(now time.Time) {
	cfg, e := a.secret(a.db, 0, "smtp")
	if e != nil || cfg.Host == "" {
		return
	}
	rows, e := a.db.Query("select id,prefs from users")
	if e != nil {
		return
	}
	defer rows.Close()
	type schedule struct {
		uid  int
		Mail digestSchedule
	}
	var users []schedule
	for rows.Next() {
		var s schedule
		var data string
		if rows.Scan(&s.uid, &data) == nil && json.Unmarshal([]byte(data), &s) == nil && fallback(s.Mail.Clock, "08:00") <= now.Format("15:04") {
			users = append(users, s)
		}
	}
	rows.Close()
	prev := now.AddDate(0, 0, -1)
	for _, s := range users {
		if s.Mail.Weekly && now.Weekday() == time.Sunday {
			a.deliverOne(cfg, s.uid, now.Format(time.DateOnly), s.Mail)
		}
		if now.Day() != 1 {
			continue
		}
		if s.Mail.Monthly {
			a.deliverOne(cfg, s.uid, prev.Format("2006-01"), s.Mail)
		}
		if s.Mail.Annual && now.Month() == time.January {
			a.deliverOne(cfg, s.uid, prev.Format("2006"), s.Mail)
		}
	}
}

func (a *app) deliverOne(cfg config, uid int, period string, schedule digestSchedule) {
	v, e := a.secret(a.db, uid, "mail")
	if e != nil || v.Address == "" {
		return
	}
	var delivered bool
	if a.db.QueryRow("select exists(select 1 from delivery where uid=? and period=?)", uid, period).Scan(&delivered) != nil || delivered {
		return
	}
	body, plain, e := a.digest(uid, period, schedule)
	if e != nil || body == "" {
		return
	}
	res, e := a.db.Exec("insert or ignore into delivery values(?,?,'Gestartet')", uid, period)
	if e != nil {
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return
	}
	status := "Fehlgeschlagen"
	if a.send(cfg, v.Address, "Dein Cashloop-Rückblick", body, plain) == nil {
		status = "Versandt"
	}
	a.db.Exec("update delivery set status=? where uid=? and period=?", status, uid, period)
}
