package main

import (
	"database/sql"
	"encoding/json"
	"testing"
)

func TestReceiptAutoMatching(t *testing.T) {
	c := setup(t)
	c.signup("test", "", 200)
	add := func(id, text string) {
		t.Helper()
		raw, err := json.Marshal(parseReceipt(text))
		if err != nil {
			t.Fatal(err)
		}
		if _, err = c.db.Exec("insert into receipts(uid,id,content) values(1,?,?)", id, string(raw)); err != nil {
			t.Fatal(err)
		}
	}
	linked := func(id string) bool {
		t.Helper()
		var b sql.NullString
		if e := c.db.QueryRow("select booking from receipts where uid=1 and id=?", id).Scan(&b); e != nil {
			t.Fatal(e)
		}
		return b.Valid
	}
	add("later", "Markt\n12.12.2025\nSumme 12,40")
	add("undated", "Markt\nSumme 10,30")
	add("ambiguous", "Markt\n12.12.2025\nSumme 5,60")
	add("a", "Markt\n12.12.2025\nSumme 9,30")
	add("b", "Markt\n13.12.2025\nSumme 9,30")
	add("cash", "Markt\n12.12.2025\nSumme 7,30")
	if _, e := c.db.Exec(`update users set prefs=json_set(prefs,'$.cashIds',json('["cash"]')) where id=1`); e != nil {
		t.Fatal(e)
	}
	c.call("/api/import", excel(t,
		row{"2025-12-15", "a", "Giro", "DE1", "EUR", "-12,40", "100", "Markt"},
		row{"2025-12-12", "b", "Giro", "DE1", "EUR", "-10,30", "100", "Markt"},
		row{"2025-12-12", "c", "Giro", "DE1", "EUR", "-5,60", "100", "Markt"},
		row{"2025-12-13", "d", "Giro", "DE1", "EUR", "-5,60", "100", "Markt"},
		row{"2025-12-13", "e", "Giro", "DE1", "EUR", "-9,30", "100", "Markt"},
		row{"2025-12-13", "f", "Giro", "DE1", "EUR", "-7,30", "100", "Markt"},
	), 200)
	if !linked("later") {
		t.Fatal("did not match later import with three-day difference")
	}
	for _, id := range []string{"undated", "ambiguous", "a", "b", "cash"} {
		if linked(id) {
			t.Fatal("unexpected automatic match", id)
		}
	}
	edited := parseReceipt("Markt\n12.12.2025\nSumme 12,40")
	edited.MatchMode = "none"
	c.call("/api/receipt/later", edited, 200)
	if err := c.matchExistingReceipts(); err != nil {
		t.Fatal(err)
	}
	if linked("later") {
		t.Fatal("explicitly removed match got restored")
	}
	edited.MatchMode = "auto"
	c.call("/api/receipt/later", edited, 200)
	if !linked("later") {
		t.Fatal("auto mode did not restore unique candidate")
	}
}
