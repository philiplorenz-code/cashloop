package main

import (
	"context"
	"encoding/json"
	"net/http"
	"regexp"
	"time"
)

var marketID = regexp.MustCompile("^(?:[A-Z]{2}[A-Z0-9]{9}[0-9]|[A-Z0-9]{2,9})$")

// Only public instrument identifiers leave the server. No portfolio holdings,
// names, transaction dates or quantities are sent to data providers.
func (a *app) portfolioIDs(uid int) ([]string, error) {
	var raw string
	if err := a.db.QueryRow("select prefs from users where id=?", uid).Scan(&raw); err != nil {
		return nil, err
	}
	var v struct {
		Portfolio struct {
			Offline bool
			Trades  []struct{ Symbol string }
		}
	}
	if err := json.Unmarshal([]byte(raw), &v); err != nil {
		return nil, err
	}
	if v.Portfolio.Offline {
		return nil, nil
	}
	seen := map[string]bool{}
	ids := []string{}
	add := func(id string) {
		if marketID.MatchString(id) && !seen[id] && len(ids) < 100 {
			ids = append(ids, id)
			seen[id] = true
		}
	}
	for i := len(v.Portfolio.Trades) - 1; i >= 0; i-- {
		add(v.Portfolio.Trades[i].Symbol)
	}

	return ids, nil
}

func (a *app) quotesFor(uid int, manual bool) (object, error) {
	ids, err := a.portfolioIDs(uid)
	if err != nil {
		return nil, err
	}
	quotes := map[string]json.RawMessage{}
	failed := []string{}
	now := time.Now().Unix()
	pending := 0
	var latest int64
	for _, id := range ids {
		var fetched, tried int64
		var raw string
		if err := a.db.QueryRow("select coalesce(max(fetched),0),coalesce(max(tried),0),coalesce(max(payload),'') from market_cache where symbol=?", id).Scan(&fetched, &tried, &raw); err != nil {
			return nil, err
		}
		if raw != "" {
			quotes[id] = json.RawMessage(raw)
		}
		if tried > fetched {
			failed = append(failed, id)
		}
		if fetched > latest {
			latest = fetched
		}
		ttl := int64(6 * 3600)
		if tried > fetched {
			ttl = 1800
		}
		if manual {
			ttl = 300
		}
		if now-tried >= ttl && a.quoteQueue != nil {
			a.quoteMu.Lock()
			if !a.queued[id] {
				select {
				case a.quoteQueue <- id:
					a.queued[id] = true
				default:
				}
			}
			a.quoteMu.Unlock()
		}
		a.quoteMu.Lock()
		if a.queued[id] {
			pending++
		}
		a.quoteMu.Unlock()
	}
	return object{"uid": uid, "quotes": quotes, "failed": failed, "pending": pending, "updated": latest, "count": len(ids)}, nil
}
func marketData(r *request) (any, error) {
	return r.quotesFor(r.uid, r.Method == http.MethodPost)
}
func (a *app) cacheQuote(ctx context.Context, id string, lookup func(context.Context, string) (marketQuote, error)) error {
	ctx, cancel := context.WithTimeout(ctx, 45*time.Second)
	defer cancel()
	q, err := lookup(ctx, id)
	if ctx.Err() != nil && ctx.Err() != context.DeadlineExceeded {
		return ctx.Err()
	}
	payload, e := json.Marshal(q)
	if err != nil || e != nil || q.Currency != "EUR" || len(q.Prices) == 0 || len(payload) > 512000 {
		_, e = a.db.Exec("insert into market_cache(symbol,tried) values(?,unixepoch()) on conflict(symbol) do update set tried=unixepoch()", id)
		return e
	}
	_, e = a.db.Exec("insert or replace into market_cache(symbol,tried,fetched,payload) values(?,unixepoch(),unixepoch(),?)", id, string(payload))
	return e
}
func (a *app) startMarkets(ctx context.Context) {
	a.quoteQueue = make(chan string, 256)
	a.queued = map[string]bool{}
	for range 2 {
		go func() {
			for {
				select {
				case <-ctx.Done():
					return
				case id := <-a.quoteQueue:
					_ = a.cacheQuote(ctx, id, marketLookup)
					a.quoteMu.Lock()
					delete(a.queued, id)
					a.quoteMu.Unlock()
					select {
					case <-ctx.Done():
						return
					case <-time.After(450 * time.Millisecond):
					}
				}
			}
		}()
	}
	go func() {
		ticker := time.NewTicker(30 * time.Minute)
		defer ticker.Stop()
		for {
			rows, e := a.db.QueryContext(ctx, "select id from users where json_type(prefs,'$.portfolio')='object'")
			if e == nil {
				var users []int
				for rows.Next() {
					var id int
					if rows.Scan(&id) == nil {
						users = append(users, id)
					}
				}
				rows.Close()
				for _, id := range users {
					if ctx.Err() != nil {
						return
					}
					_, _ = a.quotesFor(id, false)
				}
				_, _ = a.db.ExecContext(ctx, "delete from market_cache where tried<unixepoch()-2592000")
			}
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
			}
		}
	}()
}
