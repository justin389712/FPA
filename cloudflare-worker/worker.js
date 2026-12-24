/**
 * Fund Performance Analysis — Cloudflare Worker Live-Fetch Proxy
 * Zero-dependency ES Module supporting:
 *   - GET /health
 *   - GET /api/yahoo/chart?query=... (Ticker / ISIN / CUSIP)
 *   - GET /api/ft/chart?symbol=...&years=25 (FT Markets ISIN:CCY or Ticker)
 *   - GET /api/eastmoney/fund?code=110011 (China Mutual Funds & A-share ETFs)
 *   - GET /api/kenfrench/rf (Ken French Daily Risk-Free Rate)
 */

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Cache-Control': 'no-store'
};

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const SYMBOL_RE = /^[A-Za-z0-9.^=\-]{1,20}$/;
const FT_SYMBOL_RE = /^[A-Za-z0-9:.\-_]{3,32}$/;
const EM_CODE_RE = /^\d{6}(?:\.(?:OF|SH|SZ))?$/i;
const KEN_FRENCH_DAILY_URL = 'https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/ftp/F-F_Research_Data_Factors_daily_CSV.zip';

function jsonResp(status, obj) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS_HEADERS }
  });
}

function stripTags(html) {
  return String(html || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function fmtUtcDate(tsSec) {
  const d = new Date(tsSec * 1000);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

async function resolveYahooIdentifier(rawQuery) {
  const q = rawQuery.trim().toUpperCase();
  const isIsin = /^[A-Z]{2}[A-Z0-9]{9}[0-9]$/.test(q);
  const isCusip = /^[A-Z0-9]{9}$/.test(q) && /\d/.test(q);
  if (!isIsin && !isCusip) return q;
  const url = `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=5&newsCount=0`;
  const resp = await fetch(url, { headers: { 'User-Agent': UA, 'Accept': 'application/json' } });
  if (!resp.ok) return q;
  const data = await resp.json();
  const quotes = Array.isArray(data.quotes) ? data.quotes : [];
  if (quotes.length && quotes[0].symbol) return String(quotes[0].symbol).toUpperCase();
  return q;
}

async function fetchYahooDaily(symbol, rawQuery) {
  const nowTs = Math.floor(Date.now() / 1000) + 86400;
  const enc = encodeURIComponent(symbol);
  const qs = `period1=0&period2=${nowTs}&interval=1d&includeAdjustedClose=true&events=div,splits`;
  let data = null;
  let lastErr = null;
  for (const host of ['query1.finance.yahoo.com', 'query2.finance.yahoo.com']) {
    try {
      const r = await fetch(`https://${host}/v8/finance/chart/${enc}?${qs}`, {
        headers: { 'User-Agent': UA, 'Accept': 'application/json' }
      });
      if (!r.ok) throw new Error(`Yahoo HTTP ${r.status}`);
      data = await r.json();
      if (data && data.chart && data.chart.result && data.chart.result[0]) break;
    } catch (e) {
      lastErr = e;
    }
  }
  if (!data || !data.chart || !data.chart.result || !data.chart.result[0]) {
    throw lastErr || new Error(`No Yahoo data returned for ${symbol}`);
  }
  const res = data.chart.result[0];
  const meta = res.meta || {};
  const timestamps = res.timestamp || [];
  const quote = (res.indicators && res.indicators.quote && res.indicators.quote[0]) || {};
  const closes = quote.close || [];
  const adj = (res.indicators && res.indicators.adjclose && res.indicators.adjclose[0]) || {};
  const adjcloses = adj.adjclose || [];

  const rowsMap = new Map();
  const isIrx = symbol.toUpperCase() === '^IRX';
  for (let i = 0; i < timestamps.length; i++) {
    const dt = fmtUtcDate(timestamps[i]);
    const c = closes[i];
    const ac = adjcloses[i];
    const val = isIrx
      ? (c !== null && c !== undefined && c >= 0 ? c : null)
      : (ac !== null && ac !== undefined && ac > 0 ? ac : (c !== null && c !== undefined && c > 0 ? c : null));
    if (val !== null && Number.isFinite(Number(val))) {
      rowsMap.set(dt, Math.round(Number(val) * 1e6) / 1e6);
    }
  }
  const rows = Array.from(rowsMap.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  if (rows.length < 2) throw new Error(`Insufficient Yahoo price history for ${symbol}`);

  const longName = meta.longName || meta.shortName || symbol;
  const dispTicker = (rawQuery && rawQuery.toUpperCase() !== symbol.toUpperCase()) ? symbol : symbol;
  return {
    ok: true,
    symbol,
    displayTicker: dispTicker,
    displayTickerSource: 'yahoo',
    longName,
    currency: meta.currency || 'USD',
    count: rows.length,
    start: rows[0][0],
    end: rows[rows.length - 1][0],
    rows,
    meta: {
      name: longName,
      currency: meta.currency || 'USD',
      exchange: meta.exchangeName || '',
      instrumentType: meta.instrumentType || '',
      inceptionDate: meta.firstTradeDate ? fmtUtcDate(meta.firstTradeDate) : rows[0][0],
      displayTicker: dispTicker,
      displayTickerSource: 'yahoo'
    }
  };
}

async function fetchFtDaily(symbol, years) {
  const sym = symbol.trim();
  const tearsheetUrls = [
    `https://markets.ft.com/data/funds/tearsheet/summary?s=${encodeURIComponent(sym)}`,
    `https://markets.ft.com/data/etfs/tearsheet/summary?s=${encodeURIComponent(sym)}`,
    `https://markets.ft.com/data/indices/tearsheet/summary?s=${encodeURIComponent(sym)}`
  ];
  let html = '';
  let xid = null;
  for (const u of tearsheetUrls) {
    try {
      const r = await fetch(u, { headers: { 'User-Agent': UA, 'Accept': 'text/html' } });
      if (!r.ok) continue;
      const txt = await r.text();
      const mXid = txt.match(/"xid"\s*:\s*"?(\d+)"?/i) || txt.match(/issueId["']?\s*[:=]\s*["']?(\d+)/i);
      if (mXid) {
        html = txt;
        xid = mXid[1];
        break;
      }
    } catch (_) {}
  }
  if (!xid) throw new Error(`Unable to resolve FT Markets identifier for ${sym}`);

  const days = Math.min(30, Math.max(1, Number(years) || 25)) * 365;
  const chartResp = await fetch('https://markets.ft.com/data/chartapi/series', {
    method: 'POST',
    headers: {
      'User-Agent': UA,
      'Content-Type': 'application/json',
      'Accept': 'application/json',
      'Origin': 'https://markets.ft.com',
      'Referer': 'https://markets.ft.com/data/funds/tearsheet/charts'
    },
    body: JSON.stringify({
      days,
      dataNormalized: false,
      dataPeriod: 'Day',
      dataInterval: 1,
      realtime: false,
      yFormat: '0.###',
      timeServiceFormat: 'JSON',
      returnDateType: 'ISO8601',
      elements: [{
        Label: sym,
        Type: 'price',
        Symbol: xid,
        OverlayIndicators: [],
        Params: {}
      }]
    })
  });
  if (!chartResp.ok) throw new Error(`FT chart API HTTP ${chartResp.status}`);
  const chartJson = await chartResp.json();
  const dates = chartJson.Dates || [];
  const el = (chartJson.Elements && chartJson.Elements[0]) || {};
  const compSeries = (el.ComponentSeries || []).find(s => s.Type === 'Close') || (el.ComponentSeries && el.ComponentSeries[0]) || {};
  const vals = compSeries.Values || [];
  const rowsMap = new Map();
  for (let i = 0; i < Math.min(dates.length, vals.length); i++) {
    const dt = String(dates[i] || '').slice(0, 10);
    const v = Number(vals[i]);
    if (/^\d{4}-\d{2}-\d{2}$/.test(dt) && Number.isFinite(v) && v > 0) {
      rowsMap.set(dt, Math.round(v * 1e6) / 1e6);
    }
  }
  const rows = Array.from(rowsMap.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  if (rows.length < 2) throw new Error(`Insufficient FT price history for ${sym}`);

  const mName = html.match(/<h1[^>]*class="[^"]*mod-tearsheet-overview__header__name[^"]*"[^>]*>([\s\S]*?)<\/h1>/i);
  const name = mName ? stripTags(mName[1]) : sym;
  const ccyMatch = sym.match(/:([A-Za-z]{3})$/);
  const ccy = ccyMatch ? ccyMatch[1].toUpperCase() : (el.Currency || 'USD');
  const mTer = html.match(/Ongoing charge<\/th>\s*<td[^>]*>([\s\S]*?)<\/td>/i);
  const mAum = html.match(/Fund size<\/th>\s*<td[^>]*>([\s\S]*?)<\/td>/i);
  const mInc = html.match(/Launch date<\/th>\s*<td[^>]*>([\s\S]*?)<\/td>/i);
  const baseTicker = sym.split(':')[0].toUpperCase();

  return {
    ok: true,
    symbol: sym,
    displayTicker: baseTicker,
    displayTickerSource: 'ft',
    currency: ccy,
    count: rows.length,
    start: rows[0][0],
    end: rows[rows.length - 1][0],
    rows,
    meta: {
      name,
      currency: ccy,
      expenseRatio: mTer ? stripTags(mTer[1]) : null,
      aum: mAum ? stripTags(mAum[1]) : null,
      inceptionDate: mInc ? stripTags(mInc[1]) : rows[0][0],
      displayTicker: baseTicker,
      displayTickerSource: 'ft'
    }
  };
}

function extractJsVarJson(jsText, varName) {
  const idx = jsText.search(new RegExp(`var\\s+${varName}\\s*=\\s*`));
  if (idx < 0) return null;
  const eq = jsText.indexOf('=', idx);
  const start = jsText.slice(eq + 1).search(/[\[{"]/);
  if (start < 0) return null;
  const pos = eq + 1 + start;
  const ch = jsText[pos];
  if (ch === '"') {
    const end = jsText.indexOf('"', pos + 1);
    return end > pos ? jsText.slice(pos + 1, end) : null;
  }
  const openCh = ch, closeCh = ch === '[' ? ']' : '}';
  let depth = 0, inStr = false, esc = false;
  for (let i = pos; i < jsText.length; i++) {
    const c = jsText[i];
    if (esc) { esc = false; continue; }
    if (c === '\\') { esc = true; continue; }
    if (c === '"') { inStr = !inStr; continue; }
    if (!inStr) {
      if (c === openCh) depth++;
      else if (c === closeCh) {
        depth--;
        if (depth === 0) {
          try { return JSON.parse(jsText.slice(pos, i + 1)); } catch (_) { return null; }
        }
      }
    }
  }
  return null;
}

async function fetchEastmoneyFund(rawCode) {
  const code = rawCode.trim().replace(/\.(OF|SH|SZ)$/i, '');
  const jsResp = await fetch(`https://fund.eastmoney.com/pingzhongdata/${code}.js?v=${Date.now()}`, {
    headers: { 'User-Agent': UA, 'Referer': 'https://fund.eastmoney.com/' }
  });
  if (!jsResp.ok) throw new Error(`Eastmoney HTTP ${jsResp.status} for ${code}`);
  const jsText = await jsResp.text();
  const trend = extractJsVarJson(jsText, 'Data_netWorthTrend');
  if (!Array.isArray(trend) || trend.length < 2) {
    throw new Error(`未在天天基金找到代码 ${code} 的历史净值数据`);
  }
  const fundName = extractJsVarJson(jsText, 'fS_name') || `CN Fund ${code}`;
  const mgrs = extractJsVarJson(jsText, 'Data_currentFundManager');
  const scaleObj = extractJsVarJson(jsText, 'Data_fluctuationScale');

  // Reconstruct dividend-reinvested cumulative series using equityReturn
  const rowsMap = new Map();
  let cumNav = null;
  for (let i = 0; i < trend.length; i++) {
    const pt = trend[i];
    if (!pt || !pt.x) continue;
    const d = new Date(Number(pt.x) + 8 * 3600 * 1000);
    const dt = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
    const y = Number(pt.y);
    const eqRet = pt.equityReturn !== null && pt.equityReturn !== undefined && pt.equityReturn !== '' ? Number(pt.equityReturn) : null;
    if (cumNav === null) {
      cumNav = (Number.isFinite(y) && y > 0) ? y : 1.0;
    } else if (eqRet !== null && Number.isFinite(eqRet) && eqRet > -99) {
      cumNav = cumNav * (1 + eqRet / 100);
    } else if (Number.isFinite(y) && y > 0 && trend[i - 1] && Number(trend[i - 1].y) > 0) {
      cumNav = cumNav * (y / Number(trend[i - 1].y));
    }
    if (Number.isFinite(cumNav) && cumNav > 0) {
      rowsMap.set(dt, Math.round(cumNav * 1e6) / 1e6);
    }
  }
  const rows = Array.from(rowsMap.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  if (rows.length < 2) throw new Error(`代码 ${code} 有效净值点数不足`);

  let managerName = null;
  if (Array.isArray(mgrs) && mgrs.length) {
    managerName = mgrs.map(m => m && m.name).filter(Boolean).join(', ');
  }
  let aumStr = null;
  if (scaleObj && Array.isArray(scaleObj.series) && scaleObj.series.length) {
    const lastS = scaleObj.series[scaleObj.series.length - 1];
    if (lastS && lastS.y !== undefined) aumStr = `CNY ${Number(lastS.y).toFixed(2)} 亿`;
  }

  let inceptionDate = rows[0][0];
  let mgmtFee = null, custFee = null, salesFee = null, totalFee = null;
  try {
    const f10Resp = await fetch(`https://fundf10.eastmoney.com/jbgk_${code}.html`, {
      headers: { 'User-Agent': UA, 'Referer': 'https://fundf10.eastmoney.com/' }
    });
    if (f10Resp.ok) {
      const f10 = await f10Resp.text();
      const mInc = f10.match(/成立日期\/规模<\/th>\s*<td[^>]*>([^<]+)/i);
      if (mInc) {
        const md = mInc[1].match(/(\d{4})年(\d{2})月(\d{2})日/);
        if (md) inceptionDate = `${md[1]}-${md[2]}-${md[3]}`;
      }
      const parseFee = (label) => {
        const m = f10.match(new RegExp(`${label}<\\/th>\\s*<td[^>]*>([\\s\\S]*?)<\\/td>`, 'i'));
        if (!m) return null;
        const txt = stripTags(m[1]);
        const mp = txt.match(/(\d+(?:\.\d+)?)\s*%/);
        return mp ? parseFloat(mp[1]) : null;
      };
      mgmtFee = parseFee('管理费率');
      custFee = parseFee('托管费率');
      salesFee = parseFee('销售服务费率');
      const parts = [mgmtFee, custFee, salesFee].filter(v => v !== null);
      if (parts.length) totalFee = parts.reduce((s, v) => s + v, 0);
    }
  } catch (_) {}

  return {
    ok: true,
    symbol: code,
    displayTicker: code,
    displayTickerSource: 'eastmoney',
    longName: fundName,
    currency: 'CNY',
    count: rows.length,
    start: rows[0][0],
    end: rows[rows.length - 1][0],
    rows,
    meta: {
      name: fundName,
      currency: 'CNY',
      manager: managerName,
      aum: aumStr,
      inceptionDate,
      managementFee: mgmtFee !== null ? `${mgmtFee.toFixed(2)}%` : null,
      expenseRatio: totalFee !== null ? `${totalFee.toFixed(2)}%` : null,
      displayTicker: code,
      displayTickerSource: 'eastmoney'
    }
  };
}

async function unzipFirstFile(zipBuf) {
  const bytes = new Uint8Array(zipBuf);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== 0x04034b50) throw new Error('Invalid ZIP header');
  const method = view.getUint16(8, true);
  const compSize = view.getUint32(18, true);
  const nameLen = view.getUint16(26, true);
  const extraLen = view.getUint16(28, true);
  const dataStart = 30 + nameLen + extraLen;
  const compSlice = compSize > 0 ? bytes.subarray(dataStart, dataStart + compSize) : bytes.subarray(dataStart);
  if (method === 0) return new TextDecoder('utf-8').decode(compSlice);
  if (method !== 8) throw new Error(`Unsupported ZIP compression method: ${method}`);
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  writer.write(compSlice);
  writer.close();
  const outBuf = await new Response(ds.readable).arrayBuffer();
  return new TextDecoder('utf-8').decode(outBuf);
}

async function fetchKenFrenchRf() {
  const r = await fetch(KEN_FRENCH_DAILY_URL, { headers: { 'User-Agent': UA } });
  if (!r.ok) throw new Error(`Ken French HTTP ${r.status}`);
  const text = await unzipFirstFile(await r.arrayBuffer());
  const rows = [];
  for (const line of text.split(/\r?\n/)) {
    const m = line.trim().match(/^(\d{4})(\d{2})(\d{2})\s*,\s*[-.\d]+\s*,\s*[-.\d]+\s*,\s*[-.\d]+\s*,\s*([-.\d]+)/);
    if (m) {
      const dt = `${m[1]}-${m[2]}-${m[3]}`;
      const rfPct = parseFloat(m[4]);
      if (Number.isFinite(rfPct)) rows.push([dt, Math.round((rfPct / 100) * 1e8) / 1e8]);
    }
  }
  if (rows.length < 10) throw new Error('Failed to parse Ken French RF CSV');
  return {
    ok: true,
    source: KEN_FRENCH_DAILY_URL,
    count: rows.length,
    start: rows[0][0],
    end: rows[rows.length - 1][0],
    rows
  };
}

export default {
  async fetch(request) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
    if (request.method !== 'GET') {
      return jsonResp(405, { ok: false, error: 'Method Not Allowed' });
    }
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === '/health' || path === '/') {
      return jsonResp(200, { ok: true, service: 'fund-analysis-cloud-proxy', sources: ['yahoo', 'ft', 'eastmoney', 'kenfrench'] });
    }
    try {
      if (path === '/api/yahoo/chart') {
        const rawQ = (url.searchParams.get('query') || url.searchParams.get('symbol') || '').trim();
        if (!SYMBOL_RE.test(rawQ)) return jsonResp(400, { ok: false, error: 'Invalid Ticker / ISIN / CUSIP' });
        const resolved = await resolveYahooIdentifier(rawQ);
        return jsonResp(200, await fetchYahooDaily(resolved, rawQ));
      }
      if (path === '/api/ft/chart') {
        const sym = (url.searchParams.get('symbol') || '').trim();
        const years = Number(url.searchParams.get('years') || '25');
        if (!FT_SYMBOL_RE.test(sym)) return jsonResp(400, { ok: false, error: 'Invalid FT symbol' });
        return jsonResp(200, await fetchFtDaily(sym, years));
      }
      if (path === '/api/eastmoney/fund') {
        const code = (url.searchParams.get('code') || url.searchParams.get('symbol') || '').trim();
        if (!EM_CODE_RE.test(code)) return jsonResp(400, { ok: false, error: 'Invalid 6-digit China fund code' });
        return jsonResp(200, await fetchEastmoneyFund(code));
      }
      if (path === '/api/kenfrench/rf') {
        return jsonResp(200, await fetchKenFrenchRf());
      }
      return jsonResp(404, { ok: false, error: 'Endpoint not found' });
    } catch (err) {
      return jsonResp(502, { ok: false, error: String(err && err.message ? err.message : err) });
    }
  }
};
