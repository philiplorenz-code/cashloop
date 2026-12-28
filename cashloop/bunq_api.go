package main

import (
	"bytes"
	"context"
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
)

var bunqHTTP = &http.Client{Timeout: 20 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
var errBunq = errors.New("bunq request failed")

func bunqRead(req *http.Request, dest any) error {
	res, e := bunqHTTP.Do(req)
	if e != nil {
		return errBunq
	}
	defer res.Body.Close()
	if res.StatusCode < 200 || res.StatusCode >= 300 {
		return errBunq
	}
	data, e := io.ReadAll(io.LimitReader(res.Body, 16<<20))
	if e != nil || json.Unmarshal(data, dest) != nil {
		return errBunq
	}
	return nil
}

func (s *bunqState) exchange(ctx context.Context, code string) error {
	form := url.Values{"client_id": {s.Client}, "client_secret": {s.Secret}, "redirect_uri": {s.Site + "/auth/bunq"}, "grant_type": {"authorization_code"}, "code": {code}}
	req, e := http.NewRequestWithContext(ctx, "POST", "https://api.oauth.bunq.com/v1/token", strings.NewReader(form.Encode()))
	if e != nil {
		return errBunq
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	var result struct {
		Access string `json:"access_token"`
	}
	if bunqRead(req, &result) != nil || result.Access == "" {
		return errBunq
	}
	s.Access = result.Access
	return nil
}

type bunqResponse struct {
	Response   []map[string]json.RawMessage
	Pagination struct {
		Older string `json:"older_url"`
	}
}

func (b bunqResponse) field(name string, out any) bool {
	for _, r := range b.Response {
		if data, ok := r[name]; ok {
			return json.Unmarshal(data, out) == nil
		}
	}
	return false
}

// Only the three fixed authentication endpoints can send a POST.
func bunqCall(ctx context.Context, path, auth string, key *rsa.PrivateKey, payload object) (bunqResponse, error) {
	var result bunqResponse
	var body []byte
	method := "GET"
	if payload != nil {
		switch path {
		case "/installation", "/device-server", "/session-server":
		default:
			return result, errBunq
		}
		method = "POST"
		body, _ = json.Marshal(payload)
	}
	req, e := http.NewRequestWithContext(ctx, method, "https://api.bunq.com/v1"+path, bytes.NewReader(body))
	if e != nil {
		return result, errBunq
	}
	for k, v := range map[string]string{"User-Agent": "Cashloop/1", "Cache-Control": "no-cache", "Content-Type": "application/json", "X-Bunq-Client-Request-Id": uuid.NewString(), "X-Bunq-Language": "en_US", "X-Bunq-Region": "de_DE", "X-Bunq-Geolocation": "0 0 0 0 000"} {
		req.Header.Set(k, v)
	}
	if auth != "" {
		req.Header.Set("X-Bunq-Client-Authentication", auth)
	}
	if key != nil {
		hash := sha256.Sum256(body)
		signature, e := rsa.SignPKCS1v15(rand.Reader, key, crypto.SHA256, hash[:])
		if e != nil {
			return result, errBunq
		}
		req.Header.Set("X-Bunq-Client-Signature", base64.StdEncoding.EncodeToString(signature))
	}
	if bunqRead(req, &result) != nil || result.Response == nil {
		return result, errBunq
	}
	return result, nil
}

type bunqSession struct{ auth, base string }

func (s *bunqState) session(ctx context.Context) (bunqSession, error) {
	var session bunqSession
	var key *rsa.PrivateKey
	var e error
	var t struct{ Token string }
	if s.Installation == "" {
		key, e = rsa.GenerateKey(rand.Reader, 2048)
		if e != nil {
			return session, e
		}
		der, e := x509.MarshalPKIXPublicKey(&key.PublicKey)
		if e != nil {
			return session, e
		}
		pub := pem.EncodeToMemory(&pem.Block{Type: "PUBLIC KEY", Bytes: der})
		res, e := bunqCall(ctx, "/installation", "", nil, object{"client_public_key": string(pub)})
		if e != nil || !res.field("Token", &t) || t.Token == "" {
			return session, errBunq
		}
		if _, e = bunqCall(ctx, "/device-server", t.Token, key, object{"description": "Cashloop", "secret": s.Access}); e != nil {
			return session, e
		}
		s.Private = x509.MarshalPKCS1PrivateKey(key)
		s.Installation = t.Token
	} else {
		key, e = x509.ParsePKCS1PrivateKey(s.Private)
		if e != nil {
			return session, e
		}
	}
	res, e := bunqCall(ctx, "/session-server", s.Installation, key, object{"secret": s.Access})
	t.Token = ""
	if e != nil || !res.field("Token", &t) || t.Token == "" {
		return session, errBunq
	}
	var u struct{ ID int64 }
	for _, name := range []string{"UserPerson", "UserCompany", "UserApiKey", "UserLight"} {
		if res.field(name, &u) && u.ID > 0 {
			return bunqSession{t.Token, fmt.Sprintf("/user/%d/monetary-account", u.ID)}, nil
		}
	}
	return session, errBunq
}

type bunqAmount struct{ Value, Currency string }
type bunqAlias struct {
	IBAN, Type, Value string
	Name              string `json:"display_name"`
}
type bunqEntry struct {
	ID                           int64
	Description, Status, Created string
	Alias                        []bunqAlias
	Balance, Amount              bunqAmount
	Party                        bunqAlias `json:"counterparty_alias"`
}

// Only consume numeric pagination cursors, never follow a URL with bank credentials.
func (s bunqSession) list(ctx context.Context, id string, cutoff time.Time) ([]bunqEntry, error) {
	path := s.base
	if id != "" {
		if num, e := strconv.ParseInt(id, 10, 64); e != nil || num <= 0 {
			return nil, errBunq
		}
		path += "/" + id + "/payment"
	}
	var result []bunqEntry
	cursor := ""
	for page := 0; page < 50; page++ {
		query := "?count=200"
		if cursor != "" {
			query += "&older_id=" + cursor
		}
		res, e := bunqCall(ctx, path+query, s.auth, nil, nil)
		if e != nil {
			return nil, e
		}
		done := false
		for _, row := range res.Response {
			for name, raw := range row {
				if id == "" && !strings.HasPrefix(name, "MonetaryAccount") || id != "" && name != "Payment" {
					continue
				}
				var v bunqEntry
				if id != "" {
					// Payment.alias is an object, account.alias an array.
					var p struct {
						ID                           int64
						Description, Status, Created string
						Amount                       bunqAmount
						Party                        bunqAlias `json:"counterparty_alias"`
					}
					if json.Unmarshal(raw, &p) != nil {
						return nil, errBunq
					}
					v.ID, v.Description, v.Status, v.Created, v.Amount, v.Party = p.ID, p.Description, p.Status, p.Created, p.Amount, p.Party
					at, e := bunqDate(v.Created)
					if e != nil {
						return nil, e
					}
					if at.Before(cutoff) {
						done = true
						continue
					}
				} else if json.Unmarshal(raw, &v) != nil {
					return nil, errBunq
				}
				if v.ID <= 0 {
					return nil, errBunq
				}
				result = append(result, v)
			}
		}
		if done || res.Pagination.Older == "" || len(res.Response) == 0 {
			return result, nil
		}
		u, e := url.Parse(res.Pagination.Older)
		if e != nil {
			return nil, errBunq
		}
		next := u.Query().Get("older_id")
		if n, e := strconv.ParseInt(next, 10, 64); e != nil || n <= 0 || next == cursor {
			return nil, errBunq
		}
		cursor = next
	}
	return nil, errBunq
}

func bunqDate(raw string) (time.Time, error) {
	if t, e := time.Parse(time.RFC3339Nano, raw); e == nil {
		return t.In(berlin), nil
	}
	t, e := time.Parse("2006-01-02 15:04:05", raw)
	return t.In(berlin), e
}
