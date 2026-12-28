package main

import (
	"context"
	"log/slog"
	"slices"
	"strings"
	"time"
)

func (a *app) healthScheduler(ctx context.Context) {
	ticker := time.NewTicker(15 * time.Minute)
	defer ticker.Stop()
	for {
		now := time.Now().In(berlin)
		err := a.checkProfiles(ctx, now)
		if err != nil {
			a.metrics.errors.Set(1)
			a.metrics.logger.Log(ctx, slog.LevelError, "health_check", "event", "health_check", "outcome", "failed")
		} else {
			a.metrics.errors.Set(0)
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}
func (a *app) checkProfiles(ctx context.Context, now time.Time) error {
	rows, e := a.db.QueryContext(ctx, "select id from users where id>0")
	if e != nil {
		return e
	}
	var users []int
	for rows.Next() {
		var id int
		if e = rows.Scan(&id); e != nil {
			rows.Close()
			return e
		}
		users = append(users, id)
	}
	if e = rows.Err(); e != nil {
		return e
	}
	counts, oldest, flags := map[string]int{}, map[string]int64{}, map[string]bool{}
	var failed error
	for _, uid := range users {
		h, err := a.healthReport(ctx, uid, now)
		if err != nil {
			failed = err
			continue
		}
		for _, k := range qualityKeys {
			if n, ok := h.Quality[k]; ok {
				counts[k] += n
			}
			flags[k] = flags[k] || slices.Contains(h.Alerts, k)
			if stamp, ok := h.Last[k]; ok {
				if old, exists := oldest[k]; !exists || stamp < old {
					oldest[k] = stamp
				}
			}
		}
		if h.Push && now.Hour() >= 8 && now.Hour() < 21 {
			if err = a.healthPush(ctx, uid, h.Alerts); err != nil {
				failed = err
			}
		}
	}
	for _, k := range qualityKeys {
		if n, ok := counts[k]; ok {
			a.metrics.quality.WithLabelValues(k).Set(float64(n))
		} else {
			a.metrics.quality.DeleteLabelValues(k)
		}
		flag := 0.
		if flags[k] {
			flag = 1
		}
		a.metrics.flagged.WithLabelValues(k).Set(flag)
		if stamp, ok := oldest[k]; ok {
			a.metrics.age.WithLabelValues(k).Set(float64(stamp))
		} else {
			a.metrics.age.DeleteLabelValues(k)
		}
	}
	if failed == nil {
		a.metrics.checked.Set(float64(now.Unix()))
	}
	return failed
}

// One generic message per device for new alert types. Do not mark failed sends.
func (a *app) healthPush(ctx context.Context, uid int, alerts []string) error {
	rows, e := a.db.QueryContext(ctx, `select id,origin,sealed,coalesce(active,'') from push_devices left join health_sent on device=id where uid=?`, uid)
	if e != nil {
		return e
	}
	type device struct {
		pushRecipient
		previous string
	}
	var devices []device
	for rows.Next() {
		var d device
		if e = rows.Scan(&d.id, &d.origin, &d.sealed, &d.previous); e != nil {
			rows.Close()
			return e
		}
		devices = append(devices, d)
	}
	if e = rows.Err(); e != nil {
		return e
	}
	slices.Sort(alerts)
	active := strings.Join(alerts, ",")
	var failed error
	for _, d := range devices {
		if active == d.previous {
			continue
		}
		old := strings.Split(d.previous, ",")
		if slices.ContainsFunc(alerts, func(k string) bool { return !slices.Contains(old, k) }) {
			ok, err := a.deliverPush(ctx, d.pushRecipient, "health")
			if !ok {
				if err != nil {
					failed = err
				}
				continue
			}
		}
		if _, err := a.db.ExecContext(ctx, "insert or replace into health_sent select id,? from push_devices where uid=? and id=? and sealed=?", active, uid, d.id, d.sealed); err != nil {
			failed = err
		}
	}
	return failed
}
