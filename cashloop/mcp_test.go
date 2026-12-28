package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	"golang.org/x/oauth2"
)

func TestMCPChatGPTFlow(t *testing.T) {
	s := httptest.NewUnstartedServer(nil)
	base := "http://" + s.Listener.Addr().String()
	a, err := openApp(t.TempDir(), base)
	if err != nil {
		t.Fatal(err)
	}
	defer a.db.Close()
	s.Config.Handler = a.routes()
	s.Start()
	defer s.Close()
	client := s.Client()
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	run := func(method, path, typ, body, access, cookie, origin string) (*http.Response, []byte) {
		t.Helper()
		req, err := http.NewRequest(method, base+path, strings.NewReader(body))
		if err != nil {
			t.Fatal(err)
		}
		req.Header.Set("Content-Type", typ)
		req.Header.Set("Accept", "application/json, text/event-stream")
		if access != "" {
			req.Header.Set("Authorization", "Bearer "+access)
		}
		if cookie != "" {
			req.AddCookie(&http.Cookie{Name: "sid", Value: cookie})
		}
		if origin != "" {
			req.Header.Set("Origin", origin)
		}
		res, err := client.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		raw, err := io.ReadAll(res.Body)
		res.Body.Close()
		if err != nil {
			t.Fatal(err)
		}
		return res, raw
	}
	parse := func(status, want int, raw []byte) object {
		t.Helper()
		if status != want {
			t.Fatalf("status %d, want %d: %s", status, want, raw)
		}
		var out object
		if err := json.Unmarshal(raw, &out); err != nil {
			t.Fatal(err)
		}
		return out
	}
	postForm := func(path string, data url.Values, want int) object {
		res, raw := run("POST", path, "application/x-www-form-urlencoded", data.Encode(), "", "", "")
		return parse(res.StatusCode, want, raw)
	}
	for i, name := range []string{"alice", "bob"} {
		uid := i + 1
		prefs := fmt.Sprintf(`{"liquid":1000,"wishes":[{"name":"%s Alt","price":150,"fee":0,"due":6}],"codes":{"Klarname":"Blau"}}`, name)
		if _, err := a.db.Exec("insert into users(id,name,password,admin,prefs) values(?,?,?,?,?)", uid, name, "ignored", uid == 1, prefs); err != nil {
			t.Fatal(err)
		}
		if _, err := a.db.Exec("insert into sessions values(?,?,unixepoch()+3600)", digest(name), uid); err != nil {
			t.Fatal(err)
		}
		day := time.Now().In(berlin).AddDate(0, -2, 0).Format(time.DateOnly)
		if _, err := a.db.Exec("insert into bookings(uid,id,day,acct,account,amount,balance,party,category,transfer,original) values(?,?,?,?,?,10000,30000,?,'Gehalt',0,0)", uid, name+"-bank", day, "giro", "Sparkonto", name); err != nil {
			t.Fatal(err)
		}
		if _, err := a.db.Exec("insert into receipts(uid,id,content) values(?,?,?)", uid, name+"-bon", fmt.Sprintf(`{"party":"Shop","day":%q,"total":150,"reviewed":true,"items":[{"name":"Klarname","quantity":1,"price":150,"unit":"Stück"}]}`, day)); err != nil {
			t.Fatal(err)
		}
	}

	challenge, raw := run("POST", "/mcp", "application/json", `{"jsonrpc":"2.0","id":1,"method":"tools/list"}`, "", "alice", "")
	if challenge.StatusCode != 401 || !strings.Contains(challenge.Header.Get("WWW-Authenticate"), base+"/.well-known/oauth-protected-resource/mcp") {
		t.Fatalf("private MCP missing discovery challenge: %s", raw)
	}
	res, raw := run("GET", "/.well-known/oauth-protected-resource/mcp", "", "", "", "", "")
	if meta := parse(res.StatusCode, 200, raw); meta["resource"] != base+"/mcp" {
		t.Fatalf("wrong resource: %v", meta)
	}
	register := func(target string, want int) object {
		body, _ := json.Marshal(object{"redirect_uris": []string{target}, "token_endpoint_auth_method": "none"})
		res, raw := run("POST", "/mcp/oauth/register", "application/json", string(body), "", "", "")
		return parse(res.StatusCode, want, raw)
	}
	register("https://chatgpt.com.evil.invalid/connector_platform_oauth_redirect", 400)
	id := register(mcpCallback, 201)["client_id"].(string)
	authorize := func(name, scope, decision string) (url.Values, string) {
		verifier := oauth2.GenerateVerifier()
		q := url.Values{"client_id": {id}, "redirect_uri": {mcpCallback}, "response_type": {"code"},
			"scope": {scope}, "resource": {base + "/mcp"}, "state": {"client-state"}, "code_challenge": {oauth2.S256ChallengeFromVerifier(verifier)}, "code_challenge_method": {"S256"}}
		path := "/mcp/oauth/authorize?" + q.Encode()
		consent, page := run("GET", path, "", "", "", name, "")
		if consent.StatusCode != 200 || !bytes.Contains(page, []byte("Zugriff zulassen")) || !bytes.Contains(page, []byte(name)) {
			t.Fatalf("missing consent page: %d %s", consent.StatusCode, page)
		}
		if name == "alice" {
			cross, _ := run("POST", path, "application/x-www-form-urlencoded", "decision=allow", "", name, "https://evil.invalid")
			if cross.StatusCode != 403 {
				t.Fatalf("cross-origin consent accepted: %d", cross.StatusCode)
			}
		}
		redirect, _ := run("POST", path, "application/x-www-form-urlencoded", "decision="+decision, "", name, base)
		target, err := redirect.Location()
		if err != nil || redirect.StatusCode != 303 || target.Hostname() != "chatgpt.com" {
			t.Fatal("missing callback", err)
		}
		out := target.Query()
		if out.Get("iss") != base || out.Get("state") != "client-state" {
			t.Fatalf("wrong callback: %s", target)
		}
		return out, verifier
	}
	denied, _ := authorize("alice", mcpRead, "deny")
	if denied.Get("error") != "access_denied" || denied.Get("code") != "" {
		t.Fatal(denied)
	}
	grant := func(name, scope string) object {
		q, verifier := authorize(name, scope, "allow")
		values := url.Values{"client_id": {id}, "redirect_uri": {mcpCallback}, "grant_type": {"authorization_code"}, "code": {q.Get("code")}, "code_verifier": {verifier}}
		values.Set("resource", "https://wrong.invalid/mcp")
		postForm("/mcp/oauth/token", values, 400)
		values.Set("resource", base+"/mcp")
		values.Set("code_verifier", oauth2.GenerateVerifier())
		postForm("/mcp/oauth/token", values, 400)
		values.Set("code_verifier", verifier)
		grant := postForm("/mcp/oauth/token", values, 200)
		postForm("/mcp/oauth/token", values, 400)
		return grant
	}
	alice := grant("alice", mcpRead+" "+mcpWrite)
	bob := grant("bob", mcpRead)
	rpc := func(token, method string, params object) object {
		data, _ := json.Marshal(object{"jsonrpc": "2.0", "id": 1, "method": method, "params": params})
		res, raw := run("POST", "/mcp", "application/json", string(data), token, "", "")
		out := parse(res.StatusCode, 200, raw)
		result, ok := out["result"].(map[string]any)
		if !ok {
			t.Fatalf("missing JSON-RPC result: %s", raw)
		}
		return result
	}
	call := func(token, name string, input object, wantErr bool) object {
		t.Helper()
		result := rpc(token, "tools/call", object{"name": name, "arguments": input})
		failed, _ := result["isError"].(bool)
		if failed != wantErr {
			t.Fatalf("%s: %v", name, result)
		}
		if failed {
			return result
		}
		return result["structuredContent"].(map[string]any)
	}
	at, bt := alice["access_token"].(string), bob["access_token"].(string)
	rpc(at, "initialize", object{"protocolVersion": "2025-11-25", "capabilities": object{}, "clientInfo": object{"name": "test", "version": "1"}})
	list := rpc(at, "tools/list", object{})
	call(bt, "vermoegensverlauf", object{"monate": 3}, false)
	if len(list["tools"].([]any)) != 40 {
		t.Fatalf("incomplete tool catalogue: %v", list)
	}
	const snippet = "BU-Rente 1.500,00 EUR monatlich"
	pol, err := a.storePolicy(1, policy{Name: "Test", Kind: "bu", Docs: []policyDocument{{Name: "Police", Pages: []string{snippet}}}}, "")
	if err != nil {
		t.Fatal(err)
	}
	code := token()
	if _, err = a.db.Exec("update policies set grant_hash=?,expires=unixepoch()+60 where id=?", digest(code), pol.ID); err != nil {
		t.Fatal(err)
	}
	call(bt, "vorsorge_lesen", object{"code": code}, true)
	part := call(at, "vorsorge_lesen", object{"code": code}, false)
	if !strings.Contains(fmt.Sprint(part["text"]), snippet) {
		t.Fatal(part)
	}
	report := object{"review": "Test", "findings": []object{{"field": "bu", "value": "1.500,00", "doc": 1, "page": 1, "quote": snippet, "note": "Test"}}}
	call(at, "vorsorge_vorschlagen", object{"code": code, "analysis": report}, false)
	call(at, "vorsorge_lesen", object{"code": code}, true)
	initial := call(at, "wunschliste", object{}, false)
	if strings.Contains(fmt.Sprint(initial), "bob") {
		t.Fatal(initial)
	}
	add := call(at, "wunsch_hinzufuegen", object{"name": "Laptop", "preis_cent": 75000, "produktlink": "https://shop.example/Laptop"}, false)
	if add["preis_cent"].(float64) != 75000 || add["produktlink"] == "" {
		t.Fatal(add)
	}
	call(bt, "wunsch_bearbeiten", object{"id": add["id"], "name": "Fremd"}, true)
	bobWriter := grant("bob", mcpRead+" "+mcpWrite)
	call(bobWriter["access_token"].(string), "wunsch_bearbeiten", object{"id": add["id"], "name": "Fremd"}, true)
	call(at, "wunsch_bearbeiten", object{"id": add["id"], "notiz": "Für die Arbeit"}, false)
	if bought := call(at, "wunsch_kaufstatus", object{"id": add["id"], "gekauft": true}, false); bought["gekauft_am"] != today() {
		t.Fatal(bought)
	}
	if snap := call(bt, "wunschliste", object{}, false); strings.Contains(fmt.Sprint(snap), "Laptop") {
		t.Fatal(snap)
	}
	if ledger := call(at, "finanzuebersicht", object{}, false); ledger["einnahmen_cent"].(float64) != 10000 {
		t.Fatal(ledger)
	}
	pendingDay := time.Now().In(berlin).AddDate(0, 0, 1).Format(time.DateOnly)
	if _, err := a.db.Exec("insert into bookings(uid,id,day,acct,account,amount,party,category,transfer,original) values(1,'pending',?,'giro','Sparkonto',-22000,'Versicherung','Sonstiges',0,0)", pendingDay); err != nil {
		t.Fatal(err)
	}
	appointments := call(at, "zahlungskalender", object{"zeitraum": pendingDay, "konto_id": "giro"}, false)["eintraege"].([]any)
	if len(appointments) != 1 || appointments[0].(map[string]any)["status"] != "Vorgemerkt" {
		t.Fatal(appointments)
	}
	if theirs := call(bt, "zahlungskalender", object{"zeitraum": pendingDay}, false); len(theirs["eintraege"].([]any)) != 0 {
		t.Fatal(theirs)
	}
	if account := call(at, "konten", object{}, false); !strings.Contains(fmt.Sprint(account), "Sparkonto") {
		t.Fatal(account)
	}
	if receipt := call(at, "kassenzettel", object{"id": "alice-bon"}, false); strings.Contains(fmt.Sprint(receipt), "Klarname") || !strings.Contains(fmt.Sprint(receipt), "Blau") {
		t.Fatal(receipt)
	}
	call(bt, "kassenzettel", object{"id": "alice-bon"}, true)
	call(at, "kaufkraft_prognose", object{}, false)
	if items := call(at, "einkaufsartikel", object{}, false); strings.Contains(fmt.Sprint(items), "Klarname") || !strings.Contains(fmt.Sprint(items), "Blau") {
		t.Fatal(items)
	}
	call(at, "datei_importieren", object{"datei": object{"download_url": "https://127.0.0.1/", "file_id": "test"}}, true)

	refresh := url.Values{"grant_type": {"refresh_token"}, "client_id": {id}, "refresh_token": {alice["refresh_token"].(string)}}
	renewed := postForm("/mcp/oauth/token", refresh, 200)
	postForm("/mcp/oauth/token", refresh, 400)
	res, _ = run("POST", "/mcp", "application/json", `{"jsonrpc":"2.0","id":1,"method":"tools/list"}`, at, "", "")
	if res.StatusCode != 401 {
		t.Fatal("rotated token still accepted")
	}
	newAccess := renewed["access_token"].(string)
	call(newAccess, "wunschliste", object{}, false)
	req := httptest.NewRequest("POST", base+"/api/mcp/revoke", strings.NewReader("{}"))
	req.AddCookie(&http.Cookie{Name: "sid", Value: "alice"})
	req.Header.Set("Origin", base)
	req.Header.Set("X-Cashloop", "1")
	w := httptest.NewRecorder()
	s.Config.Handler.ServeHTTP(w, req)
	if w.Code != 200 {
		t.Fatal(w.Code, w.Body.String())
	}
	res, _ = run("POST", "/mcp", "application/json", `{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/list\"}`, newAccess, "", "")
	if res.StatusCode != 401 {
		t.Fatal("revoked token still accepted")
	}
	call(bt, "wunschliste", object{}, false)
}
