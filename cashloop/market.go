package main

import (
	"context"
	"encoding/json"
	"errors"
	"html"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"
)

// All published prices are EUR, split-adjusted and without dividend reinvestment.
// TER and weights are in percentage points. Missing attribution is not inferred.
type marketQuote struct {
	Name         string             `json:"name"`
	Ticker       string             `json:"ticker"`
	Exchange     string             `json:"exchange"`
	Currency     string             `json:"currency"`
	Source       string             `json:"source"`
	Type         string             `json:"type"`
	Sector       string             `json:"sector,omitempty"`
	Industry     string             `json:"industry,omitempty"`
	Country      string             `json:"country,omitempty"`
	Issuer       string             `json:"issuer,omitempty"`
	Index        string             `json:"index,omitempty"`
	Focus        string             `json:"focus,omitempty"`
	Distribution string             `json:"distribution,omitempty"`
	Replication  string             `json:"replication,omitempty"`
	TER          float64            `json:"ter,omitempty"`
	Holdings     map[string]float64 `json:"holdings,omitempty"`
	Countries    map[string]float64 `json:"countries,omitempty"`
	Sectors      map[string]float64 `json:"sectors,omitempty"`
	Splits       map[string]float64 `json:"splits,omitempty"`
	Prices       map[string]float64 `json:"prices"`
}

var marketClient = &http.Client{Timeout: 7 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
var noMarket = errors.New("Keine verlässlichen EUR-Kurse verfügbar")
var marketISIN = regexp.MustCompile(`^[A-Z]{2}[A-Z0-9]{9}[0-9]$`)
var marketCrypto = regexp.MustCompile(`^[A-Z0-9]{2,9}$`)
var marketCurrency = regexp.MustCompile(`^[A-Z]{3}$`)
var marketTicker = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9.=-]{0,30}$`)

func marketRead(ctx context.Context, endpoint string) ([]byte, error) {
	const limit = 3 << 20
	for attempt := 0; attempt < 2; attempt++ {
		if attempt > 0 {
			select {
			case <-ctx.Done():
				return nil, ctx.Err()
			case <-time.After(350 * time.Millisecond):
			}
		}
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
		if err != nil {
			return nil, noMarket
		}
		req.Header.Set("User-Agent", "Mozilla/5.0 (compatible; Cashloop/1.0; private portfolio)")
		resp, err := marketClient.Do(req)
		if err != nil {
			continue
		}
		if resp.StatusCode != 200 {
			resp.Body.Close()
			if resp.StatusCode >= 500 {
				continue
			}
			return nil, noMarket
		}
		raw, err := io.ReadAll(io.LimitReader(resp.Body, limit+1))
		resp.Body.Close()
		if err == nil && len(raw) <= limit {
			return raw, nil
		}
	}
	return nil, noMarket
}

const yahooURL = "https://query1.finance.yahoo.com"
const justURL = "https://www.justetf.com"

type marketListing struct{ Symbol, QuoteType, LongName, ShortName, Sector, Industry, ExchDisp string }

func marketSearch(ctx context.Context, id string) marketListing {
	var data struct{ Quotes []marketListing }
	raw, err := marketRead(ctx, yahooURL+"/v1/finance/search?q="+url.QueryEscape(id)+"&quotesCount=5&newsCount=0&enableFuzzyQuery=false")
	if err != nil || json.Unmarshal(raw, &data) != nil {
		return marketListing{}
	}
	for _, q := range data.Quotes {
		if marketTicker.MatchString(q.Symbol) && (q.QuoteType == "ETF" || q.QuoteType == "MUTUALFUND" || q.QuoteType == "EQUITY") {
			return q
		}
	}
	return marketListing{}
}

func marketChart(ctx context.Context, ticker string) (marketQuote, error) {
	var out marketQuote
	var data struct {
		Chart struct {
			Result []struct {
				Meta       struct{ Symbol, LongName, ShortName, FullExchangeName, Currency, InstrumentType, ExchangeTimezoneName string }
				Timestamp  []int64
				Indicators struct{ Quote []struct{ Close []*float64 } }
				Events     struct {
					Splits map[string]struct {
						Date                   int64
						Numerator, Denominator float64
					}
				}
			}
		}
	}
	raw, err := marketRead(ctx, yahooURL+"/v8/finance/chart/"+url.PathEscape(ticker)+"?range=5y&interval=1d&events=splits")
	if err != nil || json.Unmarshal(raw, &data) != nil || len(data.Chart.Result) != 1 {
		return out, noMarket
	}
	c := data.Chart.Result[0]
	meta := c.Meta
	if len(c.Indicators.Quote) != 1 || len(c.Indicators.Quote[0].Close) != len(c.Timestamp) || !strings.EqualFold(meta.Symbol, ticker) {
		return out, noMarket
	}
	loc, err := time.LoadLocation(meta.ExchangeTimezoneName)
	if err != nil {
		return out, noMarket
	}
	day := func(stamp int64) string { return time.Unix(stamp, 0).In(loc).Format(time.DateOnly) }
	out = marketQuote{Name: fallback(meta.LongName, meta.ShortName), Ticker: meta.Symbol, Source: "Yahoo Finance", Exchange: meta.FullExchangeName, Currency: meta.Currency, Type: meta.InstrumentType, Prices: map[string]float64{}, Splits: map[string]float64{}}
	for i, close := range c.Indicators.Quote[0].Close {
		if close != nil && *close > 0 && *close < 1e10 && c.Timestamp[i] > 0 {
			out.Prices[day(c.Timestamp[i])] = *close
		}
	}
	for _, split := range c.Events.Splits {
		if split.Date > 0 && split.Numerator > 0 && split.Denominator > 0 {
			out.Splits[day(split.Date)] = split.Numerator / split.Denominator
		}
	}
	if len(out.Prices) == 0 {
		return marketQuote{}, noMarket
	}
	return out, nil
}

// EURxxx=X gives foreign currency units per euro. Never use a future FX rate.
func euroChart(ctx context.Context, q marketQuote) (marketQuote, error) {
	if q.Currency == "EUR" {
		return q, nil
	}
	currency, scale := q.Currency, 1.0
	if currency == "GBp" || currency == "GBX" {
		currency = "GBP"
		scale = 100
	}
	if !marketCurrency.MatchString(currency) {
		return marketQuote{}, noMarket
	}
	fx, err := marketChart(ctx, "EUR"+currency+"=X")
	if err != nil || fx.Currency != currency || fx.Type != "CURRENCY" {
		return marketQuote{}, noMarket
	}
	prices := map[string]float64{}
	for day, v := range q.Prices {
		d, _ := time.Parse(time.DateOnly, day)
		for i := 0; i <= 5; i++ {
			if rate := fx.Prices[d.AddDate(0, 0, -i).Format(time.DateOnly)]; rate > 0 {
				prices[day] = v / (scale * rate)
				break
			}
		}
	}
	if len(prices) == 0 {
		return marketQuote{}, noMarket
	}
	q.Prices = prices
	q.Source += " · " + q.Currency + " → EUR"
	q.Currency = "EUR"
	return q, nil
}

func justPrices(ctx context.Context, isin string) (map[string]float64, error) {
	now := time.Now().In(berlin)
	raw, err := marketRead(ctx, justURL+"/api/etfs/"+isin+"/performance-chart?locale=de&currency=EUR&dateFrom="+now.AddDate(-5, 0, 0).Format(time.DateOnly)+"&dateTo="+now.Format(time.DateOnly)+"&valuesType=MARKET_VALUE&reduceData=false&includeDividends=false")
	var data struct {
		Series []struct {
			Date  string
			Value struct{ Raw float64 }
		}
	}
	if err != nil || json.Unmarshal(raw, &data) != nil {
		return nil, noMarket
	}
	prices := map[string]float64{}
	for _, p := range data.Series {
		if d, e := time.Parse(time.DateOnly, p.Date); e == nil && !d.After(now) && p.Value.Raw > 0 && p.Value.Raw < 1e10 {
			prices[p.Date] = p.Value.Raw
		}
	}
	if len(prices) == 0 {
		return nil, noMarket
	}
	return prices, nil
}

var profileValue = regexp.MustCompile(`data-testid="(?:etf-profile-header_|tl_etf-basics_value_|etf-trade-data-panel_row-xetr_)([a-z-]+)"[^>]*>\s*([^<>]{1,256})<`)
var profileWeights = regexp.MustCompile(`data-testid="tl_etf-holdings_(top-holdings|countries|sectors)_(?:link_name|value_name|value_percentage)"[^>]*>\s*(?:<span>)?([^<>]{1,160})<`)
var stockField = regexp.MustCompile(`class="vallabel">\s*(Land|Sektor)\s*<div[^>]*>\s*<span[^>]*>\s*</span>\s*</div>\s*</div>\s*<div class="val bold">([^<>]{1,100})<`)
var stockName = regexp.MustCompile(`id="stock-title"[^>]*>([^<>]{1,180})<`)

func marketPercent(s string) float64 {
	v, err := strconv.ParseFloat(strings.ReplaceAll(strings.TrimSpace(strings.Split(s, "%")[0]), ",", "."), 64)
	if err == nil && v > 0 && v <= 100 {
		return v
	}
	return 0
}

func applyFundProfile(q *marketQuote, isin, body string) bool {
	fields := map[string]string{}
	for _, m := range profileValue.FindAllStringSubmatch(body, -1) {
		fields[m[1]] = strings.TrimSpace(html.UnescapeString(m[2]))
	}
	if fields["isin-value"] != isin {
		return false
	}
	q.Name = fallback(fields["etf-name"], q.Name)
	q.Type = "ETF"
	q.Country = fields["domicile-country"]
	q.Issuer = fields["fund-provider"]
	q.Index = fields["index-name"]
	q.Focus = fields["investment-focus"]
	q.Distribution = fields["distribution-policy-value"]
	q.Replication = fields["replication-value"]
	q.TER = marketPercent(fields["ter-value"])
	if q.Source == "justETF" && fields["listing"] == "XETRA" && fields["trade-currency"] == "EUR" && marketTicker.MatchString(fields["ticker"]) {
		q.Ticker = fields["ticker"]
		q.Exchange = "XETRA"
	}
	weights := map[string]map[string]float64{"top-holdings": {}, "countries": {}, "sectors": {}}
	for _, row := range strings.Split(body, "</tr>") {
		if !strings.Contains(row, "tl_etf-holdings_") {
			continue
		}
		m := profileWeights.FindAllStringSubmatch(row, 3)
		if len(m) == 2 && m[0][1] == m[1][1] && strings.Contains(m[1][0], "value_percentage") {
			name := strings.TrimSpace(html.UnescapeString(m[0][2]))
			if value := marketPercent(m[1][2]); value > 0 && name != "" {
				weights[m[0][1]][name] = value
			}
		}
	}
	q.Holdings = weights["top-holdings"]
	q.Countries = weights["countries"]
	q.Sectors = weights["sectors"]
	return true
}

func applyStockProfile(q *marketQuote, isin, body string) bool {
	if !strings.Contains(body, `id="etf-first-id">`+isin+`</span>`) {
		return false
	}
	if m := stockName.FindStringSubmatch(body); len(m) > 1 {
		q.Name = html.UnescapeString(m[1])
	}
	for _, m := range stockField.FindAllStringSubmatch(body, -1) {
		v := strings.TrimSpace(html.UnescapeString(m[2]))
		if m[1] == "Land" {
			q.Country = v
		} else {
			q.Sector = v
		}
	}
	q.Type = "EQUITY"
	return true
}

func marketLookup(ctx context.Context, symbol string) (marketQuote, error) {
	id := strings.ToUpper(strings.TrimSpace(symbol))
	if !marketISIN.MatchString(id) {
		if !marketCrypto.MatchString(id) {
			return marketQuote{}, noMarket
		}
		chart, err := marketChart(ctx, id+"-EUR")
		if err != nil || chart.Type != "CRYPTOCURRENCY" || chart.Currency != "EUR" {
			return marketQuote{}, noMarket
		}
		return chart, nil
	}
	listing := marketSearch(ctx, id)
	q := marketQuote{Source: "justETF", Name: fallback(listing.LongName, listing.ShortName), Ticker: listing.Symbol, Exchange: listing.ExchDisp, Currency: "EUR", Type: listing.QuoteType, Sector: listing.Sector, Industry: listing.Industry}
	stock := func() bool {
		body, _ := marketRead(ctx, justURL+"/de/stock-profiles/"+id)
		return applyStockProfile(&q, id, string(body))
	}
	fund := func() bool {
		body, _ := marketRead(ctx, justURL+"/de/etf-profile.html?isin="+id)
		return applyFundProfile(&q, id, string(body))
	}
	if listing.QuoteType == "EQUITY" {
		stock()
	} else if !fund() && listing.Symbol == "" {
		stock()
	}
	// Query by ISIN first; a symbol can survive a merger or be reused.
	q.Prices, _ = justPrices(ctx, id)
	if len(q.Prices) > 0 && q.Type == "ETF" {
		return q, nil
	}
	if listing.Symbol != "" {
		chart, err := marketChart(ctx, listing.Symbol)
		if err == nil {
			if len(q.Prices) > 0 {
				q.Splits = chart.Splits
				if len(q.Splits) > 0 {
					q.Source += " · Splits: Yahoo Finance"
				}
				return q, nil
			}
			if converted, e := euroChart(ctx, chart); e == nil {
				q.Name = fallback(q.Name, converted.Name)
				q.Ticker, q.Exchange = converted.Ticker, converted.Exchange
				q.Source, q.Splits, q.Prices = converted.Source, converted.Splits, converted.Prices
				return q, nil
			}
		}
	}
	if len(q.Prices) == 0 {
		return marketQuote{}, noMarket
	}
	return q, nil
}
