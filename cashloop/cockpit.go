package main

import (
	"context"
	"time"
)

// The dedicated client cannot select arbitrary dates or fetch balances, parties or accounts.
func (a *app) cockpitSummary(ctx context.Context, uid int, _ noInput) (object, error) {
	day := today()
	month, err := time.Parse("2006-01", day[:7])
	if err != nil {
		return nil, err
	}
	data, err := a.wealthHistory(ctx, uid, month, 2)
	if err != nil {
		return nil, err
	}
	months := data["monate"].([]object)
	prev, now := months[0], months[1]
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
	return out, nil
}
