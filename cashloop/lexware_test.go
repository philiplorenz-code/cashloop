package main

import (
	"archive/zip"
	"bytes"
	"io"
	"testing"
)

func TestLexware(t *testing.T) {
	c := setup(t)
	c.signup("first", "", 200)
	var b bytes.Buffer
	z := zip.NewWriter(&b)
	for file, text := range map[string]string{
		"Export_RA_von_2026.csv":     "\ufeff\"RG-Nr.\";RG-Datum;Gesamtbetrag;Währung;Kundenummer;Firmenname;bezahlt am;Fällig;Vorname;Nachname\n001;01.10.2026;1.234,56;EUR;10011;Firma;05.10.2026;12.10.2026;;\n001;01.10.2026;100,00;EUR;10012;;;12.10.2026;A;Person",
		"Export_RE_von_2026.csv":     "fremde Rechnung",
		"Export_Konten_von_2026.csv": "Konto;Datum;Belegnummer\n10011;01.10.2026;001",
	} {
		f, e := z.Create(file)
		if e != nil {
			t.Fatal(e)
		}
		if _, e = io.WriteString(f, text); e != nil {
			t.Fatal(e)
		}
	}
	if e := z.Close(); e != nil {
		t.Fatal(e)
	}
	res := c.call("/api/lexware", b.Bytes(), 200)
	rows := res["items"].([]any)
	if len(rows) != 2 || item(rows, 0)["gross"] != float64(123456) || item(rows, 0)["open"] != float64(0) || item(rows, 1)["open"] != nil || item(rows, 1)["party"] != "A Person" || res["refs"].([]any)[0] != res["keys"].([]any)[0] {
		t.Fatal(res)
	}
	for rev, expected := range []int{2, 0} {
		saved := c.call("/api/workflows/invoices", object{"rev": rev, "items": rows}, 200)
		if saved["changed"] != float64(expected) {
			t.Fatal(saved)
		}
	}
	if len(c.bookings()) != 0 {
		t.Fatal("created ledger transactions")
	}
}

func TestLexwareYearSnapshots(t *testing.T) {
	c := setup(t)
	c.signup("first", "", 200)
	archive := func(price string) []byte {
		var buf bytes.Buffer
		z := zip.NewWriter(&buf)
		for file, text := range map[string]string{
			"Export_RE_von_20260101_bis_20261231.csv":         "RG-Datum;RG-Nr.;Steuerbetrag;Gesamtbetrag;Währung;Kategorie;bezahlt am;Firmenname\n01.01.2026;A;1,90;11,90;EUR;Internet;;Test\n01.01.2026;A;-0,19;-1,19;EUR;Internet;;Test",
			"Export_Konten_von_2026-01-01_bis_2026-12-31.csv": "Konto;Kontobezeichnung;Datum;Belegnummer;Soll;Haben\n4400;Erlöse;01.01.2026;R;0,00;" + price + "\n10001;Kunde;01.01.2026;R;119,00;0,00\n3806;USt;01.01.2026;R;0,00;19,00\n6810;Internet;01.01.2026;A;10,00;0,00\n6810;Internet;01.01.2026;A;0,00;1,00\n1370;Zu prüfen;01.01.2026;B;72,00;0,00\n690;Anlage;01.01.2026;C;36,00;0,00",
		} {
			f, e := z.Create(file)
			if e != nil {
				t.Fatal(e)
			}
			if _, e = io.WriteString(f, text); e != nil {
				t.Fatal(e)
			}
		}
		if e := z.Close(); e != nil {
			t.Fatal(e)
		}
		return buf.Bytes()
	}
	save := func(rev int, status int, files ...[]byte) object {
		return c.call("/api/workflows/invoices", object{"rev": rev, "archives": files}, status)
	}
	a := archive("100,00")
	save(0, 400, a, a)
	save(0, 400, a, []byte("broken"))
	if len(c.call("/api/lexware", nil, 200)["sections"].([]any)) != 0 {
		t.Fatal("partial import")
	}
	if save(0, 200, a)["reports"] != float64(2) || save(1, 200, a)["reports"] != float64(0) {
		t.Fatal("unexpected repeat")
	}
	save(0, 409, a)
	if save(1, 200, archive("101,00"))["reports"] != float64(1) {
		t.Fatal("unexpected update")
	}
	sections := c.call("/api/lexware", nil, 200)["sections"].([]any)
	posts := item(sections, 0)["ledger"].([]any)
	expenses := item(sections, 1)["expenses"].([]any)
	if len(sections) != 2 || len(posts) != 5 || len(expenses) != 2 || item(expenses, 1)["tax"] != float64(-19) || item(posts, 0)["amount"] != float64(10100) || item(posts, 2)["amount"] != float64(-100) || item(posts, 3)["kind"] != "review" || item(posts, 4)["kind"] != "asset" {
		t.Fatal(sections)
	}
	if len(c.bookings()) != 0 {
		t.Fatal("ledger leaked")
	}
}
