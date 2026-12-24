#!/usr/bin/env python3
"""
GitHub Actions daily refresher for Fund Performance Analysis.
Stdlib-only (zero pip install needed): updates scripts/market_data.json in place,
preserving prior data for any ticker whose fetch fails.
"""
import json
import time
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

SCRIPTS_DIR = Path(__file__).resolve().parent
DATA_PATH = SCRIPTS_DIR / 'market_data.json'
UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
NOW_TS = int(time.time()) + 86400


def fetch_yahoo_daily(symbol):
    enc = urllib.parse.quote(symbol, safe='')
    qs = f'period1=0&period2={NOW_TS}&interval=1d&includeAdjustedClose=true&events=div,splits'
    last_err = None
    data = None
    for host in ('query1.finance.yahoo.com', 'query2.finance.yahoo.com'):
        try:
            url = f'https://{host}/v8/finance/chart/{enc}?{qs}'
            req = urllib.request.Request(url, headers={'User-Agent': UA, 'Accept': 'application/json'})
            with urllib.request.urlopen(req, timeout=25) as resp:
                data = json.loads(resp.read().decode('utf-8'))
            if data and data.get('chart', {}).get('result'):
                break
        except Exception as e:
            last_err = e
    if not data or not data.get('chart', {}).get('result'):
        raise last_err or RuntimeError(f'No data for {symbol}')

    res = data['chart']['result'][0]
    meta = res.get('meta', {})
    timestamps = res.get('timestamp', []) or []
    quote = (res.get('indicators', {}).get('quote') or [{}])[0]
    closes = quote.get('close', [])
    adj_list = res.get('indicators', {}).get('adjclose') or [{}]
    adjcloses = adj_list[0].get('adjclose', []) if adj_list else []

    rows_map = {}
    is_irx = symbol.upper() == '^IRX'
    for i, ts in enumerate(timestamps):
        dt = datetime.fromtimestamp(ts, tz=timezone.utc).strftime('%Y-%m-%d')
        c = closes[i] if i < len(closes) else None
        ac = adjcloses[i] if i < len(adjcloses) else None
        if is_irx:
            val = c if (c is not None and c >= 0) else None
        else:
            val = ac if (ac is not None and ac > 0) else (c if (c is not None and c > 0) else None)
        if val is not None:
            rows_map[dt] = round(float(val), 6)

    rows = [[k, rows_map[k]] for k in sorted(rows_map.keys())]
    if len(rows) < 2:
        raise RuntimeError(f'Too few rows for {symbol}: {len(rows)}')
    return {
        'symbol': symbol,
        'currency': meta.get('currency', 'USD'),
        'longName': meta.get('longName') or meta.get('shortName') or symbol,
        'count': len(rows),
        'start': rows[0][0],
        'end': rows[-1][0],
        'rows': rows,
    }


def main():
    with open(DATA_PATH, 'r', encoding='utf-8') as f:
        mdata = json.load(f)

    series = mdata.get('series', {})
    tickers = list(series.keys())
    ok_cnt, fail_cnt = 0, 0
    for tk in tickers:
        try:
            prev = series.get(tk) if isinstance(series.get(tk), dict) else {}
            yf_sym = prev.get('yahooSymbol') or tk
            fresh = fetch_yahoo_daily(yf_sym)
            fresh['symbol'] = tk
            prev.update(fresh)
            series[tk] = prev
            ok_cnt += 1
            print(f'[OK] {tk}: {fresh["count"]} rows ({fresh["start"]} -> {fresh["end"]})')
        except Exception as e:
            fail_cnt += 1
            print(f'[WARN] {tk} kept cached data: {e}')
        time.sleep(0.25)

    mdata['series'] = series
    mdata['fetchedAtUtc'] = datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
    with open(DATA_PATH, 'w', encoding='utf-8') as f:
        json.dump(mdata, f, ensure_ascii=False)
    print(f'Done: {ok_cnt} updated, {fail_cnt} kept cached.')


if __name__ == '__main__':
    main()
