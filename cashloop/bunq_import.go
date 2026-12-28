package main

import (
	"database/sql"
	"encoding/json"
)

// Keep the bank ID even when Finanzguru supplies a richer version of a payment.
// A unique target prevents two identical payments matching one XLSX row.
const bunqLedger = `create table if not exists bunq_links(
 uid integer not null, source text not null, target text not null,
 primary key(uid,source), unique(uid,target)) without rowid`

func insertBunq(tx *sql.Tx, uid int, entries []booking) (int, error) {
	if _, e := tx.Exec(bunqLedger); e != nil {
		return 0, e
	}
	if _, e := tx.Exec("create index if not exists bunq_match on bookings(uid,acct,day,amount) where parent is null"); e != nil {
		return 0, e
	}
	var last int64
	if e := tx.QueryRow("select coalesce(max(rowid),0) from bookings").Scan(&last); e != nil {
		return 0, e
	}
	details, e := tx.Prepare(insertDetails)
	if e != nil {
		return 0, e
	}
	defer details.Close()
	for _, b := range entries {
		res, e := tx.Exec("insert or ignore into bunq_links values(?,?,?)", uid, b.id, b.id)
		if e != nil {
			return 0, e
		}
		n, e := res.RowsAffected()
		if e != nil {
			return 0, e
		}
		if n == 0 {
			continue
		}
		if _, e = tx.Exec(upsert, uid, b.id, b.day, b.acct, b.account, b.amount, nil, b.party, b.category, b.transfer, nil); e != nil {
			return 0, e
		}
		if _, e = saveDetails(details, uid, b); e != nil {
			return 0, e
		}
	}
	if e = reconcileBunq(tx, uid); e != nil {
		return 0, e
	}
	if _, e = tx.Exec(applyRules, uid, last); e != nil {
		return 0, e
	}
	if e = autoMatchReceipts(tx, uid); e != nil {
		return 0, e
	}
	var added int
	e = tx.QueryRow("select count(*) from bookings where uid=? and rowid>?", uid, last).Scan(&added)
	return added, e
}

func reconcileBunq(tx *sql.Tx, uid int) error {
	if _, e := tx.Exec(bunqLedger); e != nil {
		return e
	}
	rows, e := tx.Query(`select l.source,x.id from bunq_links l
 join bookings b on b.uid=l.uid and b.id=l.source
 join booking_details d on d.uid=b.uid and d.id=b.id
 join bookings x on x.uid=b.uid and x.acct=b.acct and x.day=b.day and x.amount=b.amount and x.parent is null
 join booking_details dx on dx.uid=x.uid and dx.id=x.id
 where l.uid=? and l.source=l.target
 and not exists(select 1 from bunq_links t where t.uid=x.uid and t.target=x.id)
 and ((d.counter_acct<>'' and dx.counter_acct=d.counter_acct)
 or (b.party<>'Ohne Name' and lower(trim(b.party))=lower(trim(x.party))
 and (d.counter_acct='' or dx.counter_acct='')))
 order by l.source,x.id`, uid)
	if e != nil {
		return e
	}
	defer rows.Close()
	seen := map[string]bool{}
	var pairs [][2]string
	for rows.Next() {
		var src, dst string
		if e = rows.Scan(&src, &dst); e != nil {
			return e
		}
		if !seen[src] && !seen[dst] {
			pairs = append(pairs, [2]string{src, dst})
			seen[src], seen[dst] = true, true
		}
	}
	if e = rows.Err(); e != nil {
		return e
	}
	if len(pairs) > 0 {
		var raw string
		if e = tx.QueryRow("select prefs from users where id=?", uid).Scan(&raw); e != nil {
			return e
		}
		var prefs object
		if e = json.Unmarshal([]byte(raw), &prefs); e != nil {
			return e
		}
		replacements := map[string]string{}
		for _, p := range pairs {
			replacements[p[0]] = p[1]
		}
		changed := false
		docs, _ := prefs["links"].(map[string]any)
		for k, v := range docs {
			if id, _ := v.(string); replacements[id] != "" {
				docs[k] = replacements[id]
				changed = true
			}
		}
		bills, _ := prefs["invoices"].([]any)
		for _, bill := range bills {
			b, _ := bill.(map[string]any)
			links, _ := b["links"].([]any)
			for i, v := range links {
				if id, _ := v.(string); replacements[id] != "" {
					links[i] = replacements[id]
					changed = true
				}
			}
		}
		if changed {
			updated, err := json.Marshal(prefs)
			if err != nil {
				return err
			}
			if _, e = tx.Exec("update users set prefs=?,rev=rev+1 where id=?", string(updated), uid); e != nil {
				return e
			}
		}
	}
	for _, pair := range pairs {
		src, dst := pair[0], pair[1]
		for _, stmt := range []string{
			"update bunq_links set target=? where uid=? and source=?",
			"update edits set id=? where uid=? and id=?",
			"update receipts set booking=? where uid=? and booking=?",
		} {
			if _, e = tx.Exec(stmt, dst, uid, src); e != nil {
				return e
			}
		}
		if _, e = tx.Exec("delete from bookings where uid=? and id=?", uid, src); e != nil {
			return e
		}
	}
	return nil
}
