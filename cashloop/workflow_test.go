package main

import (
	"context"
	"testing"
	"time"
)

func TestWorkflowInvoiceImport(t *testing.T) {
	c := setup(t)
	c.signup("first", "", 200)
	item := object{"number": "RE-01", "party": "Kunde", "day": "2026-03-01", "gross": 90000, "open": 20000}
	body := object{"rev": 0, "items": []object{item}}
	if out := c.call("/api/workflows/invoices", body, 200); out["changed"] != float64(1) {
		t.Fatal(out)
	}
	c.call("/api/workflows/invoices", body, 409)
	body["rev"] = 1
	if out := c.call("/api/workflows/invoices", body, 200); out["changed"] != float64(0) {
		t.Fatal(out)
	}
	item["day"] = "2026-02-30"
	c.call("/api/workflows/invoices", body, 400)
	if rows := c.call("/api/workflows", nil, 200)["runs"].([]any); len(rows) != 1 {
		t.Fatal(rows)
	}
	if _, err := c.db.Exec("insert into users(id,name,prefs) values(2,'other','{}')"); err != nil {
		t.Fatal(err)
	}
	if _, err := c.db.Exec("update users set prefs=json_set(prefs,'$.invoices[0].links',json('[\"booking\"]')) where id=1"); err != nil {
		t.Fatal(err)
	}
	item["day"] = "2026-03-02"
	c.call("/api/workflows/invoices", body, 400)
}

func TestWorkflowQueue(t *testing.T) {
	c := setup(t)
	c.signup("first", "", 200)
	c.call("/api/workflows/queue/paperless", object{}, 400)
	c.call("/api/workflows/queue/unknown", object{}, 422)
	ctx := context.Background()
	now := time.Now().Unix()
	for i := 0; i < 2; i++ {
		if err := c.enqueue(ctx, 1, "paperless", now); err != nil {
			t.Fatal(err)
		}
	}
	if !c.runWorkflow(ctx, now) || c.runWorkflow(ctx, now) {
		t.Fatal("Expected a single active run")
	}
	out := c.call("/api/workflows", nil, 200)
	rows := out["runs"].([]any)
	if len(rows) != 1 || rows[0].(map[string]any)["status"] != "failed" {
		t.Fatal(rows)
	}
}
