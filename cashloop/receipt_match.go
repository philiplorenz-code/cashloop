package main

import "database/sql"

// Match only degree-one pairs across the eligible receipts and unclaimed
// bank bookings of this user. The import and match share a write transaction.
const matchReceipts = `
with eligible as (
 select r.id, json_extract(r.content,'$.day') as day, json_extract(r.content,'$.total') as total
 from receipts r join users u on u.id=r.uid
 where r.uid=?1 and r.booking is null
 and (json_extract(r.content,'$.matchMode')='auto' or
      (json_extract(r.content,'$.matchMode') is null and json_extract(r.content,'$.reviewed')=1))
 and not exists(select 1 from json_each(u.prefs,'$.cashIds') c where c.value=r.id)
), matches as (
 select r.id as receipt, b.id as booking,
        count(*) over(partition by r.id) as candidates,
        count(*) over(partition by b.id) as contenders
 from eligible r join bookings b on b.uid=?1 and b.amount=-r.total
 and b.day between date(r.day,'-3 days') and date(r.day,'+3 days')
 and b.day<=?2 and r.day<=?2 and r.total>0 and b.original=0 and b.parent is null
 left join edits e on e.uid=b.uid and e.id=b.id
 where coalesce(e.transfer,b.transfer,0)=0
 and not exists(select 1 from receipts linked where linked.uid=?1 and linked.booking=b.id)
), pairs as materialized (
 select receipt,booking from matches where candidates=1 and contenders=1
)
update receipts set
 booking=(select booking from pairs where receipt=receipts.id),
 content=json_set(content,'$.matchMode','auto','$.matchedAt',strftime('%Y-%m-%dT%H:%M:%SZ','now'))
 where uid=?1 and id in (select receipt from pairs)`

func autoMatchReceipts(tx *sql.Tx, uid int) error {
	_, err := tx.Exec(matchReceipts, uid, today())
	return err
}

func (a *app) matchExistingReceipts() error {
	rows, err := a.db.Query("select distinct uid from receipts where booking is null")
	if err != nil {
		return err
	}
	defer rows.Close()
	var ids []int
	for rows.Next() {
		var uid int
		if err := rows.Scan(&uid); err != nil {
			return err
		}
		ids = append(ids, uid)
	}
	if err = rows.Err(); err != nil {
		return err
	}
	rows.Close()
	for _, uid := range ids {
		if err = a.write(func(tx *sql.Tx) error { return autoMatchReceipts(tx, uid) }); err != nil {
			return err
		}
	}
	return nil
}
