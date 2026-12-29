package main

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"encoding/xml"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

type client struct {
	*app
	*testing.T
	h      http.Handler
	cookie *http.Cookie
}

func setup(t *testing.T) *client {
	a, err := openApp(t.TempDir(), "http://127.0.0.1:8787")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { a.db.Close() })
	return &client{app: a, T: t, h: a.routes()}
}

func (c *client) call(path string, body any, status int, headers ...string) object {
	c.Helper()
	method := "GET"
	var data []byte
	if body != nil {
		method = "POST"
		var ok bool
		if data, ok = body.([]byte); !ok {
			var err error
			data, err = json.Marshal(body)
			if err != nil {
				c.Fatal(err)
			}
		}
	}
	req := httptest.NewRequest(method, c.origin+path, bytes.NewReader(data))
	if c.cookie != nil {
		req.AddCookie(c.cookie)
	}
	if path != "/api/share" {
		req.Header.Set("Origin", c.origin)
		req.Header.Set("X-Cashloop", "1")
	}
	for i := 0; i < len(headers); i += 2 {
		req.Header.Set(headers[i], headers[i+1])
	}
	rec := httptest.NewRecorder()
	c.h.ServeHTTP(rec, req)
	if rec.Code != status {
		c.Fatalf("%s returned %d, want %d", path, rec.Code, status)
	}
	for _, v := range rec.Result().Cookies() {
		if v.Name == "sid" {
			c.cookie = v
		}
	}
	if rec.Body.Len() == 0 || rec.Header().Get("Content-Type") != "application/json" {
		return nil
	}
	var out object
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		c.Fatal(err)
	}
	return out
}

func (c *client) signup(name, invite string, status int) {
	c.Helper()
	c.call("/api/login", object{"name": name, "invite": invite, "password": token(), "signup": true}, status)
}

func (c *client) state() object     { c.Helper(); return c.call("/api/state", nil, 200) }
func (c *client) bookings() []any   { return c.state()["bookings"].([]any) }
func item(list []any, n int) object { return object(list[n].(map[string]any)) }

type row []string

func sample(t *testing.T) []byte {
	return excel(t,
		row{"2025-11-02", "a", "Giro", "DE1", "EUR", "2400", "2400", "Studio Nord", "Gehalt"},
		row{"2025-11-05", "b", "Giro", "DE1", "EUR", "-15", "2385", "Markthalle", "Einkauf"},
		row{"2025-12-01", "c", "Giro", "DE1", "EUR", "2800", "5185", "Studio Nord", "Gehalt"},
		row{"2025-12-12", "d", "Giro", "DE1", "EUR", "-43", "5142", "Markthalle", "Einkauf"},
		row{"2025-12-13", "e", "Giro", "DE1", "EUR", "-250", "4892", "Tagesgeld", "Sparen", "Ja"})
}

func excel(t *testing.T, rows ...row) []byte {
	t.Helper()
	var buf bytes.Buffer
	z := zip.NewWriter(&buf)
	part := func(name, value string) io.Writer {
		w, err := z.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err = io.WriteString(w, value); err != nil {
			t.Fatal(err)
		}
		return w
	}
	part("[Content_Types].xml", `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`)
	part("_rels/.rels", `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`)
	part("xl/workbook.xml", `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Test" sheetId="1" r:id="rId1"/></sheets></workbook>`)
	part("xl/_rels/workbook.xml.rels", `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`)
	w := part("xl/worksheets/sheet1.xml", `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>`)
	headers := row{"Buchungstag", "Buchungs-ID", "Name Referenzkonto", "Referenzkonto", "Währung", "Betrag", "Kontostand", "Begünstigter/Auftraggeber", "Analyse-Unterkategorie", "Analyse-Umbuchung", "Split-Typ", "Referenz-Original-ID",
		"Analyse-Umsatzart", "Analyse-Vertragsturnus", "Analyse-Vertrags-ID", "Verwendungszweck", "IBAN Beguenstigter/Auftraggeber"}
	for i, r := range append([]row{headers}, rows...) {
		fmt.Fprintf(w, `<row r="%d">`, i+1)
		for j, v := range r {
			if v == "" {
				continue
			}
			if strings.HasPrefix(v, "=") {
				fmt.Fprintf(w, `<c r="%c%d"><f>2+2</f><v>4</v></c>`, 'A'+j, i+1)
				continue
			}
			fmt.Fprintf(w, `<c r="%c%d" t="inlineStr"><is><t>`, 'A'+j, i+1)
			xml.EscapeText(w, []byte(v))
			fmt.Fprint(w, "</t></is></c>")
		}
		fmt.Fprint(w, "</row>")
	}
	fmt.Fprint(w, "</sheetData></worksheet>")
	if err := z.Close(); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func TestBrowserFixtures(t *testing.T) {
	dir := os.Getenv("FIXTURES")
	if dir == "" {
		t.Skip("Set FIXTURES to write synthetic browser inputs")
	}
	img, err := os.ReadFile("testdata/receipt.png")
	if err != nil {
		t.Fatal(err)
	}
	for name, data := range map[string][]byte{"sample.xlsx": sample(t), "receipt.png": img} {
		if err = os.WriteFile(filepath.Join(dir, name), data, 0600); err != nil {
			t.Fatal(err)
		}
	}
}

func TestAccounts(t *testing.T) {
	c := setup(t)
	c.call("/api/state", nil, 401)
	c.signup("Owner", "", 200)
	c.call("/api/import", sample(t), 200)
	if _, err := c.db.Exec("insert into receipts(uid,id,content,image) values(1,'bon','{}',?)", []byte("test")); err != nil {
		t.Fatal(err)
	}
	invite := c.call("/api/access/invite", object{}, 200)["key"].(string)
	c.call("/api/logout", object{}, 200)
	c.signup("other", "", 400)
	c.signup("other", invite, 200)
	if len(c.bookings()) != 0 {
		t.Fatal("cross-user data")
	}
	c.call("/api/receipt/bon", nil, 404)
	c.call("/api/access/invite", object{}, 403)
	c.call("/api/logout", object{}, 403, "Origin", "https://example.invalid")
	c.call("/api/prefs", object{"rev": 0, "prefs": object{}}, 401, "X-Cashloop-User", "1")
	c.signup("third", invite, 400)
}

func TestProtectedSetup(t *testing.T) {
	c := setup(t)
	code := token()
	if _, e := c.db.Exec("insert into bootstrap values(?)", digest(code)); e != nil {
		t.Fatal(e)
	}
	if _, e := c.importExcel(1, sample(t)); e != nil {
		t.Fatal(e)
	}
	me := c.call("/api/me", nil, 200)
	if me["setup"] != true || me["protected"] != true {
		t.Fatal(me)
	}
	c.signup("test", "", 400)
	c.signup("stranger", "wrong", 400)
	c.call("/api/state", nil, 401)
	c.signup("owner", code, 200)
	c.signup("second", code, 400)
	if len(c.bookings()) != 5 {
		t.Fatal("missing initial data")
	}
}

func TestShare(t *testing.T) {
	c := setup(t)
	c.signup("test", "", 200)
	key := c.call("/api/access/create", object{}, 200)["key"].(string)
	saved := c.cookie
	c.cookie = nil
	const check = "/api/share/check"
	c.call(check, nil, 401, "Authorization", "Bearer wrong")
	if res := c.call(check, nil, 200, "Authorization", "Bearer "+key); len(res) != 1 || res["ok"] != true {
		t.Fatal("unexpected share check response")
	}
	c.call(check, sample(t), 405, "Authorization", "Bearer "+key)
	c.call("/api/share", []byte{}, 401, "Authorization", "Bearer wrong")
	if res := c.call("/api/share", []byte{}, 400, "Authorization", "Bearer "+key); res["detail"] != "Datei fehlt oder größer als 16 MB." {
		t.Fatal("unexpected legacy iPhone connection check response")
	}
	c.call("/api/share", sample(t), 401, "Authorization", key)
	res := c.call("/api/share", sample(t), 200, "Authorization", "Bearer "+key)
	if len(res) != 1 || res["ok"] != true {
		t.Fatal("unexpected response")
	}
	c.call("/api/state", nil, 401, "Authorization", "Bearer "+key)
	c.cookie = saved
	c.call("/api/access/disable", object{}, 200)
	c.call(check, nil, 401, "Authorization", "Bearer "+key)
	c.call("/api/share", sample(t), 401, "Authorization", "Bearer "+key)
}

func TestBankDetails(t *testing.T) {
	c := setup(t)
	c.signup("test", "", 200)
	if bankForAccount("DE00370400440532013000") != "" || bankForAccount("UUID") != "" {
		t.Fatal("invalid account matched")
	}
	x := row{"2025-01-02", "1", "Giro", "DE89370400440532013000", "EUR", "-10", "50", "Nord", "Test", "", "", "", "Dauerauftrag", "monatlich", "contract-1", "Bestellung 1", "DE44 5001 0517 5407 3249 31"}
	raw := excel(t, x)
	if _, err := c.enrich(raw); err == nil {
		t.Fatal("unknown import accepted")
	}
	c.call("/api/import", raw, 200)
	entry := item(c.bookings(), 0)
	if entry["bank"] != "Commerzbank" || entry["kind"] != "Dauerauftrag" || entry["cadence"] != "monatlich" ||
		entry["counterAcct"] != digest("DE44500105175407324931") || entry["contract"] != digest("contract-1") || entry["purpose"] != "Bestellung 1" {
		t.Fatal("metadata missing")
	}
	c.call("/api/edit/"+entry["id"].(string), object{"role": "Kunde", "party": "Nord AG", "category": "Test", "transfer": false}, 200)
	// Simulate data from the previous schema. Both CLI and duplicate upload
	// should add only missing details, preserving edits and import history.
	for _, cli := range []bool{true, false} {
		if _, err := c.db.Exec("delete from booking_details"); err != nil {
			t.Fatal(err)
		}
		if cli {
			if info, err := c.enrich(raw); err != nil || !strings.HasPrefix(info, "1 ") {
				t.Fatal(info, err)
			}
		} else {
			c.call("/api/import", raw, 200)
		}
		entry = item(c.bookings(), 0)
		if entry["bank"] != "Commerzbank" || entry["party"] != "Nord AG" || len(c.state()["imports"].([]any)) != 1 {
			t.Fatal("failed to enrich old export")
		}
	}
	x[15] = "Bestellung 2"
	c.call("/api/import", excel(t, x), 200)
	c.call("/api/import", raw, 200)
	if item(c.bookings(), 0)["purpose"] != "Bestellung 2" {
		t.Fatal("duplicate overwrote newer details")
	}
	if _, err := c.importExcel(2, raw); err != nil {
		t.Fatal(err)
	}
	if _, err := c.enrich(raw); err == nil {
		t.Fatal("ambiguous owner")
	}
}

func TestImport(t *testing.T) {
	c := setup(t)
	c.signup("test", "", 200)
	data := sample(t)
	for range 2 {
		c.call("/api/import", data, 200)
	}
	lines := c.bookings()
	if len(lines) != 5 || len(c.state()["imports"].([]any)) != 1 || item(lines, 4)["transfer"] != float64(1) {
		t.Fatal("duplicate/transfer")
	}
	key := item(lines, 0)["id"].(string)
	edit := object{"role": "Kunde", "party": "Nord", "category": "Honorar", "transfer": false, "all": true}
	if c.call("/api/edit/"+key, edit, 200)["count"] != float64(2) {
		t.Fatal("batch edit")
	}
	updated := row{"2025-11-02", "a", "Giro", "DE1", "EUR", "100", "100", "Studio Nord"}
	c.call("/api/import", excel(t, updated), 200)
	for _, invalid := range []row{
		{"2025-01-01", "b", "Giro", "DE1", "USD", "100"},
		{"2025-01-01", "b", "Giro", "DE1", "EUR", "=2+2"},
		{"2025-01-01", "b", "Giro", "DE1", "EUR", "-0.123"},
		updated,
	} {
		c.call("/api/import", excel(t, updated, invalid), 400)
	}
	lines = c.bookings()
	if len(lines) != 5 || item(lines, 0)["role"] != "Kunde" || item(lines, 0)["amount"] != float64(10000) {
		t.Fatal("corrections")
	}
	c.expectMetrics(
		`cashloop_excel_total{outcome="committed"} 2`, `cashloop_excel_total{outcome="duplicate"} 1`,
		`cashloop_excel_total{outcome="rejected"} 4`, `cashloop_booking_rows_total{outcome="new"} 5`,
		`cashloop_booking_rows_total{outcome="duplicate"} 5`, `cashloop_booking_rows_total{outcome="existing"} 1`)
	c.call("/api/prefs", object{"rev": 0, "prefs": object{"rate": 33}}, 200)
	c.call("/api/prefs", object{"rev": 0, "prefs": object{}}, 409)
}

func TestSplits(t *testing.T) {
	c := setup(t)
	c.signup("test", "", 200)
	a := row{"45658", "a", "Giro", "a", "EUR", "-3", "100", "Shop", "Kategorie", "False", "parent"}
	b := row{"45658", "b", "Giro", "a", "EUR", "-2", "100", "Shop", "Kategorie", "0", "child", "a"}
	d := row{"45658", "c", "Giro", "a", "EUR", "-1,00", "100", "Shop", "Kategorie", "", "child", "a"}
	c.call("/api/import", excel(t, a, b), 400)
	if len(c.bookings()) != 0 {
		t.Fatal("partial import")
	}
	c.call("/api/import", excel(t, a, b, d), 200)
	lines := c.bookings()
	if item(lines, 0)["day"] != "2025-01-01" || item(lines, 0)["original"] != float64(1) {
		t.Fatal("split parent")
	}
	_, plain, e := c.report(1, "2025", true)
	if e != nil || !strings.Contains(plain, "Ausgaben 3,00 €") {
		t.Fatal("split total", e)
	}
	c.call("/api/edit/"+item(lines, 0)["id"].(string), object{"role": "Privat", "category": "Test", "party": "Shop", "transfer": true}, 200)
	_, plain, e = c.report(1, "2025", true)
	if e != nil || strings.Contains(plain, "€") {
		t.Fatal("transfer counted")
	}
}

func TestRulesAndReceipts(t *testing.T) {
	c := setup(t)
	c.signup("test", "", 200)
	c.call("/api/import", sample(t), 200)
	key := item(c.bookings(), 0)["id"].(string)
	c.call("/api/edit/"+key, object{"role": "Kunde", "party": "Nord", "category": "Honorar", "transfer": false, "future": true}, 200)
	c.call("/api/import", excel(t, row{"2025-12-17", "w", "Giro", "DE1", "EUR", "100", "100", "Studio Nord"}), 200)
	lines := c.bookings()
	if item(lines, 5)["role"] != "Kunde" || item(lines, 2)["role"] != "Privat" {
		t.Fatal("rule application")
	}
	c.call("/api/remove-rule/1", object{}, 200)
	if len(c.state()["rules"].([]any)) != 0 {
		t.Fatal("rule retained")
	}
	b := parseReceipt("Markthalle\n12.12.2025\nKaffee 21,00\nBrot 22.00\nSumme 43,00")
	if b.Total == nil || *b.Total != 4300 || len(b.Items) != 2 {
		t.Fatal("receipt parser")
	}
	if _, err := c.db.Exec("insert into receipts(uid,id,content) values(1,'bon','{}')"); err != nil {
		t.Fatal(err)
	}
	id := item(lines, 3)["id"].(string)
	b.Booking = &id
	c.call("/api/receipt/bon", b, 200)
	if item(c.state()["receipts"].([]any), 0)["booking"] != id {
		t.Fatal("assignment")
	}
	c.call("/api/import", excel(t, row{"2025-12-12", "d", "Giro", "DE1", "EUR", "-33", "100", "Markthalle"}), 200)
	if item(c.state()["receipts"].([]any), 0)["booking"] != nil {
		t.Fatal("stale receipt")
	}
}

func TestSalaryMonth(t *testing.T) {
	c := setup(t)
	c.signup("salary", "", 200)
	c.call("/api/import", excel(t,
		row{"2024-12-19", "1", "Giro", "A", "EUR", "25", "25", "Studio", "Gehalt"},
		row{"2024-12-20", "2", "Giro", "A", "EUR", "2000", "2025", "Studio", "Lohn / Gehalt"},
		row{"2024-12-27", "3", "Giro", "A", "EUR", "10", "2035", "Studio", "Erstattung"},
		row{"2024-12-30", "4", "Giro", "A", "EUR", "30", "2065", "Anderer", "Gehalt"},
		row{"2024-12-31", "5", "Giro", "A", "EUR", "-5", "2060", "Studio", "Gehalt"},
		row{"2025-01-31", "6", "Giro", "A", "EUR", "2100", "4160", "Studio", "Gehalt"},
	), 200)
	if item(c.bookings(), 1)["budgetMonth"] != "2024-12" {
		t.Fatal("salary moved before opt-in")
	}
	c.call("/api/prefs", object{"rev": 0, "prefs": object{"nextMonthSalary": []string{"Studio"}}}, 200)
	rows := c.bookings()
	for i, want := range []string{"2024-12", "2025-01", "2024-12", "2024-12", "2024-12", "2025-02"} {
		if got := item(rows, i)["budgetMonth"]; got != want {
			t.Errorf("row %d: period %v, want %s", i, got, want)
		}
	}
	if item(rows, 1)["day"] != "2024-12-20" || item(rows, 1)["balance"] != float64(202500) {
		t.Fatal("bank values changed")
	}
	for period, value := range map[string]string{"2024": "65,00", "2025-01": "2000,00", "2025": "4100,00"} {
		_, text, err := c.report(1, period, true)
		if err != nil || !strings.Contains(text, "Einnahmen "+value+" €") {
			t.Fatalf("report %s: %v, %s", period, err, text)
		}
	}
}

func TestConnections(t *testing.T) {
	c := setup(t)
	c.signup("test", "", 200)
	c.call("/api/connect/ai", object{"eligible": false}, 400)
	c.call("/api/ask", object{}, 400)
	link := c.call("/api/connect/ai", object{"eligible": true, "model": "test"}, 200)["url"].(string)
	u, e := url.Parse(link)
	if e != nil || u.Query().Get("code_challenge_method") != "S256" {
		t.Fatal("PKCE")
	}
	c.call("/auth/callback?state=bad", nil, 400)
	path := "/auth/callback?error=denied&state=" + u.Query().Get("state")
	c.call(path, nil, 303)
	c.call(path, nil, 400)
	c.call("/api/connect/paper", object{"url": "http://example.invalid", "token": "fake"}, 400)
	var sent []string
	c.send = func(_ config, _, _, _, plain string) error { sent = append(sent, plain); return nil }
	c.call("/api/connect/smtp", object{"host": "example.invalid", "user": "test", "sender": "test@example.invalid", "password": "only-for-test"}, 200)
	c.call("/api/connect/verify", object{"address": "test@example.invalid"}, 200)
	c.call("/api/connect/confirm", object{"code": sent[0]}, 200)
	state := c.state()
	if state["connections"].(map[string]any)["verified"] != "test@example.invalid" || strings.Contains(fmt.Sprint(state), "only-for-test") {
		t.Fatal("verification")
	}
	c.call("/api/prefs", object{"rev": 0, "prefs": object{"mail": object{"monthly": true, "annual": true}}}, 200)
	for range 2 {
		c.deliver(time.Date(2026, 1, 1, 8, 0, 0, 0, berlin))
	}
	if len(sent) != 3 || strings.Contains(sent[1], "€") {
		t.Fatal("mail delivery")
	}
}

func TestLANAccess(t *testing.T) {
	c := setup(t)
	const site = "https://cashloop.local:8787"
	if err := c.addLANOrigins(site); err != nil {
		t.Fatal(err)
	}
	if err := c.addLANOrigins("http://insecure.local:8787"); err == nil {
		t.Fatal("insecure origin accepted")
	}
	send := func(target, origin string, status int) *httptest.ResponseRecorder {
		req := httptest.NewRequest("POST", target+"/api/login", strings.NewReader(`{"name":"test","password":"test-test-test","signup":true,"invite":"test-setup"}`))
		req.Header.Set("X-Cashloop", "1")
		req.Header.Set("Origin", origin)
		req.Header.Set("X-Forwarded-Host", "cashloop.local:8787")
		rec := httptest.NewRecorder()
		c.h.ServeHTTP(rec, req)
		if rec.Code != status {
			t.Fatalf("got %d want %d", rec.Code, status)
		}
		return rec
	}
	send(site, site, 403)
	if _, err := c.db.Exec("insert into bootstrap values(?)", digest("test-setup")); err != nil {
		t.Fatal(err)
	}
	send(site, c.origin, 403)
	send(c.origin, site, 403)
	send("https://other.invalid", site, 403)
	rec := send(site, site, 200)
	cookies := rec.Result().Cookies()
	if len(cookies) != 1 || !cookies[0].Secure || !cookies[0].HttpOnly {
		t.Fatal("missing secure session cookie")
	}
	req := httptest.NewRequest("GET", site+"/api/state", nil)
	req.AddCookie(cookies[0])
	resp := httptest.NewRecorder()
	c.h.ServeHTTP(resp, req)
	if resp.Code != 200 || !strings.Contains(resp.Body.String(), `"local":false`) {
		t.Fatal("LAN state")
	}
}

func TestShortcut(t *testing.T) {
	c := setup(t)
	rec := httptest.NewRecorder()
	c.h.ServeHTTP(rec, httptest.NewRequest("GET", c.origin+"/iphone.shortcut", nil))
	if rec.Code != 200 || rec.Body.Len() < 1000 || !strings.Contains(rec.Header().Get("Content-Disposition"), "An Cashloop senden.shortcut") {
		t.Fatal("missing shortcut")
	}
	c.signup("test", "", 200)
	key := c.call("/api/access/create", object{}, 200)["key"].(string)
	post := func(raw []byte, token string, want int) {
		t.Helper()
		req := httptest.NewRequest("POST", c.origin+"/api/share?format=text", bytes.NewReader(raw))
		req.ContentLength = -1
		req.Header.Set("Authorization", "Bearer "+token)
		req.Header.Set("Content-Type", "application/octet-stream")
		rec := httptest.NewRecorder()
		c.h.ServeHTTP(rec, req)
		if rec.Code != want || !strings.HasPrefix(rec.Header().Get("Content-Type"), "text/plain") || strings.Contains(rec.Body.String(), key) || strings.Contains(rec.Body.String(), "Studio Nord") || strings.Contains(rec.Body.String(), "Datei angenommen") != (want == 200) {
			t.Fatalf("shortcut response status %d, want %d", rec.Code, want)
		}
	}
	data := sample(t)
	post(data, "wrong", 401)
	post([]byte("invalid file"), key, 400)
	post(data, key, 200)
	post(data, key, 200)
	if len(c.bookings()) != 5 {
		t.Fatal("duplicate bookings")
	}
	c.call("/api/access/disable", object{}, 200)
	post(data, key, 401)
}

func TestProtectedClusterStart(t *testing.T) {
	c := setup(t)
	code := token()
	if c.protectSetup("") == nil || c.protectSetup(code) != nil || c.protectSetup(token()) != nil {
		t.Fatal("invalid bootstrap state")
	}
	c.signup("other", "", 400)
	c.signup("owner", code, 200)
	if err := c.protectSetup(code); err != nil {
		t.Fatal(err)
	}
	var n int
	if err := c.db.QueryRow("select count(*) from bootstrap").Scan(&n); err != nil || n != 0 {
		t.Fatal("code restored after registration")
	}
}

func TestRestore(t *testing.T) {
	c := setup(t)
	login := object{"name": "restore", "password": token(), "signup": true}
	c.call("/api/login", login, 200)
	data := sample(t)
	c.call("/api/import", data, 200)
	key := token()
	if err := c.save(c.db, 1, "probe", config{Access: key}); err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	if _, err := c.db.Exec("vacuum into ?", filepath.Join(dir, "cashloop.sqlite")); err != nil {
		t.Fatal(err)
	}
	var source string
	if err := c.db.QueryRow("select file from pragma_database_list where name='main'").Scan(&source); err != nil {
		t.Fatal(err)
	}
	raw, err := os.ReadFile(filepath.Join(filepath.Dir(source), "key"))
	if err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(filepath.Join(dir, "key"), raw, 0600); err != nil {
		t.Fatal(err)
	}
	a, err := openApp(dir, c.origin)
	if err != nil {
		t.Fatal(err)
	}
	defer a.db.Close()
	var integrity string
	if err = a.db.QueryRow("pragma integrity_check").Scan(&integrity); err != nil || integrity != "ok" {
		t.Fatal("restore integrity")
	}
	if restored, e := a.secret(a.db, 1, "probe"); e != nil || restored.Access != key {
		t.Fatal("restore key")
	}
	r := client{app: a, T: t, h: a.routes()}
	delete(login, "signup")
	r.call("/api/login", login, 200)
	if len(r.bookings()) != 5 {
		t.Fatal("missing restored bookings")
	}
	r.call("/api/import", data, 200)
	if len(r.bookings()) != 5 {
		t.Fatal("duplicate after restore")
	}
}
