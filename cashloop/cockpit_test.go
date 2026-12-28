package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	"golang.org/x/oauth2"
)

func TestBriefingGrant(t *testing.T) {
	const base = "https://cashloop.example.org"
	const target = "https://home.example.org/cockpit/cashloop/callback"
	t.Setenv("CASHLOOP_COCKPIT_CALLBACK", target)
	a, err := openApp(t.TempDir(), base)
	if err != nil {
		t.Fatal(err)
	}
	defer a.db.Close()
	handler := a.routes()
	send := func(method, path, typ, body, bearer string, want int) *httptest.ResponseRecorder {
		t.Helper()
		req := httptest.NewRequest(method, base+path, strings.NewReader(body))
		if bearer != "" {
			req.Header.Set("Authorization", "Bearer "+bearer)
		} else if path != "/mcp" {
			req.AddCookie(&http.Cookie{Name: "sid", Value: "alice"})
			req.Header.Set("Origin", base)
		}
		req.Header.Set("Content-Type", typ)
		req.Header.Set("X-Cashloop", "1")
		req.Header.Set("Accept", "application/json, text/event-stream")
		r := httptest.NewRecorder()
		handler.ServeHTTP(r, req)
		if r.Code != want {
			t.Fatalf("%s: %d / %s", path, r.Code, r.Body.String())
		}
		return r
	}
	parse := func(r *httptest.ResponseRecorder) object {
		t.Helper()
		var v object
		if e := json.Unmarshal(r.Body.Bytes(), &v); e != nil {
			t.Fatal(e)
		}
		return v
	}
	run := func(query string, args ...any) {
		t.Helper()
		if _, e := a.db.Exec(query, args...); e != nil {
			t.Fatal(e)
		}
	}
	run("insert into users(id,name,password,admin,prefs) values(1,'alice','ignored',1,'{}'),(2,'bob','ignored',0,'{}')")
	run("insert into sessions values(?,1,unixepoch()+3600)", digest("alice"))
	const booking = "insert into bookings(uid,id,day,acct,account,amount,balance,party,category,transfer,original) values(?,?,?,'main','SECRET',-500,?,'SECRET','x',?,0)"
	month, _ := time.Parse("2006-01", today()[:7])
	run(booking, 1, "last", month.AddDate(0, 0, -1).Format(time.DateOnly), 1000, 0)
	run(booking, 1, "transfer", today(), 1500, 1)
	run(booking, 1, "current", today(), 1300, 0)
	run(booking, 2, "other", today(), 9000, 0)
	const jsonType = "application/json"
	const form = "application/x-www-form-urlencoded"
	register := func(uri string, want int) object {
		body, _ := json.Marshal(object{"redirect_uris": []string{uri}})
		return parse(send("POST", "/mcp/oauth/register", jsonType, string(body), "", want))
	}
	register(target+"?x=1", 400)
	reg := register(target, 201)
	if reg["scope"] != cockpitRead {
		t.Fatal(reg)
	}
	id := reg["client_id"].(string)
	verifier := oauth2.GenerateVerifier()
	q := url.Values{"client_id": {id}, "redirect_uri": {target}, "response_type": {"code"}, "resource": {base + "/mcp"}, "state": {token()}, "code_challenge": {oauth2.S256ChallengeFromVerifier(verifier)}, "code_challenge_method": {"S256"}}
	for _, scope := range []string{"", mcpRead, mcpWrite, cockpitRead + " " + mcpWrite} {
		q.Set("scope", scope)
		r := send("GET", "/mcp/oauth/authorize?"+q.Encode(), "", "", "", 303)
		if !strings.Contains(r.Header().Get("Location"), "error=invalid_scope") {
			t.Fatal("broad scope accepted")
		}
	}
	q.Set("scope", cockpitRead)
	path := "/mcp/oauth/authorize?" + q.Encode()
	if !strings.Contains(send("GET", path, "", "", "", 200).Body.String(), "Tagescockpit mit Cashloop verbinden") {
		t.Fatal("missing explicit consent")
	}
	redirect := send("POST", path, form, "decision=allow", "", 303)
	loc, _ := redirect.Result().Location()
	grant := url.Values{"grant_type": {"authorization_code"}, "client_id": {id}, "redirect_uri": {target}, "code_verifier": {verifier}, "code": {loc.Query().Get("code")}}
	tok := parse(send("POST", "/mcp/oauth/token", form, grant.Encode(), "", 200))
	refresh := url.Values{"grant_type": {"refresh_token"}, "client_id": {id}, "refresh_token": {tok["refresh_token"].(string)}, "scope": {mcpRead}}
	send("POST", "/mcp/oauth/token", form, refresh.Encode(), "", 400)
	refresh.Set("scope", cockpitRead)
	rotated := parse(send("POST", "/mcp/oauth/token", form, refresh.Encode(), "", 200))
	access := rotated["access_token"].(string)
	const list = `{"jsonrpc":"2.0","id":1,"method":"tools/list"}`
	send("POST", "/mcp", jsonType, list, tok["access_token"].(string), 401)
	send("POST", "/api/mcp/revoke", jsonType, "{}", "", 200)
	tools := parse(send("POST", "/mcp", jsonType, list, access, 200))["result"].(map[string]any)["tools"].([]any)
	if len(tools) != 1 || tools[0].(map[string]any)["name"] != "tagescockpit" {
		t.Fatal("unexpected tools")
	}
	call := func(name string) object {
		body := `{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"` + name + `","arguments":{}}}`
		return parse(send("POST", "/mcp", jsonType, body, access, 200))
	}
	if call("konten")["error"] == nil {
		t.Fatal("unexpected access to bank accounts")
	}
	summary := call("tagescockpit")["result"].(map[string]any)["structuredContent"].(map[string]any)
	if len(summary) != 4 || summary["veraenderung_cent"] != float64(300) || summary["ausgaenge"] != float64(1) {
		t.Fatalf("bad aggregate %v", summary)
	}
	refresh.Set("scope", cockpitInsights)
	refresh.Set("refresh_token", rotated["refresh_token"].(string))
	send("POST", "/mcp/oauth/token", form, refresh.Encode(), "", 400)
	q.Set("scope", cockpitInsights)
	fullPath := "/mcp/oauth/authorize?" + q.Encode()
	if !strings.Contains(send("GET", fullPath, "", "", "", 200).Body.String(), "Artikelhonorare") {
		t.Fatal("missing extended consent")
	}
	fullRedirect, _ := send("POST", fullPath, form, "decision=allow", "", 303).Result().Location()
	grant.Set("code", fullRedirect.Query().Get("code"))
	more := parse(send("POST", "/mcp/oauth/token", form, grant.Encode(), "", 200))
	access = more["access_token"].(string)
	run(booking, 1, "fee", today(), 1500, 0)
	run("update bookings set category='Artikelhonorar',amount=23400 where id='fee'")
	run(booking, 1, "prior2", month.AddDate(0, -2, 0).Format(time.DateOnly), 100, 0)
	run(booking, 1, "prior3", month.AddDate(0, -3, 0).Format(time.DateOnly), 100, 0)
	run("update bookings set amount=-700 where id in ('prior2','prior3')")
	moreData := call("tagescockpit")["result"].(map[string]any)["structuredContent"].(map[string]any)
	if moreData["honorar_cent"] != float64(23400) || moreData["guenstiger_cent"] != float64(200) || len(moreData["verlauf"].([]any)) != 6 {
		t.Fatal("wrong extended report", moreData)
	}
	if call("konten")["error"] == nil {
		t.Fatal("expanded beyond briefing")
	}
	run("delete from bookings where day=?", today())
	if call("tagescockpit")["result"].(map[string]any)["structuredContent"].(map[string]any)["veraenderung_cent"] != nil {
		t.Fatal("stale comparison")
	}
	send("POST", "/api/cockpit/revoke", jsonType, "{}", "", 200)
	send("POST", "/mcp", jsonType, list, access, 401)
}
