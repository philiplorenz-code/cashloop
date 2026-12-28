package main

import (
	"bytes"
	"fmt"
	"testing"
)

func TestPolicyReview(t *testing.T) {
	c := setup(t)
	c.call("/api/policies", nil, 401)
	c.signup("first", "", 200)
	const quote = "Monatliche BU-Rente 2.150,00 EUR"
	doc := c.call("/api/policies/read", []byte(quote), 200)
	doc["name"] = "Police"
	p := object{"kind": "bu", "name": "Meine BU", "docs": []object{doc}, "confirmed": true, "values": object{"start": "2020-01-01", "end": "2050-12-31", "bu": "1000"}}
	save := func(p object, status int) object { return c.call("/api/policies/save", object{"policy": p}, status) }
	saved := save(p, 200)["policy"].(map[string]any)
	id := saved["id"].(string)
	if saved["confirmed"] != false || bytes.Contains([]byte(fmt.Sprint(c.state())), []byte(quote)) {
		t.Fatal("unreviewed or leaked")
	}
	var raw []byte
	if err := c.db.QueryRow("select sealed from policies").Scan(&raw); err != nil || bytes.Contains(raw, []byte(quote)) {
		t.Fatal("storage")
	}
	ref := object{"policy": saved}
	code := c.call("/api/policies/share", ref, 200)["code"].(string)
	if _, err := c.grantedPolicy(2, code); err == nil {
		t.Fatal("wrong owner")
	}
	c.call("/api/policies/revoke", ref, 200)
	if _, err := c.grantedPolicy(1, code); err == nil {
		t.Fatal("revoked")
	}
	code = c.call("/api/policies/share", ref, 200)["code"].(string)
	if _, e := c.db.Exec("update policies set expires=0"); e != nil {
		t.Fatal(e)
	}
	if _, e := c.grantedPolicy(1, code); e == nil {
		t.Fatal("expired")
	}
	code = c.call("/api/policies/share", ref, 200)["code"].(string)
	loaded, e := c.grantedPolicy(1, code)
	if e != nil {
		t.Fatal(e)
	}
	for _, v := range []string{"1000", "150,00", "2.150", "2.150,00"} {
		report := policyAnalysis{"Prüfen", []policyFinding{{"bu", v, 1, 1, quote, "Test"}}}
		out, e := c.suggestPolicy(1, loaded, report, digest(code))
		if v != "2.150,00" {
			if e == nil {
				t.Fatal("invalid value", v)
			}
			continue
		}
		if e != nil || out.Analysis.Findings[0].Value != "2150.00" || out.Values["bu"] != "1000" || out.Confirmed {
			t.Fatal(out, e)
		}
	}
	if _, e := c.grantedPolicy(1, code); e == nil {
		t.Fatal("replay")
	}
	save(saved, 409)
	saved = c.call("/api/policies?id="+id, nil, 200)["policy"].(map[string]any)
	saved["confirmed"] = true
	saved = save(saved, 200)["policy"].(map[string]any)
	if saved["analysis"] == nil || saved["confirmed"] != true {
		t.Fatal("lost review")
	}
	delete(saved, "docs")
	saved = save(saved, 200)["policy"].(map[string]any)
	if saved["analysis"] != nil || saved["confirmed"] != false {
		t.Fatal("stale review")
	}
	c.call("/api/policies/delete", object{"policy": saved}, 200)
	c.call("/api/policies?id="+id, nil, 404)
}
