package main

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"embed"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"log/slog"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"sync"
	"syscall"
	"time"
	"unicode/utf8"

	"github.com/fernet/fernet-go"
	_ "github.com/mattn/go-sqlite3"
)

//go:embed static
var assets embed.FS

//go:embed schema.sql
var schema string

const maxFile = 16 << 20

var berlin, zoneErr = time.LoadLocation("Europe/Berlin")

func today() string            { return time.Now().In(berlin).Format(time.DateOnly) }
func digest(s string) string   { return fmt.Sprintf("%x", sha256.Sum256([]byte(s))) }
func fileHash(b []byte) string { return fmt.Sprintf("%x", sha256.Sum256(b)) }
func token() string {
	var b [32]byte
	rand.Read(b[:])
	return base64.RawURLEncoding.EncodeToString(b[:])
}

func valid(s string, max int) bool { return s != "" && utf8.RuneCountInString(s) <= max }
func shorten(s string, max int) string {
	for i := range s {
		if max == 0 {
			return s[:i]
		}
		max--
	}
	return s
}

type object map[string]any
type problem struct {
	status  int
	message string
}

func (p problem) Error() string { return p.message }
func bad(s string) error        { return problem{400, s} }

var invalid = problem{422, "Eingaben prüfen."}

type app struct {
	metrics         *telemetry
	demoHash        string
	quoteQueue      chan string
	quoteMu         sync.Mutex
	queued          map[string]bool
	db              *sql.DB
	key             *fernet.Key
	origin          string
	cockpitCallback string
	origins         map[string]string
	logins, imports sync.Mutex
	recent          []time.Time
	send            func(config, string, string, string, string) error
	pushClient      *http.Client
}

type request struct {
	*app
	*http.Request
	w    http.ResponseWriter
	uid  int
	sid  string
	site string
}

type endpoint func(*request) (any, error)

func (r *request) decode(v any) error {
	d := json.NewDecoder(r.Body)
	if d.Decode(v) != nil || d.Decode(new(any)) != io.EOF {
		return invalid
	}
	return nil
}

func (a *app) write(fn func(*sql.Tx) error) error {
	tx, err := a.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err = fn(tx); err != nil {
		return err
	}
	return tx.Commit()
}

func openApp(dir, origin string) (*app, error) {
	if zoneErr != nil {
		return nil, zoneErr
	}
	u, err := url.Parse(origin)
	if err != nil || u.Hostname() == "" || u.User != nil || u.Path != "" || u.RawQuery != "" || u.Fragment != "" || (u.Scheme != "http" && u.Scheme != "https") {
		return nil, errors.New("CASHLOOP_ORIGIN ungültig")
	}
	callback := os.Getenv("CASHLOOP_COCKPIT_CALLBACK")
	if callback != "" {
		target, err := url.Parse(callback)
		if err != nil || target.Scheme != "https" || target.Hostname() == "" || target.User != nil || target.Path != "/cockpit/cashloop/callback" || target.RawPath != "" || target.RawQuery != "" || target.ForceQuery || target.Fragment != "" || strings.Contains(callback, "#") {
			return nil, errors.New("CASHLOOP_COCKPIT_CALLBACK ungültig")
		}
	}
	if err = os.MkdirAll(dir, 0700); err != nil {
		return nil, err
	}
	path := filepath.Join(dir, "key")
	raw, err := os.ReadFile(path)
	if os.IsNotExist(err) {
		if _, e := os.Stat(filepath.Join(dir, "cashloop.sqlite")); !os.IsNotExist(e) {
			return nil, errors.New("Datenbankschlüssel fehlt")
		}
		var k fernet.Key
		if err = k.Generate(); err != nil {
			return nil, err
		}
		raw = []byte(k.Encode())
		f, e := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
		if e != nil {
			return nil, e
		}
		_, err = f.Write(raw)
		if e = f.Close(); e != nil {
			return nil, e
		}
	}
	if err != nil {
		return nil, err
	}
	key, err := fernet.DecodeKey(string(raw))
	if err != nil {
		return nil, errors.New("Schlüssel ungültig")
	}
	db, err := sql.Open("sqlite3", filepath.Join(dir, "cashloop.sqlite")+"?_foreign_keys=on&_busy_timeout=15000&_journal_mode=WAL&_txlock=immediate")
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(4)
	if _, err = db.Exec(schema); err != nil {
		db.Close()
		return nil, err
	}
	return &app{metrics: newTelemetry(db, os.Stdout), db: db, key: key, cockpitCallback: callback, origin: origin, origins: map[string]string{u.Host: origin}, send: sendMail}, nil
}

// Extra origins belong to the local TLS proxy. Never infer them from forwarded headers.
func (a *app) addLANOrigins(list string) error {
	if list == "" {
		return nil
	}
	for _, site := range strings.Split(list, ",") {
		u, err := url.Parse(site)
		if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || site != "https://"+u.Host || a.origins[u.Host] != "" {
			return errors.New("CASHLOOP_LAN_ORIGINS ungültig")
		}
		a.origins[u.Host] = site
	}
	return nil
}

func (a *app) routes() http.Handler {
	mux := http.NewServeMux()
	mux.Handle("/mcp", a.mcpBearer(a.mcpServer()))
	mux.HandleFunc("GET /.well-known/oauth-protected-resource", a.mcpMetadata)
	mux.HandleFunc("GET /.well-known/oauth-protected-resource/mcp", a.mcpMetadata)
	mux.HandleFunc("GET /.well-known/oauth-authorization-server", a.mcpIssuer)
	mux.HandleFunc("POST /mcp/oauth/register", a.mcpRegister)
	mux.HandleFunc("GET /mcp/oauth/authorize", a.mcpAuthorize)
	mux.HandleFunc("POST /mcp/oauth/authorize", a.mcpAuthorize)
	mux.HandleFunc("POST /mcp/oauth/token", a.mcpToken)
	mux.HandleFunc("POST /mcp/oauth/revoke", a.mcpRevoke)
	mux.HandleFunc("GET /iphone.shortcut", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/x-shortcut")
		w.Header().Set("Content-Disposition", `attachment; filename="An Cashloop senden.shortcut"`)
		http.ServeFileFS(w, r, assets, "static/An Cashloop senden.shortcut")
	})
	mux.Handle("GET /static/", http.FileServerFS(assets))
	mux.HandleFunc("GET /push-worker.js", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/javascript; charset=utf-8")
		http.ServeFileFS(w, r, assets, "static/push-worker.js")
	})
	webAssets(mux)
	handle := func(pattern string, private bool, fn endpoint) {
		mux.HandleFunc(pattern, func(w http.ResponseWriter, h *http.Request) {
			r := &request{app: a, Request: h, w: w, site: a.origins[h.Host]}
			if cookie, err := h.Cookie("sid"); err == nil {
				r.sid = digest(cookie.Value)
			}
			var err error
			if private {
				err = r.authenticate()
			}
			var out any
			if err == nil {
				out, err = fn(r)
			}
			if err == nil && out == nil {
				return
			} // Already streamed or redirected.
			if pattern == "POST /api/share" && h.URL.Query().Get("format") == "text" {
				w.Header().Set("Content-Type", "text/plain; charset=utf-8")
				if err != nil {
					var p problem
					if !errors.As(err, &p) {
						p = problem{500, "Upload fehlgeschlagen. Bitte später erneut versuchen."}
					}
					w.WriteHeader(p.status)
					fmt.Fprint(w, "Cashloop – ", p.message)
				} else {
					fmt.Fprint(w, "Cashloop – Datei angenommen. Im Eingang kannst du den Import prüfen.")
				}
				return
			}
			w.Header().Set("Content-Type", "application/json")
			if err != nil {
				var p problem
				if !errors.As(err, &p) {

					p = problem{500, "Interner Fehler."}
				}
				w.WriteHeader(p.status)
				out = object{"detail": p.message}
			}
			json.NewEncoder(w).Encode(out)
		})
	}
	handle("GET /health", false, func(r *request) (any, error) {
		_, e := a.db.Exec("select 1 from users limit 1")
		return object{"ok": true}, e
	})
	mux.HandleFunc("GET /ical/{file}", a.calendarFeed)
	handle("POST /api/calendar/{action}", true, calendarAction)
	handle("POST /api/tax/{action}", true, taxAction)
	handle("GET /api/central/articles", false, centralArticles)
	handle("POST /api/articles/{action}", true, articleAction)
	handle("GET /api/me", false, me)
	handle("GET /api/policies", true, listPolicies)
	handle("POST /api/policies/read", true, readPolicy)
	handle("POST /api/policies/{action}", true, policyAction)
	handle("GET /api/push", true, pushSettings)
	handle("POST /api/push/{action}", true, pushDevice)
	handle("POST /api/login", false, login)
	handle("POST /api/logout", false, logout)
	handle("GET /api/share/check", false, share)
	handle("POST /api/share", false, share)
	handle("POST /api/access/{action}", true, access)
	handle("POST /api/mcp/revoke", true, revokeMCP)
	handle("POST /api/cockpit/revoke", true, revokeCockpit)
	handle("GET /api/market", true, marketData)
	handle("POST /api/market", true, marketData)
	handle("GET /api/state", true, state)
	handle("GET /api/health-report", true, reportHealth)
	handle("GET /api/insights", true, func(r *request) (any, error) {
		period := r.URL.Query().Get("period")
		layout := "2006-01"
		if len(period) == 4 {
			layout = "2006"
		}
		if _, err := time.Parse(layout, period); err != nil {
			return nil, invalid
		}
		items, err := a.insights(r.uid, period, today())
		return object{"items": items, "uid": r.uid}, err
	})
	handle("POST /api/prefs", true, prefs)
	handle("POST /api/edit/{key}", true, edit)
	handle("POST /api/remove-rule/{key}", true, removeRule)
	handle("POST /api/import", true, upload)
	handle("GET /api/receipt/{key}", true, picture)
	handle("POST /api/receipt/{key}", true, saveReceipt)
	handle("GET /api/workflows", true, workflowStatus)
	handle("POST /api/workflows/queue/{kind}", true, queueWorkflow)
	handle("GET /api/lexware", true, lexReports)
	handle("POST /api/lexware", true, previewLexware)
	handle("POST /api/workflows/invoices", true, importInvoiceWorkflow)
	handle("GET /api/bunq", true, bunqStatus)
	handle("POST /api/bunq/{action}", true, bunqAction)
	handle("GET /auth/bunq", true, bunqCallback)
	handle("POST /api/connect/{action}", true, connect)
	handle("GET /auth/callback", true, callback)
	handle("POST /api/ask", true, ask)
	handle("GET /api/documents", true, documents)
	return a.metrics.http(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; worker-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "no-referrer")
		if r.URL.Path == "/live" && r.Method == "GET" {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		if r.URL.Path != "/health" {
			site, ok := a.origins[r.Host]
			if !ok {
				w.WriteHeader(403)
				return
			}
			if r.URL.Path == "/mcp" || strings.HasPrefix(r.URL.Path, "/mcp/oauth/") {
				origin := r.Header.Get("Origin")
				consent := r.Method == "POST" && r.URL.Path == "/mcp/oauth/authorize"
				if site != a.origin || (origin != "" && origin != site) || (consent && origin != site) {
					w.WriteHeader(403)
					return
				}
				r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
				mux.ServeHTTP(w, r)
				return
			}
			if r.Method != "GET" && !(r.Method == "HEAD" && strings.HasPrefix(r.URL.Path, "/ical/")) {
				limit := int64(1 << 20)
				if r.URL.Path == "/api/workflows/invoices" {
					limit = 24 << 20
				}
				if r.URL.Path == "/api/share" || r.URL.Path == "/api/import" || r.URL.Path == "/api/lexware" || r.URL.Path == "/api/policies/read" {
					limit = maxFile
				}
				// Shortcuts can stream files without a known Content-Length.
				if (r.ContentLength < 0 && r.URL.Path != "/api/share") || r.ContentLength > limit {
					w.WriteHeader(413)
					return
				}
				if r.URL.Path != "/api/share" && (r.Header.Get("Origin") != site || r.Header.Get("X-Cashloop") != "1") {
					w.WriteHeader(403)
					return
				}
				r.Body = http.MaxBytesReader(w, r.Body, limit)
			}
		}
		mux.ServeHTTP(w, r)
	}))
}

func fatalStartup() {
	slog.Error("startup", "event", "startup", "outcome", "failed")
	os.Exit(1)
}
func main() {
	syscall.Umask(0077)
	slog.SetDefault(slog.New(slog.NewJSONHandler(os.Stdout, nil)))
	if len(os.Args) > 1 && os.Args[1] == "health" {
		c := http.Client{Timeout: 4 * time.Second}
		resp, err := c.Get("http://127.0.0.1:8787/health")
		if err != nil || resp.StatusCode != 200 {
			os.Exit(1)
		}
		resp.Body.Close()
		return
	}
	dir := os.Getenv("CASHLOOP_DATA")
	if dir == "" {
		dir = "data"
	}
	origin := strings.TrimRight(os.Getenv("CASHLOOP_ORIGIN"), "/")
	if origin == "" {
		origin = "http://127.0.0.1:8787"
	}
	a, err := openApp(dir, origin)
	if err != nil {
		fatalStartup()
	}
	defer a.db.Close()
	if err = a.addLANOrigins(os.Getenv("CASHLOOP_LAN_ORIGINS")); err != nil {
		fatalStartup()
	}
	if len(os.Args) > 1 {
		switch os.Args[1] {
		case "seed":
			err = a.seed()
		case "enrich":
			var raw []byte
			if raw, err = readUpload(os.Stdin); err == nil {
				var info string
				if info, err = a.enrich(raw); err == nil {
					fmt.Println(info)
				}
			}
		default:
			fatalStartup()
		}
		if err != nil {
			fatalStartup()
		}
		return
	}
	if code, ok := os.LookupEnv("CASHLOOP_SETUP_CODE"); ok {
		if err = a.protectSetup(code); err != nil {
			fatalStartup()
		}
		os.Unsetenv("CASHLOOP_SETUP_CODE")
	}
	if password, ok := os.LookupEnv("CASHLOOP_DEMO_PASSWORD"); ok {
		os.Unsetenv("CASHLOOP_DEMO_PASSWORD")
		if err = a.configureDemo(password); err != nil {
			fatalStartup()
		}
	}
	if err = a.matchExistingReceipts(); err != nil {
		slog.Warn("receipt_matching", "event", "receipt_matching", "outcome", "failed")
	}
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGTERM, os.Interrupt)
	defer stop()
	addr := os.Getenv("CASHLOOP_LISTEN")
	if addr == "" {
		addr = "127.0.0.1:8787"
	}
	// Do not forward raw net/http diagnostics (which can include peer addresses).
	safeLog := log.New(io.Discard, "", 0)
	if metricsAddr := os.Getenv("CASHLOOP_METRICS_LISTEN"); metricsAddr != "" {
		listener, err := net.Listen("tcp", metricsAddr)
		if err != nil {
			fatalStartup()
		}
		metrics := &http.Server{Handler: a.metrics.handler(), ReadHeaderTimeout: 5 * time.Second, WriteTimeout: 10 * time.Second, IdleTimeout: 30 * time.Second, ErrorLog: safeLog}
		defer metrics.Close()
		go func() {
			if e := metrics.Serve(listener); e != nil && !errors.Is(e, http.ErrServerClosed) {
				fatalStartup()
			}
		}()
	}
	srv := http.Server{ErrorLog: safeLog, Addr: addr, Handler: a.routes(), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 90 * time.Second, WriteTimeout: 150 * time.Second, IdleTimeout: 60 * time.Second}
	a.startMarkets(ctx)
	go a.scheduler(ctx)
	go a.taxScheduler(ctx)
	go a.healthScheduler(ctx)
	go a.workflowScheduler(ctx)
	go func() {
		if e := srv.ListenAndServe(); e != nil && !errors.Is(e, http.ErrServerClosed) {
			fatalStartup()
		}
	}()
	<-ctx.Done()
	shutdown, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	srv.Shutdown(shutdown)
}
