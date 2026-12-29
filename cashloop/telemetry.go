package main

import (
	"context"
	"database/sql"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/promhttp"
)

type telemetry struct {
	registry                *prometheus.Registry
	quality, flagged, age   *prometheus.GaugeVec
	checked, errors         prometheus.Gauge
	logger                  *slog.Logger
	requests, jobs, imports *prometheus.CounterVec
	excel, rows, ai, tokens *prometheus.CounterVec
	duration, jobDuration   *prometheus.HistogramVec
	inflight                prometheus.Gauge
}

func newTelemetry(db *sql.DB, out io.Writer) *telemetry {
	t := &telemetry{
		registry: prometheus.NewRegistry(), logger: slog.New(slog.NewJSONHandler(out, nil)),
		requests:    prometheus.NewCounterVec(prometheus.CounterOpts{Name: "app_requests_total", Help: "Completed HTTP requests."}, []string{"method", "route", "status"}),
		duration:    prometheus.NewHistogramVec(prometheus.HistogramOpts{Name: "app_request_duration_seconds", Help: "Request latency in seconds.", Buckets: []float64{.005, .025, .1, .25, .5, 1, 2.5, 5, 15, 60, 150}}, []string{"route"}),
		inflight:    prometheus.NewGauge(prometheus.GaugeOpts{Name: "app_inflight_requests", Help: "Current HTTP requests."}),
		imports:     prometheus.NewCounterVec(prometheus.CounterOpts{Name: "cashloop_imports_total", Help: "Completed upload requests by outcome."}, []string{"outcome"}),
		excel:       prometheus.NewCounterVec(prometheus.CounterOpts{Name: "cashloop_excel_total", Help: "Excel files by transaction outcome."}, []string{"outcome"}),
		rows:        prometheus.NewCounterVec(prometheus.CounterOpts{Name: "cashloop_booking_rows_total", Help: "Excel rows after successful import transactions, including file replays."}, []string{"outcome"}),
		ai:          prometheus.NewCounterVec(prometheus.CounterOpts{Name: "cashloop_ai_requests_total", Help: "AI attempts after authorization."}, []string{"outcome"}),
		tokens:      prometheus.NewCounterVec(prometheus.CounterOpts{Name: "cashloop_ai_tokens_total", Help: "Tokens reported by the provider."}, []string{"direction"}),
		jobs:        prometheus.NewCounterVec(prometheus.CounterOpts{Name: "app_jobs_total", Help: "Workflow attempts by result."}, []string{"kind", "outcome"}),
		jobDuration: prometheus.NewHistogramVec(prometheus.HistogramOpts{Name: "app_job_duration_seconds", Help: "Workflow attempt duration.", Buckets: []float64{.1, .5, 1, 5, 15, 30, 60, 120}}, []string{"kind"}),
	}
	gauge := func(name, help, query string) prometheus.GaugeFunc {
		return prometheus.NewGaugeFunc(prometheus.GaugeOpts{Name: name, Help: help}, func() float64 {
			ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
			defer cancel()
			var n float64
			if e := db.QueryRowContext(ctx, query).Scan(&n); e != nil {
				return -1
			}
			return n
		})
	}
	metric := func(name, help string) *prometheus.GaugeVec {
		return prometheus.NewGaugeVec(prometheus.GaugeOpts{Name: "cashloop_quality_" + name, Help: help}, []string{"check"})
	}
	t.quality = metric("items", "Open items or stale sources across all profiles.")
	t.flagged = metric("warning", "One when at least one configured threshold is exceeded.")
	t.age = metric("oldest_timestamp_seconds", "Oldest known successful synchronization, zero when unknown.")
	t.checked = prometheus.NewGauge(prometheus.GaugeOpts{Name: "cashloop_quality_checked_timestamp_seconds", Help: "Last full evaluation, Unix seconds."})
	t.errors = prometheus.NewGauge(prometheus.GaugeOpts{Name: "cashloop_quality_errors", Help: "Evaluation or notification failed in the last run."})
	// Expose a baseline before the first rare import so increase() sees it.
	for _, label := range []string{"committed", "duplicate", "rejected", "failed"} {
		t.excel.WithLabelValues(label)
	}
	for _, label := range []string{"new", "existing", "duplicate"} {
		t.rows.WithLabelValues(label)
	}
	t.registry.MustRegister(t.excel, t.rows, t.ai, t.tokens, t.quality, t.flagged, t.age, t.checked, t.errors, t.requests, t.duration, t.inflight, t.imports, t.jobs, t.jobDuration,
		gauge("app_queue_depth", "Waiting workflows, -1 if unavailable.", "select count(*) from workflow_runs where status='queued'"),
		gauge("app_last_success_timestamp_seconds", "Last completed successful workflow, 0 if none, -1 if unavailable.", "select coalesce(max(finished),0) from workflow_runs where status='done'"))
	return t
}

func (t *telemetry) handler() http.Handler {
	mux := http.NewServeMux()
	mux.Handle("GET /metrics", promhttp.HandlerFor(t.registry, promhttp.HandlerOpts{MaxRequestsInFlight: 3}))
	return mux
}

type measuredResponse struct {
	http.ResponseWriter
	code int
}

func (w *measuredResponse) Unwrap() http.ResponseWriter { return w.ResponseWriter }
func (w *measuredResponse) WriteHeader(code int) {
	if w.code == 0 && code >= 200 {
		w.code = code
	}
	w.ResponseWriter.WriteHeader(code)
}
func (w *measuredResponse) Write(b []byte) (int, error) {
	if w.code == 0 {
		w.code = 200
	}
	return w.ResponseWriter.Write(b)
}
func (w *measuredResponse) Flush() {
	if w.code == 0 {
		w.code = 200
	}
	_ = http.NewResponseController(w.ResponseWriter).Flush()
}

func (t *telemetry) http(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/health" || (r.URL.Path == "/live" && r.Method == "GET") {
			next.ServeHTTP(w, r)
			return
		}
		started := time.Now()
		t.inflight.Inc()
		defer t.inflight.Dec()
		rw := &measuredResponse{ResponseWriter: w}
		defer func() {
			failure := recover()
			elapsed := time.Since(started).Seconds()
			method := r.Method
			switch method {
			case "GET", "POST", "HEAD", "DELETE", "OPTIONS":
			default:
				method = "OTHER"
			}
			// ServeMux supplies registered patterns. Never fall back to a request URI.
			route := r.Pattern
			if _, path, ok := strings.Cut(route, " "); ok {
				route = path
			}
			// Redirect handlers may report a cleaned path. Registered routes are method-qualified except /mcp.
			if route == "" || (route != "/mcp" && !strings.Contains(r.Pattern, " ")) {
				route = "unmatched"
			}
			code := rw.code
			if code == 0 {
				code = 200
			}
			result := "success"
			level := slog.LevelInfo
			switch {
			case failure != nil:
				code = 500
				level = slog.LevelError
				result = "panic"
				if rw.code == 0 {
					w.WriteHeader(500)
				}
			case errors.Is(r.Context().Err(), context.Canceled):
				code = 499
				level = slog.LevelWarn
				result = "cancelled"
			case code >= 500:
				result = "failure"
				level = slog.LevelError
			case code >= 400:
				result = "rejected"
				level = slog.LevelWarn
			}
			status := strconv.Itoa(code/100) + "xx"
			t.requests.WithLabelValues(method, route, status).Inc()
			t.duration.WithLabelValues(route).Observe(elapsed)
			switch route {
			case "/api/import", "/api/share", "/api/workflows/invoices":
				t.imports.WithLabelValues(result).Inc()
			}
			t.logger.Log(r.Context(), level, "http_request", "event", "http_request", "method", method, "route", route, "status", status, "duration_seconds", elapsed, "outcome", result)
			if failure != nil && rw.code != 0 {
				panic(http.ErrAbortHandler)
			}
		}()
		next.ServeHTTP(rw, r)
	})
}

func (t *telemetry) job(kind, result string, start time.Time) {
	switch kind {
	case "bunq", "paperless", "articles", pushImportKind, "tax_check", "tax_mail":
	default:
		kind = "other"
	}
	elapsed := time.Since(start).Seconds()
	t.jobs.WithLabelValues(kind, result).Inc()
	t.jobDuration.WithLabelValues(kind).Observe(elapsed)
	level := slog.LevelInfo
	if result != "success" {
		level = slog.LevelWarn
	}
	if result == "failed" {
		level = slog.LevelError
	}
	t.logger.Log(context.Background(), level, "workflow", "event", "workflow", "kind", kind, "outcome", result, "duration_seconds", elapsed)
}
