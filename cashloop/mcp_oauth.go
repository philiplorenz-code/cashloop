package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"html/template"
	"net/http"
	"net/url"
	"strings"

	"golang.org/x/oauth2"
)

const (
	cockpitInsights = "cashloop.insights.read"
	cockpitRead     = "cashloop.briefing.read"
	mcpRead         = "cashloop.read"
	mcpWrite        = "cashloop.write"
	mcpCallback     = "https://chatgpt.com/connector_platform_oauth_redirect"
)

var mcpScopes = []string{mcpRead, mcpWrite}

func (a *app) advertisedScopes() []string {
	if a.cockpitCallback != "" {
		return []string{mcpRead, mcpWrite, cockpitRead, cockpitInsights}
	}
	return mcpScopes
}
func (a *app) mcpURL() string { return a.origin + "/mcp" }

// Opaque credentials are bound to this resource, even if an instance changes origin.
func (a *app) mcpCredentialHash(value string) string {
	return digest(a.mcpURL() + " " + value)
}

func oauthJSON(w http.ResponseWriter, status int, out any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(out)
}

func oauthError(w http.ResponseWriter, status int, reason string) {
	oauthJSON(w, status, object{"error": reason})
}

func (a *app) mcpMetadata(w http.ResponseWriter, r *http.Request) {
	oauthJSON(w, 200, object{
		"resource": a.mcpURL(), "resource_name": "Cashloop",
		"authorization_servers": []string{a.origin}, "scopes_supported": a.advertisedScopes(),
		"bearer_methods_supported": []string{"header"},
	})
}

func (a *app) mcpIssuer(w http.ResponseWriter, r *http.Request) {
	oauthJSON(w, 200, object{
		"issuer": a.origin, "authorization_response_iss_parameter_supported": true,
		"authorization_endpoint":                a.origin + "/mcp/oauth/authorize",
		"token_endpoint":                        a.origin + "/mcp/oauth/token",
		"registration_endpoint":                 a.origin + "/mcp/oauth/register",
		"revocation_endpoint":                   a.origin + "/mcp/oauth/revoke",
		"token_endpoint_auth_methods_supported": []string{"none"},
		"response_types_supported":              []string{"code"},
		"grant_types_supported":                 []string{"authorization_code", "refresh_token"},
		"code_challenge_methods_supported":      []string{"S256"},
		"scopes_supported":                      a.advertisedScopes(),
	})
}

func (a *app) mcpRedirectAllowed(raw string) bool {
	if raw == mcpCallback || (a.cockpitCallback != "" && raw == a.cockpitCallback) {
		return true
	}
	// Local MCP Inspector may use a loopback callback on local instances.
	origin, _ := url.Parse(a.origin)
	u, err := url.Parse(raw)
	return err == nil && (origin.Hostname() == "localhost" || origin.Hostname() == "127.0.0.1") &&
		u.Scheme == "http" && (u.Hostname() == "127.0.0.1" || u.Hostname() == "localhost") &&
		u.Port() != "" && u.User == nil && u.Fragment == "" && u.RawQuery == "" && u.Path != ""
}

func (a *app) mcpRegister(w http.ResponseWriter, r *http.Request) {
	var client struct {
		Redirects []string `json:"redirect_uris"`
		Method    string   `json:"token_endpoint_auth_method"`
	}
	if err := json.NewDecoder(r.Body).Decode(&client); err != nil || len(client.Redirects) != 1 || !a.mcpRedirectAllowed(client.Redirects[0]) {
		oauthError(w, 400, "invalid_redirect_uri")
		return
	}
	if client.Method != "" && client.Method != "none" {
		oauthError(w, 400, "invalid_client_metadata")
		return
	}
	id := token()
	err := a.write(func(tx *sql.Tx) error {
		var n int
		if err := tx.QueryRow("select count(*) from mcp_clients where created>unixepoch()-60").Scan(&n); err != nil {
			return err
		}
		if n >= 12 {
			return problem{429, "temporarily_unavailable"}
		}
		if _, err := tx.Exec(`delete from mcp_clients where created<unixepoch()-7776000
		 and not exists(select 1 from mcp_tokens where client_id=mcp_clients.id and refresh_expires>unixepoch())`); err != nil {
			return err
		}
		_, err := tx.Exec("insert into mcp_clients(id,redirect) values(?,?)", id, client.Redirects[0])
		return err
	})
	if err != nil {
		var p problem
		if errors.As(err, &p) {
			oauthError(w, p.status, p.message)
		} else {
			oauthError(w, 500, "server_error")
		}
		return
	}
	scope := strings.Join(mcpScopes, " ")
	if client.Redirects[0] == a.cockpitCallback {
		scope = cockpitRead
	}
	oauthJSON(w, 201, object{
		"client_id": id, "redirect_uris": client.Redirects,
		"token_endpoint_auth_method": "none", "response_types": []string{"code"},
		"grant_types": []string{"authorization_code", "refresh_token"},
		"scope":       scope,
	})
}

func pkceText(s string, min, max int) bool {
	if len(s) < min || len(s) > max {
		return false
	}
	for _, c := range s {
		if !strings.ContainsRune("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-._~", c) {
			return false
		}
	}
	return true
}

var mcpConsent = template.Must(template.New("mcp-consent").Parse(`<!doctype html>
<html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>{{.Client}} mit Cashloop verbinden</title><link rel="stylesheet" href="/static/tokens.css"><link rel="stylesheet" href="/static/style.css">
<style>body{background:var(--canvas);padding:24px}main{max-width:480px;margin:6vh auto}section{padding:24px}li{margin-block:8px}form{display:flex;flex-wrap:wrap;gap:8px}</style>
</head><body><main><section><h1>{{.Client}} mit Cashloop verbinden</h1>
<p class="hint">Du bist in Cashloop als <strong>{{.Name}}</strong> angemeldet.</p>
<ul>{{if .Cockpit}}<li>Dein Tagescockpit unter <strong>{{.Host}}</strong> darf die Veränderung deines erfassten Vermögens zum Vormonat und die Anzahl heutiger Ausgänge abrufen.</li>
{{if .Insights}}<li>Zusätzlich erhält dein Cockpit die monatlichen Vermögenssummen der letzten sechs Monate, Hinweise auf Artikelhonorare und Veränderungen wiederkehrender Ausgaben. Tageswerte und Meilensteine können dort gespeichert werden und in ChatGPT erscheinen.</li>{{end}}<li>Diese Angaben können im Morgenbriefing und in deiner E-Mail erscheinen. Die Verbindung hat keinen Schreibzugriff und erhält keine Kontonamen oder einzelnen Buchungen.</li>
{{else}}<li>ChatGPT darf Daten aus deinem Cashloop-Konto lesen. Aufgerufene Inhalte können in deiner Unterhaltung erscheinen.</li>
{{if .Write}}<li>ChatGPT darf außerdem Änderungen vornehmen und eingerichtete Synchronisierungen starten.</li>{{end}}{{end}}</ul>
<p class="hint">Du kannst die Freigabe in den Cashloop-Einstellungen widerrufen.</p>
<form class="gap" action="{{.Action}}" method="post"><button class="primary" name="decision" value="allow">Zugriff zulassen</button><button name="decision" value="deny">Ablehnen</button></form>
</section></main></body></html>`))

func (a *app) mcpAuthorize(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	if len(r.URL.RawQuery) > 4096 {
		oauthError(w, 400, "invalid_request")
		return
	}
	client, target := q.Get("client_id"), q.Get("redirect_uri")
	var registered string
	if !pkceText(client, 43, 43) || !a.mcpRedirectAllowed(target) ||
		a.db.QueryRowContext(r.Context(), "select redirect from mcp_clients where id=?", client).Scan(&registered) != nil || registered != target {
		oauthError(w, 400, "invalid_client")
		return
	}
	callback, _ := url.Parse(target)
	toClient := func(key, value string) {
		v := callback.Query()
		v.Set("iss", a.origin)
		v.Set(key, value)
		if q.Has("state") {
			v.Set("state", q.Get("state"))
		}
		callback.RawQuery = v.Encode()
		http.Redirect(w, r, callback.String(), http.StatusSeeOther)
	}
	scope := q.Get("scope")
	cockpit := target == a.cockpitCallback
	write := false
	if cockpit {
		if (scope != cockpitRead && scope != cockpitInsights) || len(q.Get("state")) < 32 {
			toClient("error", "invalid_scope")
			return
		}
	} else {
		if scope == "" {
			scope = mcpRead
		}
		for _, permission := range strings.Fields(scope) {
			switch permission {
			case mcpRead:
			case mcpWrite:
				write = true
			default:
				toClient("error", "invalid_scope")
				return
			}
		}
		scope = mcpRead
		if write {
			scope += " " + mcpWrite
		}
	}
	resource := q.Get("resource")
	challenge := q.Get("code_challenge")
	if q.Get("response_type") != "code" || q.Get("code_challenge_method") != "S256" ||
		!pkceText(challenge, 43, 43) || (resource != "" && resource != a.mcpURL()) {
		toClient("error", "invalid_request")
		return
	}
	cookie, _ := r.Cookie("sid")
	var uid int
	var name string
	if cookie != nil {
		err := a.db.QueryRowContext(r.Context(),
			"select users.id,name from users join sessions on uid=users.id where hash=? and expires>unixepoch()",
			digest(cookie.Value)).Scan(&uid, &name)
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			toClient("error", "server_error")
			return
		}
	}
	if uid == 0 {
		http.Redirect(w, r, "/?"+url.Values{"mcp_return": {r.URL.RequestURI()}}.Encode(), http.StatusSeeOther)
		return
	}
	if r.Method == http.MethodGet {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		// Chromium omits the same-origin form Origin under no-referrer. Keep
		// the consent CSRF check while still suppressing cross-origin referrers.
		w.Header().Set("Referrer-Policy", "same-origin")
		w.Header().Set("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self' "+callback.Scheme+"://"+callback.Host)
		label := "ChatGPT"
		if cockpit {
			label = "Tagescockpit"
		}
		mcpConsent.Execute(w, object{"Client": label, "Cockpit": cockpit, "Insights": scope == cockpitInsights, "Host": callback.Host, "Name": name, "Write": write, "Action": r.URL.RequestURI()})
		return
	}
	if r.ParseForm() != nil || r.PostForm.Get("decision") != "allow" {
		toClient("error", "access_denied")
		return
	}
	code := token()
	if err := a.write(func(tx *sql.Tx) error {
		if _, err := tx.Exec("delete from mcp_codes where expires<=unixepoch()"); err != nil {
			return err
		}
		_, err := tx.Exec("insert into mcp_codes values(?,?,?,?,?,?,unixepoch()+180)", a.mcpCredentialHash(code), client, uid, target, challenge, scope)
		return err
	}); err != nil {
		toClient("error", "server_error")
		return
	}
	toClient("code", code)
}

func (a *app) mcpToken(w http.ResponseWriter, r *http.Request) {
	if r.ParseForm() != nil || (r.PostForm.Get("resource") != "" && r.PostForm.Get("resource") != a.mcpURL()) {
		oauthError(w, 400, "invalid_request")
		return
	}
	client := r.PostForm.Get("client_id")
	grant := r.PostForm.Get("grant_type")
	if grant != "authorization_code" && grant != "refresh_token" {
		oauthError(w, 400, "unsupported_grant_type")
		return
	}
	access, refresh := token(), token()
	var uid int
	var scope string
	err := a.write(func(tx *sql.Tx) error {
		switch grant {
		case "authorization_code":
			verifier := r.PostForm.Get("code_verifier")
			if !pkceText(verifier, 43, 128) {
				return sql.ErrNoRows
			}
			err := tx.QueryRow(`delete from mcp_codes where hash=? and client_id=? and redirect=? and challenge=?
			 and expires>unixepoch() returning uid,scope`, a.mcpCredentialHash(r.PostForm.Get("code")), client,
				r.PostForm.Get("redirect_uri"), oauth2.S256ChallengeFromVerifier(verifier)).Scan(&uid, &scope)
			if err != nil {
				return err
			}
		case "refresh_token":
			err := tx.QueryRow(`delete from mcp_tokens where refresh=? and client_id=? and refresh_expires>unixepoch()
			 returning uid,scope`, a.mcpCredentialHash(r.PostForm.Get("refresh_token")), client).Scan(&uid, &scope)
			if err != nil {
				return err
			}
		}
		if scope == cockpitRead || scope == cockpitInsights {
			var redirect string
			if a.cockpitCallback == "" || tx.QueryRow("select redirect from mcp_clients where id=?", client).Scan(&redirect) != nil || redirect != a.cockpitCallback {
				return sql.ErrNoRows
			}
		}
		if requested := r.PostForm.Get("scope"); requested != "" && requested != scope {
			return problem{400, "invalid_scope"}
		}
		if _, err := tx.Exec("delete from mcp_tokens where refresh_expires<=unixepoch()"); err != nil {
			return err
		}
		_, err := tx.Exec("insert into mcp_tokens values(?,?,?,?,?,unixepoch()+3600,unixepoch()+7776000)", a.mcpCredentialHash(access), a.mcpCredentialHash(refresh), client, uid, scope)
		return err
	})
	if err != nil {
		var p problem
		switch {
		case errors.Is(err, sql.ErrNoRows):
			oauthError(w, 400, "invalid_grant")
		case errors.As(err, &p):
			oauthError(w, p.status, p.message)
		default:
			oauthError(w, 500, "server_error")
		}
		return
	}
	oauthJSON(w, 200, object{"access_token": access, "refresh_token": refresh, "token_type": "Bearer", "expires_in": 3600, "scope": scope})
}

func (a *app) mcpRevoke(w http.ResponseWriter, r *http.Request) {
	if r.ParseForm() != nil || r.PostForm.Get("token") == "" {
		oauthError(w, 400, "invalid_request")
		return
	}
	h := a.mcpCredentialHash(r.PostForm.Get("token"))
	if _, err := a.db.ExecContext(r.Context(), "delete from mcp_tokens where client_id=? and (access=? or refresh=?)", r.PostForm.Get("client_id"), h, h); err != nil {
		oauthError(w, 500, "server_error")
		return
	}
	w.WriteHeader(200)
}

func revokeMCP(r *request) (any, error) {
	return revokeConnections(r, false)
}
func revokeCockpit(r *request) (any, error) { return revokeConnections(r, true) }
func revokeConnections(r *request, cockpit bool) (any, error) {
	err := r.write(func(tx *sql.Tx) error {
		if _, err := tx.Exec("delete from mcp_codes where uid=? and (scope in (?,?))=?", r.uid, cockpitRead, cockpitInsights, cockpit); err != nil {
			return err
		}
		_, err := tx.Exec("delete from mcp_tokens where uid=? and (scope in (?,?))=?", r.uid, cockpitRead, cockpitInsights, cockpit)
		return err
	})
	return object{"ok": err == nil}, err
}

type mcpIdentity struct {
	uid      int
	write    bool
	cockpit  bool
	insights bool
}
type mcpKey struct{}

func (a *app) mcpBearer(next http.Handler) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		header := strings.Fields(r.Header.Get("Authorization"))
		var uid int
		var scope string
		var err error = sql.ErrNoRows
		if len(header) == 2 && strings.EqualFold(header[0], "Bearer") && pkceText(header[1], 43, 43) {
			err = a.db.QueryRowContext(r.Context(), `select t.uid,t.scope from mcp_tokens t join mcp_clients c on c.id=t.client_id where t.access=? and t.expires>unixepoch()
   and (t.scope not in (?,?) or (c.redirect=? and c.redirect!=''))`,
				a.mcpCredentialHash(header[1]), cockpitRead, cockpitInsights, a.cockpitCallback).Scan(&uid, &scope)
		}
		if err != nil {
			if !errors.Is(err, sql.ErrNoRows) {
				oauthError(w, 500, "server_error")
				return
			}
			w.Header().Set("WWW-Authenticate", `Bearer resource_metadata="`+a.origin+`/.well-known/oauth-protected-resource/mcp", scope="`+mcpRead+`"`)
			oauthError(w, 401, "unauthorized")
			return
		}
		identity := mcpIdentity{uid: uid, cockpit: scope == cockpitRead || scope == cockpitInsights, insights: scope == cockpitInsights, write: scope == mcpRead+" "+mcpWrite}
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), mcpKey{}, identity)))
	}
}
