/**
 * Fund Performance Analysis — Cloud Live-Fetch Proxy (Cloudflare Worker)
 * Zero-dependency single-file Worker providing live CORS-enabled endpoints:
 *   - GET /api/health
 *   - GET /api/yahoo/chart?query=... (Ticker / ISIN / CUSIP + quoteSummary + OpenFIGI BBG Ticker)
 *   - GET /api/ft/daily?symbol=...&years=25 (FT Markets summary + profile + ratings + OpenFIGI BBG Ticker)
 *   - GET /api/eastmoney/fund?code=... (6-digit China mutual fund)
 *   - GET /api/kenfrench/rf (Ken French daily Risk-Free rate)
 */

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Accept',
  'Access-Control-Max-Age': '86400'
};

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const OPENFIGI_URL = 'https://api.openfigi.com/v3/mapping';

function jsonResp(status, obj) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...CORS_HEADERS }
  });
}

function decodeHtmlEntities(s) {
  return String(s || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

function stripTags(html) {
  return decodeHtmlEntities(String(html || '').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function fmtUtcDate(tsSec) {
  const d = new Date(Number(tsSec) * 1000);
  if (!Number.isFinite(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

function fmtMoneyAum(val, ccy = 'USD') {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return null;
  const c = String(ccy || 'USD').toUpperCase();
  if (n >= 1e9) return `${(n / 1e9).toFixed(2)}bn ${c}`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}m ${c}`;
  return `${Math.round(n).toLocaleString('en-US')} ${c}`;
}

function fmtPctRatio(val) {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return null;
  const pct = n < 0.25 ? n * 100 : n;
  return `${pct.toFixed(2)}%`;
}

function isIsinCode(s) {
  return /^[A-Z]{2}[A-Z0-9]{9}[0-9]$/.test(String(s || '').trim().toUpperCase());
}

function isCusipCode(s) {
  const u = String(s || '').trim().toUpperCase();
  return /^[A-Z0-9]{9}$/.test(u) && /\d/.test(u);
}

function isOpaqueCode(sym) {
  const base = String(sym || '').split(':')[0].trim().toUpperCase();
  return isIsinCode(base) || /^0P[A-Z0-9]{6,}$/.test(base);
}

// ============================================================================
// OpenFIGI Bloomberg Ticker Lookup (Free public API, no key required)
// ============================================================================
async function lookupBloombergTicker(isin, cusip) {
  const jobs = [];
  if (isin && isIsinCode(isin)) {
    jobs.push({ idType: 'ID_ISIN', idValue: String(isin).trim().toUpperCase() });
  } else if (cusip && isCusipCode(cusip)) {
    jobs.push({ idType: 'ID_CUSIP', idValue: String(cusip).trim().toUpperCase() });
  }
  if (!jobs.length) return null;

  for (const includeUnlisted of [false, true]) {
    const payload = jobs.map(j => includeUnlisted ? { ...j, includeUnlistedEquities: true } : j);
    try {
      const r = await fetch(OPENFIGI_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'User-Agent': UA },
        body: JSON.stringify(payload)
      });
      if (!r.ok) continue;
      const res = await r.json();
      const items = Array.isArray(res) && res[0] && Array.isArray(res[0].data) ? res[0].data : [];
      if (!items.length) continue;
      let best = null;
      for (const it of items) {
        const tk = String(it && it.ticker || '').trim();
        if (!tk) continue;
        best = it;
        const st = String(it.securityType || it.securityType2 || '').toLowerCase();
        if (st.includes('fund') || st.includes('etp') || st.includes('etf') || st.includes('mutual')) break;
      }
      if (best && best.ticker) {
        const tk = String(best.ticker).trim().toUpperCase();
        const exch = String(best.exchCode || '').trim().toUpperCase();
        return (exch && exch.length <= 3 && !tk.includes(' ')) ? `${tk} ${exch}` : tk;
      }
    } catch (_) {}
  }
  return null;
}

async function lookupBloombergTickersBatch(rawIds) {
  const unique = [];
  const seen = new Set();
  for (const r of (rawIds || [])) {
    const u = String(r || '').split(':')[0].trim().toUpperCase();
    if (!u || seen.has(u)) continue;
    if (isIsinCode(u) || isCusipCode(u)) {
      seen.add(u);
      unique.push(u);
    }
  }
  const out = {};
  if (!unique.length) return out;
  // OpenFIGI allows up to 10 jobs per unauthenticated POST
  for (let start = 0; start < unique.length; start += 10) {
    const chunk = unique.slice(start, start + 10);
    const baseJobs = chunk.map(code => ({
      idType: isIsinCode(code) ? 'ID_ISIN' : 'ID_CUSIP',
      idValue: code
    }));
    const remaining = new Set(chunk);
    for (const includeUnlisted of [false, true]) {
      const subCodes = chunk.filter(c => remaining.has(c));
      if (!subCodes.length) break;
      const payload = subCodes.map(code => {
        const j = { idType: isIsinCode(code) ? 'ID_ISIN' : 'ID_CUSIP', idValue: code };
        return includeUnlisted ? { ...j, includeUnlistedEquities: true } : j;
      });
      try {
        const r = await fetch(OPENFIGI_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'User-Agent': UA },
          body: JSON.stringify(payload)
        });
        if (!r.ok) continue;
        const res = await r.json();
        if (!Array.isArray(res)) continue;
        subCodes.forEach((code, idx) => {
          const items = res[idx] && Array.isArray(res[idx].data) ? res[idx].data : [];
          if (!items.length) return;
          let best = null;
          for (const it of items) {
            const tk = String(it && it.ticker || '').trim();
            if (!tk) continue;
            best = it;
            const st = String(it.securityType || it.securityType2 || '').toLowerCase();
            if (st.includes('fund') || st.includes('etp') || st.includes('etf') || st.includes('mutual')) break;
          }
          if (best && best.ticker) {
            const tk = String(best.ticker).trim().toUpperCase();
            const exch = String(best.exchCode || '').trim().toUpperCase();
            out[code] = (exch && exch.length <= 3 && !tk.includes(' ')) ? `${tk} ${exch}` : tk;
            remaining.delete(code);
          }
        });
      } catch (_) {}
    }
  }
  return out;
}

// ============================================================================
// 1. Yahoo Finance (Search + Chart + quoteSummary Metadata + OpenFIGI BBG)
// ============================================================================
async function resolveYahooIdentifier(rawQuery) {
  const q = rawQuery.trim().toUpperCase();
  if (!isIsinCode(q) && !isCusipCode(q)) return q;
  try {
    const url = `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=5&newsCount=0`;
    const resp = await fetch(url, { headers: { 'User-Agent': UA, 'Accept': 'application/json' } });
    if (!resp.ok) return q;
    const data = await resp.json();
    const quotes = Array.isArray(data.quotes) ? data.quotes : [];
    if (quotes.length && quotes[0].symbol) return String(quotes[0].symbol).toUpperCase();
  } catch (_) {}
  return q;
}

function parseYahooQuoteSummaryObj(obj, fallbackCcy) {
  const out = {};
  if (!obj || typeof obj !== 'object') return out;
  const price = obj.price || {};
  const fp = obj.fundProfile || {};
  const dks = obj.defaultKeyStatistics || {};
  const sd = obj.summaryDetail || {};
  const qt = obj.quoteType || {};
  const rawOf = (o, k) => {
    const v = o && o[k];
    if (v === null || v === undefined) return null;
    return (typeof v === 'object' && 'raw' in v) ? v.raw : v;
  };
  const ccy = price.currency || sd.currency || fallbackCcy || 'USD';
  const nm = price.longName || price.shortName || qt.longName || qt.shortName;
  if (nm) out.name = String(nm).trim();

  const incTs = rawOf(dks, 'fundInceptionDate') || rawOf(fp, 'inceptionDate');
  if (incTs) {
    const iso = fmtUtcDate(incTs);
    if (iso) out.fundInceptionDate = iso;
  }

  const aumRaw = rawOf(sd, 'totalAssets') || rawOf(dks, 'totalAssets') || rawOf(fp, 'totalAssets');
  const aumFmt = fmtMoneyAum(aumRaw, ccy);
  if (aumFmt) out.aum = aumFmt;

  const mi = fp.managementInfo || {};
  const mgr = fp.family || mi.managerName || mi.companyName || (fp.legalType && !out.manager ? null : null);
  if (mgr) out.manager = String(mgr).trim();

  const fees = fp.feesExpensesInvestment || {};
  const expRaw = rawOf(fees, 'annualReportExpenseRatio') || rawOf(fees, 'netExpRatio') || rawOf(fees, 'grossExpRatio') || rawOf(sd, 'annualReportExpenseRatio') || rawOf(dks, 'annualReportExpenseRatio');
  const expFmt = fmtPctRatio(expRaw);
  if (expFmt) out.expenseRatio = expFmt;

  const mgmtRaw = rawOf(fees, 'managementFee') || rawOf(fees, 'actualManagementFee');
  const mgmtFmt = fmtPctRatio(mgmtRaw);
  if (mgmtFmt) out.managementFee = mgmtFmt;

  const msRaw = rawOf(dks, 'morningStarOverallRating') || rawOf(fp, 'morningStarOverallRating');
  if (msRaw !== null && msRaw !== undefined) {
    const n = Math.round(Number(msRaw));
    if (n >= 1 && n <= 5) {
      out.morningstarRating = `${'★'.repeat(n)}${'☆'.repeat(5 - n)} (${n}/5)`;
    }
  }

  const isinVal = qt.isin || price.isin;
  if (isinVal && isIsinCode(isinVal)) out.isin = String(isinVal).trim().toUpperCase();
  return out;
}

async function fetchYahooQuoteSummary(symbol, fallbackCcy) {
  const enc = encodeURIComponent(symbol);
  const modules = 'fundProfile,defaultKeyStatistics,summaryDetail,price,quoteType';
  try {
    // Acquire Yahoo cookie + crumb with multi-endpoint fallback
    let cookie = '';
    for (const cUrl of ['https://fc.yahoo.com', `https://finance.yahoo.com/quote/${enc}`]) {
      try {
        const cResp = await fetch(cUrl, { headers: { 'User-Agent': UA }, redirect: 'manual' });
        const sc = cResp.headers.get('set-cookie') || '';
        const parts = sc.split(/,(?=[^;]+=)/).map(s => s.split(';')[0].trim()).filter(Boolean);
        if (parts.length) {
          cookie = parts.join('; ');
          break;
        }
      } catch (_) {}
    }
    if (cookie) {
      for (const host of ['query1.finance.yahoo.com', 'query2.finance.yahoo.com']) {
        try {
          const crResp = await fetch(`https://${host}/v1/test/getcrumb`, {
            headers: { 'User-Agent': UA, 'Cookie': cookie }
          });
          if (!crResp.ok) continue;
          const crumb = (await crResp.text()).trim();
          if (!crumb || crumb.includes('<') || crumb.length > 64) continue;
          const qResp = await fetch(`https://${host}/v10/finance/quoteSummary/${enc}?modules=${modules}&crumb=${encodeURIComponent(crumb)}`, {
            headers: { 'User-Agent': UA, 'Accept': 'application/json', 'Cookie': cookie }
          });
          if (qResp.ok) {
            const qJson = await qResp.json();
            const r0 = qJson && qJson.quoteSummary && qJson.quoteSummary.result && qJson.quoteSummary.result[0];
            if (r0) return parseYahooQuoteSummaryObj(r0, fallbackCcy);
          }
        } catch (_) {}
      }
    }
  } catch (_) {}
  return {};
}

async function fetchYahooDaily(symbol, rawQuery) {
  const nowTs = Math.floor(Date.now() / 1000) + 86400;
  const enc = encodeURIComponent(symbol);
  let data = null;
  let lastErr = null;
  for (const p1 of [-315619200, 0]) {
    const qs = `period1=${p1}&period2=${nowTs}&interval=1d&includeAdjustedClose=true&events=div,splits`;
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
    if (data && data.chart && data.chart.result && data.chart.result[0]) break;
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

  const ccy = meta.currency || 'USD';
  const rawUpper = String(rawQuery || '').trim().toUpperCase();
  const detectedIsin = isIsinCode(rawUpper) ? rawUpper : null;
  const detectedCusip = isCusipCode(rawUpper) ? rawUpper : null;
  const morningstarSecId = /^0P[A-Z0-9]{6,}$/i.test(symbol) ? symbol.toUpperCase() : null;

  // Fetch quoteSummary metadata + OpenFIGI Bloomberg Ticker in parallel
  const [qsMeta, bbgTicker] = await Promise.all([
    fetchYahooQuoteSummary(symbol, ccy),
    lookupBloombergTicker(detectedIsin, detectedCusip)
  ]);

  const finalIsin = qsMeta.isin || detectedIsin || null;
  let finalBbg = bbgTicker;
  if (!finalBbg && finalIsin && finalIsin !== detectedIsin) {
    finalBbg = await lookupBloombergTicker(finalIsin, null);
  }

  // Cross-source rating enrichment: if Yahoo quoteSummary lacks Morningstar rating, probe FT Markets ratings tab
  let ftEnrich = {};
  const instType = String(meta.instrumentType || '').toUpperCase();
  const isFundLike = Boolean(finalIsin || morningstarSecId || instType === 'ETF' || instType === 'MUTUALFUND');
  if (isFundLike && !qsMeta.morningstarRating) {
    const ftProbeKind = instType === 'ETF' ? 'etfs' : 'funds';
    const ftProbeSym = finalIsin ? `${finalIsin}:${ccy}` : (instType === 'ETF' ? symbol : null);
    if (ftProbeSym) {
      try {
        const encFt = encodeURIComponent(ftProbeSym).replace(/%3A/gi, ':');
        const ftH = { 'User-Agent': UA, 'Accept': 'text/html,application/xhtml+xml,*/*;q=0.8', 'Accept-Language': 'en-US,en;q=0.9' };
        const [rRat, rSum] = await Promise.all([
          fetch(`https://markets.ft.com/data/${ftProbeKind}/tearsheet/ratings?s=${encFt}`, { headers: ftH, redirect: 'follow' }).then(r => r.ok ? r.text() : '').catch(() => ''),
          fetch(`https://markets.ft.com/data/${ftProbeKind}/tearsheet/summary?s=${encFt}`, { headers: ftH, redirect: 'follow' }).then(r => r.ok ? r.text() : '').catch(() => '')
        ]);
        const comb = [rSum, rRat].filter(Boolean).join('\n');
        if (comb) ftEnrich = parseFtMetadata(comb, ftProbeSym);
      } catch (_) {}
    }
  }

  const longName = qsMeta.name || meta.longName || meta.shortName || symbol;
  const dispTicker = finalBbg || symbol;
  const dispSource = finalBbg ? 'bloomberg' : 'yahoo';

  return {
    ok: true,
    symbol,
    displayTicker: dispTicker,
    displayTickerSource: dispSource,
    bbgTicker: finalBbg || null,
    longName,
    currency: ccy,
    count: rows.length,
    start: rows[0][0],
    end: rows[rows.length - 1][0],
    rows,
    meta: {
      name: longName,
      currency: ccy,
      exchange: meta.exchangeName || '',
      instrumentType: meta.instrumentType || '',
      fundInceptionDate: qsMeta.fundInceptionDate || null,
      shareInceptionDate: meta.firstTradeDate ? fmtUtcDate(meta.firstTradeDate) : rows[0][0],
      inceptionDate: meta.firstTradeDate ? fmtUtcDate(meta.firstTradeDate) : rows[0][0],
      aum: qsMeta.aum || null,
      manager: qsMeta.manager || null,
      expenseRatio: qsMeta.expenseRatio || null,
      managementFee: qsMeta.managementFee || null,
      morningstarRating: qsMeta.morningstarRating || ftEnrich.morningstarRating || null,
      isin: finalIsin,
      cusip: detectedCusip,
      morningstarSecId,
      bbgTicker: finalBbg || null,
      displayTicker: dispTicker,
      displayTickerSource: dispSource
    }
  };
}

// ============================================================================
// 2. FT Markets (Summary + Profile + Ratings + History + OpenFIGI BBG Ticker)
// ============================================================================
const MONTH_MAP = {
  jan: '01', january: '01', feb: '02', february: '02', mar: '03', march: '03',
  apr: '04', april: '04', may: '05', jun: '06', june: '06', jul: '07', july: '07',
  aug: '08', august: '08', sep: '09', sept: '09', september: '09',
  oct: '10', october: '10', nov: '11', november: '11', dec: '12', december: '12'
};

function parseFtDateIso(raw) {
  const s = String(raw || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  let m = s.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/);
  if (m && MONTH_MAP[m[2].toLowerCase()]) {
    return `${m[3]}-${MONTH_MAP[m[2].toLowerCase()]}-${String(parseInt(m[1], 10)).padStart(2, '0')}`;
  }
  m = s.match(/^([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})/);
  if (m && MONTH_MAP[m[1].toLowerCase()]) {
    return `${m[3]}-${MONTH_MAP[m[1].toLowerCase()]}-${String(parseInt(m[2], 10)).padStart(2, '0')}`;
  }
  return null;
}

function extractFtXid(html) {
  const m = html.match(/(?:&quot;|")xid(?:&quot;|")\s*:\s*(?:&quot;|")?(\d{5,12})(?:&quot;|")?|symbol(?:&quot;|")?\s*:\s*(?:&quot;|")?(\d{5,12})|issueId["']?\s*[:=]\s*["']?(\d{5,12})/i);
  return m ? (m[1] || m[2] || m[3]) : null;
}

function parseFtMetadata(combinedHtml, canonicalSym) {
  const meta = {};
  const html = String(combinedHtml || '');

  // 1. Fund Name
  const mName = html.match(/<h1[^>]*class="[^"]*mod-tearsheet-overview__header__name[^"]*"[^>]*>([\s\S]*?)<\/h1>/i)
    || html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  if (mName) {
    const nm = stripTags(mName[1]);
    if (nm && !/^(financial times|ft\.com|markets data)$/i.test(nm)) meta.name = nm;
  }

  // 2. Collect ALL key-value pairs across <th>/<td>, mod-ui-data-list, and <dt>/<dd>
  const kv = new Map();
  const addKv = (rk, rv) => {
    const k = stripTags(rk).toLowerCase();
    const v = stripTags(rv);
    if (k && v && !/^(--|—|-|n\/a|n\.a\.)$/i.test(v)) {
      if (!kv.has(k)) kv.set(k, v);
    }
  };
  for (const m of html.matchAll(/<th[^>]*>([\s\S]*?)<\/th>\s*<td[^>]*>([\s\S]*?)<\/td>/gi)) addKv(m[1], m[2]);
  for (const m of html.matchAll(/<span[^>]*class="[^"]*mod-ui-data-list__label[^"]*"[^>]*>([\s\S]*?)<\/span>\s*<span[^>]*class="[^"]*mod-ui-data-list__value[^"]*"[^>]*>([\s\S]*?)<\/span>/gi)) addKv(m[1], m[2]);
  for (const m of html.matchAll(/<dt[^>]*>([\s\S]*?)<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/gi)) addKv(m[1], m[2]);

  const pick = (...keys) => {
    for (const pat of keys) {
      for (const [k, v] of kv.entries()) {
        if (k === pat || k.includes(pat)) return v;
      }
    }
    return null;
  };

  const launchRaw = pick('launch date', 'share class launch date', 'inception date');
  if (launchRaw) meta.shareInceptionDate = parseFtDateIso(launchRaw) || launchRaw;

  const expRaw = pick('ongoing charge', 'net expense ratio', 'total expense ratio', 'expense ratio');
  if (expRaw) meta.expenseRatio = expRaw;

  const mgmtRaw = pick('annual management charge', 'annual management fee', 'management fee');
  if (mgmtRaw) meta.managementFee = mgmtRaw;

  const aumRaw = pick('fund size', 'total net assets', 'net assets', 'assets under management');
  if (aumRaw) meta.aum = aumRaw;

  // Fund Manager / Management Company (summary + profile pages)
  let mgrRaw = pick('investment company', 'management company', 'fund provider', 'management group', 'provider', 'fund manager', 'portfolio manager', 'manager');
  if (!mgrRaw) {
    // Fallback: FT profile page "Managers" / "Management" section names
    const mMgr = html.match(/(?:Fund\s+manager|Portfolio\s+manager|Investment\s+company|Management\s+company)[^<]{0,60}<\/[^>]+>\s*<[^>]+>([\s\S]{2,120}?)<\/[^>]+>/i);
    if (mMgr) {
      const cand = stripTags(mMgr[1]);
      if (cand && cand.length >= 2 && cand.length <= 100 && !/^(--|—|-|n\/a)$/i.test(cand)) mgrRaw = cand;
    }
  }
  if (mgrRaw) meta.manager = mgrRaw;

  const isinRaw = pick('isin');
  const baseSym = canonicalSym.split(':')[0].trim().toUpperCase();
  if (isinRaw && isIsinCode(isinRaw)) meta.isin = isinRaw.trim().toUpperCase();
  else if (isIsinCode(baseSym)) meta.isin = baseSym;

  const decHtml = decodeHtmlEntities(html);

  // 3. Morningstar Overall Rating (1-5 stars)
  let msStar = null;
  const msKv = pick('morningstar overall rating', 'morningstar rating');
  if (msKv) {
    const mm = msKv.match(/([1-5])/);
    if (mm) msStar = parseInt(mm[1], 10);
  }
  if (msStar === null) {
    // FT Markets exact MorningstarRatingApp overall rating block
    const mApp = decHtml.match(/mod-morningstar-rating-app__overall-rating([\s\S]{0,1200})/i)
      || decHtml.match(/data-module-name=["']MorningstarRatingApp["']([\s\S]{0,2000})/i);
    if (mApp) {
      const blk = mApp[1];
      const mSprite = blk.match(/mod-sprite-morningstar-([1-5])\b/i)
        || blk.match(/morningstar[^"']*?(?:rating|stars?)[-_]+([1-5])\b/i)
        || blk.match(/(?:data-rating|data-score|data-value|title|aria-label)=["'][^"']*?([1-5])\s*(?:out\s+of\s+5|\/\s*5|stars?)?["']/i);
      if (mSprite) {
        msStar = parseInt(mSprite[1], 10);
      } else {
        const filled = (blk.match(/mod-sprite-star-full|mod-rating-stars__star--filled|mod-ui-star-rating__star--filled|mod-ui-star--filled|star--filled|star--full|star-full|o-ft-icons-icon--star-full|o-icons-icon--star-filled|icon--star-filled|icon--star-full/gi) || []).length;
        const uniStars = (blk.match(/★/g) || []).length;
        if (filled >= 1 && filled <= 5) msStar = filled;
        else if (uniStars >= 1 && uniStars <= 5) msStar = uniStars;
      }
    }
  }
  if (msStar === null) {
    const mJson = decHtml.match(/"(?:morningstarOverallRating|morningStarOverallRating|morningstarRating|overallMorningstarRating)"\s*:\s*"?([1-5])"?/i)
      || decHtml.match(/data-morningstar-rating=["']([1-5])["']/i)
      || decHtml.match(/aria-label=["'][^"']*?([1-5])\s*(?:out\s+of\s+5|\/\s*5)\s*stars?["']/i);
    if (mJson) msStar = parseInt(mJson[1], 10);
  }
  if (msStar === null) {
    const m1 = decHtml.match(/morningstar[\s\S]{0,500}?(?:overall\s+rating|rating|stars?)[^0-9]{0,60}([1-5])\s*(?:out\s+of\s+5|\/\s*5|stars?)/i);
    if (m1) msStar = parseInt(m1[1], 10);
  }
  if (msStar === null) {
    const mBlk = decHtml.match(/Morningstar\s+Overall\s+Rating([\s\S]{0,2200})/i)
      || decHtml.match(/Morningstar\s+Rating([\s\S]{0,2200})/i)
      || decHtml.match(/mod-tearsheet-ratings__morningstar([\s\S]{0,2500})/i)
      || decHtml.match(/mod-morningstar([\s\S]{0,2500})/i);
    if (mBlk) {
      const blk = mBlk[1];
      const filled = (blk.match(/mod-sprite-star-full|mod-rating-stars__star--filled|mod-ui-star-rating__star--filled|mod-ui-star--filled|star--filled|star--full|star-full|o-ft-icons-icon--star-full|o-icons-icon--star-filled|icon--star-filled|icon--star-full/gi) || []).length;
      const uniStars = (blk.match(/★/g) || []).length;
      if (filled >= 1 && filled <= 5) msStar = filled;
      else if (uniStars >= 1 && uniStars <= 5) msStar = uniStars;
      else {
        const mAttr = blk.match(/(?:data-rating|data-score|data-value|title|aria-label)=["'][^"']*?([1-5])\s*(?:out\s+of\s+5|\/\s*5|stars?)?["']/i)
          || blk.match(/visually-hidden[^>]*>[^<]*?([1-5])\s*(?:out\s+of\s+5|\/\s*5|stars?)/i);
        if (mAttr) msStar = parseInt(mAttr[1], 10);
      }
    }
  }
  if (msStar !== null && msStar >= 1 && msStar <= 5) {
    meta.morningstarRating = `${'★'.repeat(msStar)}${'☆'.repeat(5 - msStar)} (${msStar}/5)`;
  }

  return meta;
}

async function fetchFtDaily(symbol, years) {
  const sym = symbol.trim();
  const encSym = encodeURIComponent(sym).replace(/%3A/gi, ':');
  const ftHeaders = {
    'User-Agent': UA,
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.9'
  };

  let summaryHtml = '';
  let xid = null;
  let canonicalSym = sym;
  let matchedKind = null;

  for (const kind of ['funds', 'etfs', 'equities', 'indices']) {
    for (const page of ['summary', 'historical']) {
      const u = `https://markets.ft.com/data/${kind}/tearsheet/${page}?s=${encSym}`;
      try {
        const r = await fetch(u, { headers: ftHeaders, redirect: 'follow' });
        if (!r.ok) continue;
        const txt = await r.text();
        const found = extractFtXid(txt);
        if (found) {
          xid = found;
          matchedKind = kind;
          if (r.url) {
            const ms = r.url.match(/[?&]s=([^&]+)/i);
            if (ms) canonicalSym = decodeURIComponent(ms[1]).trim();
          }
          if (page === 'summary') summaryHtml = txt;
          break;
        }
      } catch (_) {}
    }
    if (xid) break;
  }

  // Fallback: bare ISIN -> probe common currencies
  if (!xid && !sym.includes(':') && isIsinCode(sym)) {
    for (const ccyTry of ['USD', 'EUR', 'GBP', 'GBX', 'HKD', 'CHF']) {
      const trySym = `${sym.toUpperCase()}:${ccyTry}`;
      const u = `https://markets.ft.com/data/funds/tearsheet/summary?s=${trySym}`;
      try {
        const r = await fetch(u, { headers: ftHeaders, redirect: 'follow' });
        if (!r.ok) continue;
        const txt = await r.text();
        const found = extractFtXid(txt);
        if (found) {
          xid = found;
          matchedKind = 'funds';
          canonicalSym = trySym;
          summaryHtml = txt;
          break;
        }
      } catch (_) {}
    }
  }

  if (!xid) throw new Error(`未能从 FT Markets 解析 ${sym} 的内部标识 (xid)，请尝试附带币种后缀（如 ${sym.split(':')[0]}:USD 或 :EUR / :GBP）`);

  const encCan = encodeURIComponent(canonicalSym).replace(/%3A/gi, ':');
  const baseSym = canonicalSym.split(':')[0].trim().toUpperCase();

  // Fetch summary (if missing), profile (for Fund Manager), ratings (for Morningstar), and OpenFIGI BBG Ticker in parallel
  const fetchTextSafe = async (u) => {
    try {
      const r = await fetch(u, { headers: ftHeaders, redirect: 'follow' });
      return r.ok ? await r.text() : '';
    } catch (_) { return ''; }
  };

  const metaKind = (matchedKind === 'funds' || matchedKind === 'etfs') ? matchedKind : 'funds';
  const shouldFetchFundTabs = matchedKind === 'funds' || matchedKind === 'etfs' || isIsinCode(baseSym);

  const [sumTxt, profTxt, ratTxt, bbgTicker] = await Promise.all([
    summaryHtml ? Promise.resolve(summaryHtml) : fetchTextSafe(`https://markets.ft.com/data/${matchedKind || 'funds'}/tearsheet/summary?s=${encCan}`),
    shouldFetchFundTabs ? fetchTextSafe(`https://markets.ft.com/data/${metaKind}/tearsheet/profile?s=${encCan}`) : Promise.resolve(''),
    shouldFetchFundTabs ? fetchTextSafe(`https://markets.ft.com/data/${metaKind}/tearsheet/ratings?s=${encCan}`) : Promise.resolve(''),
    lookupBloombergTicker(isIsinCode(baseSym) ? baseSym : null, isCusipCode(baseSym) ? baseSym : null)
  ]);

  const combinedHtml = [sumTxt, profTxt, ratTxt].filter(Boolean).join('\n');
  const parsedMeta = parseFtMetadata(combinedHtml, canonicalSym);

  // Cross-source fallback: if FT missed Morningstar rating / AUM / manager, supplement from Yahoo quoteSummary
  if (shouldFetchFundTabs && (!parsedMeta.morningstarRating || !parsedMeta.aum || !parsedMeta.manager)) {
    try {
      const ySym = await resolveYahooIdentifier(parsedMeta.isin || baseSym);
      if (ySym) {
        const yMeta = await fetchYahooQuoteSummary(ySym, 'USD');
        if (!parsedMeta.morningstarRating && yMeta.morningstarRating) parsedMeta.morningstarRating = yMeta.morningstarRating;
        if (!parsedMeta.aum && yMeta.aum) parsedMeta.aum = yMeta.aum;
        if (!parsedMeta.manager && yMeta.manager) parsedMeta.manager = yMeta.manager;
        if (!parsedMeta.expenseRatio && yMeta.expenseRatio) parsedMeta.expenseRatio = yMeta.expenseRatio;
      }
    } catch (_) {}
  }

  let finalBbg = bbgTicker;
  if (!finalBbg && parsedMeta.isin && parsedMeta.isin !== baseSym) {
    finalBbg = await lookupBloombergTicker(parsedMeta.isin, null);
  }

  const maxYears = Math.min(30, Math.max(1, Number(years) || 25));
  const rowsMap = new Map();
  let chartCurrency = '';

  // Method 1: Fast single-request FT chartapi/series
  try {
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
        days: maxYears * 365,
        dataNormalized: false,
        dataPeriod: 'Day',
        dataInterval: 1,
        realtime: false,
        yFormat: '0.###',
        timeServiceFormat: 'JSON',
        returnDateType: 'ISO8601',
        elements: [{
          Label: canonicalSym,
          Type: 'price',
          Symbol: xid,
          OverlayIndicators: [],
          Params: {}
        }]
      })
    });
    if (chartResp.ok) {
      const chartJson = await chartResp.json();
      const dates = chartJson.Dates || [];
      const el = (chartJson.Elements && chartJson.Elements[0]) || {};
      chartCurrency = el.Currency || '';
      const compSeries = (el.ComponentSeries || []).find(s => s.Type === 'Close') || (el.ComponentSeries && el.ComponentSeries[0]) || {};
      const vals = compSeries.Values || [];
      for (let i = 0; i < Math.min(dates.length, vals.length); i++) {
        const dt = String(dates[i] || '').slice(0, 10);
        const v = Number(vals[i]);
        if (/^\d{4}-\d{2}-\d{2}$/.test(dt) && Number.isFinite(v) && v > 0) {
          rowsMap.set(dt, Math.round(v * 1e6) / 1e6);
        }
      }
    }
  } catch (_) {}

  // Method 2: Fallback to FT equities/ajax/get-historical-prices
  if (rowsMap.size < 2) {
    const now = new Date();
    const curYear = now.getUTCFullYear();
    const curMonth = String(now.getUTCMonth() + 1).padStart(2, '0');
    const curDay = String(Math.min(28, now.getUTCDate())).padStart(2, '0');
    const todayStr = `${curYear}/${curMonth}/${String(now.getUTCDate()).padStart(2, '0')}`;
    let emptyStreak = 0;
    for (let yOff = 0; yOff < maxYears; yOff++) {
      const eYr = curYear - yOff;
      const sStr = `${eYr - 1}/${curMonth}/${curDay}`;
      const eStr = yOff > 0 ? `${eYr}/${curMonth}/${curDay}` : todayStr;
      const ajaxUrl = `https://markets.ft.com/data/equities/ajax/get-historical-prices?startDate=${sStr}&endDate=${eStr}&symbol=${xid}`;
      let added = 0;
      try {
        const r = await fetch(ajaxUrl, { headers: { 'User-Agent': UA, 'Accept': 'application/json' } });
        if (r.ok) {
          const j = await r.json();
          const h = String(j && j.html || '');
          for (const trMatch of h.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
            const tds = [...trMatch[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map(m => stripTags(m[1]));
            if (tds.length >= 5) {
              const mDt = tds[0].match(/([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})/);
              if (!mDt) continue;
              const mm = MONTH_MAP[mDt[1].toLowerCase()];
              if (!mm) continue;
              const iso = `${mDt[3]}-${mm}-${String(parseInt(mDt[2], 10)).padStart(2, '0')}`;
              const val = parseFloat(tds[4].replace(/,/g, ''));
              if (Number.isFinite(val) && val > 0) {
                if (!rowsMap.has(iso)) added++;
                rowsMap.set(iso, Math.round(val * 1e6) / 1e6);
              }
            }
          }
        }
      } catch (_) {}
      if (added === 0) {
        emptyStreak++;
        if ((rowsMap.size > 0 && emptyStreak >= 2) || emptyStreak >= 3) break;
      } else {
        emptyStreak = 0;
      }
    }
  }

  const rows = Array.from(rowsMap.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  if (rows.length < 2) throw new Error(`Insufficient FT price history for ${canonicalSym}`);

  const name = parsedMeta.name || canonicalSym;
  const ccyMatch = canonicalSym.match(/:([A-Za-z]{3})$/);
  const ccy = ccyMatch ? (ccyMatch[1].toUpperCase() === 'GBX' ? 'GBp' : ccyMatch[1].toUpperCase()) : (chartCurrency || 'USD');
  const dispTicker = finalBbg || baseSym;
  const dispSource = finalBbg ? 'bloomberg' : 'ft';

  return {
    ok: true,
    symbol: canonicalSym,
    displayTicker: dispTicker,
    displayTickerSource: dispSource,
    bbgTicker: finalBbg || null,
    currency: ccy,
    count: rows.length,
    start: rows[0][0],
    end: rows[rows.length - 1][0],
    rows,
    meta: {
      name,
      currency: ccy,
      expenseRatio: parsedMeta.expenseRatio || null,
      managementFee: parsedMeta.managementFee || null,
      aum: parsedMeta.aum || null,
      manager: parsedMeta.manager || null,
      shareInceptionDate: parsedMeta.shareInceptionDate || rows[0][0],
      inceptionDate: parsedMeta.shareInceptionDate || rows[0][0],
      isin: parsedMeta.isin || (isIsinCode(baseSym) ? baseSym : null),
      morningstarRating: parsedMeta.morningstarRating || null,
      bbgTicker: finalBbg || null,
      displayTicker: dispTicker,
      displayTickerSource: dispSource
    }
  };
}

// ============================================================================
// 3. Eastmoney (China Mutual Funds)
// ============================================================================
function extractJsVarJson(jsText, varName) {
  const idx = jsText.search(new RegExp(`var\\s+${varName}\\s*=\\s*`));
  if (idx < 0) return null;
  const eqIdx = jsText.indexOf('=', idx);
  let i = eqIdx + 1;
  while (i < jsText.length && /\s/.test(jsText[i])) i++;
  const opener = jsText[i];
  if (opener !== '[' && opener !== '{') return null;
  const closer = opener === '[' ? ']' : '}';
  let depth = 0, inStr = false, strCh = '', esc = false;
  for (let j = i; j < jsText.length; j++) {
    const ch = jsText[j];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === strCh) inStr = false;
    } else {
      if (ch === '"' || ch === "'") { inStr = true; strCh = ch; }
      else if (ch === opener) depth++;
      else if (ch === closer) {
        depth--;
        if (depth === 0) {
          try { return JSON.parse(jsText.slice(i, j + 1)); } catch (_) { return null; }
        }
      }
    }
  }
  return null;
}

async function fetchEastmoneyFund(rawCode) {
  const code = rawCode.trim().replace(/\D/g, '');
  if (!/^\d{6}$/.test(code)) throw new Error('China fund code must be 6 digits (e.g. 000001).');
  const pingUrl = `https://fund.eastmoney.com/pingzhongdata/${code}.js?v=${Date.now()}`;
  const resp = await fetch(pingUrl, {
    headers: { 'User-Agent': UA, 'Referer': `https://fund.eastmoney.com/${code}.html` }
  });
  if (!resp.ok) throw new Error(`Eastmoney HTTP ${resp.status}`);
  const jsText = await resp.text();

  const mName = jsText.match(/var\s+fS_name\s*=\s*"([^"]+)"/);
  const fundName = mName ? mName[1].trim() : `CN Fund ${code}`;
  const acTrend = extractJsVarJson(jsText, 'Data_ACWorthTrend') || [];
  const netTrend = extractJsVarJson(jsText, 'Data_netWorthTrend') || [];

  const rowsMap = new Map();
  let basis = 'Eastmoney Cumulative NAV (累计净值)';
  if (Array.isArray(acTrend) && acTrend.length >= 2) {
    for (const pt of acTrend) {
      if (Array.isArray(pt) && pt.length >= 2 && Number(pt[1]) > 0) {
        const dt = fmtUtcDate(Number(pt[0]) / 1000);
        if (dt) rowsMap.set(dt, Math.round(Number(pt[1]) * 1e6) / 1e6);
      }
    }
  }
  if (rowsMap.size < 2 && Array.isArray(netTrend) && netTrend.length >= 2) {
    basis = 'Eastmoney Unit NAV (单位净值)';
    for (const pt of netTrend) {
      if (pt && pt.x && Number(pt.y) > 0) {
        const dt = fmtUtcDate(Number(pt.x) / 1000);
        if (dt) rowsMap.set(dt, Math.round(Number(pt.y) * 1e6) / 1e6);
      }
    }
  }
  const rows = Array.from(rowsMap.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  if (rows.length < 2) throw new Error(`Insufficient Eastmoney NAV data for ${code}`);

  const mgrs = extractJsVarJson(jsText, 'Data_currentFundManager');
  let managerName = null;
  if (Array.isArray(mgrs) && mgrs.length) {
    managerName = mgrs.map(m => m && m.name).filter(Boolean).join(', ');
  }

  let aum = null;
  let mgmtFee = null;
  let inceptionDate = rows[0][0];
  try {
    const jbgkResp = await fetch(`https://fundf10.eastmoney.com/jbgk_${code}.html`, {
      headers: { 'User-Agent': UA, 'Referer': `https://fund.eastmoney.com/${code}.html` }
    });
    if (jbgkResp.ok) {
      const jbgk = await jbgkResp.text();
      const mAum = jbgk.match(/资产规模<\/th>\s*<td[^>]*>([\s\S]*?)<\/td>/);
      if (mAum) {
        const aTxt = stripTags(mAum[1]);
        const mNum = aTxt.match(/([\d.,]+亿元)/);
        aum = mNum ? mNum[1] : aTxt.slice(0, 32);
      }
      const mInc = jbgk.match(/成立日期\/规模<\/th>\s*<td[^>]*>([\s\S]*?)<\/td>/);
      if (mInc) {
        const mDt = stripTags(mInc[1]).match(/(\d{4})年(\d{1,2})月(\d{1,2})日/);
        if (mDt) inceptionDate = `${mDt[1]}-${mDt[2].padStart(2, '0')}-${mDt[3].padStart(2, '0')}`;
      }
      const mFee = jbgk.match(/管理费率<\/th>\s*<td[^>]*>([\s\S]*?)<\/td>/);
      if (mFee) mgmtFee = stripTags(mFee[1]).split('（')[0].trim();
    }
  } catch (_) {}

  return {
    ok: true,
    code,
    symbol: code,
    displayTicker: code,
    displayTickerSource: 'eastmoney',
    currency: 'CNY',
    returnBasis: basis,
    count: rows.length,
    start: rows[0][0],
    end: rows[rows.length - 1][0],
    rows,
    meta: {
      name: fundName,
      currency: 'CNY',
      aum,
      manager: managerName,
      managementFee: mgmtFee,
      shareInceptionDate: inceptionDate,
      inceptionDate,
      displayTicker: code,
      displayTickerSource: 'eastmoney'
    }
  };
}

// ============================================================================
// 4. Ken French Daily Risk-Free Rate (ZIP decompression via DecompressionStream)
// ============================================================================
async function unzipFirstFile(zipBuf) {
  const bytes = new Uint8Array(zipBuf);
  const view = new DataView(zipBuf);
  if (view.getUint32(0, true) !== 0x04034b50) throw new Error('Invalid ZIP header');
  const method = view.getUint16(8, true);
  const compSize = view.getUint32(18, true);
  const nameLen = view.getUint16(26, true);
  const extraLen = view.getUint16(28, true);
  const dataStart = 30 + nameLen + extraLen;
  const slice = bytes.subarray(dataStart, compSize > 0 ? dataStart + compSize : undefined);
  if (method === 0) return new TextDecoder('utf-8').decode(slice);
  if (method === 8) {
    const ds = new DecompressionStream('deflate-raw');
    const outStream = new Blob([slice]).stream().pipeThrough(ds);
    return await new Response(outStream).text();
  }
  throw new Error(`Unsupported ZIP compression method ${method}`);
}

async function fetchKenFrenchRf() {
  const url = 'https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/ftp/F-F_Research_Data_Factors_daily_CSV.zip';
  const resp = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!resp.ok) throw new Error(`Ken French HTTP ${resp.status}`);
  const csvText = await unzipFirstFile(await resp.arrayBuffer());
  const rows = [];
  for (const line of csvText.split(/\r?\n/)) {
    const parts = line.trim().split(',');
    if (parts.length >= 5 && /^\d{8}$/.test(parts[0].trim())) {
      const d = parts[0].trim();
      const rfPct = parseFloat(parts[4].trim());
      if (Number.isFinite(rfPct)) {
        rows.push([`${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`, Math.round((rfPct / 100) * 1e9) / 1e9]);
      }
    }
  }
  if (rows.length < 100) throw new Error('Ken French RF parse returned insufficient rows');
  return {
    ok: true,
    source: 'Ken French Data Library (F-F_Research_Data_Factors_daily)',
    count: rows.length,
    start: rows[0][0],
    end: rows[rows.length - 1][0],
    rows
  };
}

// ============================================================================
// Worker Entrypoint
// ============================================================================
export default {
  async fetch(request) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '');
    try {
      if (path === '' || path === '/health' || path === '/api/health') {
        return jsonResp(200, { ok: true, service: 'fund-analysis-cloud-proxy', version: '2.5', sources: ['yahoo', 'ft', 'eastmoney', 'kenfrench', 'openfigi'] });
      }
      if (path === '/api/openfigi/lookup') {
        const raw = (url.searchParams.get('ids') || url.searchParams.get('isins') || url.searchParams.get('isin') || '').trim();
        const ids = raw.split(/[\s,;]+/).filter(Boolean);
        if (!ids.length) return jsonResp(400, { ok: false, error: 'Missing ids parameter' });
        const map = await lookupBloombergTickersBatch(ids);
        return jsonResp(200, { ok: true, results: map });
      }
      if (path === '/api/yahoo/chart') {
        const rawQ = (url.searchParams.get('query') || url.searchParams.get('symbol') || '').trim();
        if (!rawQ) return jsonResp(400, { ok: false, error: 'Missing query parameter' });
        const resolved = await resolveYahooIdentifier(rawQ);
        const result = await fetchYahooDaily(resolved, rawQ);
        return jsonResp(200, result);
      }
      if (path === '/api/ft/daily' || path === '/api/ft/chart') {
        const sym = (url.searchParams.get('symbol') || url.searchParams.get('query') || '').trim();
        if (!sym) return jsonResp(400, { ok: false, error: 'Missing symbol parameter' });
        const years = url.searchParams.get('years') || '25';
        const result = await fetchFtDaily(sym, years);
        return jsonResp(200, result);
      }
      if (path === '/api/eastmoney/fund') {
        const code = (url.searchParams.get('code') || url.searchParams.get('query') || '').trim();
        if (!code) return jsonResp(400, { ok: false, error: 'Missing code parameter' });
        const result = await fetchEastmoneyFund(code);
        return jsonResp(200, result);
      }
      if (path === '/api/kenfrench/rf') {
        const result = await fetchKenFrenchRf();
        return jsonResp(200, result);
      }
      return jsonResp(404, { ok: false, error: `Unknown endpoint: ${path}` });
    } catch (err) {
      return jsonResp(502, { ok: false, error: String(err && err.message || err || 'Upstream fetch failed') });
    }
  }
};
