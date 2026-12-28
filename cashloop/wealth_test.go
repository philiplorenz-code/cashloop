package main

import (
	"testing"
	"time"
)

func TestWealthHistory(t *testing.T) {
	c := setup(t)
	c.signup("wealth", "", 200)
	_, err := c.db.Exec(`update users set prefs='{"ownership":{"tax":{"bps":0},"shared":{"bps":5000}},"assets":[{"name":"Kredit","value":-10,"day":"2025-02-01"}]}';
 insert into bookings(uid,id,day,acct,balance) values (1,'a','2025-01-03','shared',20001),(1,'b','2025-01-03','tax',9000),(1,'c','2025-02-07','shared',null),(1,'d','2025-02-07','cash',null),(2,'x','2025-01-03','secret',9999);
 insert into bank_snapshots values(1,'shared','2025-03-21','Gemeinsam',-1001)`)
	if err != nil {
		t.Fatal(err)
	}
	r, e := c.wealthHistory(t.Context(), 1, time.Date(2025, 3, 1, 0, 0, 0, 0, time.UTC), 4)
	if e != nil {
		t.Fatal(e)
	}
	history := r["monate"].([]object)
	if history[0]["eigenes_vermoegen_cent"] != nil || history[1]["eigenes_vermoegen_cent"] != int64(10001) || history[2]["eigenes_vermoegen_cent"] != int64(9001) || history[3]["eigenes_vermoegen_cent"] != int64(-1501) || history[2]["aeltere_salden"] != 2 || history[2]["konten_ohne_saldo"] != 1 {
		t.Fatal(history)
	}
	c.call("/api/prefs", object{"rev": 0, "prefs": object{"ownership": object{"shared": object{"bps": 10001}}}}, 422)
}
