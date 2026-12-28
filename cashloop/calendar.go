package main

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"time"
)

// An absent quarter means "check the notice". Zero is a confirmed suspension.
type taxQuarter struct {
	Day   string `json:"day,omitempty"`
	Cents *int64 `json:"cents,omitempty"`
}
type calendarOptions struct {
	Tax           bool                  `json:"tax"`
	CorpusChristi bool                  `json:"corpusChristi"`
	Quarters      map[string]taxQuarter `json:"quarters"`
	Amounts       bool                  `json:"amounts"`
	History       bool                  `json:"history"`
}
type calendarConfig struct {
	calendarOptions
	Rev    int       `json:"rev"`
	Active bool      `json:"active"`
	Dates  []taxDate `json:"dates"`
}
type taxDate struct {
	Key      string `json:"key"`
	Standard string `json:"standard"`
	taxQuarter
}

// Gregorian Easter, Meeus/Jones/Butcher. Only Pentecost Monday and
// Corpus Christi can intersect the four regular German ESt dates.
func easterSunday(y int) time.Time {
	a, b, c := y%19, y/100, y%100
	d, e := b/4, b%4
	f := (b + 8) / 25
	g := (b - f + 1) / 3
	h := (19*a + b - d - g + 15) % 30
	i, k := c/4, c%4
	l := (32 + 2*e + 2*i - h - k) % 7
	m := (a + 11*h + 22*l) / 451
	n := h + l - 7*m + 114
	return time.Date(y, time.Month(n/31), n%31+1, 0, 0, 0, 0, time.UTC)
}
func advanceDate(year, q int, corpus bool) string {
	d := time.Date(year, time.Month(q*3), 10, 0, 0, 0, 0, time.UTC)
	easter := easterSunday(year)
	for d.Weekday() == time.Saturday || d.Weekday() == time.Sunday || d.Equal(easter.AddDate(0, 0, 50)) || (corpus && d.Equal(easter.AddDate(0, 0, 60))) {
		d = d.AddDate(0, 0, 1)
	}
	return d.Format(time.DateOnly)
}
func (c *calendarConfig) schedule(year int) {
	c.Dates = nil
	for y := year - 2; y <= year+5; y++ {
		for q := 1; q <= 4; q++ {
			key := fmt.Sprintf("%d-Q%d", y, q)
			standard := advanceDate(y, q, c.CorpusChristi)
			v := c.Quarters[key]
			if v.Day == "" {
				v.Day = standard
			}
			c.Dates = append(c.Dates, taxDate{key, standard, v})
		}
	}
}
func readCalendar(db queryer, uid int) (calendarConfig, error) {
	var c calendarConfig
	var raw string
	err := db.QueryRow("select rev,config,feed_hash is not null from calendar_settings where uid=?", uid).Scan(&c.Rev, &raw, &c.Active)
	if err != nil && err != sql.ErrNoRows {
		return c, err
	}
	if err == nil {
		if err = json.Unmarshal([]byte(raw), &c.calendarOptions); err != nil {
			return c, err
		}
	}
	c.schedule(time.Now().In(berlin).Year())
	return c, nil
}
func calendarAction(r *request) (any, error) {
	var in struct {
		Rev     *int             `json:"rev"`
		Options *calendarOptions `json:"options"`
	}
	if r.decode(&in) != nil || in.Rev == nil {
		return nil, invalid
	}
	var link string
	var c calendarConfig
	err := r.write(func(tx *sql.Tx) error {
		var err error
		c, err = readCalendar(tx, r.uid)
		if err != nil {
			return err
		}
		if *in.Rev != c.Rev {
			return problem{409, "Kalender wurde geändert. Bitte neu laden."}
		}
		switch r.PathValue("action") {
		case "settings", "issue":
			if in.Options == nil && r.PathValue("action") == "issue" {
				link = token()
				break
			}
			if in.Options == nil || len(in.Options.Quarters) > 400 {
				return invalid
			}
			for key, v := range in.Options.Quarters {
				var y, q int
				if _, e := fmt.Sscanf(key, "%d-Q%d", &y, &q); e != nil || y < 2000 || y > 2199 || q < 1 || q > 4 || key != fmt.Sprintf("%d-Q%d", y, q) {
					return invalid
				}
				if v.Cents != nil && (*v.Cents < 0 || *v.Cents > 1e12) {
					return invalid
				}
				if v.Day != "" {
					d, e := time.Parse(time.DateOnly, v.Day)
					if e != nil || d.Year() != y {
						return bad("Bitte ein gültiges Datum im Steuerjahr wählen.")
					}
				}
			}
			c.calendarOptions = *in.Options
			if r.PathValue("action") == "issue" {
				link = token()
			}
		case "revoke":
			if in.Options != nil {
				return invalid
			}
		default:
			return invalid
		}
		raw, err := json.Marshal(c.calendarOptions)
		if err != nil {
			return err
		}
		_, err = tx.Exec(`insert into calendar_settings(uid,rev,config) values(?,1,?)
 on conflict(uid) do update set config=excluded.config,rev=rev+1`, r.uid, string(raw))
		if err != nil {
			return err
		}
		if r.PathValue("action") != "settings" {
			var hash any
			if link != "" {
				hash = digest(link)
			}
			if _, err = tx.Exec("update calendar_settings set feed_hash=? where uid=?", hash, r.uid); err != nil {
				return err
			}
		}
		c, err = readCalendar(tx, r.uid)
		return err
	})
	if err != nil {
		return nil, err
	}
	out := object{"calendar": c}
	if link != "" {
		out["url"] = r.site + "/ical/" + link + ".ics"
	}
	return out, nil
}
