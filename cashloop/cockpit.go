package main

import (
	"context"
	"time"
)

// The dedicated client cannot select arbitrary dates or fetch individual accounts, parties or bookings.
func (a *app) cockpitSummary(ctx context.Context, uid int, _ noInput) (object, error) {
	day := today()
	month, err := time.Parse("2006-01", day[:7])
	if err != nil {
		return nil, err
	}
	id, _ := ctx.Value(mcpKey{}).(mcpIdentity)
	n := 2
	if id.insights {
		n = 6
	}
	data, err := a.wealthHistory(ctx, uid, month, n)
	if err != nil {
		return nil, err
	}
	months := data["monate"].([]object)
	prev, now := months[n-2], months[n-1]
	out := object{"datum": day, "vergleichsmonat": prev["monat"], "veraenderung_cent": nil}
	left, knownLeft := prev["eigenes_vermoegen_cent"].(int64)
	right, knownRight := now["eigenes_vermoegen_cent"].(int64)
	if knownLeft && knownRight && prev["konten_mit_saldo"] == now["konten_mit_saldo"] &&
		prev["konten_ohne_saldo"] == 0 && now["konten_ohne_saldo"] == 0 && prev["aeltere_salden"] == 0 && now["aeltere_salden"] == 0 {
		out["veraenderung_cent"] = right - left
	}
	var payments int
	err = a.db.QueryRowContext(ctx, `select count(*) `+ledger+` where b.uid=? and b.day=? and b.original=0
 and b.amount<0 and coalesce(e.transfer,b.transfer,0)=0`, uid, day).Scan(&payments)
	if err != nil {
		return nil, err
	}
	out["ausgaenge"] = payments
	if id.insights {
		var series []object
		for _, m := range months {
			series = append(series, object{"monat": m["monat"], "wert_cent": m["eigenes_vermoegen_cent"], "vollstaendig": m["konten_ohne_saldo"] == 0 && m["aeltere_salden"] == 0 && m["eigenes_vermoegen_cent"] != nil, "konten": m["konten_mit_saldo"]})
		}
		out["verlauf"] = series
		// Same counterparty, account and category, one debit in each of three complete months.
		// Compare only stable prior amounts to limit incidental purchases.
		var cheaper, fees int64
		err = a.db.QueryRowContext(ctx, "with charges as (select b.acct, lower(trim(coalesce(e.party,b.party,''))) payee, coalesce(e.category,b.category,'') category, substr(b.day,1,7) m, -sum(b.amount) cost "+mcpLedger+
			" where b.uid=? and "+mcpPosted+" and b.day>=? and b.day<? and b.amount<0 group by 1,2,3,4 having count(*)=1), pairs as (select sum(case when m=? then cost else 0 end) recent, max(case when m!=? then cost end) prior, min(case when m!=? then cost end) base from charges where payee!='' group by acct,payee,category having count(*)=3) select coalesce(sum(prior-recent),0) from pairs where prior=base and recent<prior", uid, month.AddDate(0, -3, 0).Format(time.DateOnly), month.Format(time.DateOnly), prev["monat"], prev["monat"], prev["monat"]).Scan(&cheaper)
		if err != nil {
			return nil, err
		}
		err = a.db.QueryRowContext(ctx, "select coalesce(sum(b.amount),0) "+mcpLedger+" where b.uid=? and "+mcpPosted+" and b.amount>0 and b.day between ? and ? and ("+
			"lower(coalesce(e.category,b.category,'')||' '||coalesce(d.purpose,'')) like '%artikelhonorar%' or lower(coalesce(e.category,b.category,'')||' '||coalesce(d.purpose,'')) like '%autorenhonorar%' or lower(coalesce(e.category,b.category,'')||' '||coalesce(d.purpose,'')) like '%fachartikel%')", uid, month.Format(time.DateOnly), day).Scan(&fees)
		if err != nil {
			return nil, err
		}
		out["guenstiger_cent"] = cheaper
		out["honorar_cent"] = fees
	}
	return out, nil
}
