package main

import (
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestAdvanceDates(t *testing.T) {
	for _, test := range []struct {
		year, q int
		corpus  bool
		want    string
	}{{2027, 1, true, "2027-03-10"}, {2027, 2, true, "2027-06-10"}, {2027, 3, true, "2027-09-10"}, {2027, 4, true, "2027-12-10"}, {2028, 2, true, "2028-06-12"}, {2028, 3, true, "2028-09-11"}, {2019, 2, false, "2019-06-11"}, {2004, 2, true, "2004-06-11"}, {2004, 2, false, "2004-06-10"}} {
		if got := advanceDate(test.year, test.q, test.corpus); got != test.want {
			t.Errorf("%v got %s", test, got)
		}
	}
}
func TestCalendarFeed(t *testing.T) {
	c := setup(t)
	c.call("/api/calendar/issue", object{"rev": 0}, 401)
	c.signup("calendar-user", "", 200)
	now := time.Now().In(berlin)
	key := now.AddDate(1, 0, 0).Format("2006")
	set := object{"tax": true, "quarters": object{
		key + "-Q1": object{"cents": 0},
		key + "-Q2": object{"cents": 94500, "day": key + "-06-14"},
	}}
	c.call("/api/calendar/settings", object{"rev": 0, "options": object{"quarters": object{key + "-Q5": object{}}}}, 422)
	c.call("/api/calendar/settings", object{"rev": 0, "options": set}, 200)
	c.call("/api/calendar/settings", object{"rev": 0, "options": set}, 409)
	c.call("/api/calendar/issue", object{"rev": 1}, 401, "X-Cashloop-User", "5678")
	url := c.call("/api/calendar/issue", object{"rev": 1}, 200)["url"].(string)
	cal := c.state()["calendar"].(map[string]any)
	if !cal["active"].(bool) || !cal["tax"].(bool) {
		t.Fatal(cal)
	}
	get := func(method, url string, status int) string {
		rec := httptest.NewRecorder()
		c.h.ServeHTTP(rec, httptest.NewRequest(method, url, nil))
		if rec.Code != status {
			t.Fatalf("feed status %d instead of %d", rec.Code, status)
		}
		if status == 200 && (!strings.HasPrefix(rec.Header().Get("Content-Type"), "text/calendar") || rec.Header().Get("Cache-Control") != "no-store") {
			t.Fatal(rec.Header())
		}
		return rec.Body.String()
	}
	get("GET", url+"a", 404)
	get("HEAD", url, 200)
	if _, err := c.db.Exec(`insert into bookings(uid,id,day,acct,account,amount,party,transfer,original)
 values(1,'id',?,'abcd','My account',-12345,'Private vendor',0,0)`, now.AddDate(0, 0, 2).Format(time.DateOnly)); err != nil {
		t.Fatal(err)
	}
	text := get("GET", url, 200)
	if !strings.Contains(text, "Abbuchung") || strings.Contains(text, key+"-Q1") || strings.Contains(text, "Private vendor") || strings.Contains(text, "945\\,00") || !strings.Contains(text, "DTSTART;VALUE=DATE:"+key+"0614") || !strings.Contains(text, "Bescheid prüfen") {
		t.Fatal(text)
	}
	for _, s := range strings.Split(text, "\r\n") {
		if len(s) > 75 {
			t.Fatal("unfolded line", s)
		}
	}
	set["amounts"] = true
	c.call("/api/calendar/settings", object{"rev": 2, "options": set}, 200)
	if !strings.Contains(get("GET", url, 200), "945\\,00 €") {
		t.Fatal("amount missing")
	}
	next := c.call("/api/calendar/issue", object{"rev": 3}, 200)["url"].(string)
	get("GET", url, 404)
	get("GET", next, 200)
	c.call("/api/calendar/revoke", object{"rev": 4}, 200)
	get("GET", next, 404)
}
func TestForecastFeed(t *testing.T) {
	now := time.Date(2026, 12, 27, 0, 0, 0, 0, time.UTC)
	salary := feedPayment{ID: "sal", Day: "2026-11-27", SalarySource: "Employer", Amount: 400000}
	rows := []feedPayment{salary}
	for _, d := range []string{"2026-10-10", "2026-11-09", "2026-12-10"} {
		rows = append(rows, feedPayment{ID: d, Day: d, Party: "Rent", Amount: -120000, Kind: "Überweisung"})
	}
	events := paymentEvents(rows, []string{"Employer"}, now, false)
	if len(events) != 2 || events[0].day != "2027-01-10" || events[1].day != "2026-12-31" {
		t.Fatal(events)
	}
	salary.Day = "2026-12-30"
	salary.ID = "actual"
	rows = append(rows, salary, feedPayment{ID: "scheduled", Day: "2027-01-09", Party: "Rent", Amount: -120000})
	events = paymentEvents(rows, []string{"Employer"}, now, false)
	if len(events) != 2 || events[0].day != "2026-12-30" || events[1].day != "2027-01-09" {
		t.Fatal(events)
	}
}
