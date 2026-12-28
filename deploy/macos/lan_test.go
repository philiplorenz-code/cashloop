package main

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"strings"
	"testing"
)

func TestVPNClient(t *testing.T) {
	for _, raw := range []string{"10.12.0.0/24", "10.0.0.1,10.0.0.2", "127.0.0.1", "203.0.113.1", "::1", "0.0.0.0", "bad"} {
		if _, err := vpnClient(raw); err == nil {
			t.Errorf("unexpectedly accepted %q", raw)
		}
	}
}

func TestAccess(t *testing.T) {
	lan := netip.MustParsePrefix("192.168.10.0/24")
	vpn, err := vpnClient("10.12.0.7")
	if err != nil {
		t.Fatal(err)
	}
	off, err := vpnClient("")
	if err != nil || off.IsValid() {
		t.Fatal("VPN access must default to off")
	}
	verify := func(host string) error {
		if host != "home.local" {
			return errors.New("wrong host")
		}
		return nil
	}
	next := http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(204) })
	for _, tc := range []struct {
		allow                        netip.Addr
		source, method, host, target string
		want                         int
	}{
		{off, "192.168.10.50:42", "GET", "home.local:8787", "/", 204},
		{off, "10.12.0.7:42", "GET", "home.local:8787", "/", 403},
		{vpn, "10.12.0.7:42", "GET", "home.local:8787", "/", 204},
		{vpn, "10.12.0.7:42", "POST", "home.local:8787", "/api/login", 204},
		{vpn, "10.12.0.8:42", "GET", "home.local:8787", "/", 403},
		{vpn, "10.12.0.7:42", "GET", "localhost:8787", "/", 403},
		{vpn, "10.12.0.7:42", "GET", "home.local:443", "/", 403},
		{vpn, "10.12.0.7:42", "DELETE", "home.local:8787", "/", 403},
		{vpn, "10.12.0.7:42", "GET", "home.local:8787", "http://home.local:8787/", 403},
		{off, "invalid", "GET", "home.local:8787", "/", 403},
	} {
		r := httptest.NewRequest(tc.method, tc.target, nil)
		r.RemoteAddr, r.Host = tc.source, tc.host
		r.Header.Set("X-Forwarded-For", "192.168.10.50")
		w := httptest.NewRecorder()
		accessHandler(lan, tc.allow, verify, next).ServeHTTP(w, r)
		if w.Code != tc.want || (tc.want == 403 && strings.TrimSpace(w.Body.String()) == "") {
			t.Errorf("%+v: %d %q", tc, w.Code, w.Body.String())
		}
	}
}
