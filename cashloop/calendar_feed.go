package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"time"
)

// No free text from bank records is included in iCalendar, even in detailed mode.
type feedPayment struct {
	ID, Day, Acct, CounterAcct, Party, Category, Kind, SalarySource string
	Amount                                                          int64
	Transfer, Original                                              int
	Parent                                                          string
}
type feedEvent struct {
	key, day, title string
	cents           int64
}
type paymentSeries struct {
	account, payee string
	transfer       int
	amount         int64
}

func (p feedPayment) series() paymentSeries {
	payee := p.CounterAcct
	if payee == "" {
		payee = p.Party
	}
	return paymentSeries{p.Acct, payee, p.Transfer, p.Amount}
}
func paymentTitle(p feedPayment) string {
	switch {
	case p.Transfer != 0:
		return "Umbuchung"
	case p.SalarySource != "":
		return "Gehalt"
	case p.Amount > 0:
		return "Geldeingang"
	default:
		return "Abbuchung"
	}
}
func nextMonthDate(day string, salary bool) string {
	d, _ := time.Parse(time.DateOnly, day)
	end := time.Date(d.Year(), d.Month()+2, 0, 0, 0, 0, 0, time.UTC)
	if salary && d.Day() >= 20 {
		return end.Format(time.DateOnly)
	}
	return end.Format("2006-01-") + fmt.Sprintf("%02d", min(end.Day(), d.Day()))
}

// Mirror the calendar's rolling window even when the browser is closed.
// Use the last three calendar months to detect unambiguous standing orders.
func paymentEvents(rows []feedPayment, preferred []string, now time.Time, history bool) []feedEvent {
	today := now.Format(time.DateOnly)
	first := now.AddDate(0, 0, -30).Format(time.DateOnly)
	end := now.AddDate(0, 0, 30).Format(time.DateOnly)
	current := time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, time.UTC)
	var result []feedEvent
	salaries := map[string][]feedPayment{}
	orders := map[paymentSeries]map[string][]feedPayment{}
	pending := map[paymentSeries]map[string]bool{}
	for _, p := range rows {
		if p.Original != 0 || p.Parent != "" || p.Amount == 0 {
			continue
		}
		if p.Day > today && p.Day <= end {
			k := p.series()
			if pending[k] == nil {
				pending[k] = map[string]bool{}
			}
			pending[k][p.Day[:7]] = true
		}
		if p.Day <= end && (p.Day > today || history && p.Day >= first) {
			title := paymentTitle(p)
			if p.Day > today {
				title += " · vorgemerkt"
			} else {
				title += " · gebucht"
			}
			result = append(result, feedEvent{"bank-" + p.ID, p.Day, title, p.Amount})
		}
		source := p.SalarySource
		switch strings.ToLower(strings.TrimSpace(p.Category)) {
		case "lohn / gehalt", "lohn/gehalt", "gehalt", "lohn":
			if source == "" {
				source = p.Party
			}
		}
		if p.Amount > 0 && p.Transfer == 0 && source != "" && (len(preferred) == 0 || slices.Contains(preferred, source)) {
			salaries[source] = append(salaries[source], p)
		}
		if p.Day > today || p.Amount >= 0 {
			continue
		}
		k := p.series()
		switch strings.ToLower(p.Kind) {
		case "dauerauftrag", "ueberweisung", "überweisung":
		case "sonstige":
			if p.Transfer == 0 && p.CounterAcct == "" {
				continue
			}
		default:
			continue
		}
		if orders[k] == nil {
			orders[k] = map[string][]feedPayment{}
		}
		orders[k][p.Day[:7]] = append(orders[k][p.Day[:7]], p)
	}
	for k, months := range orders {
		var last feedPayment
		count := 0
		lo, hi := 32, 0
		inferred := true
		for i := -2; i <= 0; i++ {
			period := current.AddDate(0, i, 0).Format("2006-01")
			group := months[period]
			if len(group) != 1 {
				inferred = false
			}
			explicit := false
			for _, p := range group {
				if strings.EqualFold(p.Kind, "dauerauftrag") {
					last = p
					explicit = true
				}
				d, _ := time.Parse(time.DateOnly, p.Day)
				lo = min(lo, d.Day())
				hi = max(hi, d.Day())
			}
			if explicit {
				count++
			}
		}
		if inferred && hi-lo <= 3 && k.payee != "" && k.payee != "Ohne Name" {
			last = months[current.Format("2006-01")][0]
		} else if count < 2 {
			continue
		}
		day := nextMonthDate(last.Day, false)
		if day <= today || day > end || pending[k][day[:7]] {
			continue
		}
		result = append(result, feedEvent{"order-" + last.ID, day, "Dauerauftrag · geschätzt", last.Amount})
	}
	var next feedEvent
	for source, series := range salaries {
		cut := len(series)
		for i, p := range series {
			if p.Day > today {
				cut = i
				if next.day == "" || p.Day <= next.day {
					next = feedEvent{day: p.Day}
				}
				break
			}
		}
		if cut == 0 {
			continue
		}
		last := series[cut-1]
		day := nextMonthDate(last.Day, true)
		if day < today || day > end || cut < len(series) && series[cut].Day[:7] == day[:7] {
			continue
		}
		regular := false
		if cut > 1 {
			before := series[cut-2]
			if before.Day[:7] == last.Day[:7] {
				continue
			}
			d, _ := time.Parse(time.DateOnly, last.Day)
			b, _ := time.Parse(time.DateOnly, before.Day)
			diff := d.Day() - b.Day()
			regular = before.Acct == last.Acct && nextMonthDate(before.Day, false)[:7] == last.Day[:7] && diff >= -9 && diff <= 9
		}
		if !regular && !slices.Contains(preferred, source) {
			continue
		}
		if next.day == "" || day < next.day || day == next.day && next.key != "" && last.Amount > next.cents {
			next = feedEvent{"salary-" + last.ID, day, "Gehalt · geschätzt", last.Amount}
		}
	}
	if next.key != "" {
		result = append(result, next)
	}
	return result
}

func (a *app) feedData(ctx context.Context, key string, now time.Time) ([]feedEvent, error) {
	conn, err := a.db.Conn(ctx)
	if err != nil {
		return nil, err
	}
	defer conn.Close()
	if _, err = conn.ExecContext(ctx, "BEGIN"); err != nil {
		return nil, err
	}
	defer conn.ExecContext(context.Background(), "ROLLBACK")
	var uid int
	var config, prefs string
	err = conn.QueryRowContext(ctx, `select c.uid,c.config,coalesce(json_extract(u.prefs,'$.nextMonthSalary'),'[]')
 from calendar_settings c join users u on u.id=c.uid where c.feed_hash=?`, digest(key)).Scan(&uid, &config, &prefs)
	if err != nil {
		return nil, err
	}
	var c calendarConfig
	if err = json.Unmarshal([]byte(config), &c.calendarOptions); err != nil {
		return nil, err
	}
	var preferred []string
	if err = json.Unmarshal([]byte(prefs), &preferred); err != nil {
		return nil, err
	}
	start := time.Date(now.Year(), now.Month()-2, 1, 0, 0, 0, 0, time.UTC)
	query := entryFields + ` and b.day between ? and ? order by b.day,b.rowid`
	rows, err := conn.QueryContext(ctx, query, uid, start.Format(time.DateOnly), now.AddDate(0, 0, 35).Format(time.DateOnly))
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	payments := []feedPayment{}
	for rows.Next() {
		var raw string
		var p feedPayment
		if err = rows.Scan(&raw); err != nil {
			return nil, err
		}
		if err = json.Unmarshal([]byte(raw), &p); err != nil {
			return nil, err
		}
		payments = append(payments, p)
	}
	if err = rows.Err(); err != nil {
		return nil, err
	}
	result := paymentEvents(payments, preferred, now, c.History)
	if c.Tax {
		c.schedule(now.Year())
		for _, d := range c.Dates {
			if d.Day < now.Format(time.DateOnly) || d.Cents != nil && *d.Cents == 0 {
				continue
			}
			e := feedEvent{key: d.Key, day: d.Day, title: "ESt " + d.Key + " · Bescheid prüfen"}
			if d.Cents != nil {
				e.title = "ESt " + d.Key + " · Vorauszahlung"
				e.cents = -*d.Cents
			}
			result = append(result, e)
		}
	}
	for i, e := range result {
		if c.Amounts && e.cents != 0 {
			sign := "+"
			amount := e.cents
			if amount < 0 {
				sign = "−"
				amount = -amount
			}
			result[i].title += fmt.Sprintf(" · %s%d,%02d €", sign, amount/100, amount%100)
		}
	}
	slices.SortFunc(result, func(x, y feedEvent) int {
		if x.day != y.day {
			return strings.Compare(x.day, y.day)
		}
		return strings.Compare(x.key, y.key)
	})
	return result, nil
}

func (a *app) calendarFeed(w http.ResponseWriter, r *http.Request) {
	key, ok := strings.CutSuffix(r.PathValue("file"), ".ics")
	if !ok || len(key) != 43 {
		http.NotFound(w, r)
		return
	}
	now := time.Now().In(berlin)
	events, err := a.feedData(r.Context(), key, now)
	if err == sql.ErrNoRows {
		http.NotFound(w, r)
		return
	}
	if err != nil {
		w.WriteHeader(503)
		return
	}
	w.Header().Set("Content-Type", "text/calendar; charset=utf-8")
	w.Header().Set("Content-Disposition", `inline; filename="cashloop.ics"`)
	w.Header().Set("X-Robots-Tag", "noindex, nofollow")
	if r.Method == "HEAD" {
		return
	}
	stamp := now.UTC().Format("20060102T150405Z")
	fmt.Fprint(w, "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Cashloop//Zahlungskalender//DE\r\nCALSCALE:GREGORIAN\r\nX-WR-CALNAME:Cashloop · Zahlungen\r\n")
	for _, e := range events {
		day, err := time.Parse(time.DateOnly, e.day)
		if err != nil {
			continue
		}
		summary := "SUMMARY:" + strings.ReplaceAll(e.title, ",", "\\,")
		// The titles consist only of fixed labels and formatted numbers.
		if len(summary) > 75 {
			summary = strings.Replace(summary, " · ", "\r\n  · ", 1)
		}
		fmt.Fprintf(w, "BEGIN:VEVENT\r\nUID:%s@cashloop\r\nDTSTAMP:%s\r\nDTSTART;VALUE=DATE:%s\r\nDTEND;VALUE=DATE:%s\r\n%s\r\nTRANSP:TRANSPARENT\r\nCLASS:PRIVATE\r\nEND:VEVENT\r\n",
			digest(key + ":" + e.key)[:40], stamp, day.Format("20060102"), day.AddDate(0, 0, 1).Format("20060102"), summary)
	}
	fmt.Fprint(w, "END:VCALENDAR\r\n")
}
