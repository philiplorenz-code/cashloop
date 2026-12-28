package main

import (
	"bufio"
	"context"
	"database/sql"
	"encoding/json"
	"slices"
	"strconv"
)

type database interface {
	QueryRow(string, ...any) *sql.Row
	Exec(string, ...any) (sql.Result, error)
}

const ledger = `from bookings b join users u on u.id=b.uid
 left join edits e on b.uid=e.uid and b.id=e.id`

// Use the original payer for stable matching across display name corrections.
// The bank date stays authoritative for balances, receipts and future payments.
const salarySource = `case when b.amount>0 and b.original=0
 and coalesce(e.transfer,b.transfer)=0 and substr(b.day,9,2)>='20'
 and lower(trim(coalesce(e.category,b.category))) in ('lohn / gehalt','lohn/gehalt','gehalt','lohn')
 then b.party end`

const budgetMonth = `case when (` + salarySource + `) is not null and b.party in
 (select value from json_each(u.prefs,'$.nextMonthSalary'))
 then strftime('%Y-%m',b.day,'start of month','+1 month')
 else substr(b.day,1,7) end`

const entryFields = `select json_object('id',b.id,'day',b.day,'acct',b.acct,'account',b.account,
 'salarySource',` + salarySource + `,'budgetMonth',` + budgetMonth + `,
 'amount',b.amount,'balance',b.balance,'party',coalesce(e.party,b.party),
 'category',coalesce(e.category,b.category),'role',coalesce(e.role,'Privat'),
 'transfer',coalesce(e.transfer,b.transfer),'parent',b.parent,'original',b.original,
 'bank',coalesce(d.bank,''),'kind',coalesce(d.kind,''),'cadence',coalesce(d.cadence,''),
 'contract',coalesce(d.contract,''),'counterAcct',coalesce(d.counter_acct,''),'purpose',coalesce(d.purpose,''))
 ` + ledger + ` left join booking_details d on b.uid=d.uid and b.id=d.id
 where b.uid=?`
const entries = entryFields + ` order by b.day,b.rowid`

func state(r *request) (any, error) {
	// A deferred read transaction keeps the snapshot consistent without locking out writers.
	conn, err := r.db.Conn(r.Context())
	if err != nil {
		return nil, err
	}
	defer conn.Close()
	if _, err = conn.ExecContext(r.Context(), "BEGIN"); err != nil {
		return nil, err
	}
	defer conn.ExecContext(context.Background(), "ROLLBACK")
	q := reader{conn, r.Context()}
	var name, prefs string
	var admin, upload bool
	var rev int
	if err = q.QueryRow("select name,admin,upload is not null,rev,prefs from users where id=?", r.uid).Scan(&name, &admin, &upload, &rev, &prefs); err != nil {
		return nil, err
	}
	connections, err := r.status(q)
	if err != nil {
		return nil, err
	}
	s := object{"uid": r.uid, "today": today(), "name": name, "admin": admin, "upload": upload, "users": []string{}, "prefs": json.RawMessage(prefs), "rev": rev, "connections": connections}
	cal, err := readCalendar(q, r.uid)
	if err != nil {
		return nil, err
	}
	s["calendar"] = cal
	if box, e := mailboxConfig(); admin && e == nil && box.Address == connections["verified"] {
		s["taxFirm"] = box.Firm
		s["taxFollowText"] = taxFollowText
	}
	desk, err := r.loadTax(q, r.uid)
	if err != nil {
		return nil, err
	}
	next := ""
	for _, v := range desk.Cases {
		if v.Owner != "Erledigt" && v.Due != "" && (next == "" || v.Due < next) {
			next = v.Due
			s["taxNext"] = object{"ID": v.ID, "Title": v.Title, "Due": v.Due}
		}
	}
	if admin {
		var users string
		if err = q.QueryRow("select json_group_array(name) from users").Scan(&users); err != nil {
			return nil, err
		}
		s["users"] = json.RawMessage(users)
	}
	for k, query := range map[string]string{
		"snapshots": `select json_group_array(json_object('acct',acct,'account',account,'day',day,'bank','bunq','balance',balance)) from (select * from bank_snapshots where uid=? order by day)`,
		"rules":     `select json_group_array(json_object('id',rowid,'source',source,'party',party,'category',category,'role',role)) from rules where uid=?`,
		"imports":   `select json_group_array(json_object('stamp',stamp,'count',count,'added',added)) from (select stamp,count,added from imports where uid=? order by rowid desc limit 20)`,
		"receipts":  `select json_group_array(json_set(content,'$.id',id,'$.booking',booking)) from (select id,content,booking from receipts where uid=? order by rowid desc)`,
	} {
		var raw string
		if err = q.QueryRow(query, r.uid).Scan(&raw); err != nil {
			return nil, err
		}
		s[k] = json.RawMessage(raw)
	}
	head, err := json.Marshal(s)
	if err != nil {
		return nil, err
	}
	rows, err := conn.QueryContext(r.Context(), entries, r.uid)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	// Stream one booking at a time instead of retaining a second copy of the full history.
	r.w.Header().Set("Content-Type", "application/json")
	out := bufio.NewWriterSize(r.w, 32768)
	out.Write(head[:len(head)-1])
	out.WriteString(`,"bookings":[`)
	first := true
	for rows.Next() {
		var row string
		if rows.Scan(&row) != nil {
			return nil, nil
		}
		if !first {
			out.WriteByte(',')
		}
		first = false
		if _, e := out.WriteString(row); e != nil {
			return nil, nil
		}
	}
	if rows.Err() == nil {
		out.WriteString("]}")
		out.Flush()
	}
	return nil, nil
}

type reader struct {
	conn *sql.Conn
	ctx  context.Context
}

func (q reader) QueryRow(query string, args ...any) *sql.Row {
	return q.conn.QueryRowContext(q.ctx, query, args...)
}

type queryer interface{ QueryRow(string, ...any) *sql.Row }

func prefs(r *request) (any, error) {
	var b struct {
		Rev   *int
		Prefs json.RawMessage
	}
	if r.decode(&b) != nil || b.Rev == nil || len(b.Prefs) == 0 || b.Prefs[0] != '{' {
		return nil, bad("Einstellungen ungültig.")
	}
	var ownership struct{ Ownership map[string]ownershipRule }
	if json.Unmarshal(b.Prefs, &ownership) != nil {
		return nil, invalid
	}
	for _, rule := range ownership.Ownership {
		if rule.BPS < 0 || rule.BPS > 10000 || len(rule.Purpose) > 320 {
			return nil, invalid
		}
	}
	if len(b.Prefs) > 500000 {
		return nil, bad("Einstellungen zu groß.")
	}
	res, err := r.db.Exec("update users set prefs=?,rev=rev+1 where id=? and rev=?", string(b.Prefs), r.uid, *b.Rev)
	if err != nil {
		return nil, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return nil, problem{409, "Anderes Fenster hat Änderungen gespeichert. Bitte neu laden."}
	}
	return object{"rev": *b.Rev + 1}, nil
}

func edit(r *request) (any, error) {
	var b struct {
		Role, Category, Party string
		Transfer              *bool
		All, Future           bool
	}
	if r.decode(&b) != nil || !slices.Contains([]string{"Privat", "Kunde", "Lieferant"}, b.Role) || !valid(b.Category, 180) || !valid(b.Party, 240) || b.Transfer == nil {
		return nil, invalid
	}
	id := r.PathValue("key")
	var count int64
	err := r.write(func(tx *sql.Tx) error {
		var source string
		e := tx.QueryRow("select party from bookings where uid=? and id=?", r.uid, id).Scan(&source)
		if e == sql.ErrNoRows {
			return problem{404, "Buchung fehlt."}
		}
		if e != nil {
			return e
		}
		if b.Future {
			if _, e = tx.Exec("insert or replace into rules values(?,?,?,?,?,?)", r.uid, source, b.Role, b.Category, *b.Transfer, b.Party); e != nil {
				return e
			}
		}
		res, e := tx.Exec(`insert or replace into edits select uid,id,?,?,?,? from bookings
   where uid=? and (id=? or (? and party=?))`, b.Role, b.Category, *b.Transfer, b.Party, r.uid, id, b.All, source)
		if e != nil {
			return e
		}
		count, e = res.RowsAffected()
		return e
	})
	return object{"count": count}, err
}

func removeRule(r *request) (any, error) {
	id, err := strconv.Atoi(r.PathValue("key"))
	if err != nil {
		return nil, invalid
	}
	_, err = r.db.Exec("delete from rules where rowid=? and uid=?", id, r.uid)
	return object{}, err
}
