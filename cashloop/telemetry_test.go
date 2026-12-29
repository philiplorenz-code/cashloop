package main

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestPrivateMetrics(t *testing.T) {
	c := setup(t)
	var buf bytes.Buffer
	c.metrics = newTelemetry(c.db, &buf)
	h := c.routes()
	check := func(handler http.Handler, method, path string, code int) string {
		req := httptest.NewRequest(method, c.origin+path, strings.NewReader("private-body"))
		req.Header.Set("Authorization", "Bearer private-auth")
		req.Header.Set("Origin", c.origin)
		req.Header.Set("X-Cashloop", "1")
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != code {
			t.Fatalf("status %d expected %d", rec.Code, code)
		}
		return rec.Body.String()
	}
	check(h, "GET", "/health", 200)
	check(h, "GET", "/live", 204)
	if buf.Len() != 0 {
		t.Fatal("probe noise")
	}
	check(h, "GET", "/metrics", 404)
	check(h, "GET", "/api/me?code=private-code", 200)
	check(h, "GET", "/ical/private-link.ics", 404)
	check(h, "GET", "/unknown/private-id", 404)
	check(h, "POST", "/api/import", 401)
	check(h, "GET", "/api/share/check", 401)
	check(c.metrics.http(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { panic("private-panic") })), "GET", "/", 500)
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	c.metrics.http(http.NotFoundHandler()).ServeHTTP(httptest.NewRecorder(), httptest.NewRequestWithContext(ctx, "GET", c.origin, nil))
	c.metrics.job("private-id", "failed", time.Now().Add(-400*time.Millisecond))
	check(c.metrics.handler(), "GET", "/health", 404)
	text := check(c.metrics.handler(), "GET", "/metrics", 200)
	for _, want := range []string{
		`app_requests_total{method="GET",route="/api/me",status="2xx"} 1`,
		`app_requests_total{method="GET",route="/ical/{file}",status="4xx"} 1`,
		`cashloop_imports_total{outcome="rejected"} 1`, `app_inflight_requests 0`,
		`app_request_duration_seconds_count{route="/api/me"} 1`,
		`app_jobs_total{kind="other",outcome="failed"} 1`,
		`app_job_duration_seconds_bucket{kind="other",le="0.5"} 1`,
		`app_job_duration_seconds_bucket{kind="other",le="0.1"} 0`,
		`app_queue_depth 0`, `app_last_success_timestamp_seconds 0`} {
		if !strings.Contains(text, want) {
			t.Error("missing", want)
		}
	}
	if strings.Contains(buf.String()+text, "private-") || !strings.Contains(buf.String(), "cancelled") {
		t.Error("unsafe or incomplete logs")
	}
	for _, line := range strings.Split(strings.TrimSpace(buf.String()), "\n") {
		var record object
		if json.Unmarshal([]byte(line), &record) != nil || record["event"] == nil || record["duration_seconds"] == nil || record["outcome"] == nil {
			t.Error("log format")
		}
	}
}

func TestProbeDatabaseOutage(t *testing.T) {
	c := setup(t)
	c.db.Close()
	c.call("/live", nil, 204)
	c.call("/health", nil, 500)
}

func (c *client) expectMetrics(want ...string) {
	c.Helper()
	rec := httptest.NewRecorder()
	c.metrics.handler().ServeHTTP(rec, httptest.NewRequest("GET", "/metrics", nil))
	for _, line := range want {
		if !strings.Contains(rec.Body.String(), "\n"+line+"\n") {
			c.Errorf("missing metric %s", line)
		}
	}
}

func TestAIUsage(t *testing.T) {
	c := setup(t)
	c.signup("test", "", 200)
	if err := c.save(c.db, 1, "ai", config{Access: token()}); err != nil {
		t.Fatal(err)
	}
	old := remote.Transport
	t.Cleanup(func() { remote.Transport = old })
	remote.Transport = marketTransport(func(req *http.Request) string {
		var body object
		if json.NewDecoder(req.Body).Decode(&body) != nil || body["max_output_tokens"] != float64(4096) {
			t.Fatal("missing output cap")
		}
		return `data: {"type":"response.output_text.delta","delta":"ok"}
data: {"type":"response.completed","response":{"usage":{"input_tokens":17,"output_tokens":2}}}
`
	})
	c.call("/api/ask", object{}, 200)
	remote.Transport = marketTransport(func(*http.Request) string { return "" })
	c.call("/api/ask", object{}, 400)
	for _, budget := range []string{"calls=5", "calls=1,daily=50"} {
		if _, err := c.db.Exec("update ai_budget set minute=unixepoch()/60," + budget); err != nil {
			t.Fatal(err)
		}
		c.call("/api/ask", object{}, 429)
	}
	c.expectMetrics(`cashloop_ai_requests_total{outcome="success"} 1`, `cashloop_ai_requests_total{outcome="failed"} 1`, `cashloop_ai_requests_total{outcome="limited"} 2`,
		`cashloop_ai_tokens_total{direction="input"} 17`, `cashloop_ai_tokens_total{direction="output"} 2`)
}
