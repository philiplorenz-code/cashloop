package main

import (
	"context"
	"encoding/json"
	"regexp"
	"slices"
	"strings"
	"time"
)

// Quality is the only section exported, aggregated across profiles. Financial
// warnings, balances, configuration and source details stay inside Cashloop.
type healthResult struct {
	UID     int
	Quality map[string]int
	Alerts  []string
	Tax     *healthTax
	Last    map[string]int64
	Push    bool `json:"-"`
}
type healthTax struct {
	Annual, Reserve, Gap, Balance *int64
	Pending                       int64
}
type healthPrefs struct {
	Health struct {
		Push   bool
		Draw   int64
		Limits map[string]int
	}
	Invoices []invoiceRecord
	Links    map[string]string
	Rate     float64
}

var healthLimits = map[string]int{"bunq": 24, "lexware": 30, "notion": 48, "category": 10, "payments": 7, "proof": 14, "articles": 30, "invoice": 30, "deadline": 7, "salary": 3}
var qualityKeys = []string{"bunq", "lexware", "notion", "category", "payments", "proof", "articles", "tax", "firm", "quarter"}
var fixedCategory = regexp.MustCompile(`(?i)miete|wohn|strom|heiz|versicher|telefon|internet|abonnement|kreditrate`)
var salaryCategory = regexp.MustCompile(`(?i)^(lohn\s*/\s*gehalt|gehalt|lohn)$`)

func (p healthPrefs) limit(k string) int {
	if v := p.Health.Limits[k]; v > 0 && v <= 3650 {
		return v
	}
	return healthLimits[k]
}
func reportHealth(r *request) (any, error) {
	return r.healthReport(r.Context(), r.uid, time.Now().In(berlin))
}
func (a *app) healthReport(ctx context.Context, uid int, now time.Time) (healthResult, error) {
	h := healthResult{UID: uid, Quality: map[string]int{}, Last: map[string]int64{}, Alerts: []string{}}
	tx, e := a.db.BeginTx(ctx, nil)
	if e != nil {
		return h, e
	}
	defer tx.Rollback()
	p, e := readPref(tx, uid, "$", healthPrefs{})
	if e != nil {
		return h, e
	}
	h.Push = p.Health.Push
	day := now.Format(time.DateOnly)
	cutoff := func(k string) string { return now.AddDate(0, 0, -p.limit(k)).Format(time.DateOnly) }
	stale := func(k string, stamp int64, unit time.Duration) {
		h.Last[k] = stamp
		h.Quality[k] = 0
		if stamp <= 0 || stamp > now.Unix() || now.Sub(time.Unix(stamp, 0)) > time.Duration(p.limit(k))*unit {
			h.Quality[k] = 1
		}
	}
	bun, e := a.secret(tx, uid, "bunq")
	if e != nil {
		return h, e
	}
	if bun.Token != "" {
		var b bunqState
		if e = json.Unmarshal([]byte(bun.Token), &b); e != nil {
			return h, e
		}
		if b.Access != "" && len(b.Selected) > 0 {
			last, _ := time.Parse(time.RFC3339, b.Last)
			stale("bunq", max(0, last.Unix()), time.Hour)
			if b.Error != "" {
				h.Quality["bunq"] = 1
			}
		}
	}
	var lex int64
	if e = tx.QueryRow(`select max(coalesce((select max(finished) from workflow_runs where uid=? and kind='lexware' and status='done'),0),coalesce((select stamp from health_imports where uid=?),0))`, uid, uid).Scan(&lex); e != nil {
		return h, e
	}
	if lex > 0 || len(p.Invoices) > 0 {
		stale("lexware", lex, 24*time.Hour)
	}
	bills, covered := map[string]int{}, map[string]bool{}
	for _, v := range p.Links {
		covered[v] = true
	}
	for _, b := range p.Invoices {
		bills[b.Number]++
		for _, id := range b.Links {
			covered[id] = true
		}
	}
	notion, e := a.secret(tx, uid, "articles")
	if e != nil {
		return h, e
	}
	if notion.Token != "" {
		var list articleList
		if e = json.Unmarshal([]byte(notion.Token), &list); e != nil {
			return h, e
		}
		if list.Source != "" {
			if list.Synced == 0 {
				d, _ := time.ParseInLocation(time.DateOnly, list.Updated, berlin)
				list.Synced = max(0, d.Unix())
			}
			stale("notion", list.Synced, time.Hour)
			h.Quality["articles"] = 0
			for _, v := range list.Rows {
				number := fallback(v.Number, list.Records[v.ID].Invoice)
				if v.Status == "Veröffentlicht" && !list.Hidden[v.ID] && (number == "" || bills[number] != 1) && list.FirstPublished[v.ID] != "" && list.FirstPublished[v.ID] <= cutoff("articles") {
					h.Quality["articles"]++
				}
			}
		}
	}
	desk, e := a.loadTax(tx, uid)
	if e != nil {
		return h, e
	}
	if len(desk.Cases) > 0 {
		h.Quality["tax"] = 0
		h.Quality["firm"] = 0
	}
	soon := now.AddDate(0, 0, p.limit("deadline")).Format(time.DateOnly)
	for _, v := range desk.Cases {
		if v.Owner == "Erledigt" {
			continue
		}
		if v.Due != "" && v.Due < day {
			h.Quality["tax"]++
		} else if v.Due != "" && v.Due <= soon {
			h.warn("deadline")
		}
		if n := len(v.Messages); n > 0 {
			m := v.Messages[n-1]
			if m.Follow != "" && m.Follow < day {
				h.Quality["firm"]++
			}
		}
	}
	if in, ok := desk.Plans[now.Year()]; ok {
		if in.Quarterly {
			h.Quality["quarter"] = 1
			start := time.Date(now.Year(), (now.Month()-1)/3*3+1, 1, 0, 0, 0, 0, berlin).Format(time.DateOnly)
			for _, r := range desk.Reports {
				if r.Input.Year == now.Year() && r.Day >= start && r.Day <= day {
					h.Quality["quarter"] = 0
				}
			}
		}
		r, e := a.taxSnapshot(tx, uid, in, now)
		if e != nil {
			return h, e
		}
		h.Tax = &healthTax{r.Annual, r.Reserve, r.Gap, r.Balance, r.Pending}
		if r.Gap != nil && *r.Gap > 0 {
			h.warn("reserve")
		}
	}
	rows, e := tx.QueryContext(ctx, `select b.id,b.day,b.amount,coalesce(e.role,'Privat'),trim(coalesce(e.category,b.category,'')),coalesce(b.party,''),exists(select 1 from receipts r where r.uid=b.uid and r.booking=b.id and json_extract(r.content,'$.reviewed')=1) `+ledger+` left join bookings p on b.uid=p.uid and b.parent=p.id
 left join edits pe on p.uid=pe.uid and p.id=pe.id
 where b.uid=? and b.day<=? and b.original=0 and coalesce(e.transfer,b.transfer,0)=0 and coalesce(pe.transfer,p.transfer,0)=0`, uid, day)
	if e != nil {
		return h, e
	}
	defer rows.Close()
	credits := map[string]int64{}
	type bucket struct {
		fixed, business int64
		hasBusiness     bool
	}
	months := map[string]*bucket{}
	pay := map[string]map[string]string{}
	for rows.Next() {
		var id, date, role, category, payer string
		var amount int64
		var receipt bool
		if e = rows.Scan(&id, &date, &amount, &role, &category, &payer, &receipt); e != nil {
			return h, e
		}
		if len(date) != 10 {
			continue
		}
		period := date[:7]
		if months[period] == nil {
			months[period] = &bucket{}
		}
		m := months[period]
		if amount > 0 {
			credits[id] = amount
		}
		switch strings.ToLower(category) {
		case "", "unkategorisiert", "ohne kategorie", "unbekannt", "nicht kategorisiert":
			h.Quality["category"]++
		}
		if role == "Privat" {
			if amount < 0 && fixedCategory.MatchString(category) {
				m.fixed -= amount
			}
			if amount > 0 && payer != "" && salaryCategory.MatchString(category) {
				if pay[payer] == nil {
					pay[payer] = map[string]string{}
				}
				pay[payer][period] = max(pay[payer][period], date)
			}
		} else {
			if amount < 0 || role == "Kunde" {
				m.business += amount
				m.hasBusiness = true
			}
			if amount < 0 && !receipt && !covered[id] && date <= cutoff("proof") {
				h.Quality["proof"]++
			}
			if role == "Kunde" && amount > 0 && !covered[id] && date <= cutoff("payments") {
				h.Quality["payments"]++
			}
		}
	}
	if e = rows.Err(); e != nil {
		return h, e
	}
	for _, b := range p.Invoices {
		if b.Due == "" || b.Due > cutoff("invoice") || b.Open != nil && *b.Open == 0 {
			continue
		}
		left := b.Gross
		seen := map[string]bool{}
		for _, id := range b.Links {
			if !seen[id] {
				left -= credits[id]
				seen[id] = true
			}
		}
		if left > 0 {
			h.warn("invoice")
		}
	}
	first := time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, berlin)
	month := func(n int) string { return first.AddDate(0, n, 0).Format("2006-01") }
	a1, a2, a3 := months[month(-1)], months[month(-2)], months[month(-3)]
	if a1 != nil && a2 != nil && a3 != nil {
		if a1.fixed > a2.fixed && a2.fixed > a3.fixed && a3.fixed > 0 {
			h.warn("fixed")
		}
		if draw := p.Health.Draw; draw > 0 && draw <= 1000000000 && (a1.hasBusiness || a2.hasBusiness || a3.hasBusiness) {
			var net int64
			for _, m := range []*bucket{a1, a2, a3} {
				net += m.business - int64(float64(max(m.business, 0))*min(100, max(0, p.Rate))/100)
			}
			if net < 3*draw {
				h.warn("draw")
			}
		}
	}
	for _, payments := range pay {
		for offset := -1; offset <= 0; offset++ {
			last, before := payments[month(offset-1)], payments[month(offset-2)]
			if last == "" || before == "" || payments[month(offset)] != "" || payments[month(0)] != "" {
				continue
			}
			l, _ := time.Parse(time.DateOnly, last)
			b, _ := time.Parse(time.DateOnly, before)
			if l.Day()-b.Day() > 9 || b.Day()-l.Day() > 9 {
				continue
			}
			end := first.AddDate(0, offset+1, -1)
			due := first.AddDate(0, offset, min(end.Day(), max(l.Day(), b.Day()))-1)
			if due.Format(time.DateOnly) <= cutoff("salary") {
				h.warn("salary")
			}
		}
	}
	for _, key := range qualityKeys {
		n := h.Quality[key]
		if n > 0 && (key != "category" || n > p.limit(key)) {
			h.warn(key)
		}
	}
	if len(months) > 0 {
		for _, k := range []string{"category", "proof", "payments"} {
			h.Quality[k] += 0
		}
	}
	if e = tx.Rollback(); e != nil {
		return h, e
	}
	history, e := a.wealthHistory(ctx, uid, first, 120)
	if e != nil {
		return h, e
	}
	var high int64
	seen := 0
	for _, v := range history["monate"].([]object) {
		value, ok := v["eigenes_vermoegen_cent"].(int64)
		if !ok {
			continue
		}
		if v["monat"] == month(0) && seen > 0 && value > high && v["konten_ohne_saldo"] == 0 && v["aeltere_salden"] == 0 {
			h.warn("record")
		}
		if seen == 0 || value > high {
			high = value
		}
		seen++
	}
	return h, nil
}
func (h *healthResult) warn(key string) {
	if !slices.Contains(h.Alerts, key) {
		h.Alerts = append(h.Alerts, key)
	}
}
