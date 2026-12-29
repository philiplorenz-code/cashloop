package main

import (
	"bufio"
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"time"

	"github.com/coreos/go-oidc/v3/oidc"
	"github.com/google/uuid"
	"golang.org/x/oauth2"
)

const issuer = "https://auth.openai.com"
const api = "https://api.openai.com/v1"
const scope = "chatgpt.tokens.use.direct"

var remote = &http.Client{Timeout: 75 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}

func fetch(req *http.Request, target any) error {
	resp, err := remote.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode/100 != 2 {
		return errors.New("Dienst nicht erreichbar")
	}
	return json.NewDecoder(io.LimitReader(resp.Body, 8<<20)).Decode(target)
}

func (r *request) authorize(tx *sql.Tx, b config) (string, error) {
	if !r.local() || !b.Eligible {
		return "", bad("Nur für zugelassene lokale Installationen.")
	}
	if !valid(b.Model, 180) {
		return "", invalid
	}
	host, e := r.secret(tx, 0, "hostid")
	if e != nil {
		return "", e
	}
	if host.ID == "" {
		host.ID = uuid.NewString()
		if e = r.save(tx, 0, "hostid", host); e != nil {
			return "", e
		}
	}
	old, e := r.secret(tx, r.uid, "ai")
	if e != nil {
		return "", e
	}
	p := config{State: token(), Nonce: token(), Verifier: oauth2.GenerateVerifier(), Expires: float64(time.Now().Unix() + 600), SID: r.sid, Model: b.Model}
	args := url.Values{"response_type": {"code"}, "client_id": {fallback(old.Client, "dynamic_agent_client")}, "redirect_uri": {r.origin + "/auth/callback"}, "scope": {"openid profile email offline_access resource.invoke " + scope}, "state": {p.State}, "nonce": {p.Nonce}, "resource": {api}, "ext_agent_host_id": {host.ID}, "code_challenge_method": {"S256"}, "code_challenge": {oauth2.S256ChallengeFromVerifier(p.Verifier)}}
	if old.Client == "" {
		args.Set("agent_name_hint", "Cashloop")
	}
	return issuer + "/api/accounts/authorize?" + args.Encode(), r.save(tx, r.uid, "pending", p)
}

func callback(r *request) (any, error) {
	if !r.local() {
		return nil, problem{403, "Anmeldung nur am Server möglich."}
	}
	args := r.URL.Query()
	var p, old config
	err := r.write(func(tx *sql.Tx) error {
		var e error
		p, e = r.secret(tx, r.uid, "pending")
		if e != nil {
			return e
		}
		if p.State == "" || p.State != args.Get("state") || p.SID != r.sid || p.Expires < float64(time.Now().Unix()) {
			return bad("Anmeldung abgelaufen.")
		}
		old, e = r.secret(tx, r.uid, "ai")
		if e != nil {
			return e
		}
		_, e = tx.Exec("delete from integrations where key='pending' and uid=?", r.uid)
		return e
	})
	if err != nil {
		return nil, err
	}
	client := fallback(args.Get("client_id"), old.Client)
	result := "denied"
	if args.Get("error") == "" && client != "" && args.Get("code") != "" && (old.Client == "" || client == old.Client) {
		if r.exchange(p, old, client, args.Get("code")) == nil {
			result = "ok"
		}
	}
	http.Redirect(r.w, r.Request, "/?oauth="+result, http.StatusSeeOther)
	return nil, nil
}

func (r *request) exchange(p, old config, client, code string) error {
	ctx, cancel := context.WithTimeout(oidc.ClientContext(r.Context(), remote), 20*time.Second)
	defer cancel()
	form := url.Values{"client_id": {client}, "code": {code}, "code_verifier": {p.Verifier}, "redirect_uri": {r.origin + "/auth/callback"}, "grant_type": {"authorization_code"}, "resource": {api}}
	req, err := http.NewRequestWithContext(ctx, "POST", issuer+"/api/accounts/oauth/token", strings.NewReader(form.Encode()))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	var t struct {
		Scope  string
		ID     string `json:"id_token"`
		Access string `json:"access_token"`
	}
	if err = fetch(req, &t); err != nil {
		return err
	}
	if t.Access == "" || !slices.Contains(strings.Fields(t.Scope), scope) {
		return errors.New("Freigabe fehlt")
	}
	provider, err := oidc.NewProvider(ctx, issuer)
	if err != nil {
		return err
	}
	verifier := provider.Verifier(&oidc.Config{ClientID: client, SupportedSigningAlgs: []string{oidc.RS256}})
	id, err := verifier.Verify(ctx, t.ID)
	if err != nil {
		return err
	}
	if id.Subject == "" || id.Nonce != p.Nonce || (old.Sub != "" && old.Sub != id.Subject) {
		return errors.New("Konto ungültig")
	}
	return r.save(r.db, r.uid, "ai", config{Client: client, Sub: id.Subject, Access: t.Access, Model: p.Model})
}

func ask(r *request) (any, error) {
	var b struct{ Question, Context string }
	if r.decode(&b) != nil {
		return nil, invalid
	}
	return r.respond("Antworte auf Deutsch anhand der mitgegebenen Auswertung. Nenne fehlende Daten. Keine Vermutungen über einzelne Buchungen.", shorten(b.Question, 3000)+"\n"+shorten(b.Context, 4000))
}
func (r *request) respond(instructions, input string) (object, error) {
	ai, err := r.secret(r.db, r.uid, "ai")
	if err != nil {
		return nil, err
	}
	if ai.Access == "" {
		return nil, bad("ChatGPT zuerst verbinden.")
	}
	payload, err := json.Marshal(object{"model": ai.Model, "store": false, "stream": true, "max_output_tokens": 4096, "instructions": instructions, "input": input})
	if err != nil {
		return nil, err
	}
	req, err := http.NewRequestWithContext(r.Context(), "POST", api+"/responses", bytes.NewReader(payload))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+ai.Access)
	req.Header.Set("Content-Type", "application/json")
	failure := bad("Keine Antwort. Freigabe, Modell oder Abo-Limit prüfen und ggf. erneut verbinden.")
	// Reserve before dispatch so concurrent requests and interrupted streams count.
	outcome := "failed"
	defer func() { r.metrics.ai.WithLabelValues(outcome).Inc() }()
	result, err := r.db.ExecContext(r.Context(), `insert into ai_budget values(?,unixepoch()/60,1,1)
        on conflict(uid) do update set minute=excluded.minute,
        calls=case when minute=excluded.minute then calls+1 else 1 end,
        daily=case when minute/1440=excluded.minute/1440 then daily+1 else 1 end
        where (minute<>excluded.minute or calls<5) and (minute/1440<>excluded.minute/1440 or daily<50)`, r.uid)
	if err != nil {
		return nil, err
	}
	n, err := result.RowsAffected()
	if err != nil {
		return nil, err
	}
	if n == 0 {
		outcome = "limited"
		return nil, problem{429, "KI-Limit erreicht (5 pro Minute, 50 pro UTC-Tag). Bitte später erneut versuchen."}
	}
	resp, err := remote.Do(req)
	if err != nil {
		return nil, failure
	}
	defer resp.Body.Close()
	if resp.StatusCode/100 != 2 {
		return nil, failure
	}
	var text strings.Builder
	scanner := bufio.NewScanner(io.LimitReader(resp.Body, 8<<20))
	scanner.Buffer(nil, 2<<20)
	for scanner.Scan() {
		line, ok := strings.CutPrefix(scanner.Text(), "data: ")
		if !ok {
			continue
		}
		var event struct {
			Type, Delta string
			Response    struct {
				Usage *struct {
					Input  int64 `json:"input_tokens"`
					Output int64 `json:"output_tokens"`
				}
			}
		}
		if json.Unmarshal([]byte(line), &event) != nil {
			continue
		}
		if event.Type == "response.output_text.delta" {
			text.WriteString(event.Delta)
		}
		if event.Type == "response.completed" || event.Type == "response.incomplete" || event.Type == "response.failed" {
			if u := event.Response.Usage; u != nil && u.Input >= 0 && u.Output >= 0 {
				r.metrics.tokens.WithLabelValues("input").Add(float64(u.Input))
				r.metrics.tokens.WithLabelValues("output").Add(float64(u.Output))
			}
			if event.Type != "response.completed" || text.Len() == 0 {
				return nil, failure
			}
			outcome = "success"
			return object{"text": text.String()}, nil
		}
	}
	return nil, failure
}
