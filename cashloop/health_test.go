package main

import (
	"database/sql"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
	"time"
)

func TestHealthEvaluation(t *testing.T) {
	c := setup(t)
	c.call("/api/health-report", nil, 401)
	c.call("/finanzcheck", nil, 200)
	c.signup("quality", "", 200)
	now := time.Date(2026, 12, 28, 12, 0, 0, 0, berlin)
	_, e := c.db.Exec(`update users set prefs='{"health":{"push":true,"draw":50000,"limits":{"category":1}},"invoices":[{"number":"private-bill","day":"2026-09-10","due":"2026-10-12","gross":90000}]}';
 insert into bookings(uid,id,day,acct,amount,balance,category,party,original,transfer) values
 (1,'one','2026-09-04','a',-30000,20000,'Miete','Test',0,0),
 (1,'two','2026-10-04','a',-40000,30000,'Miete','Test',0,0),
 (1,'three','2026-11-04','a',-50000,50000,'Miete','Test',0,0),
 (1,'four','2026-12-01','a',-1000,80000,'','Test',0,0),
 (1,'five','2026-11-04','a',10000,50000,'','Test',0,0),
 (1,'six','2026-10-08','a',70000,50000,'Gehalt','Test',0,0),
 (1,'seven','2026-11-08','a',70000,50000,'Gehalt','Test',0,0),
 (1,'eight','2026-12-23','a',90000,80000,'','Test',0,1);
 insert into edits (uid,id,role) values(1,'four','Lieferant'),(1,'five','Kunde')`)
	if e != nil {
		t.Fatal(e)
	}
	e = c.write(func(tx *sql.Tx) error {
		if err := c.save(tx, 1, "articles", config{Token: `{"Source":"private-articles","Updated":"2026-11-01","Rows":[{"ID":"test","Status":"Veröffentlicht"}],"FirstPublished":{"test":"2026-11-01"}}`}); err != nil {
			return err
		}
		return c.save(tx, 1, "tax", config{Token: `{"Cases":[{"Due":"2026-12-20","Messages":[{"Follow":"2026-12-01"}]},{"Due":"2026-12-30"},{"Due":"2026-12-08","Owner":"Erledigt"}]}`})
	})
	if e != nil {
		t.Fatal(e)
	}
	h, e := c.healthReport(t.Context(), 1, now)
	if e != nil || !h.Push || h.Quality["category"] != 2 || h.Quality["tax"] != 1 {
		t.Fatal(e, h)
	}
	for _, k := range []string{"deadline", "firm", "tax", "proof", "payments", "invoice", "category", "record", "fixed", "salary", "draw", "lexware", "notion", "articles"} {
		if !slices.Contains(h.Alerts, k) {
			t.Error("missing", k, h)
		}
	}
	if e = c.checkProfiles(t.Context(), now); e != nil {
		t.Fatal(e)
	}
	w := httptest.NewRecorder()
	c.metrics.handler().ServeHTTP(w, httptest.NewRequest("GET", "/metrics", nil))
	metrics := w.Body.String()
	if strings.Contains(metrics, "private-") || strings.Contains(metrics, "90000.99") || strings.Contains(metrics, `check="salary"`) || !strings.Contains(metrics, `cashloop_quality_items{check="category"} 2`) {
		t.Fatal("wrong quality series")
	}
	invite := c.call("/api/access/invite", object{}, 200)["key"].(string)
	c.signup("other", invite, 200)
	if r := c.call("/api/health-report", nil, 200); len(r["Alerts"].([]any)) != 0 || len(r["Quality"].(map[string]any)) != 0 {
		t.Fatal("cross-profile alert")
	}
}
