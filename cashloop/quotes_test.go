package main

import (
	"context"
	"errors"
	"testing"
)

func TestMarketScope(t *testing.T) {
	c := setup(t)
	c.call("/api/market", nil, 401)
	c.signup("investor", "", 200)
	_, err := c.db.Exec(`update users set prefs='{"portfolio":{"trades":[{"symbol":"BTC"},{"symbol":"BTC"},{"symbol":"bad/path"}]}}'`)
	if err != nil {
		t.Fatal(err)
	}
	fixture := func(ctx context.Context, id string) (marketQuote, error) {
		return marketQuote{Currency: "EUR", Prices: map[string]float64{"2026-01-02": 12}}, nil
	}
	for _, id := range []string{"BTC", "ETH"} {
		if err := c.cacheQuote(context.Background(), id, fixture); err != nil {
			t.Fatal(err)
		}
	}
	_, _ = c.db.Exec("update market_cache set fetched=fetched-60")
	if err := c.cacheQuote(context.Background(), "BTC", func(context.Context, string) (marketQuote, error) { return marketQuote{}, errors.New("offline") }); err != nil {
		t.Fatal(err)
	}
	result := c.call("/api/market", nil, 200)
	q := result["quotes"].(map[string]any)
	if q["BTC"] == nil || len(q) != 1 || len(result["failed"].([]any)) != 1 {
		t.Fatal("cache scope or stale fallback")
	}
	_, _ = c.db.Exec(`update users set prefs=json_set(prefs,'$.portfolio.offline',json('true'))`)
	if c.call("/api/market", object{}, 200)["count"] != float64(0) {
		t.Fatal("offline")
	}
}
