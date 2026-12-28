package main

import (
	"context"
	"io"
	"net/http"
	"strings"
	"testing"
)

type marketTransport func(*http.Request) string

func (f marketTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	body := f(r)
	code := http.StatusOK
	if body == "" {
		code = http.StatusNotFound
	}
	return &http.Response{StatusCode: code, Body: io.NopCloser(strings.NewReader(body))}, nil
}

func mockMarket(t *testing.T, f marketTransport) {
	t.Helper()
	old := marketClient.Transport
	marketClient.Transport = f
	t.Cleanup(func() { marketClient.Transport = old })
}

func TestMarketETF(t *testing.T) {
	mockMarket(t, func(r *http.Request) string {
		switch r.URL.Path {
		case "/v1/finance/search":
			if r.URL.Query().Get("q") != "XX1234567890" {
				t.Fatalf("unexpected symbol: %s", r.URL)
			}
			return `{"quotes":[{"symbol":"ABCD.L","quoteType":"ETF"}]}`
		case "/de/etf-profile.html":
			return `<span data-testid="etf-profile-header_isin-value">XX1234567890</span>
 <h1 data-testid="etf-profile-header_etf-name">Example &amp; Co</h1>
 <div data-testid="etf-profile-header_ter-value">0,27% p.a.</div>
 <td data-testid="tl_etf-basics_value_fund-provider">Issuer</td>
 <td data-testid="etf-trade-data-panel_row-xetr_listing">XETRA</td>
 <td data-testid="etf-trade-data-panel_row-xetr_trade-currency">EUR</td>
 <td data-testid="etf-trade-data-panel_row-xetr_ticker">ABCD</td>
 <tr><td><a data-testid="tl_etf-holdings_top-holdings_link_name"><span>Test &amp; Co.</span></a></td><td><span data-testid="tl_etf-holdings_top-holdings_value_percentage">5,50%</span></td></tr>
 <tr><td data-testid="tl_etf-holdings_countries_value_name">Japan</td><td><span data-testid="tl_etf-holdings_countries_value_percentage">4,45%</span></td></tr>`
		case "/api/etfs/XX1234567890/performance-chart":
			q := r.URL.Query()
			if q.Get("includeDividends") != "false" || q.Get("currency") != "EUR" || q.Get("valuesType") != "MARKET_VALUE" {
				t.Fatal("incorrect price basis")
			}
			return `{"series":[{"date":"2024-01-01","value":{"raw":12.345}},{"date":"bogus","value":{"raw":13}},{"date":"2024-01-02","value":{"raw":0}}]}`
		default:
			t.Fatalf("unexpected request %s", r.URL)
		}
		return ""
	})
	q, e := marketLookup(context.Background(), "XX1234567890")
	if e != nil || q.Currency != "EUR" || q.TER != 0.27 || q.Name != "Example & Co" || q.Issuer != "Issuer" || q.Holdings["Test & Co."] != 5.5 || q.Countries["Japan"] != 4.45 || q.Exchange != "XETRA" || q.Ticker != "ABCD" || len(q.Prices) != 1 || q.Prices["2024-01-01"] != 12.345 {
		t.Fatal(q, e)
	}
}
func TestMarketHistoricalFX(t *testing.T) {
	mockMarket(t, func(r *http.Request) string {
		switch r.URL.Path {
		case "/v1/finance/search":
			return `{"quotes":[{"symbol":"DEMO","quoteType":"EQUITY","industry":"Robotics"}]}`
		case "/v8/finance/chart/DEMO":
			return `{"chart":{"result":[{"meta":{"symbol":"DEMO","currency":"USD","instrumentType":"EQUITY","exchangeTimezoneName":"America/New_York"},"timestamp":[1704067200,1704153600,1704240000,1704326400],"indicators":{"quote":[{"close":[190,200,null,210]}]},"events":{"splits":{"id":{"date":1704153600,"numerator":4,"denominator":1}}}}]}}`
		case "/v8/finance/chart/EURUSD=X":
			return `{"chart":{"result":[{"meta":{"symbol":"EURUSD=X","currency":"USD","instrumentType":"CURRENCY","exchangeTimezoneName":"UTC"},"timestamp":[1704067200,1704240000],"indicators":{"quote":[{"close":[1.25,1.05]}]}}]}}`
		}
		return ""
	})
	q, e := marketLookup(context.Background(), "XX1234567890")
	if e != nil || len(q.Prices) != 2 || q.Currency != "EUR" || q.Prices["2024-01-01"] != 160 || q.Prices["2024-01-03"] != 200 || q.Splits["2024-01-01"] != 4 || q.Industry != "Robotics" {
		t.Fatal(q, e)
	}
}
func TestMarketRejectsBadIdentifiersAndCurrency(t *testing.T) {
	mockMarket(t, func(r *http.Request) string {
		if r.URL.Path != "/v8/finance/chart/BTC-EUR" {
			t.Fatal(r.URL)
		}
		return `{"chart":{"result":[{"meta":{"symbol":"BTC-EUR","currency":"USD","instrumentType":"CRYPTOCURRENCY","exchangeTimezoneName":"UTC"},"timestamp":[1704067200],"indicators":{"quote":[{"close":[42000]}]}}]}}`
	})
	for _, v := range []string{"BTC", "../malicious", "?query=test", ""} {
		if _, e := marketLookup(context.Background(), v); e == nil {
			t.Fatal(v)
		}
	}
}
