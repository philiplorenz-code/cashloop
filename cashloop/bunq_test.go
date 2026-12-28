package main

import (
	"database/sql"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"testing"
	"time"
)

type bunqFixture func(*http.Request) string

func (f bunqFixture) RoundTrip(r *http.Request) (*http.Response, error) {
	return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(f(r)))}, nil
}

func TestBunqFlow(t *testing.T) {
	c := setup(t)
	c.signup("philip", "", 200)
	old := bunqHTTP.Transport
	defer func() { bunqHTTP.Transport = old }()
	calls := 0
	now := time.Now().UTC()
	bunqHTTP.Transport = bunqFixture(func(r *http.Request) string {
		calls++
		switch r.Method + " " + r.URL.Path {
		case "POST /v1/token":
			if r.Host != "api.oauth.bunq.com" || r.PostFormValue("client_secret") != "secret" || r.PostFormValue("code") != "grant" {
				t.Fatal("invalid exchange")
			}
			return `{"access_token":"sensitive"}`
		case "POST /v1/installation":
			return `{"Response":[{"Token":{"token":"installation"}}]}`
		case "POST /v1/device-server":
			return `{"Response":[{"Id":{"id":12}}]}`
		case "POST /v1/session-server":
			if r.Header.Get("X-Bunq-Client-Authentication") != "installation" || r.Header.Get("X-Bunq-Client-Signature") == "" {
				t.Fatal("missing session signature")
			}
			return `{"Response":[{"Token":{"token":"session"}},{"UserPerson":{"id":11}}]}`
		case "GET /v1/user/11/monetary-account":
			if r.Header.Get("X-Bunq-Client-Authentication") != "session" {
				t.Fatal("no session")
			}
			return `{"Response":[{"MonetaryAccountBank":{"id":9,"status":"ACTIVE","alias":[{"type":"IBAN","value":"DE12345678901234567890"}],"balance":{"currency":"EUR","value":"12.34"}}}]}`
		case "GET /v1/user/11/monetary-account/9/payment":
			if r.URL.Query().Get("older_id") == "5" {
				return `{"Response":[]}`
			}
			return fmt.Sprintf(`{"Response":[{"Payment":{"id":5,"alias":{},"amount":{"currency":"EUR","value":"-7.40"},"created":"%s","counterparty_alias":{"display_name":"Cafe"}}}],"Pagination":{"older_url":"/v1/test?older_id=5"}}`, now.Format("2006-01-02 15:04:05"))
		default:
			t.Fatal("unexpected request", r.URL.Path)
		}
		return ""
	})
	c.call("/api/bunq/setup", object{"client": "app", "secret": "secret"}, 200)
	start := c.call("/api/bunq/authorize", object{}, 200)
	u, e := url.Parse(start["url"].(string))
	if e != nil || u.Host != "oauth.bunq.com" {
		t.Fatal("authorization")
	}
	cb := "/auth/bunq?code=grant&state=" + u.Query().Get("state")
	c.call(cb+"x", nil, 303)
	if calls != 0 {
		t.Fatal("invalid state accepted")
	}
	c.call(cb, nil, 303)
	n := calls
	c.call(cb, nil, 303)
	if calls != n || n != 5 {
		t.Fatal("replay", calls, n)
	}
	status := c.call("/api/bunq", nil, 200)
	if status["connected"] != true || strings.Contains(fmt.Sprint(status), "sensitive") || strings.Contains(fmt.Sprint(status), "DE12345") {
		t.Fatal("status")
	}
	c.call("/api/bunq/select", object{"selected": []string{"1"}}, 422)
	c.call("/api/bunq/select", object{"selected": []string{"9"}}, 200)
	for _, want := range []float64{1, 0} {
		if got := c.call("/api/bunq/sync", object{}, 200)["added"]; got != want {
			t.Fatal("added", got)
		}
	}
	e = c.write(func(tx *sql.Tx) error {
		if _, e := tx.Exec("update users set prefs=json_object('invoices',json_array(json_object('links',json_array((select id from bookings where uid=1))))) where id=1"); e != nil {
			return e
		}
		if _, e := tx.Exec(upsert, 1, "excel", now.In(berlin).Format(time.DateOnly), digest("DE12345678901234567890"), "Acc", -740, nil, "Cafe", "Essen", false, nil); e != nil {
			return e
		}
		if _, e := tx.Exec(insertDetails, 1, "excel", "bunq", "", "", "", "", ""); e != nil {
			return e
		}
		return reconcileBunq(tx, 1)
	})
	if e != nil {
		t.Fatal(e)
	}
	c.call("/api/bunq/sync", object{}, 200)
	var linked string
	if e = c.db.QueryRow("select json_extract(prefs,'$.invoices[0].links[0]') from users where id=1").Scan(&linked); e != nil || linked != "excel" {
		t.Fatal("payment link lost", e)
	}
	var count int
	if e = c.db.QueryRow("select count(*) from bookings where uid=1").Scan(&count); e != nil || count != 1 {
		t.Fatal("duplicate", e, count)
	}
	if snapshots := c.state()["snapshots"].([]any); len(snapshots) != 1 || item(snapshots, 0)["balance"] != float64(1234) {
		t.Fatal("missing or duplicate bunq snapshot")
	}
	c.call("/api/bunq/disconnect", object{}, 200)
	if c.call("/api/bunq", nil, 200)["configured"] != false {
		t.Fatal("not disconnected")
	}
}
