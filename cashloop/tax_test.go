package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"io"
	"net/http"
	"net/mail"
	"os"
	"strings"
	"testing"
	"time"
)

func TestTaxTariff2026(t *testing.T) {
	for income, want := range map[int64]int64{12348: 0, 17799: 1034, 17800: 1035, 50000: 10548, 69878: 18213, 69879: 18213, 277825: 105550, 277826: 105551} {
		if tariff2026(income*100+99, false) != want*100 || tariff2026(income*200+199, true) != want*200 {
			t.Fatal(income)
		}
	}
}
func TestTaxSnapshotEvidence(t *testing.T) {
	c := setup(t)
	c.signup("steuercheck", "", 200)
	now := time.Date(2026, 5, 12, 12, 0, 0, 0, berlin)
	if _, err := c.db.Exec(`insert into bookings(uid,id,day,amount,original,transfer) values(1,'bank','2026-03-10',-100000,0,0),(1,'internal','2026-03-10',-100000,0,1),(2,'foreign','2026-03-10',-100000,0,0);
 insert into lexware_sections values(1,'2026','konten','{"ledger":[{"kind":"revenue","amount":4500},{"kind":"cost","amount":3000}]}')`); err != nil {
		t.Fatal(err)
	}
	c.call("/api/calendar/settings", object{"rev": 0, "options": object{"quarters": object{
		"2026-Q1": object{"cents": 100000}, "2026-Q2": object{"cents": 50000}, "2026-Q3": object{"cents": 0}, "2026-Q4": object{"cents": 0}}}}, 200)
	s := bunqState{Last: now.Format(time.RFC3339), Selected: []string{"9"}, Accounts: []bunqAccount{{ID: "9", Balance: 50000}}}
	if e := c.saveBunq(c.db, 1, s); e != nil {
		t.Fatal(e)
	}
	base, profit, wage := int64(4000000), int64(1000000), int64(800000)
	in := taxInputs{Base: &base, Profit: &profit, WageTax: &wage, Year: 2026, Source: "Private Quelle", Reserve: "9"}
	snap := func(id string, at time.Time) taxReport {
		in.Payments[0] = id
		var r taxReport
		e := c.write(func(tx *sql.Tx) error { var err error; r, err = c.taxSnapshot(tx, 1, in, at); return err })
		if e != nil {
			t.Fatal(e)
		}
		return r
	}
	for _, id := range []string{"", "internal", "foreign"} {
		r := snap(id, now)
		if r.Balance != nil || r.Gap != nil || r.Paid != 0 {
			t.Fatal(id, r)
		}
	}
	r := snap("bank", now)
	if *r.Ledger != 1500 || *r.Balance != 104800 || *r.Gap != 104800 || r.Paid != 100000 || r.Pending != 50000 || strings.Contains(r.summary(), in.Source) {
		t.Fatal(r)
	}
	if snap("bank", now.AddDate(0, 0, 8)).Gap != nil {
		t.Fatal("stale balance")
	}
	in.Payments[1] = "bank"
	if in.valid() {
		t.Fatal("duplicate payment")
	}
}
func TestTaxRemindersAndApproval(t *testing.T) {
	v := taxCase{Due: "2027-01-03", Days: []int{14, 7, 2, 0}}
	if !v.remind("2026-12-29") || v.remind("2026-12-30") || !v.remind("2027-01-01") {
		t.Fatal(v)
	}
	v.Owner = "Erledigt"
	if v.remind("2027-01-03") {
		t.Fatal("closed")
	}
	c := setup(t)
	c.signup("taxes", "", 200)
	v = taxCase{Title: "Private Steuerfrage", Owner: "Bei mir", Year: 2026}
	d := c.call("/api/tax/case", object{"Case": v}, 200)
	id := item(d["Cases"].([]any), 0)["ID"]
	c.call("/api/tax/load", object{}, 401, "X-Cashloop-User", "2")
	if e := c.save(c.db, 0, "smtp", config{Host: "smtp.invalid", Sender: "me@example.invalid"}); e != nil {
		t.Fatal(e)
	}
	if e := c.save(c.db, 1, "mail", config{Address: "me@example.invalid"}); e != nil {
		t.Fatal(e)
	}
	sent := 0
	c.send = func(cfg config, to, subject, body, plain string) error {
		sent++
		if strings.Contains(body, "<script>") || cfg.Address != "me@example.invalid" {
			t.Fatal("HTML or recipient")
		}
		return nil
	}
	b := object{"Rev": 1, "Case": object{"ID": id}, "Message": taxMessage{To: "firm@example.invalid", Subject: "Frage", Text: "<script>"}}
	c.call("/api/tax/send", b, 422)
	b["Approve"] = true
	c.call("/api/tax/send", b, 200)
	c.call("/api/tax/send", b, 409)
	if sent != 1 {
		t.Fatal(sent)
	}
	var raw string
	if c.db.QueryRow("select value from integrations where key='tax'").Scan(&raw) != nil || strings.Contains(raw, v.Title) {
		t.Fatal("cleartext")
	}
}
func TestTaxFollowGuard(t *testing.T) {
	box := taxMailbox{Host: "imap.invalid", User: "test", Password: "synthetic", Address: "me@example.invalid", Firm: "firm@example.invalid"}
	raw, _ := json.Marshal(box)
	file := t.TempDir() + "/test.json"
	if e := os.WriteFile(file, raw, 0600); e != nil {
		t.Fatal(e)
	}
	t.Setenv("CASHLOOP_TAX_MAILBOX_FILE", file)
	h := mail.Header{"From": {box.Firm}, "In-Reply-To": {"<abc@example.invalid>"}}
	if !strings.HasPrefix(classifyTaxReply(h, box.Firm, "abc@example.invalid"), "Antwort") {
		t.Fatal("thread")
	}
	h["Auto-Submitted"] = []string{"auto-replied"}
	if !strings.HasPrefix(classifyTaxReply(h, box.Firm, "abc@example.invalid"), "Unklar") {
		t.Fatal("auto")
	}
	for _, mode := range []string{"send", "error", "reply", "race"} {
		t.Run(mode, func(t *testing.T) {
			c := setup(t)
			c.signup("taxfirm", "", 200)
			if e := c.save(c.db, 0, "smtp", config{Host: "smtp.invalid", Sender: box.Address}); e != nil {
				t.Fatal(e)
			}
			if e := c.save(c.db, 1, "mail", config{Address: box.Address}); e != nil {
				t.Fatal(e)
			}
			m := taxMessage{ID: "first", To: box.Firm, Status: "An SMTP übergeben", Follow: "2026-12-01", Watch: &taxWatch{Sender: box.Address, Mailbox: box.fingerprint(), Thread: "abc@example.invalid"}}
			d := taxDesk{Cases: []taxCase{{ID: "test", Owner: "Bei der Kanzlei", Messages: []taxMessage{m}}}}
			if e := c.write(func(tx *sql.Tx) error { return c.storeTax(tx, 1, &d) }); e != nil {
				t.Fatal(e)
			}
			inspect := func(ctx context.Context, b taxMailbox, w taxWatch) (taxWatch, string, error) {
				switch mode {
				case "error":
					return w, "", errMailbox
				case "reply":
					return w, "Antwort erkannt", nil
				case "race":
					c.call("/api/tax/reply", object{"Rev": 1, "Case": object{"ID": "test"}, "Message": object{"Text": "Antwort"}}, 200)
				}
				return w, "", nil
			}
			sent := 0
			c.send = func(cfg config, to, subject, body, plain string) error {
				sent++
				if to != box.Firm || cfg.Sub != m.Watch.Thread || plain != taxFollowText {
					t.Fatal("changed followup")
				}
				return nil
			}
			for range 2 {
				c.followTax(t.Context(), 1, time.Date(2026, 12, 1, 9, 0, 0, 0, berlin), inspect)
			}
			if mode == "send" && sent != 1 || mode != "send" && sent != 0 {
				t.Fatal(sent)
			}
		})
	}
}
func TestArticleSource(t *testing.T) {
	l := articleList{Source: "test", StatusField: "Status", NumberField: "Rechnung"}
	transport := marketTransport(func(req *http.Request) string {
		if req.URL.Host != "api.notion.com" || req.Method != "POST" || req.Header.Get("Authorization") != "Bearer test" {
			t.Fatal("request")
		}
		return `{"results":[{"id":"page","properties":{"Veröffentlichungsdatum":{"type":"date","date":{"start":"2026-03-31T23:00:00Z"}},"Name":{"type":"title","title":[{"plain_text":"Text"}]},"Status":{"type":"select","select":{"name":"Veröffentlicht"}},"Rechnung":{"type":"rich_text","rich_text":[{"plain_text":"RE"},{"plain_text":"1"}]}}}],"has_more":false}`
	})
	if e := l.fetch(t.Context(), "test", &http.Client{Transport: transport}); e != nil || len(l.Rows) != 1 || l.Rows[0].Number != "RE1" || l.Rows[0].Published != "2026-04-01" {
		t.Fatal(l, e)
	}
	l.NumberField = "unknown"
	if l.fetch(t.Context(), "test", &http.Client{Transport: transport}) == nil {
		t.Fatal("invalid schema")
	}
}

func TestTaxQuarterlyConsentAndDeduplication(t *testing.T) {
	c := setup(t)
	c.signup("quarterly", "", 200)
	now := time.Date(2026, 1, 1, 9, 0, 0, 0, berlin)
	calls := 0
	prev := remote
	t.Cleanup(func() { remote = prev })
	remote = &http.Client{Transport: marketTransport(func(req *http.Request) string {
		calls++
		buf, err := io.ReadAll(req.Body)
		if err != nil || strings.Contains(string(buf), "Dokumentname") || !strings.HasSuffix(req.URL.Path, "/responses") {
			t.Fatal("payload")
		}
		return "data: {\"type\":\"response.output_text.delta\",\"delta\":\"Prüffrage\"}\ndata: {\"type\":\"response.completed\"}\n"
	})}
	if e := c.save(c.db, 1, "ai", config{Access: "test", Model: "fixture"}); e != nil {
		t.Fatal(e)
	}
	d := taxDesk{Plans: map[int]taxInputs{2026: {Year: 2026, Quarterly: true, AI: true, Source: "Dokumentname"}}}
	if e := c.write(func(tx *sql.Tx) error { return c.storeTax(tx, 1, &d) }); e != nil {
		t.Fatal(e)
	}
	for _, months := range []int{0, 0, 2, 3, 3, 12} {
		c.taxTick(t.Context(), now.AddDate(0, months, 0))
	}
	got, e := c.loadTax(c.db, 1)
	if e != nil || calls != 2 || len(got.Reports) != 2 || got.Reports[1].Review != "Prüffrage" {
		t.Fatal(e, calls, got)
	}
}

func TestArticleRecord(t *testing.T) {
	c := setup(t)
	c.signup("writer", "", 200)
	if err := c.save(c.db, 1, "articles", config{Token: `{"Source":"source","Rows":[{"ID":"page","Status":"Veröffentlicht"}]}`}); err != nil {
		t.Fatal(err)
	}
	body := object{"Page": "other", "Commissioned": "2025-03-20", "Submitted": "2025-04-02", "Invoice": " RE1 "}
	const path = "/api/articles/record"
	c.call(path, body, 422)
	body["Page"] = "page"
	body["Submitted"] = "2025-03-10"
	c.call(path, body, 400)
	body["Submitted"] = "2025-04-02"
	c.call(path, body, 200)
	c.call(path, body, 422)
	list := c.call("/api/articles/load", object{}, 200)
	record := list["Records"].(map[string]any)["page"].(map[string]any)
	if record["Invoice"] != "RE1" || record["Commissioned"] != "2025-03-20" || record["Submitted"] != "2025-04-02" {
		t.Fatal("missing dates or invoice")
	}
	out := c.call(path, object{"Rev": 1, "Page": "page"}, 200)
	if len(out["Records"].(map[string]any)) != 0 {
		t.Fatal("record retained")
	}
}

func TestCentralArticles(t *testing.T) {
	c := setup(t)
	c.signup("writer", "", 200)
	if err := c.save(c.db, 1, "articles", config{Access: "test", Token: `{"Source":"test","StatusField":"Status","NumberField":"Rechnung","Records":{"page":{"Commissioned":"2025-01-02","Submitted":"2025-01-15"}}}`}); err != nil {
		t.Fatal(err)
	}
	old := remote
	t.Cleanup(func() { remote = old })
	remote = &http.Client{Transport: marketTransport(func(*http.Request) string {
		return `{"results":[{"id":"page","properties":{"Verlag":{"type":"select","select":{"name":"Medien"}},"Name":{"type":"title","title":[{"plain_text":"private-title"}]},"Status":{"type":"status","status":{"name":"Veröffentlicht"}},"Rechnung":{"type":"rich_text","rich_text":[{"plain_text":"private-number"}]}}}]}`
	})}
	const path = "/api/central/articles"
	c.call(path, nil, 401)
	key := c.call("/api/articles/grant", object{}, 200)["ReadKey"].(string)
	c.scheduleWorkflows(t.Context(), time.Now().Unix())
	if !c.runWorkflow(t.Context(), time.Now().Unix()) {
		t.Fatal("missing scheduled sync")
	}
	if _, err := c.db.Exec(`insert into bookings(uid,id,day,amount,original,transfer) values(1,'b','2025-01-27',900,0,0),(1,'a','2025-01-22',100,0,0);
	update users set prefs='{"invoices":[{"number":"private-number","gross":1000,"links":["b","a"]}]}' where id=1`); err != nil {
		t.Fatal(err)
	}
	saved := c.cookie
	c.cookie = nil
	data := c.call(path, nil, 200, "Authorization", "Bearer "+key)
	line := item(data["articles"].([]any), 0)
	raw, _ := json.Marshal(data)
	if line["paid"] != "2025-01-27" || line["publisher"] != "Medien" || line["submitted"] != "2025-01-15" || strings.Contains(string(raw), "private-") {
		t.Fatal("wrong article projection")
	}
	c.call("/api/state", nil, 401, "Authorization", "Bearer "+key)
	c.cookie = saved
	list := c.call("/api/articles/load", object{}, 200)
	if list["ReadKey"] != nil {
		t.Fatal("replayed secret")
	}
	rotated := c.call("/api/articles/grant", object{"Rev": list["Rev"]}, 200)
	c.call(path, nil, 401, "Authorization", "Bearer "+key)
	key = rotated["ReadKey"].(string)
	if _, err := c.db.Exec(`update users set prefs=json_set(prefs,'$.invoices[0].gross',1100) where id=1`); err != nil {
		t.Fatal(err)
	}
	part := item(c.call(path, nil, 200, "Authorization", "Bearer "+key)["articles"].([]any), 0)
	if part["billing"] != "partial" || part["paid"] != nil {
		t.Fatal("partial payment counted as paid")
	}
	c.call("/api/articles/revoke", object{"Rev": rotated["Rev"]}, 200)
	c.call(path, nil, 401, "Authorization", "Bearer "+key)
}
