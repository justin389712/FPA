// ============================================================================
// 多基金比较看板主应用逻辑 (app.js) — 零依赖，支持离线运行与多次自保存重开
// ============================================================================
(function() {
  'use strict';

  const E = window.FundEngine;
  const P = window.FundParsers;
  const C = window.FundCharts;

  const PALETTE = [
    '#1d4ed8', '#0f766e', '#d97706', '#7c3aed', '#dc2626',
    '#0284c7', '#15803d', '#be185d', '#4f46e5', '#b45309'
  ];

  const PERIOD_OPTIONS = [
    { key: 'YTD', label: 'YTD' },
    { key: '1Y', label: '1Y' },
    { key: '3Y', label: '3Y' },
    { key: '5Y', label: '5Y' },
    { key: '10Y', label: '10Y' },
    { key: '20Y', label: '20Y' },
    { key: '30Y', label: '30Y' },
    { key: 'SI', label: 'Since Inception' },
    { key: 'CUSTOM', label: '自定义' }
  ];

  const ROLLING_OPTIONS = [
    { key: '1Y', label: '1Y', months: 12 },
    { key: '3Y', label: '3Y', months: 36 },
    { key: '5Y', label: '5Y', months: 60 }
  ];

  const FUND_INFO_FIELDS = [
    { key: 'ticker', label: 'BBG Ticker' },
    { key: 'name', label: 'Fund Name' },
    { key: 'shareClass', label: 'Share Class' },
    { key: 'currency', label: 'Currency' },
    { key: 'accInc', label: 'Acc / Inc' },
    { key: 'latestClose', label: 'Close Price' },
    { key: 'fundInceptionDate', label: 'Fund Inception' },
    { key: 'shareInceptionDate', label: 'Share Class Inception' },
    { key: 'aum', label: 'AUM' },
    { key: 'manager', label: 'Fund Manager' },
    { key: 'expenseRatio', label: 'Expense Ratio' },
    { key: 'isinCusip', label: 'ISIN / CUSIP' },
    { key: 'morningstarRating', label: 'Morningstar' }
  ];

  // Parse rich fund names (e.g. FT Markets / UCITS / Morningstar) into coreName, shareClass, currency, accInc
  function parseFundNameDetails(rawName, fallbackCurrency) {
    const orig = String(rawName || '').trim().replace(/\s+/g, ' ');
    if (!orig) {
      return { coreName: '', shareClass: null, currency: fallbackCurrency || null, accInc: null, parsed: false };
    }
    const CCY_RE = /^(USD|EUR|GBP|CHF|JPY|HKD|SGD|AUD|CAD|CNH|CNY|RMB|NZD|SEK|NOK|DKK|PLN|ZAR|MXN|BRL)$/i;
    const ACC_RE = /^(Accumulation|Accumulating|Accum|Acc|Capitalisation|Cap)$/i;
    const INC_RE = /^(Income|Inc|Distribution|Distributing|Dist|Dis|MDis|QDis|ADis|SDis|MInc|QInc|AInc|Dividend|Div|Mth|Monthly|Quarterly|MINCOME(?:\([A-Z0-9]+\))?|QINCOME(?:\([A-Z0-9]+\))?|AINCOME(?:\([A-Z0-9]+\))?)$/i;
    const NAMED_CLASS_RE = /^(Institutional|Inst|Investor|Retail|Administrative|Admin|Advisor|Adviser|Premier|Select|Wholesale|Super|Founders|Founder|Preferred|Private|Clean|Legacy|Core|Prime|Classic)$/i;
    const CODE_CLASS_RE = /^(?:[A-Z][0-9]?|[A-Z]{1,2}[0-9]|[IAYECWZXRMPDFBHNS][0-9]?|R[0-9]|Class\s+[A-Z0-9]+|[A-Z0-9]+\s+Class)$/i;
    const HYPH_CLASS_RE = /^(?:H-[A-Z][A-Z0-9]{0,2}|[A-Z][0-9]?-H)$/i;

    let currency = null;
    let accInc = null;
    let shareClass = null;
    let core = orig;

    // Pattern A: Hyphen-joined trailing share descriptor, e.g. "... Fund Y-Acc-USD", "... Fund A-MINCOME(G)-USD", "... Fund A-ACC-EUR (hedged)"
    const hyphRe = /\s+([A-Z][A-Z0-9]{0,2})-(Acc|Accum|Accumulation|Inc|Income|Dis|Dist|MDis|QDis|MINCOME(?:\([A-Z0-9]+\))?|QINCOME(?:\([A-Z0-9]+\))?|AINCOME(?:\([A-Z0-9]+\))?)-(USD|EUR|GBP|CHF|JPY|HKD|SGD|AUD|CAD|CNH|CNY|RMB|NZD|SEK|NOK|DKK)(?:\s*\([^)]*\)|\s+Hedged|\s*-\s*Hedged)?$/i;
    const mHyph = core.match(hyphRe);
    if (mHyph) {
      shareClass = mHyph[1].toUpperCase();
      accInc = /^acc/i.test(mHyph[2]) ? 'Acc' : 'Inc';
      currency = mHyph[3].toUpperCase();
      core = core.slice(0, mHyph.index).trim();
    } else {
      // Pattern B: Parenthesized distribution + currency, e.g. "... Fund A (acc) - USD", "... Fund I (mth) - EUR (hedged)"
      const parenRe = /\s+(?:Class\s+)?([A-Z][0-9]?|Institutional|Inst|Retail|Investor|Admin|Advisor|Adviser|Premier|Select)\s*\((acc|accum|inc|dis|dist|div|mth|qtr|s-a|ann|distributing|accumulating)\)(?:\s*-?\s*(USD|EUR|GBP|CHF|JPY|HKD|SGD|AUD|CAD|CNH|CNY|RMB|NZD|SEK|NOK|DKK))?(?:\s*\([^)]*\)|\s+Hedged)?$/i;
      const mParen = core.match(parenRe);
      if (mParen) {
        shareClass = mParen[1];
        accInc = /^acc/i.test(mParen[2]) ? 'Acc' : 'Inc';
        if (mParen[3]) currency = mParen[3].toUpperCase();
        core = core.slice(0, mParen.index).trim();
      } else {
        // Pattern C: Token-by-token peel from the right (e.g. "PIMCO GIS Income Fund Institutional USD Accumulation", "E Class USD Income", "A2 USD")
        let work = core.replace(/\s*\((?:USD|EUR|GBP|CHF|JPY|HKD|SGD|AUD|CAD|CNH|CNY|RMB)?\s*Hedged\)$/i, (m) => {
          const cm = m.match(/(USD|EUR|GBP|CHF|JPY|HKD|SGD|AUD|CAD|CNH|CNY|RMB)/i);
          if (cm && !currency) currency = cm[1].toUpperCase();
          return '';
        }).replace(/\s+Hedged$/i, '').trim();

        const CCY_SYM_MAP = {
          'US$': 'USD', 'USD$': 'USD', 'HK$': 'HKD', 'S$': 'SGD', 'SG$': 'SGD',
          'A$': 'AUD', 'AU$': 'AUD', 'C$': 'CAD', 'CA$': 'CAD', 'NZ$': 'NZD',
          '€': 'EUR', '£': 'GBP', '¥': 'JPY', '￥': 'CNY', 'RMB': 'CNY'
        };
        const tokens = work.split(' ');
        let cut = tokens.length;
        let matchedAny = false;
        // Peel up to 6 trailing metadata tokens (handles FT Markets, UCITS, and Yahoo Finance naming)
        for (let step = 0; step < 6 && cut > 1; step++) {
          const rawTok = tokens[cut - 1];
          const t = rawTok.replace(/^[([]|[)\],]$/g, '');
          const prev = cut >= 2 ? tokens[cut - 2].replace(/^[([]|[)\],]$/g, '') : '';
          // Trailing Hedged abbreviation (Hdg / Hgd / H)
          if (/^(Hdg|Hgd|Hedged)$/i.test(t)) {
            cut--;
            matchedAny = true;
            continue;
          }
          // Trailing currency symbol ($, US$, HK$, €, £, ¥)
          if (!currency && (t === '$' || CCY_SYM_MAP[t.toUpperCase()] || CCY_SYM_MAP[t])) {
            if (t === '$') {
              const fb = String(fallbackCurrency || '').toUpperCase();
              currency = ['USD', 'HKD', 'SGD', 'AUD', 'CAD', 'NZD'].includes(fb) ? fb : 'USD';
            } else {
              currency = CCY_SYM_MAP[t.toUpperCase()] || CCY_SYM_MAP[t];
            }
            cut--;
            matchedAny = true;
            continue;
          }
          if (!accInc && ACC_RE.test(t)) {
            accInc = 'Acc';
            cut--;
            matchedAny = true;
            continue;
          }
          if (!accInc && INC_RE.test(t)) {
            // Avoid stripping "Income" if it is part of the core fund name like "PIMCO GIS Income Fund"
            // Only peel "Income" when it is at the very end AFTER Fund/Portfolio/Trust OR after currency/shareClass
            const remainingStr = tokens.slice(0, cut - 1).join(' ');
            if (!/^Income$/i.test(t) || matchedAny || /\b(Fund|Portfolio|Trust|SICAV|ETF|Bond|Credit|Equity|Strategy)\b/i.test(remainingStr)) {
              accInc = 'Inc';
              cut--;
              matchedAny = true;
              continue;
            }
          }
          if (!currency && CCY_RE.test(t)) {
            currency = t.toUpperCase();
            cut--;
            matchedAny = true;
            continue;
          }
          if (!shareClass && /^Class$/i.test(t) && prev && (/^[A-Z][0-9]?$/i.test(prev) || HYPH_CLASS_RE.test(prev) || NAMED_CLASS_RE.test(prev))) {
            shareClass = HYPH_CLASS_RE.test(prev) ? prev.toUpperCase() : prev;
            cut -= 2;
            matchedAny = true;
            continue;
          }
          if (!shareClass && /^Class$/i.test(prev) && (/^[A-Z][0-9]?$/i.test(t) || HYPH_CLASS_RE.test(t) || NAMED_CLASS_RE.test(t))) {
            shareClass = HYPH_CLASS_RE.test(t) ? t.toUpperCase() : t;
            cut -= 2;
            matchedAny = true;
            continue;
          }
          if (!shareClass && HYPH_CLASS_RE.test(t) && cut >= 2) {
            shareClass = t.toUpperCase();
            cut--;
            matchedAny = true;
            continue;
          }
          if (!shareClass && NAMED_CLASS_RE.test(t) && (matchedAny || /\b(Fund|Portfolio|Trust|SICAV|Bond|Income|Equity|Strategy)\b/i.test(tokens.slice(0, cut - 1).join(' ')))) {
            shareClass = t;
            cut--;
            matchedAny = true;
            continue;
          }
          if (!shareClass && matchedAny && /^[A-Z][0-9]?$/i.test(t) && CODE_CLASS_RE.test(t)) {
            shareClass = t.toUpperCase();
            cut--;
            matchedAny = true;
            continue;
          }
          break;
        }
        if (matchedAny && cut >= 2) {
          core = tokens.slice(0, cut).join(' ').replace(/[\s\-–—:,]+$/, '').trim();
        }
      }
    }

    if (!currency && fallbackCurrency) currency = String(fallbackCurrency).toUpperCase();
    return {
      coreName: core || orig,
      shareClass: shareClass || null,
      currency: currency || null,
      accInc: accInc || null,
      parsed: Boolean(shareClass || accInc || (core && core !== orig))
    };
  }

  // Strip trailing "as of <date>" from AUM strings (e.g. "67.8bn GBP as of 31 Oct 2026" -> { display: "67.8bn GBP", asOf: "31 Oct 2026" })
  function splitAumAndAsOf(rawAum) {
    const s = String(rawAum || '').trim();
    if (!s || s === '—') return { display: '—', asOf: null };
    const m = s.match(/\s*\(?\s*as\s+of\s+([^)]+?)\s*\)?\s*$/i);
    if (!m) return { display: s, asOf: null };
    const clean = s.slice(0, m.index).replace(/[\s,;\-–—]+$/, '').trim();
    const asOf = m[1].trim();
    return { display: clean || s, asOf: asOf || null };
  }

  // Resolve a concise, distinguishable core fund name for charts & tables
  function getCoreFundLabel(fund, allFunds, maxLen) {
    if (!fund) return '';
    const parsed = parseFundNameDetails(fund.name || fund.ticker, fund.currency);
    let base = parsed.coreName || fund.name || fund.ticker;
    // Disambiguate if 2+ active funds share the same core name
    if (Array.isArray(allFunds) && allFunds.length > 1) {
      const sameCount = allFunds.filter(other => {
        const op = parseFundNameDetails(other.name || other.ticker, other.currency);
        return (op.coreName || other.name || other.ticker) === base;
      }).length;
      if (sameCount > 1) {
        const tags = [parsed.shareClass, parsed.currency, parsed.accInc].filter(Boolean);
        const suffix = tags.length ? tags.join(' ') : fund.ticker;
        base = `${base} (${suffix})`;
      }
    }
    if (maxLen && base.length > maxLen) {
      const cut = base.slice(0, maxLen - 1);
      const lastSp = cut.lastIndexOf(' ');
      base = (lastSp > maxLen * 0.55 ? cut.slice(0, lastSp) : cut).replace(/[\s\-–—,:]+$/, '') + '…';
    }
    return base;
  }

  // Chart data label: prioritize BBG Ticker when available (or non-opaque market ticker),
  // otherwise fall back cleanly to the core fund name (never show raw opaque ISIN or 0P... code)
  function getChartFundLabel(fund, allFunds, maxLen) {
    if (!fund) return '';
    if (fund.bbgTicker) return String(fund.bbgTicker).trim();
    const tk = String(fund.ticker || '').trim();
    if (fund.tickerSource === 'bloomberg' && tk) return tk;
    // Built-in ETFs / exchange tickers (e.g. SPY, QQQ, AGG) are already Bloomberg root tickers
    if (tk && !isOpaqueFundCode(tk) && fund.tickerSource !== 'generated') return tk;
    return getCoreFundLabel(fund, allFunds, maxLen);
  }

  function formatFundFactCellHtml(fieldKey, val) {
    if (fieldKey === 'manager' && val && val !== '—') {
      const s = String(val).trim();
      const re = /([^\d\n,;]+?)\s+(\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\s+\d{4}|\d{4}-\d{2}-\d{2})/gi;
      const pairs = [];
      let m;
      while ((m = re.exec(s)) !== null) {
        const nm = m[1].replace(/^[,;\s·•-]+|[,;\s·•-]+$/g, '').trim();
        const dt = m[2].trim();
        if (nm && dt) pairs.push([nm, dt]);
      }
      if (pairs.length >= 1) {
        return `<div class="mgr-grid">${pairs.map(([nm, dt]) => `<span class="mgr-name">${esc(nm)}</span><span class="mgr-date">${esc(dt)}</span>`).join('')}</div>`;
      }
    }
    return escMultiline(val);
  }

  // Unified Fund Facts field value resolver (table, mobile cards, provenance modal, CSV)
  function getFundFactDisplayValue(f, fieldKey) {
    if (fieldKey === 'latestClose') return getLatestCloseInfo(f).display;
    const off = f.meta && f.meta.official ? f.meta.official : null;
    const customFields = f.meta && f.meta.fields ? f.meta.fields : null;
    const rec = (off && off.fields[fieldKey]) ? off.fields[fieldKey] : (customFields && customFields[fieldKey] ? customFields[fieldKey] : null);
    const rawName = (off && off.fields.name && off.fields.name.value)
      ? off.fields.name.value
      : ((customFields && customFields.name && customFields.name.value) ? customFields.name.value : f.name);
    const parsed = parseFundNameDetails(rawName, f.currency);

    if (fieldKey === 'name') {
      return parsed.coreName || rawName || f.name || '—';
    }
    if (fieldKey === 'shareClass') {
      if (parsed.shareClass) return parsed.shareClass;
      return (rec && rec.value) ? rec.value : '—';
    }
    if (fieldKey === 'currency') {
      if (parsed.currency) return parsed.currency;
      if (f.currency) return f.currency;
      return (rec && rec.value) ? rec.value : '—';
    }
    if (fieldKey === 'accInc') {
      if (parsed.accInc) return parsed.accInc;
      return (rec && rec.value) ? rec.value : '—';
    }
    if (fieldKey === 'aum') {
      const rawAum = (rec && rec.value) ? rec.value : '';
      return splitAumAndAsOf(rawAum).display;
    }
    let val = (rec && rec.value) ? rec.value : '—';
    if (val === '—') {
      if (fieldKey === 'ticker') val = f.ticker;
      else if (fieldKey === 'shareInceptionDate' && f.series && f.series.dates && f.series.dates.length) val = f.series.dates[0];
    }
    return val;
  }

  function buildFundFactsAumNote(funds) {
    const entries = [];
    for (const f of (funds || [])) {
      const off = f.meta && f.meta.official ? f.meta.official : null;
      const customFields = f.meta && f.meta.fields ? f.meta.fields : null;
      const rec = (off && off.fields.aum) ? off.fields.aum : (customFields && customFields.aum ? customFields.aum : null);
      if (!rec || !rec.value) continue;
      const sp = splitAumAndAsOf(rec.value);
      if (sp.asOf) {
        entries.push({ ticker: f.ticker, asOf: sp.asOf });
      }
    }
    if (!entries.length) return '';
    const uniqueDates = Array.from(new Set(entries.map(e => e.asOf)));
    if (uniqueDates.length === 1 && entries.length === funds.length) {
      return `Note: AUM as of ${uniqueDates[0]}.`;
    }
    return 'Note: AUM as of ' + entries.map(e => `${e.ticker} (${e.asOf})`).join(' · ') + '.';
  }

  // 运行时状态（从内嵌 JSON 载荷恢复）
  let STATE = null;
  // 瞬时状态：绝不写入“保存当前看板”的 JSON 中！
  const TRANSIENT = {
    settingsOpen: false,
    scorecardWeightsOpen: false,
    importSource: 'auto',
    mainDraftStart: '',
    mainDraftEnd: '',
    riskDraftStart: '',
    riskDraftEnd: '',
    narrowRiskFundId: null,
    stressMetric: 'cumReturn',
    stressCategory: 'ALL',
    stressSort: 'newest',
    statusMsg: '',
    statusType: 'info',
    modalContent: null
  };

  // 运行时解压后的序列缓存
  let SERIES_CACHE = new Map();

  // Stress Scenarios: 优先读取外部 ./stress-scenarios.json（GitHub 网页直接维护，无需重打包），并合并浏览器本地自定义情景
  const CUSTOM_STRESS_LS_KEY = 'FUND_ANALYSIS_CUSTOM_STRESS_V1';
  let EXTERNAL_STRESS_SCENARIOS = null;
  let CUSTOM_STRESS_SCENARIOS = [];

  function normalizeStressScenarioItem(raw, isCustom) {
    if (!raw || typeof raw !== 'object') return null;
    const name = String(raw.name || '').trim();
    const start = String(raw.start || '').trim().slice(0, 10);
    const end = String(raw.end || '').trim().slice(0, 10);
    if (!name || !/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end) || start > end) {
      return null;
    }
    const validCats = ['Equity', 'Rates', 'Credit', 'Macro'];
    const rawCat = String(raw.category || 'Macro').trim();
    const category = validCats.find(c => c.toLowerCase() === rawCat.toLowerCase()) || 'Macro';
    const yearTag = start.slice(0, 4);
    const autoShort = `${yearTag} ${name.replace(/^\d{4}\s*/, '').split(/\s+/).slice(0, 2).join(' ')}`.slice(0, 14).trim();
    const shortLabel = String(raw.shortLabel || '').trim() || autoShort;
    const id = String(raw.id || '').trim() || `${isCustom ? 'custom' : 'ext'}_${start.replace(/-/g, '')}_${name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 24)}`;
    return {
      id,
      name,
      shortLabel,
      category,
      start,
      end,
      note: String(raw.note || '').trim() || `${name} (${start} ~ ${end})`,
      isNew: Boolean(raw.isNew),
      isCustom: Boolean(isCustom || raw.isCustom)
    };
  }

  function loadCustomStressScenariosFromStorage() {
    try {
      if (typeof localStorage === 'undefined' || !localStorage) return;
      const raw = localStorage.getItem(CUSTOM_STRESS_LS_KEY);
      if (!raw) { CUSTOM_STRESS_SCENARIOS = []; return; }
      const arr = JSON.parse(raw);
      if (!Array.isArray(arr)) { CUSTOM_STRESS_SCENARIOS = []; return; }
      CUSTOM_STRESS_SCENARIOS = arr.map(x => normalizeStressScenarioItem(x, true)).filter(Boolean);
    } catch (_) {
      CUSTOM_STRESS_SCENARIOS = [];
    }
  }

  function saveCustomStressScenariosToStorage() {
    try {
      if (typeof localStorage === 'undefined' || !localStorage) return;
      const clean = CUSTOM_STRESS_SCENARIOS.map(sc => ({
        id: sc.id,
        name: sc.name,
        shortLabel: sc.shortLabel,
        category: sc.category,
        start: sc.start,
        end: sc.end,
        note: sc.note
      }));
      localStorage.setItem(CUSTOM_STRESS_LS_KEY, JSON.stringify(clean));
    } catch (_) {}
  }

  async function loadExternalStressScenarios() {
    if (typeof location === 'undefined' || !/^https?:$/i.test(location.protocol) || typeof fetch !== 'function') {
      return false;
    }
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => { try { ctrl.abort(); } catch (_) {} }, 4000) : null;
    try {
      const resp = await fetch('./stress-scenarios.json', ctrl ? { cache: 'no-store', signal: ctrl.signal } : { cache: 'no-store' });
      if (!resp || !resp.ok) return false;
      const data = await resp.json();
      const rawList = Array.isArray(data) ? data : (data && Array.isArray(data.scenarios) ? data.scenarios : null);
      if (!rawList || !rawList.length) return false;
      const parsed = rawList.map(x => normalizeStressScenarioItem(x, false)).filter(Boolean);
      if (!parsed.length) return false;
      EXTERNAL_STRESS_SCENARIOS = parsed;
      return true;
    } catch (_) {
      return false;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  function getAllStressScenarios() {
    const base = (Array.isArray(EXTERNAL_STRESS_SCENARIOS) && EXTERNAL_STRESS_SCENARIOS.length)
      ? EXTERNAL_STRESS_SCENARIOS
      : E.STRESS_SCENARIOS;
    const merged = [];
    const seen = new Set();
    for (const sc of base) {
      if (!sc || seen.has(sc.id)) continue;
      seen.add(sc.id);
      merged.push(sc);
    }
    for (const sc of CUSTOM_STRESS_SCENARIOS) {
      if (!sc || seen.has(sc.id)) continue;
      seen.add(sc.id);
      merged.push({ ...sc, isCustom: true });
    }
    merged.sort((a, b) => String(a.start || '').localeCompare(String(b.start || '')));
    return merged;
  }

  function deleteCustomStressScenario(id) {
    const before = CUSTOM_STRESS_SCENARIOS.length;
    CUSTOM_STRESS_SCENARIOS = CUSTOM_STRESS_SCENARIOS.filter(sc => sc.id !== id);
    if (CUSTOM_STRESS_SCENARIOS.length !== before) {
      saveCustomStressScenariosToStorage();
      renderAll();
      showToast('Custom stress scenario removed.', 'info');
    }
  }

  function openCustomStressModal() {
    const todayIso = new Date().toISOString().slice(0, 10);
    const listHtml = CUSTOM_STRESS_SCENARIOS.length
      ? `
        <div style="margin-top:16px;padding-top:12px;border-top:1px solid var(--border)">
          <div style="font-size:12px;font-weight:600;color:var(--text);margin-bottom:8px">Saved Custom Scenarios (${CUSTOM_STRESS_SCENARIOS.length})</div>
          <div style="display:flex;flex-direction:column;gap:8px;max-height:190px;overflow:auto">
            ${CUSTOM_STRESS_SCENARIOS.map(sc => `
              <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 10px;border:1px solid var(--border);border-radius:8px;background:var(--surface-2, #f8fafc)">
                <div style="min-width:0">
                  <div style="font-size:12.5px;font-weight:600;color:var(--text)">${esc(sc.name)} <span class="stress-cat-pill cat-${sc.category.toLowerCase()}" style="margin-left:4px">${esc(sc.category)}</span></div>
                  <div style="font-size:11px;color:var(--muted);margin-top:2px">${esc(sc.start)} ~ ${esc(sc.end)}${sc.note ? ` · ${esc(sc.note)}` : ''}</div>
                </div>
                <div style="display:flex;gap:6px;flex-shrink:0">
                  <button type="button" class="btn-dl" data-copy-custom-stress-json="${esc(sc.id)}" title="Copy JSON object to paste into GitHub stress-scenarios.json">Copy JSON</button>
                  <button type="button" class="btn-dl" data-modal-del-custom-stress="${esc(sc.id)}" style="color:#dc2626;border-color:rgba(220,38,38,0.35)">Delete</button>
                </div>
              </div>
            `).join('')}
          </div>
        </div>
      `
      : '';

    const html = `
      <form id="customStressForm" style="display:flex;flex-direction:column;gap:12px">
        <div style="display:grid;grid-template-columns:1fr 140px;gap:10px">
          <div>
            <label style="display:block;font-size:11.5px;font-weight:600;color:var(--muted);margin-bottom:4px">Scenario Name *</label>
            <input type="text" id="csNameInput" required placeholder="e.g., Middle East Oil Shock 2027" style="width:100%;padding:7px 10px;border:1px solid var(--border);border-radius:6px;font-size:13px;background:var(--card-bg,#fff);color:var(--text)" />
          </div>
          <div>
            <label style="display:block;font-size:11.5px;font-weight:600;color:var(--muted);margin-bottom:4px">Category</label>
            <select id="csCatInput" style="width:100%;padding:7px 8px;border:1px solid var(--border);border-radius:6px;font-size:13px;background:var(--card-bg,#fff);color:var(--text)">
              <option value="Macro">Macro</option>
              <option value="Equity">Equity</option>
              <option value="Rates">Rates</option>
              <option value="Credit">Credit</option>
            </select>
          </div>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr 140px;gap:10px">
          <div>
            <label style="display:block;font-size:11.5px;font-weight:600;color:var(--muted);margin-bottom:4px">Start Date *</label>
            <input type="date" id="csStartInput" required max="${todayIso}" style="width:100%;padding:7px 10px;border:1px solid var(--border);border-radius:6px;font-size:13px;background:var(--card-bg,#fff);color:var(--text)" />
          </div>
          <div>
            <label style="display:block;font-size:11.5px;font-weight:600;color:var(--muted);margin-bottom:4px">End Date *</label>
            <input type="date" id="csEndInput" required max="${todayIso}" style="width:100%;padding:7px 10px;border:1px solid var(--border);border-radius:6px;font-size:13px;background:var(--card-bg,#fff);color:var(--text)" />
          </div>
          <div>
            <label style="display:block;font-size:11.5px;font-weight:600;color:var(--muted);margin-bottom:4px">Short Label</label>
            <input type="text" id="csShortInput" placeholder="e.g., 2027 Oil" maxlength="16" style="width:100%;padding:7px 10px;border:1px solid var(--border);border-radius:6px;font-size:13px;background:var(--card-bg,#fff);color:var(--text)" />
          </div>
        </div>
        <div>
          <label style="display:block;font-size:11.5px;font-weight:600;color:var(--muted);margin-bottom:4px">Description / Note (Optional)</label>
          <input type="text" id="csNoteInput" placeholder="Brief summary of market trigger & impact" style="width:100%;padding:7px 10px;border:1px solid var(--border);border-radius:6px;font-size:13px;background:var(--card-bg,#fff);color:var(--text)" />
        </div>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:2px">
          <button type="submit" class="p-btn active" style="padding:7px 16px;font-weight:600">+ Add Scenario</button>
        </div>
      </form>
      ${listHtml}
      <div style="margin-top:12px;font-size:11px;color:var(--muted);line-height:1.5">
        Custom scenarios are saved locally in your browser. To share permanently across all users without rebuilding <code>index.html</code>, click <b>Copy JSON</b> and paste into <code>stress-scenarios.json</code> in your GitHub repository.
      </div>
    `;
    openModal('Add Custom Stress Scenario', html);

    const form = document.getElementById('customStressForm');
    if (form) {
      form.addEventListener('submit', (ev) => {
        ev.preventDefault();
        const item = normalizeStressScenarioItem({
          name: document.getElementById('csNameInput').value,
          category: document.getElementById('csCatInput').value,
          start: document.getElementById('csStartInput').value,
          end: document.getElementById('csEndInput').value,
          shortLabel: document.getElementById('csShortInput').value,
          note: document.getElementById('csNoteInput').value
        }, true);
        if (!item) {
          showToast('Please enter a valid scenario name and date range (Start Date <= End Date).', 'error');
          return;
        }
        CUSTOM_STRESS_SCENARIOS = CUSTOM_STRESS_SCENARIOS.filter(x => x.id !== item.id);
        CUSTOM_STRESS_SCENARIOS.push(item);
        saveCustomStressScenariosToStorage();
        const modal = document.getElementById('detailModal');
        if (modal) modal.classList.remove('open');
        renderAll();
        showToast(`Added custom stress scenario: ${item.name} (${item.start} ~ ${item.end}).`, 'success');
      });
    }
    document.querySelectorAll('[data-modal-del-custom-stress]').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-modal-del-custom-stress');
        deleteCustomStressScenario(id);
        openCustomStressModal();
      });
    });
    document.querySelectorAll('[data-copy-custom-stress-json]').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-copy-custom-stress-json');
        const sc = CUSTOM_STRESS_SCENARIOS.find(x => x.id === id);
        if (!sc) return;
        const snippet = JSON.stringify({
          id: sc.id.replace(/^custom_/, ''),
          name: sc.name,
          shortLabel: sc.shortLabel,
          category: sc.category,
          start: sc.start,
          end: sc.end,
          note: sc.note
        }, null, 2);
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(snippet).then(() => {
            btn.textContent = 'COPIED ✓';
            setTimeout(() => { btn.textContent = 'Copy JSON'; }, 1600);
          }).catch(() => {});
        }
      });
    });
  }

  function esc(s) {
    if (s === null || s === undefined) return '';
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function escMultiline(s) {
    return esc(s).replace(/\n/g, '<br>');
  }

  function getLatestCloseInfo(fund) {
    if (!fund || !fund.series || !fund.series.values || !fund.series.values.length) {
      return { display: '—', raw: null, date: '—', currency: fund ? (fund.currency || '—') : '—' };
    }
    const idx = fund.series.values.length - 1;
    const raw = fund.series.values[idx];
    const date = fund.series.dates[idx] || fund.asOf || '—';
    if (!Number.isFinite(raw)) {
      return { display: '—', raw: null, date, currency: fund.currency || '—' };
    }
    const decimals = Math.abs(raw) < 1 ? 4 : 2;
    const numStr = raw.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
    const cur = fund.currency ? `${fund.currency} ` : '';
    return { display: `${cur}${numStr}`, raw, date, currency: fund.currency || '—' };
  }

  function showToast(msg, type = 'info') {
    TRANSIENT.statusMsg = msg;
    TRANSIENT.statusType = type;
    const el = document.getElementById('statusBanner');
    if (el) {
      el.className = `status-banner status-${type}`;
      el.textContent = msg;
      el.style.display = msg ? 'block' : 'none';
    }
  }

  // ---------------- 序列编解码（共享 datePool 压缩） ----------------
  function decodeSeriesEntry(entry) {
    if (SERIES_CACHE.has(entry.id)) return SERIES_CACHE.get(entry.id);
    const pool = STATE.datePool || [];
    let rawRows = [];
    if (entry.idxArr && entry.valArr) {
      rawRows = new Array(entry.idxArr.length);
      for (let i = 0; i < entry.idxArr.length; i++) {
        rawRows[i] = [pool[entry.idxArr[i]], entry.valArr[i]];
      }
    } else if (entry.rows) {
      rawRows = entry.rows;
    }
    const cleaned = E.validateAndCleanSeries(rawRows, entry.seriesType || 'price');
    SERIES_CACHE.set(entry.id, cleaned);
    return cleaned;
  }

  function encodeRowsIntoPool(rows) {
    const pool = STATE.datePool || (STATE.datePool = []);
    const map = new Map();
    for (let i = 0; i < pool.length; i++) map.set(pool[i], i);
    const idxArr = [];
    const valArr = [];
    for (const [d, v] of rows) {
      let idx = map.get(d);
      if (idx === undefined) {
        idx = pool.length;
        pool.push(d);
        map.set(d, idx);
      }
      idxArr.push(idx);
      valArr.push(v);
    }
    return { idxArr, valArr };
  }

  function getActiveFunds() {
    const out = [];
    for (const fid of STATE.selectedFundIds) {
      const f = STATE.funds[fid];
      if (!f) continue;
      // 官方底库独立恢复（仅非导入记录才关联官方底库）
      const official = !f.isImported ? STATE.officialCatalog[f.ticker] : null;
      const meta = official ? {
        shareInceptionDate: official.fields.shareInceptionDate ? official.fields.shareInceptionDate.value : null,
        fundInceptionDate: official.fields.fundInceptionDate ? official.fields.fundInceptionDate.value : null,
        official
      } : (f.meta || {});
      out.push({
        ...f,
        meta,
        series: decodeSeriesEntry(f)
      });
    }
    return out;
  }

  function getReferenceObj(refId) {
    if (!refId || refId === 'NONE') return null;
    if (STATE.references[refId]) {
      const r = STATE.references[refId];
      return { ...r, series: decodeSeriesEntry(r) };
    }
    if (STATE.funds[refId]) {
      const f = STATE.funds[refId];
      return { ...f, seriesType: 'price', series: decodeSeriesEntry(f) };
    }
    return null;
  }

  function buildRfConfig() {
    const allowedRfIds = ['BIL', '^IRX', 'FF_RF_DAILY'];
    const allowedRfId = (allowedRfIds.includes(STATE.rfSeriesId) && STATE.references[STATE.rfSeriesId]) ? STATE.rfSeriesId : 'BIL';
    STATE.rfMode = 'series';
    STATE.rfSeriesId = allowedRfId;
    const ref = getReferenceObj(allowedRfId);
    return { mode: 'series', seriesObj: ref };
  }

  function buildMarConfig() {
    STATE.marMode = 'fixed';
    STATE.marRate = 0;
    return { mode: 'fixed', annualRate: 0 };
  }

  function isNarrowScreen() {
    return window.innerWidth <= 900;
  }

  // ---------------- 格式化显示工具 ----------------
  function formatMetricDisplay(rowDef, cell) {
    if (!cell) return '—';
    if (rowDef.fmt === 'recoveryDate') {
      if (cell.isUnrecovered) return 'Unrecovered';
      return cell.value || '—';
    }
    if (cell.value === null || cell.value === undefined) return '—';
    const v = cell.value;
    switch (rowDef.fmt) {
      case 'pct': return `${(v * 100).toFixed(2)}%`;
      case 'pct1': return `${(v * 100).toFixed(1)}%`;
      case 'pct4': return `${(v * 100).toFixed(4)}%`;
      case 'num2': return Number(v).toFixed(2);
      case 'num3': return Number(v).toFixed(3);
      case 'ratioPct': return `${Number(v).toFixed(3)} (${(v * 100).toFixed(1)}%)`;
      case 'int': return String(Math.round(v));
      case 'days': return `${Math.round(v)} days`;
      case 'months': return `${Math.round(v)} mo`;
      case 'date': return String(v);
      default: return String(v);
    }
  }

  function formatFixedCell(v) {
    if (v === null || v === undefined || !Number.isFinite(v)) return '—';
    const sign = v > 0 ? '+' : '';
    return `${sign}${(v * 100).toFixed(2)}%`;
  }

  function valueToneClass(rowDef, cell) {
    if (!cell || cell.value === null || typeof cell.value !== 'number') return 'val-muted';
    if (['pct', 'pct4'].includes(rowDef.fmt)) {
      if (rowDef.key.toLowerCase().includes('vol') || rowDef.key.toLowerCase().includes('tracking') || rowDef.key.toLowerCase().includes('downside') || rowDef.key.toLowerCase().includes('ulcer') || rowDef.key.toLowerCase().includes('underwater')) {
        return '';
      }
      if (cell.value > 0) return 'val-pos';
      if (cell.value < 0) return 'val-neg';
    }
    return '';
  }


  // ---------------- 通用图表 PNG 与底层数据 CSV 导出引擎 ----------------
  function csvCell(v) {
    if (v === null || v === undefined) return '';
    const s = String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  let ACTIVE_CSV_TRIGGER = null;

  function tsvCell(val) {
    const s = (val === null || val === undefined) ? '' : String(val).replace(/\t/g, ' ');
    return /[\"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  function csvTextToTsv(csvText) {
    const text = String(csvText || '').replace(/^\uFEFF/, '');
    const rows = [];
    let row = [];
    let cell = '';
    let inQuotes = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQuotes) {
        if (ch === '"') {
          if (text[i + 1] === '"') { cell += '"'; i++; }
          else inQuotes = false;
        } else {
          cell += ch;
        }
      } else {
        if (ch === '"') inQuotes = true;
        else if (ch === ',') { row.push(cell); cell = ''; }
        else if (ch === '\r') {
          if (text[i + 1] === '\n') i++;
          row.push(cell); rows.push(row); row = []; cell = '';
        } else if (ch === '\n') {
          row.push(cell); rows.push(row); row = []; cell = '';
        } else {
          cell += ch;
        }
      }
    }
    if (cell.length > 0 || row.length > 0) {
      row.push(cell);
      rows.push(row);
    }
    return rows.map(r => r.map(tsvCell).join('\t')).join('\r\n');
  }

  async function copyTextToClipboard(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch (_) {}
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-9999px';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand && document.execCommand('copy');
      ta.remove();
      return Boolean(ok);
    } catch (_) {
      return false;
    }
  }

  function triggerCsvBlobDownload(csvContent, filename) {
    const payload = csvContent.startsWith('\uFEFF') ? csvContent : ('\uFEFF' + csvContent);
    const blob = new Blob([payload], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
    showToast(`Exported ${filename}`, 'success');
  }

  async function copyOrDownloadTableData(tsvText, csvContent, filename, triggerBtn, forceDownload) {
    if (forceDownload) {
      triggerCsvBlobDownload(csvContent, filename);
      return;
    }
    const copied = await copyTextToClipboard(tsvText);
    if (copied) {
      if (triggerBtn) {
        const origTxt = triggerBtn.dataset.origLabel || triggerBtn.textContent;
        triggerBtn.dataset.origLabel = origTxt;
        triggerBtn.textContent = 'COPIED ✓';
        setTimeout(() => { triggerBtn.textContent = origTxt; }, 1600);
      }
      showToast('已复制表格数据到剪贴板，可直接 Ctrl+V 粘贴到 Excel（按住 Shift 点击可下载 .csv 文件）。', 'success');
      return;
    }
    triggerCsvBlobDownload(csvContent, filename);
  }

  function downloadCsvRows(headers, rows, filename) {
    const csvLines = [headers.map(csvCell).join(',')];
    const tsvLines = [headers.map(tsvCell).join('\t')];
    for (const r of rows) {
      csvLines.push(r.map(csvCell).join(','));
      tsvLines.push(r.map(tsvCell).join('\t'));
    }
    const trig = ACTIVE_CSV_TRIGGER;
    ACTIVE_CSV_TRIGGER = null;
    copyOrDownloadTableData(
      tsvLines.join('\r\n'),
      csvLines.join('\r\n'),
      filename,
      trig ? trig.btn : null,
      Boolean(trig && trig.forceDownload)
    );
  }

  function copySvgAsPng(containerId, titleText, fallbackFilename, triggerBtn) {
    const host = document.getElementById(containerId);
    const svgEl = host ? host.querySelector('svg') : null;
    if (!svgEl) {
      showToast('No chart available to copy in the current window.', 'warn');
      return;
    }
    const cs = getComputedStyle(document.documentElement);
    const vars = {
      '--text': cs.getPropertyValue('--text').trim() || '#1e293b',
      '--text-sub': cs.getPropertyValue('--text-sub').trim() || '#475569',
      '--text-muted': cs.getPropertyValue('--text-muted').trim() || '#64748b',
      '--grid-line': cs.getPropertyValue('--grid-line').trim() || '#e2e8f0',
      '--axis-strong': cs.getPropertyValue('--axis-strong').trim() || '#94a3b8',
      '--surface': '#ffffff',
      '--border': cs.getPropertyValue('--border').trim() || '#e2e8f0'
    };
    const vb = (svgEl.getAttribute('viewBox') || '0 0 600 340').split(/\s+/).map(Number);
    const origW = vb[2] || 600;
    const origH = vb[3] || 340;
    const titlePad = titleText ? 34 : 12;
    const padX = 16, padB = 14;

    // If host contains a Rolling Pos. Per. table above the SVG, render it as native SVG above the chart
    let posTableSvg = '';
    let tblOffset = 0;
    const posTbl = host.querySelector('.roll-pos-table');
    if (posTbl) {
      const escXml = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
      const ths = Array.from(posTbl.querySelectorAll('thead th'));
      const bodyRows = Array.from(posTbl.querySelectorAll('tbody tr')).map(tr => Array.from(tr.querySelectorAll('td')).map(td => td.textContent.trim()));
      const nDataCols = Math.max(0, ths.length - 1);
      if (nDataCols > 0) {
        const tblW = origW;
        const firstColW = Math.min(110, Math.max(82, tblW * 0.16));
        const dataColW = (tblW - firstColW) / nDataCols;
        const hdrH = 34;
        const rowH = 22;
        const totalTblH = hdrH + bodyRows.length * rowH;
        const hdrFs = nDataCols <= 5 ? 10 : (nDataCols <= 7 ? 9 : 8);
        const cellFs = nDataCols <= 6 ? 10 : 9;
        const ff = '"Microsoft YaHei", "微软雅黑", sans-serif';
        let tParts = [];
        // Table frame + header background
        tParts.push(`<rect x="0" y="0" width="${tblW}" height="${totalTblH}" rx="6" fill="#ffffff" stroke="#e2e8f0" stroke-width="1"/>`);
        tParts.push(`<rect x="0.5" y="0.5" width="${tblW - 1}" height="${hdrH - 0.5}" rx="5.5" fill="#f8fafc"/>`);
        tParts.push(`<line x1="0" y1="${hdrH}" x2="${tblW}" y2="${hdrH}" stroke="#e2e8f0" stroke-width="1"/>`);
        // Vertical dividers
        for (let ci = 0; ci < nDataCols; ci++) {
          const vx = firstColW + ci * dataColW;
          tParts.push(`<line x1="${vx.toFixed(1)}" y1="0" x2="${vx.toFixed(1)}" y2="${totalTblH}" stroke="#f1f5f9" stroke-width="1"/>`);
        }
        // Header Col 0 (Total: XX, left-aligned)
        const cornerTxt = ths[0] ? ths[0].textContent.trim() : '';
        tParts.push(`<text x="8" y="${(hdrH / 2 + 3.5).toFixed(1)}" font-family='${ff}' font-size="${hdrFs}" font-weight="600" fill="#000000">${escXml(cornerTxt)}</text>`);
        // Header Fund / BM columns
        for (let ci = 0; ci < nDataCols; ci++) {
          const th = ths[ci + 1];
          const cx = firstColW + (ci + 0.5) * dataColW;
          const isBm = th.classList.contains('roll-th-bm');
          const iconEl = th.querySelector('i');
          if (isBm) {
            const bmLine1 = (th.querySelector('.roll-th-inner span') || {}).textContent || 'BM';
            const bmLine2 = (th.querySelector('.roll-bm-sub') || {}).textContent || '';
            const strokeCol = iconEl ? (iconEl.style.borderTopColor || '#334155') : '#334155';
            const line1Y = bmLine2 ? 13 : (hdrH / 2 + 3.5);
            tParts.push(`<line x1="${(cx - 17).toFixed(1)}" y1="${(line1Y - 3.2).toFixed(1)}" x2="${(cx - 6).toFixed(1)}" y2="${(line1Y - 3.2).toFixed(1)}" stroke="${escXml(strokeCol)}" stroke-width="2" stroke-dasharray="3,2"/>`);
            tParts.push(`<text x="${(cx - 3).toFixed(1)}" y="${line1Y.toFixed(1)}" font-family='${ff}' font-size="${hdrFs}" font-weight="600" fill="#000000">${escXml(bmLine1.trim())}</text>`);
            if (bmLine2) {
              tParts.push(`<text x="${cx.toFixed(1)}" y="26.5" text-anchor="middle" font-family='${ff}' font-size="${hdrFs}" font-weight="600" fill="#000000">${escXml(bmLine2.trim())}</text>`);
            }
          } else {
            const dotCol = iconEl ? (iconEl.style.backgroundColor || iconEl.style.background || '#2563eb') : '#2563eb';
            const nm = (th.querySelector('.roll-th-name') || th).textContent.trim();
            tParts.push(`<circle cx="${cx.toFixed(1)}" cy="10.5" r="3.6" fill="${escXml(dotCol)}"/>`);
            tParts.push(`<text x="${cx.toFixed(1)}" y="26.5" text-anchor="middle" font-family='${ff}' font-size="${hdrFs}" font-weight="600" fill="#000000">${escXml(nm)}</text>`);
          }
        }
        // Body rows (Pos. Months, Pos. %)
        bodyRows.forEach((cells, ri) => {
          const ry = hdrH + ri * rowH;
          if (ri > 0) {
            tParts.push(`<line x1="0" y1="${ry}" x2="${tblW}" y2="${ry}" stroke="#f1f5f9" stroke-width="1"/>`);
          }
          const ty = ry + rowH / 2 + 3.5;
          if (cells[0]) {
            tParts.push(`<text x="8" y="${ty.toFixed(1)}" font-family='${ff}' font-size="${cellFs}" font-weight="500" fill="#000000">${escXml(cells[0])}</text>`);
          }
          for (let ci = 0; ci < nDataCols; ci++) {
            const cx = firstColW + (ci + 0.5) * dataColW;
            const val = cells[ci + 1] || '—';
            tParts.push(`<text x="${cx.toFixed(1)}" y="${ty.toFixed(1)}" text-anchor="middle" font-family='${ff}' font-size="${cellFs}" fill="#000000">${escXml(val)}</text>`);
          }
        });
        posTableSvg = `<g transform="translate(${padX}, ${titlePad})">${tParts.join('')}</g>`;
        tblOffset = totalTblH + 10;
      }
    }

    const outW = origW + padX * 2;
    const outH = origH + titlePad + tblOffset + padB;

    const clone = svgEl.cloneNode(true);
    clone.querySelectorAll('text').forEach(t => {
      if (!t.getAttribute('font-family')) t.setAttribute('font-family', '"Microsoft YaHei", "微软雅黑", sans-serif');
      const cls = t.getAttribute('class') || '';
      if (cls.includes('axis-sub')) {
        if (!t.getAttribute('fill')) t.setAttribute('fill', '#000000');
        if (!t.getAttribute('font-size')) t.setAttribute('font-size', '9');
      } else if (cls.includes('axis-text')) {
        if (!t.getAttribute('fill')) t.setAttribute('fill', '#000000');
        if (!t.getAttribute('font-size')) t.setAttribute('font-size', '11');
        if (cls.includes('axis-partial') && !t.getAttribute('font-weight')) t.setAttribute('font-weight', '600');
      } else if (cls.includes('axis-title')) {
        if (!t.getAttribute('fill')) t.setAttribute('fill', '#000000');
        if (!t.getAttribute('font-size')) t.setAttribute('font-size', '11.5');
        if (!t.getAttribute('font-weight')) t.setAttribute('font-weight', '500');
      } else if (cls.includes('bar-val-label')) {
        if (!t.getAttribute('fill')) t.setAttribute('fill', '#000000');
        if (!t.getAttribute('font-size')) t.setAttribute('font-size', '9.5');
      } else if (cls.includes('end-label') || cls.includes('bar-label') || cls.includes('line-end-label') || cls.includes('scatter-label')) {
        if (!t.getAttribute('fill')) t.setAttribute('fill', '#000000');
        if (!t.getAttribute('font-size')) t.setAttribute('font-size', '11');
        if (!t.getAttribute('font-weight')) t.setAttribute('font-weight', '600');
      }
    });
    let innerSvg = new XMLSerializer().serializeToString(clone);
    for (const [k, v] of Object.entries(vars)) {
      innerSvg = innerSvg.split(`var(${k})`).join(v);
    }
    const innerContent = innerSvg.replace(/^<svg[^>]*>/i, '').replace(/<\/svg>\s*$/i, '');
    const safeTitle = String(titleText || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const wrappedSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${outW}" height="${outH}" viewBox="0 0 ${outW} ${outH}">`
      + `<rect width="100%" height="100%" fill="#ffffff"/>`
      + (safeTitle ? `<text x="${padX}" y="23" font-family='"Microsoft YaHei", "微软雅黑", sans-serif' font-size="14" font-weight="700" fill="${vars['--text']}">${safeTitle}</text>` : '')
      + posTableSvg + `<g transform="translate(${padX}, ${titlePad + tblOffset})">${innerContent}</g></svg>`;

    const scale = 2;
    const svgBlob = new Blob([wrappedSvg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    const img = new Image();
    const triggerFallbackDownload = (blob) => {
      const dlUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = dlUrl;
      a.download = fallbackFilename || 'chart.png';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(dlUrl), 1500);
    };
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(outW * scale);
        canvas.height = Math.round(outH * scale);
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.scale(scale, scale);
        ctx.drawImage(img, 0, 0, outW, outH);
        canvas.toBlob(async (pngBlob) => {
          URL.revokeObjectURL(url);
          if (!pngBlob) {
            showToast('图表图像生成失败', 'error');
            return;
          }
          const canCopy = Boolean(navigator.clipboard && typeof navigator.clipboard.write === 'function' && typeof ClipboardItem !== 'undefined');
          if (canCopy) {
            try {
              await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
              if (triggerBtn) {
                const origTxt = triggerBtn.textContent;
                triggerBtn.textContent = 'COPIED ✓';
                setTimeout(() => { triggerBtn.textContent = origTxt; }, 1600);
              }
              showToast(`已复制高清图表「${titleText || containerId}」到剪贴板，可直接 Ctrl+V 粘贴到 PPT / Word / Excel。`, 'success');
              return;
            } catch (_) {
              // Fall through to PNG file download if browser blocks clipboard image write on file://
            }
          }
          triggerFallbackDownload(pngBlob);
          showToast('当前浏览器环境限制剪贴板写入图片，已自动下载 PNG 文件（通过 Start Dashboard.bat 本机打开可一键复制）。', 'warn');
        }, 'image/png');
      } catch (e) {
        URL.revokeObjectURL(url);
        showToast('图表复制失败：' + e.message, 'error');
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      showToast('图表渲染失败，无法复制', 'error');
    };
    img.src = url;
  }

  // ---------------- 保存当前看板（生成独立 HTML，不含未应用草稿） ----------------
  function saveCurrentDashboardHtml() {
    try {
      const payloadCopy = JSON.parse(JSON.stringify(STATE));
      const jsonStr = JSON.stringify(payloadCopy).replace(/<\//g, '<\\/');

      const clone = document.documentElement.cloneNode(true);
      const appEl = clone.querySelector('#app');
      if (appEl) appEl.innerHTML = '';
      const payloadEl = clone.querySelector('#DASHBOARD_STATE_PAYLOAD');
      if (payloadEl) payloadEl.textContent = jsonStr;
      clone.setAttribute('data-theme', STATE.theme || 'soft');

      const htmlOut = '<!DOCTYPE html>\n' + clone.outerHTML;
      const blob = new Blob([htmlOut], { type: 'text/html;charset=utf-8' });
      const now = new Date();
      const stamp = `${now.getFullYear()}${String(now.getMonth()+1).padStart(2,'0')}${String(now.getDate()).padStart(2,'0')}_${String(now.getHours()).padStart(2,'0')}${String(now.getMinutes()).padStart(2,'0')}${String(now.getSeconds()).padStart(2,'0')}`;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `多基金比较看板_${stamp}.html`;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        URL.revokeObjectURL(a.href);
        a.remove();
      }, 1500);
      showToast('已生成并下载新的独立离线 HTML 看板（已保留当前数据、选择与已应用区间，未应用日期草稿未写入）。', 'success');
    } catch (err) {
      showToast('保存看板失败：' + err.message, 'error');
    }
  }

  // ---------------- 登记 / 替换 / 移除基金（支持 Ticker / CUSIP / ISIN 查询） ----------------
  function resolveBuiltInTickerByIdentifier(rawQuery) {
    const q = String(rawQuery || '').trim().toUpperCase();
    if (!q) return null;
    if (STATE.officialCatalog[q] || (STATE.preloadedPool && STATE.preloadedPool[q]) || Object.values(STATE.funds).some(f => !f.isImported && f.ticker === q)) {
      return q;
    }
    for (const [ticker, cat] of Object.entries(STATE.officialCatalog || {})) {
      const icVal = cat && cat.fields && cat.fields.isinCusip ? String(cat.fields.isinCusip.value || '') : '';
      const tokens = icVal.split(/[\s\/]+/).map(x => x.trim().toUpperCase()).filter(x => x && x !== '-' && x !== '—');
      if (tokens.includes(q)) return ticker;
    }
    return null;
  }

  async function handleYahooQueryImport(rawQuery, replaceId, quiet) {
    const q = String(rawQuery || '').trim().toUpperCase();
    if (!q || !/^[A-Z0-9.^=\-_: ]{1,24}$/.test(q)) {
      showToast('请输入有效的 Ticker、CUSIP 或 ISIN（最多 18 位字母/数字）。', 'error');
      return;
    }
    // 1. 先匹配内置官方库（支持 Ticker / CUSIP / ISIN 离线直接解析）
    const builtIn = resolveBuiltInTickerByIdentifier(q);
    if (builtIn) {
      registerOrReplaceFund(builtIn, replaceId);
      return { ok: true, code: q };
    }
    // 2. 若不在内置库中，检查是否在 127.0.0.1 本机服务模式下联网查询 Yahoo Finance
    if (!canLiveFetch()) {
      showToast(`内置离线库暂未收录 ${q}；请使用配套 Windows 本机服务通过 Yahoo Finance 联网查询导入，或在下方展开“离线导入 Yahoo CSV / Excel”。`, 'warn');
      return;
    }
    if (!replaceId && STATE.selectedFundIds.length >= 10) {
      showToast('最多同时比较 10 只基金，请先移除或选择替换某只基金。', 'error');
      return;
    }
    showToast(`正在通过本机服务从 Yahoo Finance 查询并导入 ${q}…`, 'info');
    try {
      const resp = await fetch(apiUrl(`/api/yahoo/chart?query=${encodeURIComponent(q)}`), { cache: 'no-store' });
      const json = await resp.json();
      if (!resp.ok || !json.ok || !Array.isArray(json.rows) || json.rows.length < 2) {
        throw new Error(json.error || `HTTP ${resp.status}`);
      }
      const sym = String(json.symbol || q).toUpperCase();
      const isIrxCustom = String(json.symbol || raw || '').trim().toUpperCase() === '^IRX';
      const cleaned = E.validateAndCleanSeries(isIrxCustom ? convertAnnualYieldRowsToTri(json.rows) : json.rows, 'price');
      if (cleaned.dates.length < 2) throw new Error('清洗后有效价格不足 2 条');
      const encoded = encodeRowsIntoPool(cleaned.dates.map((d, i) => [d, cleaned.values[i]]));
      const uid = `YF_${sym.replace(/[^A-Z0-9]/g, '_')}_${Date.now().toString(36).slice(-4)}`;
      const yfMeta = json.meta || {};
      const yfCcy = json.currency || 'USD';
      const yfAsOf = cleaned.dates[cleaned.dates.length - 1];
      const yfSrc = `Yahoo Finance (${q === sym ? sym : `${q} → ${sym}`})`;
      const yfName = yfMeta.name || json.longName || `${sym} (Yahoo Finance)`;
      const dispYf = resolveClientDisplayTicker(sym, yfName, yfMeta);
      const finalYfTicker = dispYf.ticker;
      const yfTkSrc = dispYf.source === 'bloomberg'
        ? `Bloomberg Ticker via OpenFIGI (Yahoo 代码 ${sym})`
        : (dispYf.source === 'generated' ? `由基金名称生成的易读简称 (Yahoo 代码 ${sym})` : yfSrc);
      const mkYfField = (val, scope, srcOverride) => val ? { value: val, source: srcOverride || yfSrc, asOf: yfAsOf, currency: yfCcy, scope } : null;
      const yfFields = {};
      yfFields.name = mkYfField(yfName, '份额级');
      yfFields.ticker = mkYfField(finalYfTicker, '份额级', yfTkSrc);
      if (yfMeta.fundInceptionDate) yfFields.fundInceptionDate = mkYfField(yfMeta.fundInceptionDate, '基金级');
      if (yfMeta.shareInceptionDate) yfFields.shareInceptionDate = mkYfField(yfMeta.shareInceptionDate, '份额级');
      if (yfMeta.aum) yfFields.aum = mkYfField(yfMeta.aum, '基金级');
      if (yfMeta.manager) yfFields.manager = mkYfField(yfMeta.manager, '基金级');
      if (yfMeta.shareClass) yfFields.shareClass = mkYfField(yfMeta.shareClass, '份额级');
      if (yfMeta.managementFee) yfFields.managementFee = mkYfField(yfMeta.managementFee, '份额级');
      if (yfMeta.expenseRatio) yfFields.expenseRatio = mkYfField(yfMeta.expenseRatio, '份额级');
      const yfSec2 = yfMeta.cusip || (yfMeta.morningstarSecId ? `${yfMeta.morningstarSecId} (M*)` : (/^0P[A-Z0-9]{6,}$/i.test(sym) ? `${sym} (M*)` : '-'));
      if (yfMeta.isin || yfMeta.cusip || yfSec2 !== '-') yfFields.isinCusip = mkYfField(`${yfMeta.isin || '-'}\n${yfSec2}`, '份额级');
      if (yfMeta.morningstarRating) yfFields.morningstarRating = mkYfField(yfMeta.morningstarRating, '份额级');
      STATE.funds[uid] = {
        id: uid,
        ticker: finalYfTicker,
        bbgTicker: dispYf.bbgTicker || yfMeta.bbgTicker || null,
        tickerSource: dispYf.source,
        rawSymbol: sym,
        name: yfName,
        currency: yfCcy,
        returnBasis: 'Adjusted Close (复权总回报 · Yahoo Finance)',
        source: yfSrc,
        asOf: yfAsOf,
        isImported: !STATE.officialCatalog[sym],
        sourceKind: 'yahoo',
        meta: {
          fundInceptionDate: yfMeta.fundInceptionDate || null,
          shareInceptionDate: yfMeta.shareInceptionDate || null,
          fields: yfFields
        },
        idxArr: encoded.idxArr,
        valArr: encoded.valArr
      };
      SERIES_CACHE.delete(uid);
      if (replaceId) {
        const pos = STATE.selectedFundIds.indexOf(replaceId);
        if (pos >= 0) STATE.selectedFundIds[pos] = uid;
        else STATE.selectedFundIds.push(uid);
      } else {
        STATE.selectedFundIds.push(uid);
      }
      persistLocalBenchmarks();
      renderAll();
      showToast(`已从 Yahoo Finance 导入 ${sym}${q !== sym ? `（由 ${q} 解析）` : ''}（${cleaned.dates.length} 条，${cleaned.dates[0]}~${cleaned.dates[cleaned.dates.length - 1]}，${json.currency || 'USD'}）。`, 'success');
      return { ok: true, code: q };
    } catch (err) {
      if (!quiet) showToast(`Yahoo Finance 查询导入失败（已保留现有数据）：${err.message}`, 'error');
      return { ok: false, code: q, error: err.message };
    }
  }

  function registerOrReplaceFund(rawTicker, replaceId) {
    const ticker = String(rawTicker || '').trim().toUpperCase();
    if (!ticker || !/^[A-Z0-9.^=\-_: ]{1,24}$/.test(ticker)) {
      showToast('请输入有效的基金代码（字母/数字/点/连字符，最多 18 位）。', 'error');
      return;
    }
    if (!replaceId && STATE.selectedFundIds.length >= 10) {
      showToast('最多同时比较 10 只基金，请先移除或选择替换某只基金。', 'error');
      return;
    }

    // 检查是否已有同代码官方/内置行情
    const existingId = Object.keys(STATE.funds).find(id => STATE.funds[id].ticker === ticker && !STATE.funds[id].isImported);
    let targetId = existingId;

    if (!targetId) {
      // 检查是否内置行情库 (preloadedPool) 有数据，或官方底库有资料
      const official = STATE.officialCatalog[ticker] || null;
      const pre = STATE.preloadedPool && STATE.preloadedPool[ticker] ? STATE.preloadedPool[ticker] : null;
      if (pre) {
        targetId = ticker;
        STATE.funds[targetId] = {
          id: targetId,
          ticker,
          name: official ? official.fields.name.value : (pre.name || ticker),
          currency: pre.currency || 'USD',
          returnBasis: pre.returnBasis || 'Adjusted Close (复权总回报)',
          source: pre.source || STATE.meta.dataSource,
          asOf: pre.end || STATE.meta.latestDate,
          isImported: false,
          idxArr: pre.idxArr,
          valArr: pre.valArr
        };
      } else {
        showToast(`内置离线行情库暂未收录 ${ticker} 的历史价格；请通过下方 CSV/Excel 导入该基金行情，或在 Windows Yahoo 联网版中联网拉取。`, 'warn');
        return;
      }
    }

    if (STATE.selectedFundIds.includes(targetId)) {
      showToast(`${ticker} 已在当前比较列表中。`, 'info');
      return;
    }

    if (replaceId) {
      const pos = STATE.selectedFundIds.indexOf(replaceId);
      if (pos >= 0) STATE.selectedFundIds[pos] = targetId;
      else STATE.selectedFundIds.push(targetId);
    } else {
      STATE.selectedFundIds.push(targetId);
    }
    persistLocalBenchmarks();
    renderAll();
    refreshBuiltInTargetIfStale(STATE.funds[targetId], 'fund');
    showToast(`已${replaceId ? '替换并' : ''}登记基金 ${ticker}${STATE.officialCatalog[ticker] ? '（已自动关联独立官方资料底库）' : ''}。`, 'success');
  }

  function removeFund(fundId) {
    if (STATE.selectedFundIds.length <= 1) {
      showToast('至少需保留 1 只基金用于比较。', 'warn');
      return;
    }
    STATE.selectedFundIds = STATE.selectedFundIds.filter(id => id !== fundId);
    if (STATE.monthlyFundId === fundId) {
      STATE.monthlyFundId = STATE.selectedFundIds[0];
    }
    persistLocalBenchmarks();
    if (STATE.drawdownFundId === fundId) {
      STATE.drawdownFundId = STATE.selectedFundIds[0];
    }
    if (TRANSIENT.narrowRiskFundId === fundId) {
      TRANSIENT.narrowRiskFundId = STATE.selectedFundIds[0];
    }
    renderAll();
    showToast('已从比较列表中移除该基金（其独立官方资料底库仍保留，重新登记时可恢复）。', 'info');
  }

  // ---------------- CSV / Excel / ZIP (Ken French) / FT Markets Data 导入 ----------------
  function isOpaqueFundCode(sym) {
    const s = String(sym || '').split(':')[0].trim().toUpperCase();
    return /^[A-Z]{2}[A-Z0-9]{9}[0-9]$/.test(s) || /^0P[A-Z0-9]{6,}$/.test(s);
  }
  function generateReadableTickerJS(name, fallbackCode) {
    if (!name) return String(fallbackCode || 'FUND').split(':')[0].toUpperCase().slice(0, 12);
    const houseMap = {
      fidelity: 'FID', blackrock: 'BLK', vanguard: 'VAN', pimco: 'PIM', jpmorgan: 'JPM',
      franklin: 'FRK', templeton: 'TMP', allianz: 'ALZ', schroder: 'SCH', schroders: 'SCH',
      invesco: 'INV', ishares: 'ISH', goldman: 'GS', morgan: 'MS', ubs: 'UBS', hsbc: 'HSBC',
      amundi: 'AMU', pictet: 'PIC', abrdn: 'ABN', janus: 'JNS', spdr: 'SPDR', state: 'STT', mfs: 'MFS', axa: 'AXA'
    };
    const stop = new Set(['fund','funds','trust','sicav','ucits','etf','series','portfolio','class','shares','plc','inc','ltd','the','of','and','in','for','to','a','an']);
    const s = String(name).replace(/\s+/g, ' ').trim();
    const scM = s.match(/\s+([A-Z0-9]{1,5}(?:-[A-Za-z0-9()]+){1,4})$/);
    const sc = scM ? scM[1] : '';
    const core = sc ? s.slice(0, s.length - sc.length).replace(/[\s\-–,]+$/, '') : s;
    const scTagM = sc ? sc.replace(/^Class\s+/i, '').match(/^([A-Z0-9]{1,3})\b/i) : null;
    const scTag = scTagM ? scTagM[1].toUpperCase() : '';
    const words = (core.match(/[A-Za-z0-9]+/g) || []);
    if (!words.length) return String(fallbackCode || 'FUND').split(':')[0].toUpperCase().slice(0, 12);
    const house = houseMap[words[0].toLowerCase()] || words[0].toUpperCase().slice(0, 3);
    const rest = words.slice(1).filter(w => !stop.has(w.toLowerCase()));
    const useRest = rest.length ? rest : words.slice(1, 4);
    const acronym = useRest.slice(0, 4).map(w => w[0].toUpperCase()).join('');
    return [house, acronym, scTag].filter(Boolean).join('-').slice(0, 14);
  }
  function resolveClientDisplayTicker(rawTicker, fundName, metaObj) {
    if (metaObj && metaObj.bbgTicker) {
      return { ticker: String(metaObj.bbgTicker).trim(), source: 'bloomberg', bbgTicker: String(metaObj.bbgTicker).trim() };
    }
    if (metaObj && metaObj.displayTicker) {
      const dt = String(metaObj.displayTicker).trim();
      const src = metaObj.displayTickerSource || 'market';
      if (src === 'bloomberg') return { ticker: dt, source: 'bloomberg', bbgTicker: dt };
      if (!isOpaqueFundCode(dt)) return { ticker: dt, source: src, bbgTicker: null };
    }
    const base = String(rawTicker || '').split(':')[0].trim().toUpperCase();
    if (!isOpaqueFundCode(base)) return { ticker: rawTicker, source: 'market', bbgTicker: null };
    return { ticker: generateReadableTickerJS(fundName, base), source: 'generated', bbgTicker: null };
  }

  function commitImportedSeries(extracted, opts, sourceLabel) {
    if (extracted.rows.length < 2) {
      throw new Error('未能解析出至少 2 条有效日期与数值记录，请检查列名（Date/日期 与 Adj Close/Close/NAV/RF）。');
    }
    const role = extracted.isKenFrenchRf ? 'rf_return' : opts.role;
    const rawTicker = (opts.ticker || extracted.detectedTicker || 'IMPORT').toUpperCase().replace(/[^A-Z0-9:.^=\-_]/g, '').slice(0, 24) || 'IMPORT';
    let currency = opts.currency || extracted.detectedCurrency || 'USD';
    if (rawTicker.includes(':')) {
      const suf = rawTicker.split(':').pop().toUpperCase();
      if (suf === 'GBX') currency = 'GBp';
      else if (['USD', 'EUR', 'GBP', 'HKD', 'CNY', 'CHF', 'JPY'].includes(suf) && !opts.currencyExplicit) currency = suf;
    }
    const isFt = opts.sourceKind === 'ft';
    const basis = extracted.isKenFrenchRf
      ? extracted.detectedBasis
      : (isFt ? 'FT Markets Data (Close / NAV，未调整分红，不冒充总回报)' : (opts.basis || extracted.detectedBasis));

    const seriesType = role === 'rf_rate' ? 'annual_rate' : (role === 'rf_return' ? 'return' : 'price');
    const cleaned = E.validateAndCleanSeries(extracted.rows, seriesType);
    if (cleaned.dates.length < 2) {
      throw new Error('清洗后有效数据不足 2 条（价格序列要求正价格与有效日期）。');
    }
    const cleanPairs = cleaned.dates.map((d, i) => [d, cleaned.values[i]]);
    const encoded = encodeRowsIntoPool(cleanPairs);

    if (role === 'fund') {
      if (STATE.selectedFundIds.length >= 10) {
        throw new Error('当前已选满 10 只基金，请先移除一只再导入新基金。');
      }
      const uid = `IMP_${rawTicker.replace(/[^A-Z0-9]/g, '_')}_${Date.now().toString(36).slice(-4)}`;
      const ftMeta = opts.ftMeta || {};
      const resolvedName = ftMeta.name || `${rawTicker} (${isFt ? 'FT Markets Data' : 'Imported'})`;
      const dispTk = resolveClientDisplayTicker(rawTicker, ftMeta.name || '', ftMeta);
      const finalTicker = dispTk.ticker;
      const tickerNoteSrc = dispTk.source === 'bloomberg'
        ? `Bloomberg Ticker via OpenFIGI (原代码 ${rawTicker})`
        : (dispTk.source === 'generated' ? `由基金名称生成的易读简称 (原代码 ${rawTicker})` : sourceLabel);
      const baseSym = rawTicker.split(':')[0];
      const detectedIsin = ftMeta.isin || (/^[A-Z]{2}[A-Z0-9]{10}$/.test(baseSym) ? baseSym : null);
      const asOfDt = cleaned.dates[cleaned.dates.length - 1];
      const mkFtField = (val, scope, srcOverride) => val ? { value: val, source: srcOverride || sourceLabel, asOf: asOfDt, currency, scope } : null;
      const customFields = {};
      customFields.name = mkFtField(resolvedName, '份额级');
      customFields.ticker = mkFtField(finalTicker, '份额级', tickerNoteSrc);
      if (detectedIsin) customFields.isinCusip = mkFtField(`${detectedIsin}\n-`, '份额级');
      if (ftMeta.shareInceptionDate) customFields.shareInceptionDate = mkFtField(ftMeta.shareInceptionDate, '份额级');
      if (ftMeta.shareClass) customFields.shareClass = mkFtField(ftMeta.shareClass, '份额级');
      if (ftMeta.expenseRatio) customFields.expenseRatio = mkFtField(ftMeta.expenseRatio, '份额级');
      if (ftMeta.managementFee) customFields.managementFee = mkFtField(ftMeta.managementFee, '份额级');
      if (ftMeta.aum) customFields.aum = mkFtField(ftMeta.aum, '基金级');
      if (ftMeta.manager) customFields.manager = mkFtField(ftMeta.manager, '基金级');
      if (ftMeta.morningstarRating) customFields.morningstarRating = mkFtField(ftMeta.morningstarRating, '份额级');

      STATE.funds[uid] = {
        id: uid,
        ticker: finalTicker,
        bbgTicker: dispTk.bbgTicker || ftMeta.bbgTicker || null,
        tickerSource: dispTk.source,
        rawSymbol: rawTicker,
        name: resolvedName,
        currency,
        returnBasis: basis,
        source: sourceLabel,
        asOf: asOfDt,
        isImported: true,
        sourceKind: opts.sourceKind || (isFt ? 'ft' : 'generic'),
        yahooTrSymbol: opts.yahooTrSymbol || undefined,
        trChecked: opts.trChecked ? true : undefined,
        meta: {
          shareInceptionDate: ftMeta.shareInceptionDate || null,
          fundInceptionDate: null,
          fields: customFields
        },
        idxArr: encoded.idxArr,
        valArr: encoded.valArr
      };
      SERIES_CACHE.delete(uid);
      STATE.selectedFundIds.push(uid);
      persistLocalBenchmarks();
    renderAll();
      showToast(`已导入基金 ${rawTicker}（${cleaned.dates.length} 条，${cleaned.dates[0]}~${cleaned.dates[cleaned.dates.length - 1]}，币种 ${currency}，来源：${sourceLabel}）。`, 'success');
    } else {
      const uid = extracted.isKenFrenchRf ? 'FF_RF_DAILY' : `REF_${rawTicker.replace(/[^A-Z0-9]/g, '_')}_${Date.now().toString(36).slice(-4)}`;
      const rateScale = role === 'rf_rate' ? (cleaned.values.some(v => v > 1) ? 0.01 : 1) : 1;
      STATE.references[uid] = {
        id: uid,
        ticker: rawTicker,
        name: extracted.isKenFrenchRf
          ? `Ken French 日频无风险利率 (${cleaned.dates[0]}~${cleaned.dates[cleaned.dates.length - 1]})`
          : `${rawTicker} (${role === 'benchmark' ? '导入基准' : '导入RF'})`,
        currency,
        seriesType,
        rateScale,
        returnBasis: basis,
        source: sourceLabel,
        asOf: cleaned.dates[cleaned.dates.length - 1],
        isImported: !extracted.isKenFrenchRf,
        idxArr: encoded.idxArr,
        valArr: encoded.valArr
      };
      SERIES_CACHE.delete(uid);
      if (role === 'benchmark') {
        STATE.benchmarkId = uid;
      } else {
        STATE.rfMode = 'series';
        STATE.rfSeriesId = uid;
      }
      persistLocalBenchmarks();
    renderAll();
      showToast(`已导入参考序列 ${rawTicker}（${cleaned.dates.length} 条，${cleaned.dates[0]}~${cleaned.dates[cleaned.dates.length - 1]}，类型：${seriesType}）并设为当前参考。`, 'success');
    }
  }

  async function handleFileImport(file, opts) {
    try {
      const ext = file.name.split('.').pop().toLowerCase();
      let rows;
      let label = `${opts.sourceKind === 'ft' ? 'FT Markets Data 文件' : '用户导入文件'}: ${file.name}`;
      if (ext === 'xlsx') {
        const ab = await file.arrayBuffer();
        rows = await P.parseXlsxToRows(ab);
      } else if (ext === 'zip') {
        const ab = await file.arrayBuffer();
        const zcsv = await P.parseZipFirstCsvText(ab);
        rows = P.parseCsvToRows(zcsv.text);
        label = `Ken French / ZIP 文件: ${file.name} (${zcsv.fileName})`;
      } else if (ext === 'csv' || ext === 'txt' || ext === 'tsv') {
        const txt = await file.text();
        rows = P.parseCsvToRows(txt);
      } else {
        throw new Error('仅支持 .csv、.xlsx、.zip (Ken French) 或 .tsv 文件');
      }
      const extracted = P.extractSeriesFromTable(rows);
      if (extracted && extracted.isMultiFund && Array.isArray(extracted.funds) && extracted.funds.length > 0) {
        const batch = extracted.funds.slice(0, 10);
        // If adding the whole batch would exceed 10 slots, replace non-imported default funds so the whole batch loads cleanly
        if (STATE.selectedFundIds.length + batch.length > 10) {
          const keptImported = STATE.selectedFundIds.filter(id => STATE.funds[id] && STATE.funds[id].isImported);
          STATE.selectedFundIds = keptImported.slice(0, Math.max(0, 10 - batch.length));
        }
        let added = 0;
        const addedNames = [];
        for (const item of batch) {
          if (STATE.selectedFundIds.length >= 10) break;
          const cleaned = E.validateAndCleanSeries(item.rows, 'price');
          if (cleaned.dates.length < 2) continue;
          const currency = (opts.currency && opts.currency !== 'AUTO') ? opts.currency : (item.detectedCurrency || 'USD');
          const rawTicker = String(item.detectedTicker || 'FUND').trim();
          const uid = `IMP_${rawTicker.replace(/[^A-Za-z0-9]/g, '_')}_${Date.now().toString(36).slice(-4)}_${added}`;
          const encoded = encodeRowsIntoPool(cleaned.dates.map((d, i) => [d, cleaned.values[i]]));
          const fundObj = {
            id: uid,
            ticker: rawTicker,
            name: item.detectedName || rawTicker,
            currency,
            returnBasis: item.detectedBasis || 'Imported NAV / Price Series',
            source: label,
            asOf: cleaned.dates[cleaned.dates.length - 1],
            isImported: true,
            idxArr: encoded.idxArr,
            valArr: encoded.valArr
          };
          if (item.metaFields && Object.keys(item.metaFields).length > 0) {
            fundObj.meta = { fields: item.metaFields };
          }
          STATE.funds[uid] = fundObj;
          SERIES_CACHE.delete(uid);
          STATE.selectedFundIds.push(uid);
          addedNames.push(rawTicker);
          added++;
        }
        if (added === 0) throw new Error('未能从多基金表格中解析出有效基金序列');
        if (!STATE.selectedFundIds.includes(STATE.monthlyFundId)) {
          STATE.monthlyFundId = STATE.selectedFundIds[0];
        }
        if (!STATE.selectedFundIds.includes(STATE.drawdownFundId)) {
          STATE.drawdownFundId = STATE.selectedFundIds[0];
        }
        renderAll();
        const hasCompounded = batch.some(x => x.isReturnCompounded);
        const toastMsg = extracted.isBloombergTemplate
          ? `已从 Bloomberg 模版批量导入 ${added} 只基金（${addedNames.join('、')}）并自动填充 Fund Facts 信息。`
          : (hasCompounded
              ? `已批量导入 ${added} 只基金（${addedNames.join('、')}）——月度收益率已自动复利还原为净值曲线并启用月频分析。`
              : `已批量导入 ${added} 只基金（${addedNames.join('、')}）。`);
        showToast(toastMsg, 'success');
        return;
      }
      commitImportedSeries(extracted, { ...opts, ticker: opts.ticker || extracted.detectedTicker || file.name.replace(/\.[^.]+$/, '') }, label);
    } catch (err) {
      showToast('导入失败：' + err.message, 'error');
    }
  }

  function handleFtPasteImport(rawText, opts) {
    try {
      const txt = String(rawText || '').trim();
      if (!txt) throw new Error('请先粘贴 FT Markets Data 历史价格表格文本');
      const rows = P.parseCsvToRows(txt);
      const extracted = P.extractSeriesFromTable(rows);
      commitImportedSeries(extracted, { ...opts, sourceKind: 'ft' }, 'FT Markets Data（离线粘贴表格）');
    } catch (err) {
      showToast('FT 表格粘贴导入失败：' + err.message, 'error');
    }
  }

  // 将 Bloomberg 风格或 FT Markets 交易所代码转换为 Yahoo Finance 对应代码（用于核验并升级分红型 ETF/基金为 Total Return）
  function mapBbgOrFtTickerToYahoo(rawInputSym, ftJson) {
    const cleanRaw = String(rawInputSym || '').trim().toUpperCase();
    const yfSuffixRe = /^[A-Z0-9\-]{1,14}\.(L|DE|SW|PA|AS|MI|MC|HK|TO|AX|SI|KS|T|F|MU|BE|VI|CO|OL|ST|HE|BR|LS|IR|SA)$/;
    if (yfSuffixRe.test(cleanRaw)) {
      return { param: `symbol=${encodeURIComponent(cleanRaw)}`, symbol: cleanRaw };
    }
    const bbgMap = {
      LN: '.L', GY: '.DE', GR: '.DE', SW: '.SW', SE: '.SW',
      FP: '.PA', NA: '.AS', IM: '.MI', SM: '.MC', HK: '.HK',
      CN: '.TO', AU: '.AX', SP: '.SI', JP: '.T', US: ''
    };
    const mBbg = cleanRaw.match(/^([A-Z0-9\-]{1,12})\s+([A-Z]{2})$/);
    if (mBbg && Object.prototype.hasOwnProperty.call(bbgMap, mBbg[2])) {
      const sym = `${mBbg[1]}${bbgMap[mBbg[2]]}`;
      return { param: `symbol=${encodeURIComponent(sym)}`, symbol: sym };
    }
    const ftSym = String((ftJson && ftJson.symbol) || cleanRaw).trim().toUpperCase();
    const ftExchMap = {
      LSE: '.L', GER: '.DE', XETRA: '.DE', FRA: '.DE', SWX: '.SW', EBS: '.SW',
      PAR: '.PA', EPA: '.PA', AEX: '.AS', AMS: '.AS', MIL: '.MI', BIT: '.MI',
      HKG: '.HK', TOR: '.TO', ASX: '.AX',
      NSQ: '', NYQ: '', PCQ: '', ASQ: '', BTS: '', ARCX: ''
    };
    if (ftSym.includes(':')) {
      const parts = ftSym.split(':');
      if (parts.length >= 2 && /^[A-Z0-9\-]{1,12}$/.test(parts[0]) && Object.prototype.hasOwnProperty.call(ftExchMap, parts[1])) {
        const sym = `${parts[0]}${ftExchMap[parts[1]]}`;
        return { param: `symbol=${encodeURIComponent(sym)}`, symbol: sym };
      }
    }
    const isinFromMeta = ftJson && ftJson.meta && (ftJson.meta.isin || (ftJson.meta.fields && ftJson.meta.fields.isinCusip && ftJson.meta.fields.isinCusip.value));
    const isinMatch = String(isinFromMeta || cleanRaw).toUpperCase().match(/\b([A-Z]{2}[A-Z0-9]{9}[0-9])\b/);
    if (isinMatch) {
      return { param: `query=${encodeURIComponent(isinMatch[1])}`, symbol: isinMatch[1] };
    }
    return null;
  }

  // FT Markets chartapi/series 默认返回未复权价格（Price Return）。
  // 对于分红型 ETF/基金（如 SDHY.L），若 Yahoo Finance 同币种 adjclose 在重叠区间内回报显著高于 FT Close，则自动升级为分红再投资总回报（Total Return）同时保留 FT 元数据。
  async function maybeUpgradeFtRowsToYahooTotalReturn(rawInputSym, ftJson, ftRows, ftCcy) {
    const noUpgrade = { upgraded: false, rows: ftRows };
    if (!canLiveFetch() || !Array.isArray(ftRows) || ftRows.length < 2) return noUpgrade;
    const ftName = String((ftJson && ftJson.meta && ftJson.meta.name) || (ftJson && ftJson.longName) || '');
    const ftAccInc = String(
      (ftJson && ftJson.meta && ftJson.meta.accInc) ||
      (ftJson && ftJson.meta && ftJson.meta.fields && ftJson.meta.fields.accInc && ftJson.meta.fields.accInc.value) ||
      ''
    );
    // 明确为累积份额（Accumulating / Acc / Cap）时直接沿用 FT 净值，避免多余请求
    if (/^\s*Acc\b/i.test(ftAccInc) || /\bAcc\b|Accumulat|Capitalisation|\bCap\b/i.test(ftName)) {
      return noUpgrade;
    }
    const cand = mapBbgOrFtTickerToYahoo(rawInputSym, ftJson);
    if (!cand) return noUpgrade;

    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => { try { ctrl.abort(); } catch (_) {} }, 8000) : null;
    try {
      const resp = await fetch(
        apiUrl(`/api/yahoo/chart?${cand.param}`),
        ctrl ? { cache: 'no-store', signal: ctrl.signal } : { cache: 'no-store' }
      );
      if (!resp || !resp.ok) return noUpgrade;
      const yfJson = await resp.json();
      if (!yfJson || !yfJson.ok || !Array.isArray(yfJson.rows) || yfJson.rows.length < 2) return noUpgrade;

      const normCcy = (c) => String(c || 'USD').trim().toUpperCase().replace(/^GBX$/, 'GBP_PENCE');
      const ftCcyNorm = normCcy(ftCcy || (ftJson && ftJson.currency) || 'USD');
      const yfCcyNorm = normCcy(yfJson.currency || 'USD');
      if (ftCcyNorm !== yfCcyNorm) return noUpgrade;

      const toCleanSorted = (arr) => arr
        .filter(r => Array.isArray(r) && r.length >= 2 && r[0] && Number.isFinite(Number(r[1])) && Number(r[1]) > 0)
        .map(r => [String(r[0]).slice(0, 10), Number(r[1])])
        .sort((a, b) => a[0].localeCompare(b[0]));

      const ftS = toCleanSorted(ftRows);
      const yfS = toCleanSorted(yfJson.rows);
      if (ftS.length < 2 || yfS.length < 2) return noUpgrade;

      const ovStart = ftS[0][0] > yfS[0][0] ? ftS[0][0] : yfS[0][0];
      const ovEnd = ftS[ftS.length - 1][0] < yfS[yfS.length - 1][0] ? ftS[ftS.length - 1][0] : yfS[yfS.length - 1][0];
      const ovDays = (Date.parse(ovEnd + 'T00:00:00Z') - Date.parse(ovStart + 'T00:00:00Z')) / 86400000;
      if (!Number.isFinite(ovDays) || ovDays < 30) return noUpgrade;

      const findFirstGe = (arr, dt) => arr.find(r => r[0] >= dt);
      const findLastLe = (arr, dt) => {
        for (let i = arr.length - 1; i >= 0; i--) {
          if (arr[i][0] <= dt) return arr[i];
        }
        return null;
      };
      const ftA = findFirstGe(ftS, ovStart);
      const ftB = findLastLe(ftS, ovEnd);
      const yfA = findFirstGe(yfS, ovStart);
      const yfB = findLastLe(yfS, ovEnd);
      if (!ftA || !ftB || !yfA || !yfB) return noUpgrade;
      if (Math.abs(Date.parse(ftA[0]) - Date.parse(yfA[0])) > 12 * 86400000) return noUpgrade;
      if (Math.abs(Date.parse(ftB[0]) - Date.parse(yfB[0])) > 12 * 86400000) return noUpgrade;

      const ftRet = (ftB[1] / ftA[1]) - 1;
      const yfRet = (yfB[1] / yfA[1]) - 1;
      const diff = yfRet - ftRet;
      const isExplicitDist = /\b(Dist|Dis|Inc|Income|Monthly|Quarterly|Semi-Annual)\b/i.test(ftName) || /^\s*Inc\b/i.test(ftAccInc);
      const threshold = (ovDays >= 60) ? 0.012 : (isExplicitDist ? 0.004 : 0.02);

      if (Number.isFinite(diff) && diff > threshold) {
        const ySym = String(yfJson.symbol || cand.symbol || rawInputSym).toUpperCase();
        return {
          upgraded: true,
          rows: yfJson.rows,
          yahooSymbol: ySym,
          ftRet,
          yfRet,
          returnBasis: `Total Return (Yahoo Adjusted Close: ${ySym}; Metadata: FT Markets)`
        };
      }
      return noUpgrade;
    } catch (_) {
      return noUpgrade;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  // 本机服务拉取 FT Markets Data（按 ISIN 查询并导入，如 IE00B5BMR087 或 IE00B5BMR087:USD）
  async function handleLocalFtFetch(rawIsin, currencyOpt, quiet) {
    if (!canLiveFetch()) {
      showToast('离线 file:// 模式下无法直接联网请求 FT Markets Data；请展开下方“离线粘贴 FT 表格或导入 CSV / Excel”，或通过配套 Windows 本机服务启动后再按 ISIN 拉取。', 'warn');
      return;
    }
    let sym = String(rawIsin || '').trim().toUpperCase();
    if (!/^[A-Z0-9:.\-_]{2,32}$/.test(sym)) {
      showToast('请输入有效的 FT Markets 代码（支持 ISIN 如 IE00B5BMR087:USD 或带交易所后缀的 Ticker 如 CSPX:LSE:USD）。', 'error');
      return;
    }
    if (!sym.includes(':') && currencyOpt && currencyOpt !== 'AUTO') {
      const ftCcy = currencyOpt === 'GBp' ? 'GBX' : currencyOpt;
      sym = `${sym}:${ftCcy}`;
    }
    showToast(`正在通过本机 127.0.0.1 服务从 FT Markets Data 按 ISIN 拉取 ${sym}…`, 'info');
    try {
      const resp = await fetch(apiUrl(`/api/ft/chart?symbol=${encodeURIComponent(sym)}&years=25`), { cache: 'no-store' });
      const json = await resp.json();
      if (!resp.ok || !json.ok || !Array.isArray(json.rows) || json.rows.length < 2) {
        throw new Error(json.error || `HTTP ${resp.status}`);
      }
      const ccy = (currencyOpt && currencyOpt !== 'AUTO') ? currencyOpt : (json.currency || 'USD');
      const trUp = await maybeUpgradeFtRowsToYahooTotalReturn(sym, json, json.rows, ccy);
      const finalRows = trUp.upgraded ? trUp.rows : json.rows;
      const finalBasis = trUp.upgraded ? trUp.returnBasis : 'FT Markets Data (Close / NAV，未调整分红)';
      const finalLabel = trUp.upgraded ? `FT Markets + Yahoo Total Return (${trUp.yahooSymbol})` : `FT Markets Data (${sym})`;
      commitImportedSeries(
        { isKenFrenchRf: false, rows: finalRows, detectedTicker: sym, detectedCurrency: ccy, detectedBasis: finalBasis },
        { ticker: sym, role: 'fund', currency: ccy, currencyExplicit: Boolean(currencyOpt && currencyOpt !== 'AUTO'), sourceKind: 'ft', ftMeta: json.meta || {}, yahooTrSymbol: trUp.upgraded ? trUp.yahooSymbol : null, trChecked: true },
        finalLabel
      );
      return { ok: true, code: sym, upgradedToTr: trUp.upgraded };
    } catch (err) {
      if (!quiet) showToast(`FT Markets Data 拉取失败（已保留现有数据）：${err.message}`, 'error');
      return { ok: false, code: sym, error: err.message };
    }
  }

  // 本机服务拉取 东方财富 / 天天基金（免账号，支持内地 6 位公募基金与 A 股 ETF 代码，如 110011 / 000001 / 510300）
  async function handleLocalEastmoneyFetch(rawCode, quiet) {
    if (!canLiveFetch()) {
      showToast('离线 file:// 模式下无法直接联网请求东方财富 / 天天基金；请通过 Fund Analysis 本地服务启动后再按 6 位代码拉取。', 'warn');
      return;
    }
    const cleaned = String(rawCode || '').trim().toUpperCase().replace(/\.(OF|SH|SZ)$/, '');
    if (!/^\d{6}$/.test(cleaned)) {
      showToast('请输入有效的 6 位中国公募基金或 A 股 ETF 代码（如 110011、000001、510300、159915）。', 'error');
      return;
    }
    showToast(`正在通过本机服务从东方财富 / 天天基金拉取 ${cleaned} 复权净值…`, 'info');
    try {
      const resp = await fetch(apiUrl(`/api/eastmoney/fund?code=${encodeURIComponent(cleaned)}`), { cache: 'no-store' });
      const json = await resp.json();
      if (!resp.ok || !json.ok || !Array.isArray(json.rows) || json.rows.length < 2) {
        throw new Error(json.error || `HTTP ${resp.status}`);
      }
      const ccy = json.currency || 'CNY';
      const dispTicker = json.displayTicker || cleaned;
      commitImportedSeries(
        { isKenFrenchRf: false, rows: json.rows, detectedTicker: dispTicker, detectedCurrency: ccy, detectedBasis: 'Eastmoney / 天天基金（复权单位净值，含分红再投资）' },
        { ticker: dispTicker, role: 'fund', currency: ccy, currencyExplicit: true, sourceKind: 'eastmoney', ftMeta: json.meta || {} },
        `Eastmoney / 天天基金 (${cleaned})`
      );
      return { ok: true, code: cleaned };
    } catch (err) {
      if (!quiet) showToast(`东方财富 / 天天基金拉取失败（已保留现有数据）：${err.message}`, 'error');
      return { ok: false, code: cleaned, error: err.message };
    }
  }

  // 判断是否为 UCITS 基金代码（欧洲/离岸 UCITS ISIN 前缀如 LU / IE / FR / DE / CH / GB 等，或带 :USD/:EUR/:GBP 后缀）
  function isUcitsFundCode(code) {
    const s = String(code || '').trim().toUpperCase();
    if (!s) return false;
    if (s.includes(':')) return true;
    return /^(LU|IE|FR|DE|NL|ES|IT|AT|BE|FI|SE|DK|NO|CH|GB|LI)[A-Z0-9]{9}[0-9]$/.test(s);
  }

  async function importSingleFundSmart(code, srcVal, quiet) {
    if (srcVal === 'ft') return await handleLocalFtFetch(code, 'AUTO', quiet);
    if (srcVal === 'eastmoney') return await handleLocalEastmoneyFetch(code, quiet);
    if (srcVal === 'yahoo') return await handleYahooQueryImport(code, '', quiet);
    // Auto routing: UCITS -> FT Markets (fallback Yahoo); 6-digit CN -> Eastmoney; Others -> Yahoo Finance
    if (isUcitsFundCode(code)) {
      const ftRes = await handleLocalFtFetch(code, 'AUTO', true);
      if (ftRes && ftRes.ok) return ftRes;
      const yfRes = await handleYahooQueryImport(code, '', quiet);
      return yfRes;
    }
    if (/^\d{6}(\.(OF|SH|SZ))?$/.test(code)) {
      return await handleLocalEastmoneyFetch(code, quiet);
    }
    return await handleYahooQueryImport(code, '', quiet);
  }

  // 批量导入多只基金（支持逗号、中文逗号、分号、空格、换行分隔）
  async function handleBatchFundImport(rawInput, srcVal) {
    const tokens = [];
    const seen = new Set();
    String(rawInput || '').split(/[\s,;，；、\n\r]+/).forEach(part => {
      const t = part.trim().toUpperCase();
      if (t && !seen.has(t)) {
        seen.add(t);
        tokens.push(t);
      }
    });
    if (tokens.length === 0) {
      showToast('请输入至少一个 Ticker、ISIN 或 6 位基金代码（多只基金可用逗号或空格分隔）。', 'error');
      return;
    }
    if (tokens.length === 1) {
      await importSingleFundSmart(tokens[0], srcVal || 'auto', false);
      return;
    }

    const okList = [];
    const failList = [];
    const total = tokens.length;
    for (let i = 0; i < total; i++) {
      const code = tokens[i];
      if (STATE.selectedFundIds.length >= 10) {
        failList.push(`${code}(已达10只上限)`);
        continue;
      }
      showToast(`正在批量导入 (${i + 1}/${total})：${code}…`, 'info');
      const beforeCount = STATE.selectedFundIds.length;
      const beforeIds = new Set(STATE.selectedFundIds);
      let res = null;
      try {
        res = await importSingleFundSmart(code, srcVal || 'auto', true);
      } catch (e) {
        res = { ok: false, error: e.message };
      }
      const addedNow = STATE.selectedFundIds.length > beforeCount || STATE.selectedFundIds.some(id => !beforeIds.has(id));
      if ((res && res.ok) || addedNow) {
        okList.push(code);
      } else {
        failList.push(`${code}${res && res.error ? '(' + res.error + ')' : ''}`);
      }
    }
    if (okList.length > 0 && failList.length === 0) {
      showToast(`批量导入完成：成功导入 ${okList.length} 只基金（${okList.join('、')}）。`, 'success');
    } else if (okList.length > 0) {
      showToast(`批量导入完成：成功 ${okList.length} 只（${okList.join('、')}），失败 ${failList.length} 只（${failList.join('；')}）。`, 'warn');
    } else {
      showToast(`批量导入失败：${failList.join('；')}`, 'error');
    }
  }

  const CLOUD_API_LS_KEY = 'FUND_ANALYSIS_CLOUD_API_URL_V1';
  const DEFAULT_CLOUD_API_URL = 'https://fpa.justin389712.workers.dev';
  let RUNTIME_CLOUD_API_URL = '';

  function normalizeApiBase(raw) {
    let s = String(raw || '').trim().replace(/\/+$/, '');
    if (!s || !/^https?:\/\//i.test(s)) return '';
    s = s.replace(/\/api\/health$/i, '').replace(/\/health$/i, '').replace(/\/api$/i, '').replace(/\/+$/, '');
    return s;
  }

  function isLocalHttpEnv() {
    return location.protocol === 'http:' && (
      location.hostname === '127.0.0.1' ||
      location.hostname === 'localhost' ||
      /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(location.hostname)
    );
  }

  function getCloudApiUrl() {
    if (RUNTIME_CLOUD_API_URL) return RUNTIME_CLOUD_API_URL;
    try {
      if (typeof window !== 'undefined' && window.location && window.location.search) {
        const qp = new URLSearchParams(window.location.search).get('api');
        if (qp && /^https?:\/\//i.test(qp.trim())) {
          const norm = normalizeApiBase(qp.trim());
          RUNTIME_CLOUD_API_URL = norm;
          try { if (typeof localStorage !== 'undefined' && localStorage) localStorage.setItem(CLOUD_API_LS_KEY, norm); } catch (_) {}
          return norm;
        }
      }
    } catch (_) {}
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        const saved = localStorage.getItem(CLOUD_API_LS_KEY);
        if (saved) return normalizeApiBase(saved);
      }
    } catch (_) {}
    return DEFAULT_CLOUD_API_URL;
  }

  function canLiveFetch() {
    return isLocalHttpEnv() || Boolean(getCloudApiUrl());
  }

  function apiUrl(path) {
    const p = path.startsWith('/') ? path : '/' + path;
    if (isLocalHttpEnv()) return p;
    const base = getCloudApiUrl();
    return base ? (base + p) : p;
  }

  function serializeEntryForStorage(entry) {
    if (!entry || typeof entry !== 'object') return null;
    const pool = (STATE && Array.isArray(STATE.datePool)) ? STATE.datePool : [];
    const datesArr = [];
    const valArr = [];
    if (Array.isArray(entry.datesArr) && Array.isArray(entry.valArr) && entry.datesArr.length === entry.valArr.length) {
      for (let i = 0; i < entry.datesArr.length; i++) {
        if (entry.datesArr[i] && Number.isFinite(Number(entry.valArr[i]))) {
          datesArr.push(entry.datesArr[i]);
          valArr.push(entry.valArr[i]);
        }
      }
    } else if (Array.isArray(entry.idxArr) && Array.isArray(entry.valArr) && entry.idxArr.length === entry.valArr.length) {
      for (let i = 0; i < entry.idxArr.length; i++) {
        const dt = pool[entry.idxArr[i]];
        if (dt && Number.isFinite(Number(entry.valArr[i]))) {
          datesArr.push(dt);
          valArr.push(entry.valArr[i]);
        }
      }
    } else if (Array.isArray(entry.rows)) {
      for (const row of entry.rows) {
        if (Array.isArray(row) && row[0] && Number.isFinite(Number(row[1]))) {
          datesArr.push(row[0]);
          valArr.push(row[1]);
        }
      }
    }
    if (datesArr.length < 2) return null;
    const copy = { ...entry, datesArr, valArr };
    delete copy.idxArr;
    delete copy.rows;
    return copy;
  }

  function hydrateStoredEntryIntoState(entry) {
    if (!entry || typeof entry !== 'object' || !entry.id || !entry.ticker) return null;
    const pool = (STATE && Array.isArray(STATE.datePool)) ? STATE.datePool : [];
    let pairs = null;
    if (Array.isArray(entry.datesArr) && Array.isArray(entry.valArr) && entry.datesArr.length === entry.valArr.length && entry.datesArr.length >= 2) {
      pairs = [];
      for (let i = 0; i < entry.datesArr.length; i++) {
        const d = String(entry.datesArr[i] || '').trim();
        const v = Number(entry.valArr[i]);
        if (/^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(v)) pairs.push([d, v]);
      }
    } else if (Array.isArray(entry.rows) && entry.rows.length >= 2) {
      pairs = [];
      for (const r of entry.rows) {
        const d = Array.isArray(r) ? String(r[0] || '').trim() : '';
        const v = Array.isArray(r) ? Number(r[1]) : NaN;
        if (/^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(v)) pairs.push([d, v]);
      }
    } else if (Array.isArray(entry.idxArr) && Array.isArray(entry.valArr) && entry.idxArr.length === entry.valArr.length && entry.idxArr.length >= 2) {
      // Legacy v1 cache (idxArr without datesArr): strictly verify against current datePool to prevent shifted/corrupted dates
      const decoded = [];
      let prevDt = '';
      for (let i = 0; i < entry.idxArr.length; i++) {
        const idx = entry.idxArr[i];
        if (!Number.isInteger(idx) || idx < 0 || idx >= pool.length) return null;
        const dt = pool[idx];
        if (!dt || !/^\d{4}-\d{2}-\d{2}$/.test(dt)) return null;
        if (prevDt && dt <= prevDt) return null;
        prevDt = dt;
        const v = Number(entry.valArr[i]);
        if (!Number.isFinite(v)) return null;
        decoded.push([dt, v]);
      }
      if (entry.asOf && decoded[decoded.length - 1][0] !== entry.asOf) {
        return null;
      }
      pairs = decoded;
    }
    if (!pairs || pairs.length < 2) return null;
    const encoded = encodeRowsIntoPool(pairs);
    const hydrated = {
      ...entry,
      idxArr: encoded.idxArr,
      valArr: encoded.valArr
    };
    delete hydrated.datesArr;
    delete hydrated.rows;
    return hydrated;
  }

  function persistLocalBenchmarks() {
    if (!STATE || !STATE.references) return;
    const savedRefs = {};
    for (const rid of Object.keys(STATE.references)) {
      const r = STATE.references[rid];
      if (r && (r.isImported || r.isLocalSaved)) {
        const ser = serializeEntryForStorage(r);
        if (ser) savedRefs[rid] = ser;
      }
    }
    const savedFunds = {};
    if (STATE.funds) {
      for (const fid of Object.keys(STATE.funds)) {
        const f = STATE.funds[fid];
        if (f && f.isImported) {
          const ser = serializeEntryForStorage(f);
          if (ser) savedFunds[fid] = ser;
        }
      }
    }
    const payload = {
      version: 2,
      references: savedRefs,
      benchmarkId: STATE.benchmarkId || null,
      funds: savedFunds,
      selectedFundIds: Array.isArray(STATE.selectedFundIds) ? STATE.selectedFundIds.slice() : null
    };
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        localStorage.setItem('FUND_ANALYSIS_BENCHMARKS_V1', JSON.stringify(payload));
      }
    } catch (_) {}
    if (isLocalHttpEnv() && typeof fetch === 'function') {
      fetch('/api/custom-benchmarks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      }).catch(() => {});
    }
  }

  function applySavedBenchmarkPayload(payload) {
    if (!payload || typeof payload !== 'object' || !STATE || !STATE.references) return;
    let needsMigrate = (payload.version || 1) < 2;
    let droppedCorrupt = 0;
    const refs = payload.references;
    if (refs && typeof refs === 'object') {
      for (const rid of Object.keys(refs)) {
        const r = refs[rid];
        if (!r || !r.id || !r.ticker) continue;
        if (!STATE.references[rid]) {
          const hydrated = hydrateStoredEntryIntoState(r);
          if (hydrated) {
            STATE.references[rid] = hydrated;
            SERIES_CACHE.delete(rid);
          } else {
            droppedCorrupt++;
            needsMigrate = true;
          }
        }
      }
    }
    const savedFunds = payload.funds;
    if (savedFunds && typeof savedFunds === 'object' && STATE.funds) {
      for (const fid of Object.keys(savedFunds)) {
        const f = savedFunds[fid];
        if (!f || !f.id || !f.ticker) continue;
        if (!STATE.funds[fid]) {
          const hydrated = hydrateStoredEntryIntoState(f);
          if (hydrated) {
            STATE.funds[fid] = hydrated;
            SERIES_CACHE.delete(fid);
          } else {
            droppedCorrupt++;
            needsMigrate = true;
          }
        }
      }
    }
    if (Array.isArray(payload.selectedFundIds) && payload.selectedFundIds.length > 0 && STATE.funds) {
      const validIds = payload.selectedFundIds.filter(id => Boolean(STATE.funds[id]));
      if (validIds.length > 0) {
        STATE.selectedFundIds = validIds.slice(0, 10);
      }
    }
    if (payload.benchmarkId && (payload.benchmarkId === 'NONE' || STATE.references[payload.benchmarkId] || STATE.funds[payload.benchmarkId])) {
      STATE.benchmarkId = payload.benchmarkId;
    }
    if (needsMigrate) {
      persistLocalBenchmarks();
      if (droppedCorrupt > 0) {
        setTimeout(() => {
          showToast(`检测到 ${droppedCorrupt} 条旧版缓存基金日期索引已过期并已自动清理，请重新导入对应基金以获取最新净值。`, 'warn');
        }, 120);
      }
    }
  }

  // 自定义导入指数或基金作为 Benchmark（支持 Yahoo / FT Markets / Eastmoney）
  async function handleCustomBenchmarkImport(rawCode, srcVal) {
    const raw = String(rawCode || '').trim().toUpperCase();
    if (!raw) {
      showToast('请输入要设为 Benchmark 的指数代码、Ticker、ISIN 或 6 位基金代码。', 'error');
      return;
    }
    // 先检查是否已存在于 references 或内置库中
    const builtIn = resolveBuiltInTickerByIdentifier(raw);
    if (builtIn && STATE.references[builtIn]) {
      STATE.benchmarkId = builtIn;
      renderAll();
      showToast(`已将 Benchmark 切换为 ${builtIn}。`, 'success');
      return;
    }
    if (builtIn && STATE.funds[builtIn]) {
      STATE.benchmarkId = builtIn;
      renderAll();
      showToast(`已将 Benchmark 切换为 ${builtIn}。`, 'success');
      return;
    }
    if (!canLiveFetch()) {
      showToast('离线 file:// 模式下无法在线拉取自定义 Benchmark；请通过 Fund Analysis 本地服务启动后再导入。', 'warn');
      return;
    }
    showToast(`正在拉取自定义 Benchmark (${raw})…`, 'info');
    try {
      let url = '';
      if (srcVal === 'ft') {
        url = apiUrl(`/api/ft/chart?symbol=${encodeURIComponent(raw)}&years=25`);
      } else if (srcVal === 'eastmoney') {
        const emCode = raw.replace(/\.(OF|SH|SZ)$/, '');
        if (!/^\d{6}$/.test(emCode)) throw new Error('请输入 6 位中国公募基金或 A 股 ETF 代码');
        url = apiUrl(`/api/eastmoney/fund?code=${encodeURIComponent(emCode)}`);
      } else {
        url = apiUrl(`/api/yahoo/chart?query=${encodeURIComponent(raw)}`);
      }
      const resp = await fetch(url, { cache: 'no-store' });
      const json = await resp.json();
      if (!resp.ok || !json.ok || !Array.isArray(json.rows) || json.rows.length < 2) {
        throw new Error(json.error || `HTTP ${resp.status}`);
      }
      const bmCcy = json.currency || (srcVal === 'eastmoney' ? 'CNY' : 'USD');
      let finalRows = json.rows;
      let trUp = { upgraded: false };
      if (srcVal === 'ft') {
        trUp = await maybeUpgradeFtRowsToYahooTotalReturn(raw, json, json.rows, bmCcy);
        if (trUp.upgraded) finalRows = trUp.rows;
      }
      const cleaned = E.validateAndCleanSeries(finalRows, 'price');
      if (cleaned.dates.length < 2) throw new Error('清洗后有效数据不足 2 条');
      const encoded = encodeRowsIntoPool(cleaned.dates.map((d, i) => [d, cleaned.values[i]]));
      const dispTk = (json.displayTicker || json.symbol || raw).toUpperCase();
      const uid = `BM_${srcVal.toUpperCase()}_${dispTk.replace(/[^A-Z0-9]/g, '_')}`;
      const bmName = (json.meta && json.meta.name) || json.longName || dispTk;
      STATE.references[uid] = {
        id: uid,
        ticker: dispTk,
        name: bmName,
        currency: bmCcy,
        seriesType: 'price',
        rawSymbol: raw,
        sourceKind: srcVal,
        ftSymbol: srcVal === 'ft' ? (json.symbol || raw) : undefined,
        yahooTrSymbol: trUp.upgraded ? trUp.yahooSymbol : undefined,
        trChecked: srcVal === 'ft' ? true : undefined,
        returnBasis: trUp.upgraded
          ? trUp.returnBasis
          : (srcVal === 'ft' ? 'FT Markets Data (Close / NAV)' : (srcVal === 'eastmoney' ? 'Eastmoney 复权单位净值 (Total Return)' : 'Yahoo Finance Adjusted Close (Total Return)')),
        source: trUp.upgraded
          ? `FT Markets + Yahoo Total Return (${trUp.yahooSymbol})`
          : (srcVal === 'ft' ? 'FT Markets (Custom Benchmark)' : (srcVal === 'eastmoney' ? 'Eastmoney (Custom Benchmark)' : 'Yahoo Finance (Custom Benchmark)')),
        asOf: cleaned.dates[cleaned.dates.length - 1],
        isImported: true,
        idxArr: encoded.idxArr,
        valArr: encoded.valArr
      };
      SERIES_CACHE.delete(uid);
      STATE.benchmarkId = uid;
      persistLocalBenchmarks();
      renderAll();
      const trNote = trUp.upgraded ? ' · 已自动升级为含分红再投资 Total Return' : '';
      showToast(`已导入并本地保存 ${dispTk} (${bmName}) 为 Benchmark（${cleaned.dates.length} 条，${cleaned.dates[0]}~${cleaned.dates[cleaned.dates.length - 1]}${trNote}）。`, 'success');
    } catch (err) {
      showToast(`自定义 Benchmark 导入失败：${err.message}`, 'error');
    }
  }

  // 本机服务刷新 Ken French Daily RF
  async function handleLocalKenFrenchRefresh() {
    if (!canLiveFetch()) {
      showToast('当前为离线模式，看板已内置 1990-01-01 至 2026-10-30 真实 Ken French 日频 RF；如需联网更新，请使用本机服务启动或直接导入从 Dartmouth 官网下载的最新 CSV/ZIP。', 'info');
      return;
    }
    showToast('正在通过本机 127.0.0.1 服务从 Ken French Data Library 下载最新日频 RF…', 'info');
    try {
      const resp = await fetch(apiUrl('/api/kenfrench/rf'), { cache: 'no-store' });
      const json = await resp.json();
      if (!resp.ok || !json.ok || !Array.isArray(json.rows) || json.rows.length < 2) {
        throw new Error(json.error || `HTTP ${resp.status}`);
      }
      const encoded = encodeRowsIntoPool(json.rows);
      STATE.references['FF_RF_DAILY'] = {
        id: 'FF_RF_DAILY',
        ticker: 'FF_RF_DAILY',
        name: `Ken French 日频无风险利率 (${json.start}~${json.end})`,
        currency: 'USD',
        seriesType: 'return',
        rateScale: 1,
        returnBasis: 'Ken French Daily RF (日简单期间无风险收益率)',
        source: 'Kenneth R. French Data Library (Dartmouth)',
        asOf: json.end,
        isImported: false,
        idxArr: encoded.idxArr,
        valArr: encoded.valArr
      };
      SERIES_CACHE.delete('FF_RF_DAILY');
      STATE.rfMode = 'series';
      STATE.rfSeriesId = 'FF_RF_DAILY';
      renderAll();
      showToast(`Ken French 日频 RF 已更新：${json.count} 条（${json.start} ~ ${json.end}），已设为当前无风险参考。`, 'success');
    } catch (err) {
      showToast(`Ken French RF 更新失败（已保留现有数据）：${err.message}`, 'error');
    }
  }

  // ---------------- 可选本机 Yahoo 联网刷新（仅 127.0.0.1 服务模式） ----------------
  function convertAnnualYieldRowsToTri(rows) {
    if (!Array.isArray(rows) || rows.length < 2) return rows || [];
    const sorted = rows
      .filter(r => Array.isArray(r) && r.length >= 2 && r[0] && Number.isFinite(Number(r[1])))
      .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    if (sorted.length < 2) return sorted;
    const out = [[sorted[0][0], 100]];
    const msPerDay = 86400000;
    let prevTs = Date.parse(sorted[0][0] + 'T00:00:00Z');
    for (let i = 1; i < sorted.length; i++) {
      const curTs = Date.parse(sorted[i][0] + 'T00:00:00Z');
      const dtDays = Math.max(0, (curTs - prevTs) / msPerDay);
      const yPrev = Math.max(0, Number(sorted[i - 1][1])) / 100;
      const curVal = out[out.length - 1][1] * Math.pow(1 + yPrev, dtDays / 365.25);
      out.push([sorted[i][0], Math.round(curVal * 1e6) / 1e6]);
      prevTs = curTs;
    }
    return out;
  }

  async function handleLocalYahooRefresh() {
    if (!canLiveFetch()) {
      showToast('当前为离线 file:// 或预览模式；如需联网刷新 Yahoo 行情，请使用配套 Windows Yahoo 联网包中的本地服务启动。原有数据已保留。', 'warn');
      return;
    }
    showToast('正在通过本机 127.0.0.1 服务刷新当前基金与参考行情…', 'info');
    const targets = [];
    for (const fid of STATE.selectedFundIds) {
      const f = STATE.funds[fid];
      if (f && !f.isImported) targets.push({ kind: 'fund', obj: f });
    }
    for (const rid of Object.keys(STATE.references)) {
      const r = STATE.references[rid];
      if (r && !r.isImported && rid !== 'FF_RF_DAILY') targets.push({ kind: 'ref', obj: r });
    }

    let okCount = 0;
    const errs = [];
    for (const t of targets) {
      try {
        const ucitsFtSym = (t.kind === 'fund') ? resolveDefaultUcitsFtSymbol(t.obj) : null;
        const url = ucitsFtSym
          ? apiUrl(`/api/ft/chart?symbol=${encodeURIComponent(ucitsFtSym)}&years=25`)
          : apiUrl(`/api/yahoo/chart?symbol=${encodeURIComponent(t.obj.ticker)}`);
        const resp = await fetch(url, { cache: 'no-store' });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const json = await resp.json();
        if (!json.ok || !Array.isArray(json.rows) || json.rows.length < 2) {
          throw new Error(json.error || '返回行情为空');
        }
        const rawRows = (String(t.obj.ticker || '').toUpperCase() === '^IRX')
          ? convertAnnualYieldRowsToTri(json.rows)
          : json.rows;
        const cleaned = E.validateAndCleanSeries(rawRows, t.obj.seriesType || 'price');
        if (cleaned.dates.length < 2) throw new Error('清洗后有效数据不足');
        const encoded = encodeRowsIntoPool(cleaned.dates.map((d, i) => [d, cleaned.values[i]]));
        t.obj.idxArr = encoded.idxArr;
        t.obj.valArr = encoded.valArr;
        t.obj.asOf = cleaned.dates[cleaned.dates.length - 1];
        t.obj.currency = json.currency || t.obj.currency;
        if (ucitsFtSym) {
          t.obj.source = `FT Markets Data (${ucitsFtSym})`;
          t.obj.returnBasis = 'FT Markets Data (Close / NAV)';
          t.obj.sourceKind = 'ft';
          t.obj.ftSymbol = ucitsFtSym;
          if (json.meta && typeof json.meta === 'object') {
            applyFtMetaToFundAndCatalog(t.obj, ucitsFtSym, json.meta, t.obj.asOf, t.obj.currency || 'USD');
          }
        }
        SERIES_CACHE.delete(t.obj.id);
        okCount++;
      } catch (e) {
        errs.push(`${t.obj.ticker}: ${e.message}`);
      }
    }
    if (okCount > 0) {
      STATE.meta.fetchedAtUtc = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
      renderAll();
    }
    if (errs.length > 0) {
      showToast(`刷新完成：成功 ${okCount} 个，失败 ${errs.length} 个（失败项已保留最后成功数据：${errs.slice(0, 3).join('；')}）。`, okCount > 0 ? 'warn' : 'error');
    } else {
      showToast(`联网刷新成功：已更新全部 ${okCount} 条行情序列。`, 'success');
    }
  }

  // ---------------- 弹窗详情 ----------------
  function openModal(title, htmlBody) {
    const modal = document.getElementById('detailModal');
    if (!modal) return;
    modal.querySelector('#modalTitle').textContent = title;
    modal.querySelector('#modalBody').innerHTML = htmlBody;
    modal.style.display = 'flex';
  }
  function closeModal() {
    const modal = document.getElementById('detailModal');
    if (modal) modal.style.display = 'none';
  }

  // ---------------- 渲染主框架与全部 8 个业务模块 ----------------
  // 常用市场指数与 ETF 基准目录（未内置的项在本地联网模式下按需自动从 Yahoo Finance 拉取）
  const ON_DEMAND_BENCHMARK_GROUPS = [
    {
      label: 'US Equity Indices & ETFs (Auto-Fetch · Yahoo)',
      items: [
        { symbol: '^IXIC', name: 'Nasdaq Composite Index' },
        { symbol: '^DJI', name: 'Dow Jones Industrial Average' },
        { symbol: '^RUT', name: 'Russell 2000 Index' },
        { symbol: 'IWM', name: 'iShares Russell 2000 ETF (US Small Cap)' },
        { symbol: 'IWF', name: 'iShares Russell 1000 Growth ETF' },
        { symbol: 'IWD', name: 'iShares Russell 1000 Value ETF' }
      ]
    },
    {
      label: 'Global & International Equity (Auto-Fetch · Yahoo)',
      items: [
        { symbol: 'ACWI', name: 'iShares MSCI ACWI ETF (Global Equity)' },
        { symbol: 'VT', name: 'Vanguard Total World Stock ETF' },
        { symbol: 'EFA', name: 'iShares MSCI EAFE ETF (Developed ex-US)' },
        { symbol: 'EEM', name: 'iShares MSCI Emerging Markets ETF' },
        { symbol: '^HSI', name: 'Hang Seng Index (Hong Kong)' },
        { symbol: '^STOXX50E', name: 'EURO STOXX 50 Index' },
        { symbol: '^N225', name: 'Nikkei 225 Index' }
      ]
    },
    {
      label: 'Fixed Income & Alternatives (Auto-Fetch · Yahoo)',
      items: [
        { symbol: 'AGG', name: 'iShares Core U.S. Aggregate Bond ETF' },
        { symbol: 'LQD', name: 'iShares iBoxx $ Investment Grade Corp Bond ETF' },
        { symbol: 'HYG', name: 'iShares iBoxx $ High Yield Corp Bond ETF' },
        { symbol: 'SHY', name: 'iShares 1-3 Year Treasury Bond ETF' },
        { symbol: 'IEF', name: 'iShares 7-10 Year Treasury Bond ETF' },
        { symbol: 'TLT', name: 'iShares 20+ Year Treasury Bond ETF' },
        { symbol: 'BNDX', name: 'Vanguard Total International Bond ETF' },
        { symbol: 'GLD', name: 'SPDR Gold Shares ETF' }
      ]
    }
  ];
  const ON_DEMAND_BENCHMARK_MAP = {};
  for (const grp of ON_DEMAND_BENCHMARK_GROUPS) {
    for (const item of grp.items) ON_DEMAND_BENCHMARK_MAP[item.symbol] = item;
  }


  let ACTIVE_CHART_ZOOM = null;

  function closeChartZoom() {
    if (!ACTIVE_CHART_ZOOM) return;
    const z = ACTIVE_CHART_ZOOM;
    ACTIVE_CHART_ZOOM = null;
    try {
      if (z.restoreFontSizes) {
        z.restoreFontSizes.forEach(([t, fs]) => { t.style.fontSize = fs; });
      }
      if (z.container && z.nodes) {
        z.nodes.forEach(n => z.container.appendChild(n));
      }
      if (z.overlay && z.overlay.parentNode) z.overlay.parentNode.removeChild(z.overlay);
      if (z.escHandler) document.removeEventListener('keydown', z.escHandler);
    } catch (_) {}
  }

  const ZOOM_EXPAND_ICON_SVG = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><polyline points="10 2 14 2 14 6"/><line x1="9.5" y1="6.5" x2="14" y2="2"/><polyline points="6 14 2 14 2 10"/><line x1="6.5" y1="9.5" x2="2" y2="14"/></svg>';

  function openContentZoom(targetOrId, titleText, kind) {
    const container = typeof targetOrId === 'string' ? document.getElementById(targetOrId) : targetOrId;
    const isTable = kind === 'table';
    if (!container || (isTable ? !container.querySelector('table') : !container.querySelector('svg'))) {
      showToast(isTable ? 'No table available to expand.' : 'No chart available to expand.', 'warn');
      return;
    }
    closeChartZoom();
    const ZOOM_STEPS = isTable ? [75, 90, 100, 115, 130, 150, 175, 200] : [75, 100, 125, 150, 175, 200];
    let scale = 100;

    const overlay = document.createElement('div');
    overlay.className = 'chart-zoom-overlay';
    overlay.innerHTML = `
      <div class="chart-zoom-dialog" role="dialog" aria-modal="true" aria-label="${esc(titleText || 'Zoom View')}">
        <div class="chart-zoom-head">
          <div class="chart-zoom-title">${esc(titleText || (isTable ? 'Table' : 'Chart'))}</div>
          <div class="chart-zoom-tools">
            <button type="button" class="btn-dl btn-zoom" id="btnZoomOut" title="Zoom Out">
              <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="7" cy="7" r="4.8"/><line x1="10.6" y1="10.6" x2="14" y2="14"/><line x1="4.8" y1="7" x2="9.2" y2="7"/></svg>
            </button>
            <button type="button" class="btn-dl chart-zoom-pct" id="btnZoomReset" title="Reset to 100%">100%</button>
            <button type="button" class="btn-dl btn-zoom" id="btnZoomIn" title="Zoom In">
              <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="7" cy="7" r="4.8"/><line x1="10.6" y1="10.6" x2="14" y2="14"/><line x1="4.8" y1="7" x2="9.2" y2="7"/><line x1="7" y1="4.8" x2="7" y2="9.2"/></svg>
            </button>
            ${isTable ? '' : '<button type="button" class="btn-dl" id="btnZoomCopy" title="Copy chart to clipboard">COPY</button>'}
            <button type="button" class="btn-dl btn-zoom" id="btnZoomClose" title="Restore / Close (Esc)">
              <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 2.5 6 6 2.5 6"/><line x1="2" y1="2" x2="6" y2="6"/><polyline points="10 13.5 10 10 13.5 10"/><line x1="14" y1="14" x2="10" y2="10"/><polyline points="13.5 6 10 6 10 2.5"/><line x1="14" y1="2" x2="10" y2="6"/><polyline points="2.5 10 6 10 6 13.5"/><line x1="2" y1="14" x2="6" y2="10"/></svg>
            </button>
          </div>
        </div>
        <div class="chart-zoom-stage ${isTable ? 'is-table-mode' : ''}" id="chartZoomStage">
          <div class="chart-zoom-inner ${isTable ? 'is-table-zoom' : ''}" id="chartZoomStageInner"></div>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);
    const stage = overlay.querySelector('#chartZoomStage');
    const inner = overlay.querySelector('#chartZoomStageInner');
    const pctBtn = overlay.querySelector('#btnZoomReset');
    const nodes = Array.from(container.childNodes);
    const savedTableFontSizes = [];
    if (isTable) {
      nodes.forEach(n => {
        if (n && n.nodeType === 1) {
          const tbls = n.tagName === 'TABLE' ? [n] : Array.from(n.querySelectorAll ? n.querySelectorAll('table') : []);
          tbls.forEach(t => {
            savedTableFontSizes.push([t, t.style.fontSize]);
            // Let expanded table use comfortable readable size in modal
            if (t.style.fontSize && parseFloat(t.style.fontSize) < 12) t.style.fontSize = '12px';
          });
        }
      });
    }
    nodes.forEach(n => inner.appendChild(n));

    const applyScale = (next) => {
      scale = Math.max(75, Math.min(200, next));
      pctBtn.textContent = scale + '%';
      if (isTable) {
        inner.style.zoom = String(scale / 100);
      } else {
        inner.style.width = scale + '%';
        stage.classList.toggle('is-zoomed-in', scale > 100);
      }
    };

    overlay.querySelector('#btnZoomIn').addEventListener('click', () => {
      const next = ZOOM_STEPS.find(s => s > scale) || 200;
      applyScale(next);
    });
    overlay.querySelector('#btnZoomOut').addEventListener('click', () => {
      const prev = ZOOM_STEPS.slice().reverse().find(s => s < scale) || 75;
      applyScale(prev);
    });
    pctBtn.addEventListener('click', () => applyScale(100));
    const copyBtn = overlay.querySelector('#btnZoomCopy');
    if (copyBtn) {
      copyBtn.addEventListener('click', (ev) => {
        const safeName = (titleText || 'chart').replace(/[^A-Za-z0-9_\-]+/g, '_').replace(/^_+|_+$/g, '');
        copySvgAsPng('chartZoomStageInner', titleText || 'Chart', `${safeName}.png`, ev.currentTarget);
      });
    }
    const restoreAndClose = () => {
      savedTableFontSizes.forEach(([t, fs]) => { t.style.fontSize = fs; });
      closeChartZoom();
    };
    overlay.querySelector('#btnZoomClose').addEventListener('click', restoreAndClose);
    overlay.addEventListener('click', (ev) => {
      if (ev.target === overlay) restoreAndClose();
    });
    const escHandler = (ev) => {
      if (ev.key === 'Escape') restoreAndClose();
    };
    document.addEventListener('keydown', escHandler);
    ACTIVE_CHART_ZOOM = { container, nodes, overlay, escHandler, restoreFontSizes: savedTableFontSizes };
  }

  function openChartZoom(chartId, titleText) {
    openContentZoom(chartId, titleText, 'chart');
  }

  function renderAll() {
    closeChartZoom();
    document.documentElement.setAttribute('data-theme', STATE.theme || 'soft');
    const funds = getActiveFunds();
    if (!funds.some(f => f.id === STATE.monthlyFundId) && funds.length > 0) {
      STATE.monthlyFundId = funds[0].id;
    }
    if (!funds.some(f => f.id === STATE.drawdownFundId) && funds.length > 0) {
      STATE.drawdownFundId = funds[0].id;
    }
    if (!funds.some(f => f.id === TRANSIENT.narrowRiskFundId) && funds.length > 0) {
      TRANSIENT.narrowRiskFundId = funds[0].id;
    }

    const benchObj = getReferenceObj(STATE.benchmarkId);
    const rfConfig = buildRfConfig();
    const marConfig = buildMarConfig();
    const seriesList = funds.map(f => f.series);
    const commonAsOf = E.getCommonAsOfDate(seriesList);

    // 1. 主图窗口（允许缩短并标注）
    const mainWin = E.resolveMainChartWindow(seriesList, STATE.mainPeriod, STATE.mainCustomRange);

    // 2. 固定区间回报表（完全独立，不随主图/风险表改变）
    const fixedTable = E.computeFixedPeriodTable(funds);
    const rfFullSeries = E.buildRfPriceSeries(rfConfig, mainWin.dates && mainWin.dates.length >= 2 ? mainWin.dates : (seriesList[0] ? seriesList[0].dates : null));
    const refFixedItems = [];
    if (benchObj && benchObj.seriesType !== 'annual_rate' && benchObj.series && benchObj.series.dates && benchObj.series.dates.length >= 2) {
      refFixedItems.push({
        id: '__REF_BM__',
        ticker: `BM (${benchObj.ticker})`,
        name: benchObj.name || benchObj.ticker,
        series: benchObj.series,
        isRefRow: true,
        refKind: 'bm'
      });
    }
    if (rfFullSeries && rfFullSeries.dates && rfFullSeries.dates.length >= 2) {
      refFixedItems.push({
        id: '__REF_RF__',
        ticker: rfFullSeries.label || 'Risk-Free',
        name: rfFullSeries.label || 'Risk-Free',
        series: rfFullSeries,
        isRefRow: true,
        refKind: 'rf'
      });
    }
    if (refFixedItems.length) {
      const refTable = E.computeFixedPeriodTable(refFixedItems);
      refTable.rows.forEach((rr, idx) => {
        rr.isRefRow = true;
        rr.refKind = refFixedItems[idx].refKind;
        fixedTable.rows.push(rr);
      });
    }

    // 3. 独立风险矩阵（截止日受风险表自定义 end 约束，不缩短）
    const riskCommonEnd = (STATE.riskPeriod === 'CUSTOM' && STATE.riskCustomRange && STATE.riskCustomRange.end)
      ? E.getCommonAsOfDate(seriesList, STATE.riskCustomRange.end)
      : commonAsOf;
    const riskMatrixByFund = {};
    for (const f of funds) {
      riskMatrixByFund[f.id] = E.computeRiskMatrixForFund(
        f, riskCommonEnd, STATE.riskPeriod, STATE.riskCustomRange, benchObj, rfConfig, marConfig
      );
    }

    // 3.5 Fund Scorecard & Star Rating (unified with Total Return period & custom date range)
    if (!STATE.scorecardMode) STATE.scorecardMode = 'relative';
    const scPeriod = STATE.mainPeriod || '10Y';
    const scCustomRange = (scPeriod === 'CUSTOM') ? STATE.mainCustomRange : null;
    STATE.scorecardPeriod = scPeriod;
    if (!STATE.scorecardWeights || typeof STATE.scorecardWeights !== 'object') {
      STATE.scorecardWeights = { ...E.DEFAULT_SCORECARD_WEIGHTS };
    }
    let scRiskMatrixByFund = riskMatrixByFund;
    const scSameAsRisk = (scPeriod === STATE.riskPeriod) && (scPeriod !== 'CUSTOM' || (
      scCustomRange && STATE.riskCustomRange &&
      scCustomRange.start === STATE.riskCustomRange.start &&
      scCustomRange.end === STATE.riskCustomRange.end
    ));
    if (!scSameAsRisk) {
      scRiskMatrixByFund = {};
      for (const f of funds) {
        scRiskMatrixByFund[f.id] = E.computeRiskMatrixForFund(
          f, commonAsOf, scPeriod, scCustomRange, benchObj, rfConfig, marConfig
        );
      }
    }
    const scorecard = E.computeFundScorecard(funds, scRiskMatrixByFund, {
      mode: STATE.scorecardMode,
      weights: STATE.scorecardWeights
    });
    const renderStarSvgs = (stars) => {
      if (stars === null || !Number.isFinite(stars)) return '<span class="val-muted">—</span>';
      let out = '<span class="sc-stars" aria-label="' + stars.toFixed(1) + ' out of 5 stars">';
      for (let i = 1; i <= 5; i++) {
        if (stars >= i) {
          out += '<svg viewBox="0 0 20 20" width="14" height="14"><path d="M10 1.5l2.6 5.3 5.8.8-4.2 4.1 1 5.8L10 14.8l-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z" fill="#f59e0b"/></svg>';
        } else if (stars >= i - 0.5) {
          const gid = 'halfStar_' + Math.random().toString(36).slice(2, 7) + '_' + i;
          out += '<svg viewBox="0 0 20 20" width="14" height="14"><defs><linearGradient id="' + gid + '"><stop offset="50%" stop-color="#f59e0b"/><stop offset="50%" stop-color="#cbd5e1"/></linearGradient></defs><path d="M10 1.5l2.6 5.3 5.8.8-4.2 4.1 1 5.8L10 14.8l-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z" fill="url(#' + gid + ')"/></svg>';
        } else {
          out += '<svg viewBox="0 0 20 20" width="14" height="14"><path d="M10 1.5l2.6 5.3 5.8.8-4.2 4.1 1 5.8L10 14.8l-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z" fill="#cbd5e1"/></svg>';
        }
      }
      out += '<span class="sc-star-num">' + stars.toFixed(1) + '</span></span>';
      return out;
    };
    const scScoreColor = (v) => {
      if (v === null || !Number.isFinite(v)) return '#94a3b8';
      if (v >= 78) return '#15803d';
      if (v >= 62) return '#2563eb';
      if (v >= 46) return '#d97706';
      return '#dc2626';
    };
    const scOverallBadgeClass = (v) => {
      if (v === null || !Number.isFinite(v)) return 'sc-tier-na';
      if (v >= 78) return 'sc-tier-high';
      if (v >= 62) return 'sc-tier-good';
      if (v >= 46) return 'sc-tier-mid';
      return 'sc-tier-low';
    };
    const renderPillarCell = (val, tip) => {
      if (val === null || !Number.isFinite(val)) return `<td class="val-muted" title="${esc(tip || '')}">—</td>`;
      const pct = Math.max(0, Math.min(100, Math.round(val)));
      const col = scScoreColor(val);
      return `<td class="sc-pillar-cell" title="${esc(tip || '')}"><div class="sc-pillar-val">${pct}</div><div class="sc-bar-track"><div class="sc-bar-fill" style="width:${pct}%;background:${col}"></div></div></td>`;
    };
    const scW = scorecard.normalizedWeights;
    const scPeriodLabel = scPeriod === 'SI'
      ? 'Since Inception'
      : (scPeriod === 'CUSTOM' && scCustomRange ? `${scCustomRange.start} ~ ${scCustomRange.end}` : scPeriod);
    const scBenchLabel = benchObj ? benchObj.ticker : 'None';

    // 4. 构建页面 DOM
    const app = document.getElementById('app');
    const narrow = isNarrowScreen();
    const effectiveRiskLayout = narrow ? 'double' : (STATE.riskLayout || 'double');
    const visibleRiskFunds = narrow
      ? funds.filter(f => f.id === TRANSIENT.narrowRiskFundId)
      : funds;

    const formatRfLabel = (r) => {
      if (r.id === 'FF_RF_DAILY') return `Fama-French · Ken French Daily RF Series (${r.currency})`;
      if (r.id === '^IRX') return `^IRX · US 13-Week T-Bill Total Return (${r.currency})`;
      if (r.id === 'BIL') return 'BIL ETF';
      return `${r.ticker} · ${r.name} (${r.currency})`;
    };

    // 基准下拉分组选项（严禁有效年利率序列作为价格型基准！）
    const readyBenchOpts = [{ id: 'NONE', label: 'None (No Benchmark)' }];
    const savedCustomBenchOpts = [];
    for (const rid of Object.keys(STATE.references)) {
      const r = STATE.references[rid];
      if (r.seriesType !== 'annual_rate') {
        const label = (rid === 'BIL' || rid === 'FF_RF_DAILY' || rid === '^IRX')
          ? formatRfLabel(r)
          : `${r.ticker} · ${r.name} (${r.currency})`;
        if (r.isImported) savedCustomBenchOpts.push({ id: r.id, label });
        else readyBenchOpts.push({ id: r.id, label });
      }
    }
    const fundBenchOpts = funds.map(f => ({ id: f.id, label: `Fund: ${f.ticker} (${f.currency})` }));
    const benchOptGroupsHtml = [
      `<optgroup label="Offline-Ready Benchmarks">${readyBenchOpts.map(o => `<option value="${esc(o.id)}" ${STATE.benchmarkId === o.id ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</optgroup>`,
      savedCustomBenchOpts.length ? `<optgroup label="Saved Custom Benchmarks">${savedCustomBenchOpts.map(o => `<option value="${esc(o.id)}" ${STATE.benchmarkId === o.id ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</optgroup>` : '',
      fundBenchOpts.length ? `<optgroup label="Selected Funds">${fundBenchOpts.map(o => `<option value="${esc(o.id)}" ${STATE.benchmarkId === o.id ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</optgroup>` : '',
      ...ON_DEMAND_BENCHMARK_GROUPS.map(grp => {
        const pending = grp.items.filter(it => !STATE.references[it.symbol]);
        if (!pending.length) return '';
        return `<optgroup label="${esc(grp.label)}">${pending.map(it => `<option value="${esc('ON_DEMAND:' + it.symbol)}">${esc(it.symbol)} · ${esc(it.name)}</option>`).join('')}</optgroup>`;
      })
    ].filter(Boolean).join('');

    // RF 下拉选项（仅允许 BIL 或 Fama-French 序列）
    const rfSeriesOptions = ['BIL', '^IRX', 'FF_RF_DAILY']
      .filter(rid => Boolean(STATE.references[rid]))
      .map(rid => {
        const r = STATE.references[rid];
        return { id: r.id, label: formatRfLabel(r) };
      });

    // 快捷登记代码按钮（包含全部已本地保存/导入的基金与内置常用 ETF，已选中的标记 ✓ 可一键切换）
    const quickTickers = ['SPY', 'EFA', 'EEM', 'QQQ', 'AGG', 'GLD', 'BND', 'SPYM', 'QQQM', 'URTH', 'IEMG', 'VOO', 'VTI', 'VTSAX', 'IVV', 'XLE'];
    const quickImportedFunds = Object.values(STATE.funds || {}).filter(f => f && f.isImported);

    // Stress Scenarios Performance (Historical Events >= earliest compared fund inception date)
    const earliestFundInception = funds.reduce((minDt, f) => {
      const d0 = f && f.series && f.series.dates && f.series.dates[0];
      if (!d0) return minDt;
      return (!minDt || d0 < minDt) ? d0 : minDt;
    }, null);
    const allStressScenarios = getAllStressScenarios();
    const eligibleStressScenarios = earliestFundInception
      ? allStressScenarios.filter(sc => sc.isCustom || sc.start >= earliestFundInception)
      : allStressScenarios;
    const stressData = E.computeStressScenarios(funds, benchObj, eligibleStressScenarios);
    const stressMetricKey = TRANSIENT.stressMetric === 'maxDrawdown' ? 'maxDrawdown' : 'cumReturn';
    const stressCat = TRANSIENT.stressCategory || 'ALL';
    const stressSort = TRANSIENT.stressSort || 'newest';
    const stressFiltered = stressData.rows.filter(r => stressCat === 'ALL' || r.category === stressCat);
    const stressDisplayRows = stressSort === 'oldest' ? stressFiltered : stressFiltered.slice().reverse();
    const stressToneClass = (v) => {
      if (v === null || v === undefined || !Number.isFinite(v)) return '';
      if (v >= 0.05) return 'stress-pos-strong';
      if (v > 0.0001) return 'stress-pos';
      if (v <= -0.20) return 'stress-neg-deep';
      if (v <= -0.10) return 'stress-neg-mid';
      if (v < -0.0001) return 'stress-neg';
      return '';
    };
    const STRESS_CAT_LABELS = {
      ALL: `All (${stressData.rows.length})`,
      Equity: 'Equity & Systemic',
      Rates: 'Rates & Bond',
      Credit: 'Credit & Liquidity',
      Macro: 'EM, FX & Geo/Trade'
    };

    const html = `
      <header class="topbar">
        <div class="topbar-left">
          <h1 class="app-title">Fund Performance Analysis</h1>
          <div class="top-pills">
            <span class="pill">Selected <b>${funds.length}/10</b></span>
            <span class="pill">Common As-Of <b>${commonAsOf || '—'}</b></span>
            <span class="pill">${benchObj ? `Benchmark ${esc(benchObj.ticker)}` : 'No Benchmark'}</span>
            <span class="pill">RF ${STATE.rfSeriesId === 'FF_RF_DAILY' ? 'Fama-French' : (STATE.rfSeriesId === '^IRX' ? '^IRX' : 'BIL')}</span>
          </div>
        </div>
        <div class="topbar-actions">
          <button type="button" class="btn btn-secondary" id="btnToggleSettings">${TRANSIENT.settingsOpen ? 'Hide Data Import' : 'Data Import'}</button>
          <button type="button" class="btn btn-secondary" id="btnToggleTheme">${STATE.theme === 'white' ? 'Soft Theme' : 'White Theme'}</button>
          <button type="button" class="btn btn-primary" id="btnSaveHtml">Save Dashboard</button>
        </div>
      </header>

      <div id="statusBanner" class="status-banner status-${TRANSIENT.statusType}" style="display:${TRANSIENT.statusMsg ? 'block' : 'none'}">${esc(TRANSIENT.statusMsg)}</div>

      ${TRANSIENT.settingsOpen ? `
      <section class="card settings-panel" id="settingsPanel">
        <div class="settings-grid">
          <div class="settings-block">
            <h3>1. Fund Import</h3>
            <div class="form-row" style="align-items:flex-end;gap:8px">
              <label class="field" style="flex:2.4;min-width:220px">
                <span>Ticker / ISIN / Code (Batch: comma or space separated)</span>
                <input type="text" id="inpFundImportId" class="input" placeholder="${TRANSIENT.importSource === 'ft' ? 'e.g. IE00B87KCF77:USD, LU1797663371:USD' : (TRANSIENT.importSource === 'eastmoney' ? 'e.g. 110011, 000001, 510300, 159915' : 'e.g. SPY, QQQ, LU1797663371, IE00B87KCF77, HK0000319639')}" maxlength="500"/>
              </label>
              <label class="field" style="flex:1;min-width:140px">
                <span>Source</span>
                <select id="selFundImportSource" class="select">
                  <option value="auto" ${(!TRANSIENT.importSource || TRANSIENT.importSource === 'auto') ? 'selected' : ''}>Auto (UCITS → FT, Others → Yahoo)</option>
                  <option value="ft" ${TRANSIENT.importSource === 'ft' ? 'selected' : ''}>FT Markets</option>
                  <option value="yahoo" ${TRANSIENT.importSource === 'yahoo' ? 'selected' : ''}>Yahoo Finance</option>
                  <option value="eastmoney" ${TRANSIENT.importSource === 'eastmoney' ? 'selected' : ''}>Eastmoney / 天天基金 (CN)</option>
                </select>
              </label>
              <button type="button" class="btn btn-primary" id="btnUnifiedImport" style="height:34px;padding:0 16px">Import</button>
            </div>
            <details class="mini-details" style="margin-top:8px">
              <summary>Offline File Import (CSV / Excel) or Paste FT Historical Prices</summary>
              <div class="form-row" style="margin-top:8px">
                <input type="file" id="inpOfflineFile" accept=".csv,.xlsx,.txt,.tsv" class="input-file"/>
                <select id="selOfflineCurrency" class="select input-xs" title="Currency">
                  <option value="USD">USD</option><option value="EUR">EUR</option><option value="GBP">GBP</option>
                  <option value="GBp">GBp</option><option value="HKD">HKD</option><option value="CNY">CNY</option>
                </select>
                <button type="button" class="btn btn-secondary btn-sm" id="btnOfflineFileImport">Import File</button>
              </div>
              <div class="form-row" style="margin-top:6px">
                <textarea id="txtFtPaste" class="input ft-textarea" rows="2" placeholder="Paste FT Markets historical prices table (auto-detects dates, Close/NAV, and GBX→GBp)"></textarea>
                <button type="button" class="btn btn-secondary btn-sm" id="btnDoFtPaste">Import Pasted Table</button>
              </div>
            </details>
            ${!isLocalHttpEnv() ? `
            <details class="mini-details" style="margin-top:6px" ${getCloudApiUrl() ? '' : 'open'}>
              <summary>Cloud Live-Fetch Proxy (Cloudflare Worker) · ${getCloudApiUrl() ? '<span style="color:#15803d;font-weight:600">Connected</span>' : '<span style="color:#b45309;font-weight:600">Not Configured</span>'}</summary>
              <div class="form-row" style="margin-top:6px;gap:6px">
                <input type="url" id="inpCloudApiUrl" class="input" style="flex:1;min-width:200px" placeholder="https://fund-analysis-api.yourname.workers.dev" value="${esc(getCloudApiUrl())}"/>
                <button type="button" class="btn btn-secondary btn-sm" id="btnSaveCloudApi">Save &amp; Test</button>
              </div>
            </details>` : ''}
          </div>

          <div class="settings-block">
            <h3>2. Benchmark</h3>
            <div class="form-grid-2">
              <label class="field">
                <span>Risk-Free Rate (RF) Series (BIL / ^IRX / Fama-French)</span>
                <select id="selRfSeries" class="select">
                  ${rfSeriesOptions.map(o => `<option value="${esc(o.id)}" ${STATE.rfSeriesId === o.id ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}
                </select>
              </label>
              <label class="field">
                <span>Benchmark (Price / Total Return Series)</span>
                <select id="selBenchmark" class="select">
                  ${benchOptGroupsHtml}
                </select>
              </label>
            </div>
            <div class="form-row" style="margin-top:8px;align-items:flex-end;gap:6px">
              <label class="field" style="flex:2;min-width:155px">
                <span>Custom Benchmark Import (Ticker / ISIN / CN Code)</span>
                <input type="text" id="inpBenchImportId" class="input" placeholder="e.g. ^HSI, VT, IE00B5BMR087, 510300" maxlength="40"/>
              </label>
              <label class="field" style="flex:1;min-width:110px">
                <span>Source</span>
                <select id="selBenchImportSource" class="select">
                  <option value="yahoo">Yahoo Finance</option>
                  <option value="ft">FT Markets</option>
                  <option value="eastmoney">Eastmoney (CN)</option>
                </select>
              </label>
              <button type="button" class="btn btn-secondary btn-sm" id="btnImportBenchmark" style="height:34px;white-space:nowrap">Set Benchmark</button>
            </div>
            <div class="form-row" style="margin-top:8px">
              <button type="button" class="btn btn-primary btn-sm" id="btnApplyRefSettings">Apply</button>
              <button type="button" class="btn btn-secondary btn-sm" id="btnLocalYahooRefresh">Refresh Yahoo Data (Local)</button>
              <button type="button" class="btn btn-secondary btn-sm" id="btnLocalKfRefresh">Refresh Fama-French RF (Local)</button>
            </div>
          </div>

          <div class="settings-block settings-full">
            <h3>3. Selected Funds (${funds.length}/10)</h3>
            <div class="fund-chips">
              ${funds.map((f, idx) => `
                <span class="fund-chip" style="border-left:4px solid ${PALETTE[idx % PALETTE.length]}" title="${esc(f.ticker)} · ${esc(f.name)}">
                  <b>${esc(((f.sourceKind === 'ft' || /^0P[A-Z0-9]{6,}$/i.test(f.ticker)) && f.name && !f.name.startsWith(f.ticker + ' (')) ? f.name : f.ticker)}</b>
                  <span class="chip-sub">${esc(f.currency)}</span>
                  <button type="button" class="chip-del" data-remove-fund="${esc(f.id)}" title="Remove ${esc(f.ticker)}">×</button>
                </span>
              `).join('')}
            </div>
            ${(quickImportedFunds.length > 0 || quickTickers.length > 0) ? `
            <div class="quick-row">
              <span class="muted-label">Quick Add / Saved:</span>
              ${quickImportedFunds.map(f => {
                const isSel = STATE.selectedFundIds.includes(f.id);
                return `<button type="button" class="btn-chip btn-chip-imported ${isSel ? 'is-selected' : ''}" data-quick-fund-id="${esc(f.id)}" title="${esc(f.name)} (Saved Locally)">${isSel ? '✓' : '+'} ${esc(f.ticker)}</button>`;
              }).join('')}
              ${quickTickers.map(t => {
                const selFund = funds.find(f => f.ticker === t && !f.isImported);
                const isSel = Boolean(selFund);
                return `<button type="button" class="btn-chip ${isSel ? 'is-selected' : ''}" data-quick-ticker="${t}" ${selFund ? `data-selected-id="${esc(selFund.id)}"` : ''}>${isSel ? '✓' : '+'} ${t}</button>`;
              }).join('')}
            </div>` : ''}
          </div>
        </div>
      </section>` : ''}

      <!-- 基金基本信息表（置顶，转置：基金按行、字段按列，逐字段溯源，窄屏改排版） -->
      <section class="card" id="fundInfoSection">
        <div class="card-head">
          <div>
            <h2>Fund Facts</h2>
          </div>
          <div class="dl-group">
            <button type="button" class="btn-dl" data-dl-csv="fundFacts" title="Download Fund Facts CSV">CSV</button>
          </div>
        </div>
        ${narrow ? `
        <div class="info-cards">
          ${funds.map((f, fi) => {
            return `
              <div class="info-card" style="border-top:3px solid ${PALETTE[fi % PALETTE.length]}">
                <div class="info-card-title"><b>${esc(f.ticker)}</b> · ${esc(getFundFactDisplayValue(f, 'name'))}</div>
                <dl class="info-dl">
                  ${FUND_INFO_FIELDS.map(fd => {
                    const val = getFundFactDisplayValue(f, fd.key);
                    return `<div class="info-dl-row clickable" data-info-fund="${esc(f.id)}" data-info-field="${fd.key}"><dt>${fd.label}</dt><dd>${formatFundFactCellHtml(fd.key, val)}</dd></div>`;
                  }).join('')}
                </dl>
              </div>
            `;
          }).join('')}
        </div>` : `
        <div class="table-wrap">
          <table class="data-table info-table info-table-transposed">
            <thead>
              <tr>
                <th class="col-sticky-left">BBG Ticker</th>
                ${FUND_INFO_FIELDS.filter(fd => fd.key !== 'ticker').map(fd => `<th class="ff-col-${fd.key}">${fd.label}</th>`).join('')}
              </tr>
            </thead>
            <tbody>
              ${funds.map((f, fi) => {
                return `
                  <tr>
                    <td class="col-sticky-left clickable" data-info-fund="${esc(f.id)}" data-info-field="ticker" style="white-space:nowrap">
                      <span class="dot" style="background:${PALETTE[fi % PALETTE.length]}"></span><b>${esc(f.bbgTicker || f.ticker)}</b>
                    </td>
                    ${FUND_INFO_FIELDS.filter(fd => fd.key !== 'ticker').map(fd => {
                      const val = getFundFactDisplayValue(f, fd.key);
                      const noWrap = (fd.key === 'aum' || fd.key === 'latestClose' || fd.key === 'currency' || fd.key === 'accInc' || fd.key === 'shareClass' || fd.key === 'fundInceptionDate' || fd.key === 'shareInceptionDate') ? ' style="white-space:nowrap"' : '';
                      return `<td class="clickable ${val === '—' ? 'val-muted' : ''}"${noWrap} data-info-fund="${esc(f.id)}" data-info-field="${fd.key}">${formatFundFactCellHtml(fd.key, val)}</td>`;
                    }).join('')}
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>`}
        ${(() => { const aumNote = buildFundFactsAumNote(funds); return aumNote ? `<div class="sc-note" id="fundFactsAumNote">${esc(aumNote)}</div>` : ''; })()}
      </section>

      <!-- 模块 0.5：Fund Scorecard & Rating（五维机构评分与星级总览） -->
      <section class="card" id="fundScorecardSection">
        <div class="card-head" style="margin-bottom:8px">
          <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap">
            <h2>Fund Scorecard &amp; Rating</h2>
            <div class="period-bar" id="scPeriodBar">
              ${PERIOD_OPTIONS.filter(p => p.key !== 'CUSTOM').map(p => `<button type="button" class="p-btn ${scPeriod === p.key ? 'active' : ''}" data-sc-period="${p.key}">${p.label}</button>`).join('')}
            </div>
            ${scPeriod === 'CUSTOM' && scCustomRange ? `<span class="pill" style="padding:2px 8px;font-size:11px">Custom: ${esc(scCustomRange.start)} ~ ${esc(scCustomRange.end)}</span>` : ''}
          </div>
          <div class="sc-controls">
            <div class="period-bar">
              <button type="button" class="p-btn ${scorecard.mode === 'relative' ? 'active' : ''}" data-sc-mode="relative" title="Peer-group relative ranking across selected funds (default)">Peer Relative</button>
              <button type="button" class="p-btn ${scorecard.mode === 'absolute' ? 'active' : ''}" data-sc-mode="absolute" title="Fixed institutional thresholds (stable when adding/removing funds)">Institutional</button>
            </div>
            <button type="button" class="btn-dl ${TRANSIENT.scorecardWeightsOpen ? 'active' : ''}" id="btnToggleScWeights" title="Customize pillar weights">Weights</button>
            <button type="button" class="btn-dl" data-dl-csv="scorecard" title="Download Fund Scorecard CSV">CSV</button>
          </div>
        </div>
        ${TRANSIENT.scorecardWeightsOpen ? (() => {
          const rawWeightSum = ['riskAdj', 'drawdown', 'returnStr', 'consistency', 'alpha'].reduce((acc, k) => acc + (Number(scorecard.weights[k]) || 0), 0);
          const rawSumFmt = Number(rawWeightSum.toFixed(1));
          const sumOk = Math.abs(rawWeightSum - 100) < 0.05;
          return `
        <div class="sc-weights-panel">
          ${[
            { k: 'riskAdj', label: 'Risk-Adjusted' },
            { k: 'drawdown', label: 'Drawdown' },
            { k: 'returnStr', label: 'Return' },
            { k: 'consistency', label: 'Consistency' },
            { k: 'alpha', label: 'Bench. Alpha' }
          ].map(p => `
            <label class="sc-weight-item">
              <span class="sc-weight-head"><span>${p.label}</span><b title="Effective normalized weight">${Number((scW[p.k] * 100).toFixed(1))}%</b></span>
              <div class="sc-weight-input-wrap">
                <input type="number" class="sc-weight-input" min="0" max="100" step="any" value="${Number((Number(scorecard.weights[p.k]) || 0).toFixed(1))}" data-sc-weight="${p.k}" aria-label="${p.label} weight percentage"/>
                <span class="sc-weight-pct">%</span>
              </div>
            </label>
          `).join('')}
          <div class="sc-weights-actions">
            <span class="sc-weight-total ${sumOk ? 'is-ok' : 'is-warn'}" id="scWeightTotalWrap" title="${sumOk ? 'Weights sum to 100%' : 'Weights will be auto-normalized to 100%'}">Total: <b id="scWeightTotalVal">${rawSumFmt}%</b></span>
            <button type="button" class="btn btn-primary btn-sm" id="btnApplyScWeights">Apply</button>
            <button type="button" class="btn btn-secondary btn-sm" id="btnResetScWeights">Reset</button>
          </div>
        </div>`;
        })() : ''}
        <div class="table-wrap">
          <table class="data-table mini-table scorecard-table">
            <thead>
              <tr>
                <th>Rank</th>
                <th class="sc-col-fund">Fund</th>
                <th>Rating</th>
                <th>Overall</th>
                <th title="Sharpe (45%), Sortino (35%), Omega (20%)">Risk-Adj.<br>(${Number((scW.riskAdj * 100).toFixed(1))}%)</th>
                <th title="Max Drawdown (45%), Calmar (30%), Ulcer Index (25%)">Drawdown<br>(${Number((scW.drawdown * 100).toFixed(1))}%)</th>
                <th title="Annualized Return (CAGR) or Cumulative Return">Return<br>(${Number((scW.returnStr * 100).toFixed(1))}%)</th>
                <th title="Monthly Hit Ratio (40%), % Positive Years (30%), Volatility (30%)">Consistency<br>(${Number((scW.consistency * 100).toFixed(1))}%)</th>
                <th title="Alpha (40%), Information Ratio (35%), Up/Down Capture (25%)">Bench. Alpha<br>(${Number((scW.alpha * 100).toFixed(1))}%)</th>
                <th>Profile</th>
              </tr>
            </thead>
            <tbody>
              ${scorecard.items.map(it => {
                const col = PALETTE[it.origIdx % PALETTE.length];
                const ovText = it.overall !== null ? it.overall.toFixed(1) : '—';
                return `
                  <tr>
                    <td class="sc-rank">${it.rank !== null ? '#' + it.rank : '—'}</td>
                    <td class="sc-col-fund" title="${esc(it.name)}"><div class="sc-fund-line1"><span class="dot" style="background:${col}"></span><b>${esc(((funds.find(f => f.id === it.id) || {}).bbgTicker) || it.ticker)}</b></div><div class="sc-fund-line2">${esc(parseFundNameDetails(it.name, '').coreName || it.name)}</div></td>
                    <td>${renderStarSvgs(it.stars)}</td>
                    <td><span class="sc-overall-pill ${scOverallBadgeClass(it.overall)}">${ovText}</span></td>
                    ${renderPillarCell(it.pillars.riskAdj, it.tips.riskAdj)}
                    ${renderPillarCell(it.pillars.drawdown, it.tips.drawdown)}
                    ${renderPillarCell(it.pillars.returnStr, it.tips.returnStr)}
                    ${renderPillarCell(it.pillars.consistency, it.tips.consistency)}
                    ${renderPillarCell(it.pillars.alpha, it.tips.alpha)}
                    <td><span class="sc-profile-pill">${esc(it.profile)}</span></td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
        <div class="sc-note">
          0–100 composite score mapped to 1★–5★ (≥85 = 5★, ≥70 = 4★, ≥55 = 3★, ≥40 = 2★, &lt;40 = 1★) · Hover any pillar score for underlying metrics · Window: ${esc(scPeriodLabel)} · Benchmark: ${esc(scBenchLabel)}.
        </div>
      </section>

      <!-- 模块 1：累计总回报曲线 + 收益–风险定位图 -->
      <section class="grid-main-top">
        <div class="card">
          <div class="card-head" style="margin-bottom:8px">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              <h2>Total Return</h2>
              ${STATE.mainPeriod === 'CUSTOM' ? '<span class="pill" style="padding:2px 8px;font-size:11px">Custom</span>' : ''}
              ${mainWin.shortened ? `<span class="badge-warn">已缩短至共同历史 (Since ${esc(mainWin.startDate || '')})</span>` : ''}
            </div>
            <div class="dl-group">
              <button type="button" class="btn-dl" data-dl-png="chartCumulative" data-dl-title="Total Return (${esc(STATE.mainPeriod)})" title="Copy Total Return chart to clipboard">COPY</button>
              <button type="button" class="btn-dl" data-dl-csv="totalReturn" title="Download Total Return Data CSV">CSV</button>
            </div>
          </div>
          <div class="main-controls-row">
            <div class="period-bar" id="mainPeriodBar">
              ${PERIOD_OPTIONS.filter(p => p.key !== 'CUSTOM').map(p => `<button type="button" class="p-btn ${STATE.mainPeriod === p.key ? 'active' : ''}" data-main-period="${p.key}">${p.label}</button>`).join('')}
            </div>
            <div class="inline-date-range">
              <span style="font-weight:600">Date Range</span>
              <input type="date" id="inpMainStart" class="input input-date" aria-label="Start Date" value="${esc(TRANSIENT.mainDraftStart || (STATE.mainPeriod === 'CUSTOM' && STATE.mainCustomRange && STATE.mainCustomRange.start) || mainWin.startDate || '')}"/>
              <span>to</span>
              <input type="date" id="inpMainEnd" class="input input-date" aria-label="End Date" value="${esc(TRANSIENT.mainDraftEnd || (STATE.mainPeriod === 'CUSTOM' && STATE.mainCustomRange && STATE.mainCustomRange.end) || mainWin.endDate || '')}"/>
              <button type="button" class="btn btn-primary btn-sm" id="btnApplyMainCustom">Apply</button>
            </div>
          </div>
          <div id="chartCumulative"></div>
        </div>

        <div class="card">
          <div class="card-head">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              <h2>Return/Risk</h2>
              ${mainWin.startDate && mainWin.endDate ? `<span class="pill" style="padding:2px 8px;font-size:11px">${esc(mainWin.startDate)} ~ ${esc(mainWin.endDate)}</span>` : ''}
            </div>
            <div class="dl-group">
              <button type="button" class="btn-dl" data-dl-png="chartScatter" data-dl-title="Return / Risk (${esc(STATE.mainPeriod)})" title="Copy Return/Risk chart to clipboard">COPY</button>
              <button type="button" class="btn-dl" data-dl-csv="returnRisk" title="Download Return/Risk Data CSV">CSV</button>
            </div>
          </div>
          <div id="chartScatter"></div>
        </div>
      </section>

      <!-- 模块 2：固定区间回报表（不随主图/风险表变化） -->
      <section class="card">
        <div class="card-head">
          <div>
            <h2>Period Return</h2>
          </div>
          <div class="dl-group">
            <button type="button" class="btn-dl" data-dl-csv="periodReturn" title="Download Period Return CSV">CSV</button>
          </div>
        </div>
        <div class="table-wrap">
          <table class="data-table fixed-table">
            <thead>
              <tr>
                <th class="col-sticky-left">Fund</th>
                ${E.FIXED_PERIOD_COLS.map(c => `<th>${c.label}${c.annualized ? '<span class="th-sub">Annualized</span>' : ''}</th>`).join('')}
              </tr>
            </thead>
            <tbody>
              ${fixedTable.rows.map((r, ri) => {
                const dotColor = r.refKind === 'bm' ? '#475569' : (r.refKind === 'rf' ? '#94a3b8' : PALETTE[ri % PALETTE.length]);
                const rowCls = r.isRefRow ? ' class="ref-summary-row"' : '';
                return `
                <tr${rowCls}>
                  <td class="col-sticky-left" title="${esc(r.name ? (r.ticker + ' · ' + r.name) : r.ticker)}"><span class="dot" style="background:${dotColor}"></span><b>${esc(r.isRefRow ? r.ticker : getChartFundLabel(funds.find(f => f.id === r.id) || r, funds, 36))}</b></td>
                  ${E.FIXED_PERIOD_COLS.map(c => {
                    const cell = r.cells[c.key];
                    const cls = cell && cell.value !== null ? (cell.value > 0 ? 'val-pos' : (cell.value < 0 ? 'val-neg' : '')) : 'val-muted';
                    return `<td class="num-cell ${r.isRefRow ? '' : 'clickable '}${cls}"${r.isRefRow ? '' : ` data-fixed-fund="${esc(r.id)}" data-fixed-col="${c.key}"`}>${formatFixedCell(cell ? cell.value : null)}</td>`;
                  }).join('')}
                </tr>
              `;
              }).join('')}
            </tbody>
          </table>
        </div>
      </section>

      <!-- 模块 3：年度回报分组柱形图 -->
      <section class="card">
        <div class="card-head">
          <div>
            <h2>Calendar Year Returns</h2>
          </div>
          <div class="dl-group">
            <button type="button" class="btn-dl" data-dl-png="chartAnnual" data-dl-title="Calendar Year Returns" title="Copy Calendar Year Returns chart to clipboard">COPY</button>
            <button type="button" class="btn-dl" data-dl-csv="calendarYear" title="Download Calendar Year Returns CSV">CSV</button>
          </div>
        </div>
        <div id="chartAnnual"></div>
      </section>

      <!-- 模块 4：Rolling Analysis（1Y / 3Y / 5Y 标签切换，2列×4行共8图，严格落在主图选区内） -->
      <section class="card">
        <div class="card-head">
          <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap">
            <h2>Rolling Analysis</h2>
            <div class="period-bar" id="rollingWindowBar">
              ${ROLLING_OPTIONS.map(r => `<button type="button" class="p-btn ${(STATE.rollingWindow || '1Y') === r.key ? 'active' : ''}" data-rolling-window="${r.key}">${r.label}</button>`).join('')}
            </div>
          </div>
        </div>
        ${(() => {
          const rw = esc(STATE.rollingWindow || '1Y');
          const bmSuffix = benchObj ? ` vs ${esc(benchObj.ticker)}` : '';
          const cards = [
            { id: 'chartRollRet', title: `${rw} Rolling Annualized Return`, dlTitle: `${rw} Rolling Annualized Return`, csv: 'rollReturn' },
            { id: 'chartRollVol', title: `${rw} Rolling Annualized Volatility`, dlTitle: `${rw} Rolling Annualized Volatility`, csv: 'rollVol' },
            { id: 'chartRollActiveRet', title: `${rw} Rolling Annualized Active Return${bmSuffix}`, dlTitle: `${rw} Rolling Annualized Active Return`, csv: 'rollActiveRet' },
            { id: 'chartRollTe', title: `${rw} Rolling Annualized Tracking Error${bmSuffix}`, dlTitle: `${rw} Rolling Annualized Tracking Error`, csv: 'rollTe' },
            { id: 'chartRollSharpe', title: `${rw} Rolling Annualized Sharpe Ratio`, dlTitle: `${rw} Rolling Annualized Sharpe Ratio`, csv: 'rollSharpe' },
            { id: 'chartRollIr', title: `${rw} Rolling Annualized Information Ratio${bmSuffix}`, dlTitle: `${rw} Rolling Annualized Information Ratio`, csv: 'rollIr' },
            { id: 'chartRollBeta', title: `${rw} Rolling Beta${bmSuffix}`, dlTitle: `${rw} Rolling Beta`, csv: 'rollBeta' },
            { id: 'chartRollAlpha', title: `${rw} Rolling Annualized Alpha${bmSuffix}`, dlTitle: `${rw} Rolling Annualized Alpha`, csv: 'rollAlpha' }
          ];
          return `<div class="rolling-grid">${cards.map(c => `
            <div class="subcard"><div class="subcard-head"><h3>${c.title}</h3><div class="dl-group"><button type="button" class="btn-dl" data-dl-png="${c.id}" data-dl-title="${c.dlTitle}">COPY</button><button type="button" class="btn-dl" data-dl-csv="${c.csv}">CSV</button></div></div><div id="${c.id}"></div></div>`).join('')}
          </div>`;
        })()}
      </section>

      <!-- 模块 5：Monthly Return Analysis -->
      <section class="card">
        <div class="card-head">
          <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap">
            <h2>Monthly Return Analysis</h2>
            <div class="period-bar" id="hmPeriodBar">
              ${PERIOD_OPTIONS.filter(p => p.key !== 'CUSTOM').map(p => `<button type="button" class="p-btn ${(STATE.monthlyHeatmapPeriod || '10Y') === p.key ? 'active' : ''}" data-hm-period="${p.key}">${p.label}</button>`).join('')}
            </div>
          </div>
          <label class="inline-select">
            <span>Fund:</span>
            <select id="selMonthlyFund" class="select">
              ${funds.map(f => `<option value="${esc(f.id)}" ${STATE.monthlyFundId === f.id ? 'selected' : ''}>${esc(f.ticker)} · ${esc(f.name)}</option>`).join('')}
            </select>
          </label>
        </div>
        <div class="monthly-hm-2col">
          <div class="subcard">
            <div class="subcard-head">
              <h3>Monthly Returns Heatmap</h3>
              <div class="dl-group"><button type="button" class="btn-dl" data-dl-csv="monthlyHeatmap">CSV</button></div>
            </div>
            <div id="monthlyHeatmapWrap" class="table-wrap"></div>
          </div>
          <div class="subcard">
            <div class="subcard-head">
              <h3>Monthly Excess Returns Heatmap${benchObj && benchObj.ticker ? `<span class="subcard-bench-tag">vs. ${esc(benchObj.ticker)}</span>` : ''}</h3>
              <div class="dl-group"><button type="button" class="btn-dl" data-dl-csv="monthlyExcessHeatmap">CSV</button></div>
            </div>
            <div id="monthlyExcessHeatmapWrap" class="table-wrap"></div>
          </div>
        </div>
        <div class="monthly-2col">
          <div class="subcard">
            <div class="subcard-head"><h3>Monthly Return Distribution</h3><div class="dl-group"><button type="button" class="btn-dl" data-dl-png="chartMonthlyHist" data-dl-title="Monthly Return Distribution">COPY</button><button type="button" class="btn-dl" data-dl-csv="monthlyDist">CSV</button></div></div>
            <div id="chartMonthlyHist"></div>
          </div>
          <div class="subcard">
            <div class="subcard-head"><h3>Top 10 Best &amp; Worst Months</h3><div class="dl-group"><button type="button" class="btn-dl" data-dl-csv="monthlyBestWorst">CSV</button></div></div>
            <div id="monthlyBestWorst"></div>
          </div>
        </div>
        <div class="monthly-2col">
          <div class="subcard">
            <div class="subcard-head">
              <h3>Monthly Excess Return Distribution${benchObj && benchObj.ticker ? `<span class="subcard-bench-tag">vs. ${esc(benchObj.ticker)}</span>` : ''}</h3>
              <div class="dl-group"><button type="button" class="btn-dl" data-dl-png="chartMonthlyExcessHist" data-dl-title="Monthly Excess Return Distribution${benchObj && benchObj.ticker ? ' (vs. ' + esc(benchObj.ticker) + ')' : ''}">COPY</button><button type="button" class="btn-dl" data-dl-csv="monthlyExcessDist">CSV</button></div>
            </div>
            <div id="chartMonthlyExcessHist"></div>
          </div>
          <div class="subcard">
            <div class="subcard-head">
              <h3>Top 10 Best &amp; Worst Months (Excess Return)${benchObj && benchObj.ticker ? `<span class="subcard-bench-tag">vs. ${esc(benchObj.ticker)}</span>` : ''}</h3>
              <div class="dl-group"><button type="button" class="btn-dl" data-dl-csv="monthlyExcessBestWorst">CSV</button></div>
            </div>
            <div id="monthlyExcessBestWorst"></div>
          </div>
        </div>
        <div class="sc-note" id="monthlyShortenedNote" style="display:none"></div>
      </section>

      <!-- 模块 6：Drawdown Analysis（单基金历史水下回撤图 + 前 5 大历史回撤表） -->
      <section class="card" id="drawdownAnalysisSection">
        <div class="card-head">
          <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap">
            <h2>Drawdown Analysis</h2>
            <div class="period-bar" id="ddPeriodBar">
              ${PERIOD_OPTIONS.filter(p => p.key !== 'CUSTOM').map(p => `<button type="button" class="p-btn ${(STATE.drawdownPeriod || '10Y') === p.key ? 'active' : ''}" data-dd-period="${p.key}">${p.label}</button>`).join('')}
            </div>
          </div>
          <label class="inline-select">
            <span>Fund:</span>
            <select id="selDrawdownFund" class="select">
              ${funds.map(f => `<option value="${esc(f.id)}" ${STATE.drawdownFundId === f.id ? 'selected' : ''}>${esc(f.ticker)} · ${esc(f.name)}</option>`).join('')}
            </select>
          </label>
        </div>
        <div class="drawdown-2col">
          <div class="subcard">
            <div class="subcard-head">
              <h3>Historical Drawdown</h3>
              <div class="dl-group">
                <button type="button" class="btn-dl" data-dl-png="chartDrawdown" data-dl-title="Historical Drawdown (${esc((funds.find(f => f.id === STATE.drawdownFundId) || funds[0] || {}).ticker || '')} · ${esc(STATE.drawdownPeriod || '10Y')})" title="Copy Historical Drawdown chart to clipboard">COPY</button>
                <button type="button" class="btn-dl" data-dl-csv="drawdownSeries" title="Download Historical Drawdown CSV">CSV</button>
              </div>
            </div>
            <div id="chartDrawdown"></div>
          </div>
          <div class="subcard">
            <div class="subcard-head">
              <h3>Top 5 Historical Drawdowns</h3>
              <div class="dl-group">
                <button type="button" class="btn-dl" data-dl-csv="drawdownTop5" title="Download Top 5 Drawdowns CSV">CSV</button>
              </div>
            </div>
            <div id="drawdownTop5Wrap" class="table-wrap"></div>
          </div>
        </div>
        <div class="sc-note" id="drawdownShortenedNote" style="display:none"></div>
      </section>

      <!-- 模块 7：Stress Scenarios Performance (Historical Crisis & Rate Shock Testing) -->
      <section class="card" id="stressScenariosSection">
        <div class="card-head">
          <div>
            <h2>Stress Scenario Performance</h2>
          </div>
          <div class="stress-controls">
            <div class="period-bar">
              <button type="button" class="p-btn ${stressMetricKey === 'cumReturn' ? 'active' : ''}" data-stress-metric="cumReturn">Cumulative Return</button>
              <button type="button" class="p-btn ${stressMetricKey === 'maxDrawdown' ? 'active' : ''}" data-stress-metric="maxDrawdown">Max Drawdown</button>
            </div>
            <div class="period-bar">
              <button type="button" class="p-btn ${stressSort === 'newest' ? 'active' : ''}" data-stress-sort="newest">Newest</button>
              <button type="button" class="p-btn ${stressSort === 'oldest' ? 'active' : ''}" data-stress-sort="oldest">Oldest</button>
            </div>
            <div class="dl-group">
              <button type="button" class="btn-dl" id="btnAddCustomStress" title="Add a custom historical stress window (saved locally)">+ Custom Scenario</button>
              <button type="button" class="btn-dl" data-dl-png="chartStress" data-dl-title="Stress Scenarios (${stressMetricKey === 'maxDrawdown' ? 'Max Drawdown' : 'Cumulative Return'})" title="Copy Stress Scenario chart to clipboard">COPY</button>
              <button type="button" class="btn-dl" data-dl-csv="stressScenarios" title="Copy Stress Scenarios table to clipboard (Shift+Click for CSV)">CSV</button>
            </div>
          </div>
        </div>

        <div class="stress-cat-bar">
          ${Object.keys(STRESS_CAT_LABELS).map(ck => `
            <button type="button" class="p-btn ${stressCat === ck ? 'active' : ''}" data-stress-cat="${ck}">${esc(STRESS_CAT_LABELS[ck])}</button>
          `).join('')}
        </div>

        <div id="chartStress" style="margin-bottom:14px"></div>

        <div class="table-wrap">
          <table class="data-table stress-table">
            <thead>
              <tr>
                <th class="col-sticky-left" style="min-width:210px">Stress Scenario</th>
                <th style="min-width:175px">Exact Daily Window</th>
                <th class="num-cell" style="min-width:56px">Days</th>
                ${funds.map((f, idx) => `<th class="num-cell"><span class="dot" style="background:${PALETTE[idx % PALETTE.length]}"></span>${esc(f.ticker)}</th>`).join('')}
                ${benchObj && benchObj.seriesType !== 'annual_rate' && benchObj.seriesType !== 'return' ? `<th class="num-cell" style="color:var(--muted)">Bench (${esc(benchObj.ticker)})</th>` : ''}
              </tr>
            </thead>
            <tbody>
              ${stressDisplayRows.map(r => {
                const hasBenchCol = benchObj && benchObj.seriesType !== 'annual_rate' && benchObj.seriesType !== 'return';
                const bVal = (hasBenchCol && r.bench) ? r.bench[stressMetricKey] : null;
                return `
                  <tr>
                    <td class="col-sticky-left" title="${esc(r.note)}">
                      <div class="stress-name-cell">
                        <span class="stress-ev-name">${esc(r.name)}</span>
                        <span class="stress-cat-pill cat-${r.category.toLowerCase()}">${esc(r.category)}</span>
                        ${r.isCustom ? `<span style="font-size:10px;padding:1px 5px;border-radius:4px;background:rgba(37,99,235,0.1);color:#1d4ed8;font-weight:600">Custom</span><button type="button" data-del-custom-stress="${esc(r.id)}" title="Remove custom scenario" style="border:none;background:none;color:var(--muted);cursor:pointer;font-size:13px;line-height:1;padding:0 2px">×</button>` : ''}
                      </div>
                    </td>
                    <td class="mono-sm" style="color:var(--muted);white-space:nowrap">${esc(r.start)} ~ ${esc(r.end)}</td>
                    <td class="num-cell mono-sm" style="color:var(--muted)">${r.calDays}</td>
                    ${funds.map(f => {
                      const res = r.byFund[f.id];
                      const v = res ? res[stressMetricKey] : null;
                      const tip = res ? `${r.name} | ${f.ticker} (${res.actualStart} ~ ${res.actualEnd}, ${res.tradingDays} td) | Return: ${C.fmtPct(res.cumReturn, 1)} | Max DD: ${C.fmtPct(res.maxDrawdown, 1)}` : `${f.ticker} had no data covering ${r.start} ~ ${r.end}`;
                      return `<td class="num-cell ${stressToneClass(v)}" title="${esc(tip)}">${v !== null && Number.isFinite(v) ? C.fmtPct(v, 1) : '—'}</td>`;
                    }).join('')}
                    ${hasBenchCol ? `<td class="num-cell ${stressToneClass(bVal)}" style="font-weight:500">${bVal !== null && Number.isFinite(bVal) ? C.fmtPct(bVal, 1) : '—'}</td>` : ''}
                  </tr>
                `;
              }).join('')}
              <tr class="stress-summary-row">
                <td class="col-sticky-left"><b>Average Across Covered Events</b></td>
                <td class="mono-sm" style="color:var(--muted)">All ${eligibleStressScenarios.length} scenarios</td>
                <td class="num-cell" style="color:var(--muted)">—</td>
                ${funds.map(f => {
                  const s = stressData.summaryByFund[f.id];
                  const v = s ? (stressMetricKey === 'maxDrawdown' ? s.avgMaxDrawdown : s.avgReturn) : null;
                  return `<td class="num-cell" title="Covered ${s ? s.count : 0}/${eligibleStressScenarios.length} events"><b>${v !== null && Number.isFinite(v) ? C.fmtPct(v, 1) : '—'}</b> <span style="font-size:10px;color:var(--muted)">(${s ? s.count : 0})</span></td>`;
                }).join('')}
                ${benchObj && benchObj.seriesType !== 'annual_rate' && benchObj.seriesType !== 'return' ? (() => {
                  const bs = stressData.benchSummary;
                  const bv = bs ? (stressMetricKey === 'maxDrawdown' ? bs.avgMaxDrawdown : bs.avgReturn) : null;
                  return `<td class="num-cell"><b>${bv !== null && Number.isFinite(bv) ? C.fmtPct(bv, 1) : '—'}</b> <span style="font-size:10px;color:var(--muted)">(${bs ? bs.count : 0})</span></td>`;
                })() : ''}
              </tr>
              <tr class="stress-summary-row">
                <td class="col-sticky-left"><b>Worst Stress Event</b></td>
                <td class="mono-sm" style="color:var(--muted)">Deepest ${stressMetricKey === 'maxDrawdown' ? 'drawdown' : 'decline'}</td>
                <td class="num-cell" style="color:var(--muted)">—</td>
                ${funds.map(f => {
                  const s = stressData.summaryByFund[f.id];
                  const v = s ? (stressMetricKey === 'maxDrawdown' ? s.worstMaxDrawdown : s.worstReturn) : null;
                  const lbl = s ? (stressMetricKey === 'maxDrawdown' ? s.worstDdName : s.worstRetName) : '';
                  return `<td class="num-cell ${stressToneClass(v)}"><b>${v !== null && Number.isFinite(v) ? C.fmtPct(v, 1) : '—'}</b>${lbl ? `<div style="font-size:10px;color:var(--muted);font-weight:400">${esc(lbl)}</div>` : ''}</td>`;
                }).join('')}
                ${benchObj && benchObj.seriesType !== 'annual_rate' && benchObj.seriesType !== 'return' ? (() => {
                  const bs = stressData.benchSummary;
                  const bv = bs ? (stressMetricKey === 'maxDrawdown' ? bs.worstMaxDrawdown : bs.worstReturn) : null;
                  const blbl = bs ? (stressMetricKey === 'maxDrawdown' ? bs.worstDdName : bs.worstRetName) : '';
                  return `<td class="num-cell ${stressToneClass(bv)}"><b>${bv !== null && Number.isFinite(bv) ? C.fmtPct(bv, 1) : '—'}</b>${blbl ? `<div style="font-size:10px;color:var(--muted);font-weight:400">${esc(blbl)}</div>` : ''}</td>`;
                })() : ''}
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <!-- 模块 6：Independent Risk & Return Comparison Matrix -->
      <section class="card" id="riskMatrixSection">
        <div class="card-head">
          <div>
            <h2>Return &amp; Risk Matrix</h2>
            <div class="card-sub">Common As-Of: <b>${riskCommonEnd || '—'}</b> · Benchmark: <b>${benchObj ? esc(benchObj.ticker) : 'None'}</b> · RF: <b>${STATE.rfSeriesId === 'FF_RF_DAILY' ? 'Fama-French' : (STATE.rfSeriesId === '^IRX' ? '^IRX' : 'BIL ETF')}</b> · Daily NAV for Return &amp; Drawdown; Monthly (×√12) for Volatility, Ratios &amp; Regression</div>
          </div>
          <div class="risk-controls">
            <div class="period-bar" id="riskPeriodBar">
              ${PERIOD_OPTIONS.map(p => `<button type="button" class="p-btn ${STATE.riskPeriod === p.key ? 'active' : ''}" data-risk-period="${p.key}">${p.label === '成立以来' ? 'Since Inception' : (p.label === '自定义' ? 'Custom' : p.label)}</button>`).join('')}
            </div>
            <div class="dl-group">
              <button type="button" class="btn-dl" id="btnExportRiskCsv" title="Download Return &amp; Risk Matrix CSV">CSV</button>
            </div>
          </div>
        </div>

        ${STATE.riskPeriod === 'CUSTOM' ? `
        <div class="custom-range-bar">
          <label>Start Date <input type="date" id="inpRiskStart" class="input input-date" value="${esc(TRANSIENT.riskDraftStart || (STATE.riskCustomRange && STATE.riskCustomRange.start) || '')}"/></label>
          <label>End Date <input type="date" id="inpRiskEnd" class="input input-date" value="${esc(TRANSIENT.riskDraftEnd || (STATE.riskCustomRange && STATE.riskCustomRange.end) || '')}"/></label>
          <button type="button" class="btn btn-primary btn-sm" id="btnApplyRiskCustom">Apply Range</button>
          <span class="hint-inline">Independent from Total Return date range; unapplied drafts are not saved.</span>
        </div>` : ''}

        ${narrow ? `
        <div class="narrow-fund-picker">
          <label>Fund (display only; CSV exports all ${funds.length} funds):
            <select id="selNarrowRiskFund" class="select">
              ${funds.map(f => `<option value="${esc(f.id)}" ${TRANSIENT.narrowRiskFundId === f.id ? 'selected' : ''}>${esc(f.ticker)} · ${esc(f.name)}</option>`).join('')}
            </select>
          </label>
        </div>` : ''}

        <div class="risk-table-scroll ${effectiveRiskLayout === 'single' ? 'layout-single' : 'layout-double'}">
          <table class="data-table risk-table">
            <thead>
              <tr>
                <th class="col-metric col-sticky-left">Metric</th>
                ${visibleRiskFunds.map(f => {
                  const ci = funds.findIndex(x => x.id === f.id);
                  return `<th class="col-fund"><span class="dot" style="background:${PALETTE[ci % PALETTE.length]}"></span>${esc(f.ticker)}</th>`;
                }).join('')}
              </tr>
            </thead>
            <tbody>
              ${E.RISK_MATRIX_GROUPS.map(g => `
                <tr class="group-row"><td colspan="${visibleRiskFunds.length + 1}">${esc(g.en)} (${g.rows.length})</td></tr>
                ${g.rows.map(r => `
                  <tr>
                    <td class="col-metric col-sticky-left">
                      <div class="m-row-flex"><span class="m-single">${esc(r.en)}</span>${r.freq ? `<span class="freq-tag freq-${r.freq.toLowerCase()}">${esc(r.freq)}</span>` : ''}</div>
                    </td>
                    ${visibleRiskFunds.map(f => {
                      const cell = riskMatrixByFund[f.id] ? riskMatrixByFund[f.id][r.key] : null;
                      const disp = formatMetricDisplay(r, cell);
                      const cls = valueToneClass(r, cell);
                      return `<td class="num-cell center-cell clickable ${cls}" data-risk-fund="${esc(f.id)}" data-risk-key="${r.key}">${esc(disp)}</td>`;
                    }).join('')}
                  </tr>
                `).join('')}
              `).join('')}
            </tbody>
          </table>
        </div>
        ${(() => {
          const shortItems = visibleRiskFunds
            .map(f => ({ f, wm: riskMatrixByFund[f.id] && riskMatrixByFund[f.id].__windowMeta }))
            .filter(x => x.wm && x.wm.shortenedToInception);
          if (!shortItems.length) return '';
          const reqTgt = shortItems[0].wm.requestedTarget;
          const desc = shortItems.map(x => `${getChartFundLabel(x.f, funds, 28)} (since ${x.wm.startDate})`).join(', ');
          return `<div class="sc-note" id="riskShortenedNote">Note: Selected window (${esc(STATE.riskPeriod)}${reqTgt ? `, from ${esc(reqTgt)}` : ''}) precedes earliest available data for ${esc(desc)}; metrics for these fund(s) are calculated since inception.</div>`;
        })()}
      </section>

      <!-- 模块 8：底部数据来源、业务口径、数据校验与免责声明（不占顶部） -->
      <footer class="card footer-card">
        <details>
          <summary>数据来源、提取时间、回报口径与计算规则说明（点击展开）</summary>
          <div class="footer-body">
            <div class="footer-grid">
              <div>
                <h4>行情数据来源与时间</h4>
                <ul>
                  <li><b>默认行情来源</b>：${esc(STATE.meta.dataSource)}</li>
                  <li><b>提取时间 (UTC)</b>：${esc(STATE.meta.fetchedAtUtc)}</li>
                  <li><b>默认共同最近观察日</b>：${commonAsOf || '—'}</li>
                  <li><b>币种与换汇政策</b>：默认基金均为 USD；严禁自动换汇，GBp 与 GBP 严格区分，跨币种配对指标自动留空并注明原因。</li>
                </ul>
              </div>
              <div>
                <h4>回报口径与严格边界</h4>
                <ul>
                  <li><b>总回报口径</b>：默认 ETF 与共同基金采用 <code>Adjusted Close</code>（反映分红再投资总回报）；基准 <code>^SP500TR</code> 为标普 500 全收益指数，<code>^GSPC</code> 为价格指数（不含分红），不混称。</li>
                  <li><b>无风险参考 (RF)</b>：固定有效年利率按 <code>(1+r)^(1/252)-1</code> 逐期复合；<code>^IRX</code> 已按实际日历天数 <code>(1+y/100)^(Δd/365.25)</code> 复利转化为总回报指数 (Total Return Index)，可同时作为无风险利率 (RF) 与业绩基准 (Benchmark) 使用；<code>BIL</code> 仅为短期美债 ETF 代理，不保证无风险。RF 不可用时不回退固定 RF。</li>
                  <li><b>年化与近零保护</b>：CAGR 按 365.25 天/年；风险矩阵年化指标需同时满足跨度 ≥365 天、观察数 ≥200 且可靠日频；近零分母阈值 <code>1e-14</code>，不以无穷大或 0 冒充。</li>
                </ul>
              </div>
            </div>
            <h4>当前已选基金数据质量校验摘要</h4>
            <div class="table-wrap">
              <table class="data-table mini-table">
                <thead><tr><th>代码</th><th>来源</th><th>币种</th><th>回报口径</th><th>起止日期</th><th>有效点</th><th>可靠日频</th><th>清洗剔除(无效日/非正价/重复)</th></tr></thead>
                <tbody>
                  ${funds.map(f => {
                    const s = f.series;
                    return `<tr>
                      <td><b>${esc(f.ticker)}</b></td>
                      <td>${esc(f.source)}</td>
                      <td>${esc(f.currency)}</td>
                      <td>${esc(f.returnBasis)}</td>
                      <td>${s.dates[0] || '—'} ~ ${s.dates[s.dates.length - 1] || '—'}</td>
                      <td>${s.dates.length}</td>
                      <td>${s.isReliableDaily ? '是 (Daily)' : (s.isReliableWeekly ? '否 (Weekly)' : (s.isReliableBiweekly ? '否 (Biweekly)' : (s.isReliableMonthly ? '否 (Monthly)' : '否 (Irregular)')))}</td>
                      <td>${s.issues.invalidDates} / ${s.issues.nonPositivePrices} / ${s.issues.duplicates}</td>
                    </tr>`;
                  }).join('')}
                </tbody>
              </table>
            </div>
          </div>
        </details>
        <p class="disclaimer">免责声明：本看板仅用于多只公募基金的历史表现、风险特征与相对业绩客观比较，所有统计均基于历史观察数据，不构成任何投资建议、收益承诺或买卖推荐。</p>
      </footer>

      <!-- 通用详情弹窗 -->
      <div id="detailModal" class="modal-backdrop" style="display:none">
        <div class="modal-box" role="dialog" aria-modal="true">
          <div class="modal-head">
            <h3 id="modalTitle">详情</h3>
            <button type="button" class="btn-close" id="btnCloseModal">×</button>
          </div>
          <div id="modalBody" class="modal-body"></div>
        </div>
      </div>
    `;

    app.innerHTML = html;

    // 5. 渲染所有 SVG 图表（Total Return 加入 Benchmark 与 Risk-Free 参照线）
    const cumSeries = funds.map(f => ({
      ticker: f.ticker,
      label: getChartFundLabel(f, funds, 28),
      fullLabel: `${f.name} (${f.ticker})`,
      values: mainWin.dates.map(d => E.getSeriesValueAt(f.series, d))
    }));
    if (mainWin.dates.length >= 2 && benchObj && benchObj.seriesType !== 'annual_rate' && benchObj.series && benchObj.series.dates && benchObj.series.dates.length >= 2) {
      const bmVals = mainWin.dates.map(d => E.getSeriesValueAt(benchObj.series, d));
      if (bmVals.every(v => v !== null && Number.isFinite(v) && v > 0)) {
        cumSeries.push({
          ticker: `BM (${benchObj.ticker})`,
          values: bmVals,
          color: '#475569',
          isBenchmark: true
        });
      }
    }
    if (mainWin.dates.length >= 2 && rfFullSeries && rfFullSeries.dates && rfFullSeries.dates.length >= 2) {
      const rfVals = mainWin.dates.map(d => E.getSeriesValueAt(rfFullSeries, d));
      if (rfVals.every(v => v !== null && Number.isFinite(v) && v > 0)) {
        cumSeries.push({
          ticker: 'RF',
          values: rfVals,
          color: '#94a3b8',
          isRf: true
        });
      }
    }
    C.renderCumulativeChart(document.getElementById('chartCumulative'), cumSeries, mainWin.dates, PALETTE);

    // 收益-风险定位图（使用主图共同区间）
    const scatterPts = [];
    if (mainWin.dates.length >= 2) {
      const calDays = E.diffCalendarDays(mainWin.startDate, mainWin.endDate);
      const nObs = mainWin.dates.length - 1;
      funds.forEach((f, idx) => {
        if (calDays >= 330) {
          const vals = mainWin.dates.map(d => E.getSeriesValueAt(f.series, d));
          const tot = vals[vals.length - 1] / vals[0] - 1;
          const cagr = Math.pow(1 + tot, E.CALENDAR_DAYS_PER_YEAR / calDays) - 1;
          // 优先使用与 Risk & Return Matrix 一致的月度年化波动率 (×√12)
          let annVol = null;
          const mRes = E.extractCompleteMonthsFromPrice(f.series, mainWin.startDate, mainWin.endDate);
          if (mRes.months.length >= 6) {
            const mr = mRes.months.map(x => x.ret);
            const mm = mr.reduce((a, b) => a + b, 0) / mr.length;
            const mv = mr.reduce((a, b) => a + (b - mm) * (b - mm), 0) / (mr.length - 1);
            annVol = Math.sqrt(mv) * Math.sqrt(12);
          } else if (nObs >= 200 && f.series.isReliableDaily) {
            const dr = [];
            for (let i = 1; i < vals.length; i++) dr.push(vals[i] / vals[i - 1] - 1);
            const m = dr.reduce((a, b) => a + b, 0) / dr.length;
            const v = dr.reduce((a, b) => a + (b - m) * (b - m), 0) / (dr.length - 1);
            annVol = Math.sqrt(v) * Math.sqrt(252);
          }
          if (annVol !== null && Number.isFinite(cagr) && Number.isFinite(annVol)) {
            scatterPts.push({ ticker: f.ticker, label: getChartFundLabel(f, funds, 24), fullLabel: `${f.name} (${f.ticker})`, cagr, vol: annVol, colorIndex: idx });
          }
        }
      });
      // 加入 Benchmark 与 Risk-Free 散点
      const addRefScatter = (refSeries, label, color, extra) => {
        if (!refSeries || !refSeries.dates || refSeries.dates.length < 2 || calDays < 330) return;
        const vals = mainWin.dates.map(d => E.getSeriesValueAt(refSeries, d));
        if (!vals.every(v => v !== null && Number.isFinite(v) && v > 0)) return;
        const tot = vals[vals.length - 1] / vals[0] - 1;
        const cagr = Math.pow(1 + tot, E.CALENDAR_DAYS_PER_YEAR / calDays) - 1;
        let annVol = 0;
        const mRes = E.extractCompleteMonthsFromPrice(refSeries, mainWin.startDate, mainWin.endDate);
        if (mRes.months.length >= 6) {
          const mr = mRes.months.map(x => x.ret);
          const mm = mr.reduce((a, b) => a + b, 0) / mr.length;
          const mv = mr.reduce((a, b) => a + (b - mm) * (b - mm), 0) / (mr.length - 1);
          annVol = Math.sqrt(Math.max(0, mv)) * Math.sqrt(12);
        }
        if (Number.isFinite(cagr) && Number.isFinite(annVol)) {
          scatterPts.push({ ticker: label, cagr, vol: annVol, colorIndex: 0, color, ...extra });
        }
      };
      if (benchObj && benchObj.seriesType !== 'annual_rate' && benchObj.series) {
        addRefScatter(benchObj.series, `BM (${benchObj.ticker})`, '#475569', { isBenchmark: true });
      }
      if (rfFullSeries) {
        addRefScatter(rfFullSeries, 'RF', '#64748b', { isRf: true });
      }
    }
    const safeRender = (label, fn) => {
      try { fn(); } catch (err) { console.error(`[Chart Render Error: ${label}]`, err); }
    };

    safeRender('Scatter', () => C.renderRiskReturnScatter(document.getElementById('chartScatter'), scatterPts, PALETTE));

    // 年度回报柱形图（自动匹配所选基金中最长时间序列，较短基金仅显示对应年份；含基准对比）
    const annualUnionDates = (() => {
      const allEnds = funds.map(f => f.series.dates[f.series.dates.length - 1]).filter(Boolean);
      const maxEnd = (STATE.mainPeriod === 'CUSTOM' && STATE.mainCustomRange && STATE.mainCustomRange.end)
        ? STATE.mainCustomRange.end
        : (allEnds.length ? allEnds.slice().sort().pop() : null);
      if (!maxEnd) return mainWin.dates;
      let minStart = null;
      if (STATE.mainPeriod === 'CUSTOM' && STATE.mainCustomRange && STATE.mainCustomRange.start) {
        minStart = STATE.mainCustomRange.start;
      } else if (STATE.mainPeriod && STATE.mainPeriod !== 'SI') {
        minStart = E.getTargetDateForPeriod(maxEnd, STATE.mainPeriod);
      }
      const dateSet = new Set();
      for (const f of funds) {
        for (const d of f.series.dates) {
          if (d <= maxEnd && (!minStart || d >= minStart)) dateSet.add(d);
        }
      }
      return Array.from(dateSet).sort();
    })();
    const annualData = E.computeAnnualReturnsInWindow(funds, annualUnionDates, benchObj);
    if (annualData && Array.isArray(annualData.series)) {
      annualData.series.forEach(s => {
        if (!s.isBenchmark) {
          const fObj = funds.find(f => f.id === s.id);
          s.label = fObj ? getChartFundLabel(fObj, funds, 30) : s.ticker;
          s.fullLabel = fObj ? `${fObj.name} (${fObj.ticker})` : s.ticker;
        }
      });
    }
    safeRender('Annual', () => C.renderAnnualBarChart(document.getElementById('chartAnnual'), annualData, PALETTE));

    // Rolling Analysis (1Y / 3Y / 5Y) — Rolling Return & Volatility include Benchmark; Sharpe & Beta remain fund-only
    const activeRoll = ROLLING_OPTIONS.find(r => r.key === (STATE.rollingWindow || '1Y')) || ROLLING_OPTIONS[0];
    const rollData = mainWin.startDate ? E.computeRollingMetricsInWindow(funds, mainWin.startDate, mainWin.endDate, activeRoll.months, benchObj, rfConfig) : [];
    rollData.forEach(s => {
      const fObj = funds.find(f => f.id === s.id);
      if (fObj) s.label = getChartFundLabel(fObj, funds, 24);
    });
    const benchRoll = mainWin.startDate ? E.computeBenchmarkRollingInWindow(benchObj, mainWin.startDate, mainWin.endDate, activeRoll.months) : null;
    const rollDataWithBench = benchRoll ? rollData.concat([benchRoll]) : rollData;
    safeRender('RollRet', () => C.renderRollingLineChart(document.getElementById('chartRollRet'), rollDataWithBench, PALETTE, { kind: 'return', windowMonths: activeRoll.months }));
    safeRender('RollVol', () => C.renderRollingLineChart(document.getElementById('chartRollVol'), rollDataWithBench, PALETTE, { kind: 'vol', windowMonths: activeRoll.months }));
    safeRender('RollActiveRet', () => C.renderRollingLineChart(document.getElementById('chartRollActiveRet'), rollData, PALETTE, { kind: 'activeReturn', windowMonths: activeRoll.months }));
    safeRender('RollTe', () => C.renderRollingLineChart(document.getElementById('chartRollTe'), rollData, PALETTE, { kind: 'te', windowMonths: activeRoll.months }));
    safeRender('RollSharpe', () => C.renderRollingLineChart(document.getElementById('chartRollSharpe'), rollData, PALETTE, { kind: 'sharpe', windowMonths: activeRoll.months }));
    safeRender('RollIr', () => C.renderRollingLineChart(document.getElementById('chartRollIr'), rollData, PALETTE, { kind: 'ir', windowMonths: activeRoll.months }));
    safeRender('RollBeta', () => C.renderRollingLineChart(document.getElementById('chartRollBeta'), rollData, PALETTE, { kind: 'beta', windowMonths: activeRoll.months }));
    safeRender('RollAlpha', () => C.renderRollingLineChart(document.getElementById('chartRollAlpha'), rollData, PALETTE, { kind: 'alpha', windowMonths: activeRoll.months }));

    // 月度五视图（绝对收益 + 超额收益）
    safeRender('MonthlyViews', () => renderMonthlyViews(funds, mainWin, benchObj));

    // 回撤分析（历史水下回撤图 + 前 5 大回撤表，含基准对比）
    safeRender('DrawdownViews', () => renderDrawdownViews(funds, benchObj));

    // Stress Scenarios 分组柱状图（含基准柱）
    const stressFunds = funds.map(f => ({ ...f, chartLabel: getChartFundLabel(f, funds, 24) }));
    safeRender('StressBar', () => C.renderStressBarChart(document.getElementById('chartStress'), stressDisplayRows, stressFunds, PALETTE, stressMetricKey, benchObj));

    TRANSIENT.exportData = {
      funds, commonAsOf, mainWin, cumSeries, scatterPts, fixedTable, annualData, rollData, activeRoll, benchObj, stressData, scorecard, drawdownData: TRANSIENT.drawdownExport || null
    };
    // 自适应调节 Return & Risk Matrix 字体大小，确保一页完整显示无横向滚动条
    const riskScroll = document.querySelector('#riskMatrixSection .risk-table-scroll');
    const riskTbl = riskScroll ? riskScroll.querySelector('.risk-table') : null;
    if (riskTbl && riskScroll) {
      const nCols = visibleRiskFunds.length;
      const baseMax = nCols <= 6 ? 12.5 : (nCols <= 8 ? 11.5 : 10.5);
      fitTableFontToWidth(riskTbl, riskScroll, 8.5, baseMax);
    }

    // 6. 绑定全部交互事件
    bindEvents(funds, fixedTable, riskMatrixByFund, riskCommonEnd);
  }

  function fitTableFontToWidth(tableEl, wrapEl, minPx, maxPx) {
    if (!tableEl || !wrapEl) return;
    const avail = wrapEl.clientWidth;
    if (!avail || avail <= 0) return;
    let fs = maxPx;
    tableEl.style.fontSize = `${fs}px`;
    while (tableEl.scrollWidth > avail + 1 && fs > minPx) {
      fs = Math.max(minPx, Math.round((fs - 0.5) * 10) / 10);
      tableEl.style.fontSize = `${fs}px`;
    }
  }

  function renderMonthlyViews(funds, mainWin, benchObj) {
    const mFund = funds.find(f => f.id === STATE.monthlyFundId) || funds[0];
    const fi = funds.findIndex(f => f.id === (mFund && mFund.id));
    const hmWrap = document.getElementById('monthlyHeatmapWrap');
    const exHmWrap = document.getElementById('monthlyExcessHeatmapWrap');
    const histWrap = document.getElementById('chartMonthlyHist');
    const bwWrap = document.getElementById('monthlyBestWorst');
    const exHistWrap = document.getElementById('chartMonthlyExcessHist');
    const exBwWrap = document.getElementById('monthlyExcessBestWorst');
    if (!mFund || !mainWin.startDate) {
      if (hmWrap) hmWrap.innerHTML = '<div class="chart-empty">No data in selected window.</div>';
      if (exHmWrap) exHmWrap.innerHTML = '<div class="chart-empty">No data in selected window.</div>';
      if (histWrap) histWrap.innerHTML = '<div class="chart-empty">No data in selected window.</div>';
      if (bwWrap) bwWrap.innerHTML = '<div class="chart-empty">No data in selected window.</div>';
      if (exHistWrap) exHistWrap.innerHTML = '<div class="chart-empty">No data in selected window.</div>';
      if (exBwWrap) exBwWrap.innerHTML = '<div class="chart-empty">No data in selected window.</div>';
      return;
    }

    const hmPeriod = STATE.monthlyHeatmapPeriod || '10Y';
    const hmEnd = mFund.series.dates[mFund.series.dates.length - 1];
    let hmStart = mFund.series.dates[0];
    let hmTarget = null;
    if (hmPeriod !== 'SI') {
      hmTarget = E.getTargetDateForPeriod(hmEnd, hmPeriod);
      const hmStartIdx = E.findLastIndexLE(mFund.series.dates, hmTarget);
      hmStart = hmStartIdx >= 0 ? mFund.series.dates[hmStartIdx] : mFund.series.dates[0];
    }
    const hmNoteEl = document.getElementById('monthlyShortenedNote');
    if (hmNoteEl) {
      if (hmTarget && hmTarget < mFund.series.dates[0]) {
        hmNoteEl.textContent = `Note: Selected window (${hmPeriod}, from ${hmTarget}) precedes ${getChartFundLabel(mFund, funds, 32)}'s earliest available data (${mFund.series.dates[0]}); displaying since-inception history (${mFund.series.dates[0]} to ${hmEnd}).`;
        hmNoteEl.style.display = 'block';
      } else {
        hmNoteEl.textContent = '';
        hmNoteEl.style.display = 'none';
      }
    }
    const hm = E.extractHeatmapMonths(mFund.series, hmStart, hmEnd);
    const hmDist = hm;
    const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const fundDatesInWin = mFund.series.dates.filter(d => d >= hmStart && d <= hmEnd);
    const annForFund = E.computeAnnualReturnsInWindow([mFund], fundDatesInWin);
    const annByYear = new Map();
    annForFund.years.forEach((ym, idx) => {
      annByYear.set(ym.year, {
        ret: annForFund.series[0] ? annForFund.series[0].values[idx] : null,
        isPartial: ym.isPartial,
        partialRange: ym.partialRange,
        baseDt: ym.baseDt,
        endDt: ym.endDt
      });
    });

    const yearsDesc = Array.from(new Set((hm.completeMonths || []).map(m => m.ym.slice(0, 4)))).sort((x, y) => Number(y) - Number(x));
    if (yearsDesc.length === 0) {
      hmWrap.innerHTML = '<div class="chart-empty">No complete calendar months available.</div>';
    } else {
      let tbl = '<table class="heatmap-table"><thead><tr><th>Year</th>';
      for (let m = 0; m < 12; m++) tbl += `<th>${MONTH_NAMES[m]}</th>`;
      tbl += '<th class="hm-annual-th">Annual</th></tr></thead><tbody>';
      for (const y of yearsDesc) {
        tbl += `<tr><td class="hm-year">${y}</td>`;
        for (let m = 1; m <= 12; m++) {
          const ym = `${y}-${String(m).padStart(2, '0')}`;
          const c = hm.cells.get(ym);
          if (!c || c.isPartial) {
            tbl += '<td class="hm-empty"></td>';
          } else {
            const intensity = Math.min(1, Math.abs(c.ret) / 0.10);
            const bg = c.ret >= 0
              ? `rgba(22, 163, 74, ${(0.12 + intensity * 0.45).toFixed(2)})`
              : `rgba(220, 38, 38, ${(0.12 + intensity * 0.45).toFixed(2)})`;
            tbl += `<td style="background:${bg}" title="${ym} Full month (${c.startDate} to ${c.endDate}): ${(c.ret * 100).toFixed(2)}%">${(c.ret * 100).toFixed(1)}%</td>`;
          }
        }
        const ann = annByYear.get(String(y));
        if (ann && ann.ret !== null && Number.isFinite(ann.ret)) {
          const tone = ann.ret >= 0 ? 'val-pos' : 'val-neg';
          const tip = ann.isPartial
            ? `${y} Partial year (${ann.partialRange}): ${(ann.ret * 100).toFixed(2)}%`
            : `${y} Full calendar year (${ann.baseDt} to ${ann.endDt}): ${(ann.ret * 100).toFixed(2)}%`;
          tbl += `<td class="hm-annual ${tone}" title="${tip}">${(ann.ret * 100).toFixed(1)}%</td>`;
        } else {
          tbl += '<td class="hm-annual hm-empty">—</td>';
        }
        tbl += '</tr>';
      }
      tbl += '</tbody></table>';
      hmWrap.innerHTML = tbl;
      const hmTbl = hmWrap.querySelector('.heatmap-table');
      if (hmTbl && hmWrap.clientWidth > 0) {
        const fs = Math.max(8, Math.min(11, Math.floor((hmWrap.clientWidth / 14) / 3.95 * 10) / 10));
        hmTbl.style.fontSize = `${fs}px`;
      }
    }

    // 直方图（仅完整月）
    C.renderMonthlyHistogram(histWrap, hmDist.completeMonths, PALETTE[Math.max(0, fi) % PALETTE.length]);

    // 最好 / 最差各 10 个月（仅完整月，不足 10 个月按实际展示）
    if (hmDist.completeMonths.length === 0) {
      bwWrap.innerHTML = '<div class="chart-empty">No complete calendar months in selected window.</div>';
    } else {
      const sortedDesc = hmDist.completeMonths.slice().sort((a, b) => b.ret - a.ret);
      const best = sortedDesc.slice(0, Math.min(10, sortedDesc.length));
      const sortedAsc = hmDist.completeMonths.slice().sort((a, b) => a.ret - b.ret);
      const worst = sortedAsc.slice(0, Math.min(10, sortedAsc.length));
      const maxLen = Math.max(best.length, worst.length);
      let bwHtml = `<table class="data-table mini-table bw-table"><thead><tr><th>#</th><th>Best Month</th><th>Return</th><th>Worst Month</th><th>Return</th></tr></thead><tbody>`;
      for (let i = 0; i < maxLen; i++) {
        const b = best[i], w = worst[i];
        bwHtml += `<tr>
          <td>${i + 1}</td>
          <td>${b ? b.ym : '—'}</td>
          <td class="${b ? (b.ret >= 0 ? 'val-pos' : 'val-neg') : 'val-muted'}">${b ? `${(b.ret * 100).toFixed(1)}%` : '—'}</td>
          <td>${w ? w.ym : '—'}</td>
          <td class="${w ? (w.ret >= 0 ? 'val-pos' : 'val-neg') : 'val-muted'}">${w ? `${(w.ret * 100).toFixed(1)}%` : '—'}</td>
        </tr>`;
      }
      bwHtml += '</tbody></table>';
      bwWrap.innerHTML = bwHtml;
      fitTableFontToWidth(bwWrap.querySelector('.bw-table'), bwWrap, 9.5, 12);
    }

    // 超额月收益（Fund - Benchmark，仅重叠完整月）
    const hasPriceBench = benchObj && benchObj.series && benchObj.seriesType !== 'annual_rate' && benchObj.seriesType !== 'return';
    if (!hasPriceBench) {
      const msg = '<div class="chart-empty">Select a price/NAV benchmark to view monthly excess return analysis.</div>';
      if (exHmWrap) exHmWrap.innerHTML = msg;
      if (exHistWrap) exHistWrap.innerHTML = msg;
      if (exBwWrap) exBwWrap.innerHTML = msg;
      return;
    }
    const hmBench = E.extractHeatmapMonths(benchObj.series, hmStart, hmEnd);
    const benchMonthMap = new Map();
    (hmBench.completeMonths || []).forEach(bm => benchMonthMap.set(bm.ym, bm.ret));
    const excessMonths = [];
    const excessCellMap = new Map();
    for (const fm of (hmDist.completeMonths || [])) {
      if (benchMonthMap.has(fm.ym)) {
        const bRet = benchMonthMap.get(fm.ym);
        const exItem = { ym: fm.ym, ret: fm.ret - bRet, fundRet: fm.ret, benchRet: bRet, startDate: fm.startDate, endDate: fm.endDate };
        excessMonths.push(exItem);
        excessCellMap.set(fm.ym, exItem);
      }
    }

    // 超额月收益热力图（与 Monthly Returns Heatmap 同构）
    if (exHmWrap) {
      const exYears = Array.from(new Set(excessMonths.map(m => Number(m.ym.slice(0, 4))))).sort((x, y) => y - x);
      if (exYears.length === 0) {
        exHmWrap.innerHTML = '<div class="chart-empty">No overlapping complete calendar months with selected benchmark.</div>';
      } else {
        const commonExDates = E.getCommonDates([mFund.series, benchObj.series]).filter(d => d >= hmStart && d <= hmEnd);
        const benchPseudo = { id: '__bench__', ticker: benchObj.ticker || 'Bench', name: benchObj.name || 'Benchmark', series: benchObj.series };
        const annExData = E.computeAnnualReturnsInWindow([mFund, benchPseudo], commonExDates);
        const annExByYear = new Map();
        annExData.years.forEach((ym, idx) => {
          const fAnn = annExData.series[0] ? annExData.series[0].values[idx] : null;
          const bAnn = annExData.series[1] ? annExData.series[1].values[idx] : null;
          annExByYear.set(ym.year, {
            ret: (fAnn !== null && bAnn !== null && Number.isFinite(fAnn) && Number.isFinite(bAnn)) ? (fAnn - bAnn) : null,
            fAnn, bAnn,
            isPartial: ym.isPartial,
            partialRange: ym.partialRange,
            baseDt: ym.baseDt,
            endDt: ym.endDt
          });
        });
        const bTkEsc = esc(benchObj.ticker || 'Bench');
        let exTbl = '<table class="heatmap-table"><thead><tr><th>Year</th>';
        for (let m = 0; m < 12; m++) exTbl += `<th>${MONTH_NAMES[m]}</th>`;
        exTbl += '<th class="hm-annual-th">Annual</th></tr></thead><tbody>';
        for (const y of exYears) {
          exTbl += `<tr><td class="hm-year">${y}</td>`;
          for (let m = 1; m <= 12; m++) {
            const ym = `${y}-${String(m).padStart(2, '0')}`;
            const c = excessCellMap.get(ym);
            if (!c) {
              exTbl += '<td class="hm-empty"></td>';
            } else {
              const intensity = Math.min(1, Math.abs(c.ret) / 0.05);
              const bg = c.ret >= 0
                ? `rgba(22, 163, 74, ${(0.12 + intensity * 0.45).toFixed(2)})`
                : `rgba(220, 38, 38, ${(0.12 + intensity * 0.45).toFixed(2)})`;
              const tip = `${ym} Excess (${c.startDate} to ${c.endDate}): ${c.ret >= 0 ? '+' : ''}${(c.ret * 100).toFixed(2)}% | Fund: ${(c.fundRet * 100).toFixed(2)}% | ${bTkEsc}: ${(c.benchRet * 100).toFixed(2)}%`;
              exTbl += `<td style="background:${bg}" title="${esc(tip)}">${(c.ret * 100).toFixed(1)}%</td>`;
            }
          }
          const ann = annExByYear.get(String(y));
          if (ann && ann.ret !== null && Number.isFinite(ann.ret)) {
            const tone = ann.ret >= 0 ? 'val-pos' : 'val-neg';
            const rangeTxt = ann.isPartial ? `Partial year (${ann.partialRange})` : `Full calendar year (${ann.baseDt} to ${ann.endDt})`;
            const tip = `${y} ${rangeTxt} Excess: ${ann.ret >= 0 ? '+' : ''}${(ann.ret * 100).toFixed(2)}% | Fund: ${(ann.fAnn * 100).toFixed(2)}% | ${bTkEsc}: ${(ann.bAnn * 100).toFixed(2)}%`;
            exTbl += `<td class="hm-annual ${tone}" title="${esc(tip)}">${(ann.ret * 100).toFixed(1)}%</td>`;
          } else {
            exTbl += '<td class="hm-annual hm-empty">—</td>';
          }
          exTbl += '</tr>';
        }
        exTbl += '</tbody></table>';
        exHmWrap.innerHTML = exTbl;
        const exHmTbl = exHmWrap.querySelector('.heatmap-table');
        if (exHmTbl && exHmWrap.clientWidth > 0) {
          const fsEx = Math.max(8, Math.min(11, Math.floor((exHmWrap.clientWidth / 14) / 3.95 * 10) / 10));
          exHmTbl.style.fontSize = `${fsEx}px`;
        }
      }
    }

    if (excessMonths.length === 0) {
      const msg = '<div class="chart-empty">No overlapping complete calendar months with selected benchmark.</div>';
      if (exHistWrap) exHistWrap.innerHTML = msg;
      if (exBwWrap) exBwWrap.innerHTML = msg;
    } else {
      C.renderMonthlyHistogram(exHistWrap, excessMonths, PALETTE[Math.max(0, fi) % PALETTE.length]);
      const exDesc = excessMonths.slice().sort((a, b) => b.ret - a.ret);
      const exBest = exDesc.slice(0, Math.min(10, exDesc.length));
      const exAsc = excessMonths.slice().sort((a, b) => a.ret - b.ret);
      const exWorst = exAsc.slice(0, Math.min(10, exAsc.length));
      const exMaxLen = Math.max(exBest.length, exWorst.length);
      const bTk = esc(benchObj.ticker || 'Bench');
      let exBwHtml = `<table class="data-table mini-table bw-table"><thead><tr><th>#</th><th>Best Month</th><th>Excess</th><th>Worst Month</th><th>Excess</th></tr></thead><tbody>`;
      for (let i = 0; i < exMaxLen; i++) {
        const b = exBest[i], w = exWorst[i];
        const bTip = b ? `${b.ym} | Fund: ${(b.fundRet * 100).toFixed(2)}% | ${bTk}: ${(b.benchRet * 100).toFixed(2)}% | Excess: ${b.ret >= 0 ? '+' : ''}${(b.ret * 100).toFixed(2)}%` : '';
        const wTip = w ? `${w.ym} | Fund: ${(w.fundRet * 100).toFixed(2)}% | ${bTk}: ${(w.benchRet * 100).toFixed(2)}% | Excess: ${w.ret >= 0 ? '+' : ''}${(w.ret * 100).toFixed(2)}%` : '';
        exBwHtml += `<tr>
          <td>${i + 1}</td>
          <td title="${esc(bTip)}">${b ? b.ym : '—'}</td>
          <td class="${b ? (b.ret >= 0 ? 'val-pos' : 'val-neg') : 'val-muted'}" title="${esc(bTip)}">${b ? `${b.ret >= 0 ? '+' : ''}${(b.ret * 100).toFixed(1)}%` : '—'}</td>
          <td title="${esc(wTip)}">${w ? w.ym : '—'}</td>
          <td class="${w ? (w.ret >= 0 ? 'val-pos' : 'val-neg') : 'val-muted'}" title="${esc(wTip)}">${w ? `${w.ret >= 0 ? '+' : ''}${(w.ret * 100).toFixed(1)}%` : '—'}</td>
        </tr>`;
      }
      exBwHtml += '</tbody></table>';
      if (exBwWrap) {
        exBwWrap.innerHTML = exBwHtml;
        fitTableFontToWidth(exBwWrap.querySelector('.bw-table'), exBwWrap, 9.5, 12);
      }
    }
  }

  function renderDrawdownViews(funds, benchObj) {
    const dFund = funds.find(f => f.id === STATE.drawdownFundId) || funds[0];
    const chartWrap = document.getElementById('chartDrawdown');
    const top5Wrap = document.getElementById('drawdownTop5Wrap');
    if (!dFund || !dFund.series || !dFund.series.dates || dFund.series.dates.length < 2) {
      if (chartWrap) chartWrap.innerHTML = '<div class="chart-empty">No data available for drawdown analysis.</div>';
      if (top5Wrap) top5Wrap.innerHTML = '<div class="chart-empty">No data available for drawdown analysis.</div>';
      return;
    }

    const ddPeriod = STATE.drawdownPeriod || '10Y';
    const ddEnd = dFund.series.dates[dFund.series.dates.length - 1];
    let ddStart = dFund.series.dates[0];
    let ddTarget = null;
    if (ddPeriod !== 'SI') {
      ddTarget = E.getTargetDateForPeriod(ddEnd, ddPeriod);
      const ddStartIdx = E.findLastIndexLE(dFund.series.dates, ddTarget);
      ddStart = ddStartIdx >= 0 ? dFund.series.dates[ddStartIdx] : dFund.series.dates[0];
    }
    const ddNoteEl = document.getElementById('drawdownShortenedNote');
    if (ddNoteEl) {
      if (ddTarget && ddTarget < dFund.series.dates[0]) {
        ddNoteEl.textContent = `Note: Selected window (${ddPeriod}, from ${ddTarget}) precedes ${getChartFundLabel(dFund, funds, 32)}'s earliest available data (${dFund.series.dates[0]}); displaying since-inception history (${dFund.series.dates[0]} to ${ddEnd}).`;
        ddNoteEl.style.display = 'block';
      } else {
        ddNoteEl.textContent = '';
        ddNoteEl.style.display = 'none';
      }
    }

    const ddData = E.computeDrawdownAnalysis(dFund.series, ddStart, ddEnd);
    let benchDd = null;
    const benchTicker = (benchObj && benchObj.ticker) ? `BM (${benchObj.ticker})` : 'Benchmark';
    if (benchObj && benchObj.seriesType !== 'annual_rate' && benchObj.series && benchObj.series.dates && benchObj.series.dates.length >= 2) {
      benchDd = E.computeDrawdownAnalysis(benchObj.series, ddStart, ddEnd);
    }
    TRANSIENT.drawdownExport = { fund: dFund, period: ddPeriod, data: ddData, benchDd };
    if (TRANSIENT.exportData) {
      TRANSIENT.exportData.drawdownData = TRANSIENT.drawdownExport;
    }

    C.renderDrawdownChart(chartWrap, ddData, { ticker: getChartFundLabel(dFund, funds, 28), benchDd, benchTicker });

    if (top5Wrap) {
      const top5 = ddData.top5 || [];
      const bmMaxEp = (benchDd && benchDd.top5 && benchDd.top5.length > 0) ? benchDd.top5[0] : null;
      if (top5.length === 0) {
        top5Wrap.innerHTML = '<div class="chart-empty">No negative drawdown events in the selected window.</div>';
      } else {
        let html = `<table class="data-table mini-table dd-table"><thead><tr>
          <th>#</th>
          <th>Depth</th>
          <th>Peak<br>Date</th>
          <th>Trough<br>Date</th>
          <th>Recovery<br>Date</th>
          <th title="Peak-to-Trough Duration (Calendar Days)">Decline<br>(Days)</th>
          <th title="Trough-to-Recovery Duration (Calendar Days)">Recovery<br>(Days)</th>
        </tr></thead><tbody>`;
        top5.forEach((ep, idx) => {
          const recHtml = ep.isUnrecovered
            ? `<span class="dd-unrec">Unrecovered</span>`
            : esc(ep.recoveryDate);
          const p2t = ep.peakToTroughDays !== null ? `${ep.peakToTroughDays}` : '—';
          const t2r = ep.troughToRecoveryDays !== null ? `${ep.troughToRecoveryDays}` : '—';
          html += `<tr>
            <td>${idx + 1}</td>
            <td class="val-neg"><b>${C.fmtPct(ep.depth, 2)}</b></td>
            <td>${esc(ep.peakDate)}</td>
            <td>${esc(ep.troughDate)}</td>
            <td>${recHtml}</td>
            <td>${p2t}</td>
            <td>${t2r}</td>
          </tr>`;
        });

        html += '</tbody></table>';
        top5Wrap.innerHTML = html;
        fitTableFontToWidth(top5Wrap.querySelector('.dd-table'), top5Wrap, 9.5, 12);
      }
    }
  }

  function bindEvents(funds, fixedTable, riskMatrixByFund, riskCommonEnd) {
    // 顶部按钮
    const btnSet = document.getElementById('btnToggleSettings');
    if (btnSet) btnSet.addEventListener('click', () => { TRANSIENT.settingsOpen = !TRANSIENT.settingsOpen; renderAll(); });

    const btnTheme = document.getElementById('btnToggleTheme');
    if (btnTheme) btnTheme.addEventListener('click', () => {
      STATE.theme = STATE.theme === 'white' ? 'soft' : 'white';
      renderAll();
    });

    const btnSave = document.getElementById('btnSaveHtml');
    if (btnSave) btnSave.addEventListener('click', saveCurrentDashboardHtml);

    // 设置面板事件
    if (TRANSIENT.settingsOpen) {
      document.querySelectorAll('[data-remove-fund]').forEach(btn => {
        btn.addEventListener('click', () => removeFund(btn.getAttribute('data-remove-fund')));
      });
      document.querySelectorAll('[data-quick-ticker]').forEach(btn => {
        btn.addEventListener('click', () => {
          const selId = btn.getAttribute('data-selected-id');
          if (selId) removeFund(selId);
          else registerOrReplaceFund(btn.getAttribute('data-quick-ticker'), '');
        });
      });
      document.querySelectorAll('[data-quick-fund-id]').forEach(btn => {
        btn.addEventListener('click', () => {
          const fid = btn.getAttribute('data-quick-fund-id');
          if (!fid || !STATE.funds[fid]) return;
          if (STATE.selectedFundIds.includes(fid)) {
            removeFund(fid);
            return;
          }
          if (STATE.selectedFundIds.length >= 10) {
            showToast('最多同时对比 10 只基金，请先移除 1 只再添加。', 'warn');
            return;
          }
          STATE.selectedFundIds.push(fid);
          persistLocalBenchmarks();
          renderAll();
          showToast(`已将本地基金 ${STATE.funds[fid].ticker} 加入对比列表。`, 'success');
        });
      });
      const btnApplyRef = document.getElementById('btnApplyRefSettings');
      if (btnApplyRef) btnApplyRef.addEventListener('click', async () => {
        const bSel = document.getElementById('selBenchmark');
        const rfSerEl = document.getElementById('selRfSeries');
        STATE.rfMode = 'series';
        if (rfSerEl && (rfSerEl.value === 'BIL' || rfSerEl.value === '^IRX' || rfSerEl.value === 'FF_RF_DAILY')) {
          STATE.rfSeriesId = rfSerEl.value;
        }
        const chosenBench = bSel ? bSel.value : STATE.benchmarkId;
        if (chosenBench && chosenBench.startsWith('ON_DEMAND:')) {
          const sym = chosenBench.slice('ON_DEMAND:'.length);
          if (!canLiveFetch()) {
            renderAll();
            showToast(`基准 ${sym} 需通过本机 Yahoo 联网服务拉取；离线模式下请先选择“Offline-Ready Benchmarks”中的 ^SP500TR、^GSPC、VTI、QQQ、BND、BIL ETF 等内置基准。`, 'warn');
            return;
          }
          const origText = btnApplyRef.textContent;
          btnApplyRef.disabled = true;
          btnApplyRef.textContent = `Loading ${sym}...`;
          showToast(`正在通过本机服务从 Yahoo Finance 拉取业绩基准 ${sym} 全历史日频数据…`, 'info');
          try {
            const resp = await fetch(apiUrl(`/api/yahoo/chart?symbol=${encodeURIComponent(sym)}`), { cache: 'no-store' });
            const json = await resp.json();
            if (!resp.ok || !json.ok || !Array.isArray(json.rows) || json.rows.length < 2) {
              throw new Error(json.error || `HTTP ${resp.status}`);
            }
            const encoded = encodeRowsIntoPool(json.rows);
            const metaInfo = ON_DEMAND_BENCHMARK_MAP[sym];
            const displayName = (metaInfo && metaInfo.name) || json.longName || json.shortName || sym;
            STATE.references[sym] = {
              id: sym,
              ticker: sym,
              name: displayName,
              currency: json.currency || 'USD',
              seriesType: 'price',
              rateScale: 1,
              returnBasis: sym.startsWith('^')
                ? 'Index Level (Yahoo Finance Chart API v8, 1d)'
                : 'Adjusted Close (含分红再投资总回报)',
              source: 'Yahoo Finance Chart API v8 (1d)',
              asOf: json.end,
              isImported: false,
              isLocalSaved: true,
              idxArr: encoded.idxArr,
              valArr: encoded.valArr
            };
            SERIES_CACHE.delete(sym);
            STATE.benchmarkId = sym;
            persistLocalBenchmarks();
            renderAll();
            showToast(`已拉取并设为当前业绩基准：${sym}（${json.count} 条，${json.start} ~ ${json.end}）。点击 Save Dashboard 可永久离线保存。`, 'success');
          } catch (err) {
            btnApplyRef.disabled = false;
            btnApplyRef.textContent = origText;
            renderAll();
            showToast(`基准 ${sym} 拉取失败（已保留原基准）：${err.message}`, 'error');
          }
          return;
        }
        if (bSel) { STATE.benchmarkId = chosenBench; persistLocalBenchmarks(); }
        renderAll();
        if (STATE.references[STATE.benchmarkId]) refreshBuiltInTargetIfStale(STATE.references[STATE.benchmarkId], 'ref');
        if (STATE.references[STATE.rfSeriesId]) refreshBuiltInTargetIfStale(STATE.references[STATE.rfSeriesId], 'ref');
        showToast('无风险收益与业绩基准设置已应用。', 'success');
      });

      const btnYahoo = document.getElementById('btnLocalYahooRefresh');
      if (btnYahoo) btnYahoo.addEventListener('click', handleLocalYahooRefresh);

      const btnKf = document.getElementById('btnLocalKfRefresh');
      if (btnKf) btnKf.addEventListener('click', handleLocalKenFrenchRefresh);

      // 统一基金导入（Ticker/ISIN/CUSIP + Source + 导入按钮）
      const selSrc = document.getElementById('selFundImportSource');
      const inpId = document.getElementById('inpFundImportId');
      if (selSrc && inpId) {
        selSrc.addEventListener('change', () => {
          TRANSIENT.importSource = selSrc.value || 'yahoo';
          inpId.placeholder = selSrc.value === 'ft'
            ? 'e.g. IE00B5BMR087:USD, LU1797663371:USD'
            : (selSrc.value === 'eastmoney'
                ? 'e.g. 110011, 000001, 510300, 159915'
                : 'e.g. QQQ, VOO, GLD or US4642872000');
        });
        inpId.addEventListener('keydown', (ev) => {
          if (ev.key === 'Enter') {
            ev.preventDefault();
            handleBatchFundImport(inpId.value, selSrc.value || 'yahoo');
          }
        });
      }
      const btnSaveCloud = document.getElementById('btnSaveCloudApi');
      const inpCloud = document.getElementById('inpCloudApiUrl');
      if (btnSaveCloud && inpCloud) {
        btnSaveCloud.addEventListener('click', async () => {
          const raw = inpCloud.value.trim();
          if (!raw) {
            RUNTIME_CLOUD_API_URL = '';
            try { localStorage.removeItem(CLOUD_API_LS_KEY); } catch (_) {}
            renderAll();
            showToast('已清除云端代理地址。', 'info');
            return;
          }
          const norm = normalizeApiBase(raw);
          if (!norm) {
            showToast('请输入以 https:// 开头的有效 Cloudflare Worker 地址。', 'error');
            return;
          }
          btnSaveCloud.disabled = true;
          btnSaveCloud.textContent = 'Testing...';
          try {
            const r = await fetch(norm + '/api/health', { cache: 'no-store' });
            const j = await r.json();
            if (!r.ok || !j || !j.ok) throw new Error('Health check failed');
            RUNTIME_CLOUD_API_URL = norm;
            try { localStorage.setItem(CLOUD_API_LS_KEY, norm); } catch (_) {}
            renderAll();
            showToast('云端代理连接成功！现在可直接在线拉取 Yahoo / FT / 天天基金。', 'success');
          } catch (err) {
            showToast(`云端代理连接失败：${err.message || err}，请检查 Worker 地址与 CORS 配置。`, 'error');
          } finally {
            btnSaveCloud.disabled = false;
            btnSaveCloud.textContent = 'Save & Test';
          }
        });
      }
      const btnUni = document.getElementById('btnUnifiedImport');
      if (btnUni) btnUni.addEventListener('click', () => {
        const rawVal = inpId ? inpId.value : '';
        const srcVal = selSrc ? selSrc.value : 'yahoo';
        TRANSIENT.importSource = srcVal;
        handleBatchFundImport(rawVal, srcVal);
      });
      const btnOffFile = document.getElementById('btnOfflineFileImport');
      if (btnOffFile) btnOffFile.addEventListener('click', () => {
        const fi = document.getElementById('inpOfflineFile');
        if (!fi || !fi.files || !fi.files[0]) {
          showToast('请先选择要导入的 .csv 或 .xlsx 文件。', 'warn');
          return;
        }
        const srcVal = selSrc ? selSrc.value : 'yahoo';
        handleFileImport(fi.files[0], {
          sourceKind: srcVal === 'ft' ? 'ft' : 'generic',
          ticker: inpId ? inpId.value : '',
          role: 'fund',
          currency: document.getElementById('selOfflineCurrency').value
        });
      });
      const btnFtPaste = document.getElementById('btnDoFtPaste');
      if (btnFtPaste) btnFtPaste.addEventListener('click', () => {
        handleFtPasteImport(document.getElementById('txtFtPaste').value, {
          ticker: inpId ? inpId.value : '',
          role: 'fund',
          currency: document.getElementById('selOfflineCurrency').value,
          currencyExplicit: true
        });
      });
    }

    // 主图期限切换（与 Scorecard & Rating 同步）
    document.querySelectorAll('[data-main-period]').forEach(btn => {
      btn.addEventListener('click', () => {
        STATE.mainPeriod = btn.getAttribute('data-main-period');
        STATE.scorecardPeriod = STATE.mainPeriod;
        TRANSIENT.mainDraftStart = '';
        TRANSIENT.mainDraftEnd = '';
        renderAll();
      });
    });
    const inpMS = document.getElementById('inpMainStart');
    const inpME = document.getElementById('inpMainEnd');
    if (inpMS) inpMS.addEventListener('input', () => { TRANSIENT.mainDraftStart = inpMS.value; });
    if (inpME) inpME.addEventListener('input', () => { TRANSIENT.mainDraftEnd = inpME.value; });
    const btnAppMain = document.getElementById('btnApplyMainCustom');
    if (btnAppMain) btnAppMain.addEventListener('click', () => {
      const s = inpMS.value, e = inpME.value;
      if (!s || !e || s >= e) {
        showToast('主图自定义起止日期无效：请确保起始日早于截止日。', 'error');
        return;
      }
      STATE.mainPeriod = 'CUSTOM';
      STATE.scorecardPeriod = 'CUSTOM';
      STATE.mainCustomRange = { start: s, end: e };
      TRANSIENT.mainDraftStart = '';
      TRANSIENT.mainDraftEnd = '';
      renderAll();
      showToast(`已应用自定义区间：${s} 至 ${e}（Total Return 与 Scorecard 已同步）。`, 'success');
    });

    // 风险矩阵独立期限切换
    document.querySelectorAll('[data-risk-period]').forEach(btn => {
      btn.addEventListener('click', () => {
        STATE.riskPeriod = btn.getAttribute('data-risk-period');
        renderAll();
      });
    });
    const inpRS = document.getElementById('inpRiskStart');
    const inpRE = document.getElementById('inpRiskEnd');
    if (inpRS) inpRS.addEventListener('input', () => { TRANSIENT.riskDraftStart = inpRS.value; });
    if (inpRE) inpRE.addEventListener('input', () => { TRANSIENT.riskDraftEnd = inpRE.value; });
    const btnAppRisk = document.getElementById('btnApplyRiskCustom');
    if (btnAppRisk) btnAppRisk.addEventListener('click', () => {
      const s = inpRS.value, e = inpRE.value;
      if (!s || !e || s >= e) {
        showToast('风险表自定义起止日期无效：请确保起始日早于截止日。', 'error');
        return;
      }
      STATE.riskCustomRange = { start: s, end: e };
      TRANSIENT.riskDraftStart = '';
      TRANSIENT.riskDraftEnd = '';
      renderAll();
      showToast(`风险矩阵自定义区间已应用：${s} 至 ${e}（不影响累计图与固定区间表）。`, 'success');
    });

    // 窄屏风险表基金选择器
    const selNarrow = document.getElementById('selNarrowRiskFund');
    if (selNarrow) selNarrow.addEventListener('change', () => {
      TRANSIENT.narrowRiskFundId = selNarrow.value;
      renderAll();
    });

    // 复制 Return & Risk Matrix 表格到剪贴板（可直接粘贴到 Excel；按住 Shift 点击下载原始 CSV）
    const btnCsv = document.getElementById('btnExportRiskCsv');
    if (btnCsv) btnCsv.addEventListener('click', (ev) => {
      const csv = E.buildRiskMatrixCsv(funds, riskMatrixByFund);
      const tsv = csvTextToTsv(csv);
      copyOrDownloadTableData(
        tsv,
        csv,
        `Risk_Return_Matrix_${STATE.riskPeriod}_${riskCommonEnd || 'export'}.csv`,
        btnCsv,
        Boolean(ev && ev.shiftKey)
      );
    });

    // 通用图表 PNG 下载
    document.querySelectorAll('[data-stress-metric]').forEach(btn => {
      btn.addEventListener('click', () => {
        TRANSIENT.stressMetric = btn.getAttribute('data-stress-metric');
        renderAll();
      });
    });
    document.querySelectorAll('[data-stress-sort]').forEach(btn => {
      btn.addEventListener('click', () => {
        TRANSIENT.stressSort = btn.getAttribute('data-stress-sort');
        renderAll();
      });
    });
    document.querySelectorAll('[data-stress-cat]').forEach(btn => {
      btn.addEventListener('click', () => {
        TRANSIENT.stressCategory = btn.getAttribute('data-stress-cat');
        renderAll();
      });
    });
    const btnAddStress = document.getElementById('btnAddCustomStress');
    if (btnAddStress) {
      btnAddStress.addEventListener('click', openCustomStressModal);
    }
    document.querySelectorAll('[data-del-custom-stress]').forEach(btn => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        deleteCustomStressScenario(btn.getAttribute('data-del-custom-stress'));
      });
    });

    document.querySelectorAll('[data-dl-png]').forEach(btn => {
      const cid = btn.getAttribute('data-dl-png');
      const title = btn.getAttribute('data-dl-title') || cid;
      btn.addEventListener('click', () => {
        const safeName = title.replace(/[^A-Za-z0-9_\-]+/g, '_').replace(/^_+|_+$/g, '');
        copySvgAsPng(cid, title, `${safeName}_${riskCommonEnd || 'chart'}.png`, btn);
      });
      if (btn.parentNode && !btn.parentNode.querySelector(`[data-zoom-chart="${cid}"]`)) {
        const zBtn = document.createElement('button');
        zBtn.type = 'button';
        zBtn.className = 'btn-dl btn-zoom';
        zBtn.setAttribute('data-zoom-chart', cid);
        zBtn.title = 'Expand / Zoom chart';
        zBtn.setAttribute('aria-label', 'Expand chart');
        zBtn.innerHTML = ZOOM_EXPAND_ICON_SVG;
        zBtn.addEventListener('click', () => openChartZoom(cid, title));
        btn.parentNode.insertBefore(zBtn, btn);
      }
    });

    // 为所有表格自动添加放大/缩小图标按钮
    const findTableTargetForBtn = (btn, kind) => {
      if (kind === 'monthlyHeatmap') return document.getElementById('monthlyHeatmapWrap');
      if (kind === 'monthlyExcessHeatmap') return document.getElementById('monthlyExcessHeatmapWrap');
      if (kind === 'monthlyBestWorst') return document.getElementById('monthlyBestWorst');
      if (kind === 'monthlyExcessBestWorst') return document.getElementById('monthlyExcessBestWorst');
      if (kind === 'drawdownTop5') return document.getElementById('drawdownTop5Wrap');
      const scope = btn.closest('.subcard') || btn.closest('.card');
      if (!scope) return null;
      return scope.querySelector('.table-wrap');
    };
    const findHeadingTitleForBtn = (btn, fallback) => {
      const scope = btn.closest('.subcard') || btn.closest('.card');
      if (!scope) return fallback;
      const h = scope.querySelector('h3, h2');
      return h ? h.textContent.trim() : fallback;
    };
    document.querySelectorAll('[data-dl-csv]').forEach(btn => {
      const kind = btn.getAttribute('data-dl-csv');
      if (['totalReturn', 'returnRisk', 'calendarYear', 'rollReturn', 'rollVol', 'rollActiveRet', 'rollTe', 'rollSharpe', 'rollIr', 'rollBeta', 'rollAlpha', 'rollCorr', 'monthlyDist', 'monthlyExcessDist', 'drawdownSeries'].includes(kind)) {
        return; // 这些属于纯图表，已在 [data-dl-png] 处添加了放大按钮
      }
      if (!btn.parentNode || btn.parentNode.querySelector(`[data-zoom-table="${kind}"]`)) return;
      const zBtn = document.createElement('button');
      zBtn.type = 'button';
      zBtn.className = 'btn-dl btn-zoom';
      zBtn.setAttribute('data-zoom-table', kind);
      zBtn.title = kind === 'stressScenarios' ? 'Expand / Zoom Stress Table' : 'Expand / Zoom table';
      zBtn.setAttribute('aria-label', 'Expand table');
      zBtn.innerHTML = ZOOM_EXPAND_ICON_SVG;
      zBtn.addEventListener('click', () => {
        const target = findTableTargetForBtn(btn, kind);
        const title = findHeadingTitleForBtn(btn, kind) + (kind === 'stressScenarios' ? ' (Table)' : '');
        openContentZoom(target, title, 'table');
      });
      btn.parentNode.insertBefore(zBtn, btn);
    });
    const btnRiskCsv = document.getElementById('btnExportRiskCsv');
    if (btnRiskCsv && btnRiskCsv.parentNode && !btnRiskCsv.parentNode.querySelector('[data-zoom-table="riskMatrix"]')) {
      const zBtn = document.createElement('button');
      zBtn.type = 'button';
      zBtn.className = 'btn btn-secondary btn-sm btn-zoom';
      zBtn.setAttribute('data-zoom-table', 'riskMatrix');
      zBtn.title = 'Expand / Zoom Return & Risk Matrix';
      zBtn.setAttribute('aria-label', 'Expand Return & Risk Matrix');
      zBtn.innerHTML = ZOOM_EXPAND_ICON_SVG;
      zBtn.addEventListener('click', () => {
        const sec = document.getElementById('riskMatrixSection');
        const target = sec ? sec.querySelector('.table-wrap') : null;
        openContentZoom(target, `Return & Risk Matrix (${STATE.riskPeriod || '10Y'})`, 'table');
      });
      btnRiskCsv.parentNode.insertBefore(zBtn, btnRiskCsv);
    }

    // 通用图表/表格底层数据 CSV 下载
    document.querySelectorAll('[data-dl-csv]').forEach(btn => {
      btn.addEventListener('click', (ev) => {
        ACTIVE_CSV_TRIGGER = { btn, forceDownload: Boolean(ev && ev.shiftKey) };
        const kind = btn.getAttribute('data-dl-csv');
        const ex = TRANSIENT.exportData || {};
        const flist = ex.funds || funds;
        const tag = ex.commonAsOf || riskCommonEnd || 'export';

        if (kind === 'fundFacts') {
          const headers = FUND_INFO_FIELDS.map(fd => fd.label);
          const rows = flist.map(f => FUND_INFO_FIELDS.map(fd => {
            const v = getFundFactDisplayValue(f, fd.key);
            return v === '—' ? '' : String(v).replace(/\n/g, ' / ');
          }));
          downloadCsvRows(headers, rows, `Fund_Facts_${tag}.csv`);
        } else if (kind === 'totalReturn') {
          const mw = ex.mainWin;
          if (!mw || !mw.dates || mw.dates.length < 2) { showToast('No Total Return data in selected window.', 'warn'); return; }
          const headers = ['Date'];
          flist.forEach(f => { headers.push(`${f.ticker} Indexed (Base=100)`, `${f.ticker} NAV (${f.currency})`); });
          const baseVals = flist.map(f => E.getSeriesValueAt(f.series, mw.dates[0]));
          const rows = mw.dates.map(d => {
            const r = [d];
            flist.forEach((f, i) => {
              const v = E.getSeriesValueAt(f.series, d);
              const idxV = (v && baseVals[i]) ? (v / baseVals[i] * 100) : '';
              r.push(idxV, v ?? '');
            });
            return r;
          });
          downloadCsvRows(headers, rows, `Total_Return_${STATE.mainPeriod}_${tag}.csv`);
        } else if (kind === 'returnRisk') {
          const pts = ex.scatterPts || [];
          if (!pts.length) { showToast('No Return/Risk points in selected window.', 'warn'); return; }
          const headers = ['Ticker', 'Annualized Return (CAGR)', 'Annualized Volatility (Monthly)', 'Window Start', 'Window End'];
          const rows = pts.map(p => [p.ticker, p.cagr, p.vol, ex.mainWin ? ex.mainWin.startDate : '', ex.mainWin ? ex.mainWin.endDate : '']);
          downloadCsvRows(headers, rows, `Return_Risk_${STATE.mainPeriod}_${tag}.csv`);
        } else if (kind === 'periodReturn') {
          const ftRows = (ex.fixedTable && Array.isArray(ex.fixedTable.rows)) ? ex.fixedTable.rows : (Array.isArray(ex.fixedTable) ? ex.fixedTable : []);
          if (!ftRows.length) { showToast('No Period Return data available.', 'warn'); return; }
          const headers = ['Ticker', 'Fund Name', ...E.FIXED_PERIOD_COLS.map(c => c.annualized ? `${c.label} (Annualized)` : c.label)];
          const rows = ftRows.map(row => {
            const cellMap = row.cells || row.cols || {};
            return [
              row.ticker || '', row.name || '',
              ...E.FIXED_PERIOD_COLS.map(c => {
                const cell = cellMap[c.key];
                return (cell && cell.value !== null && cell.value !== undefined && Number.isFinite(cell.value)) ? cell.value : '';
              })
            ];
          });
          downloadCsvRows(headers, rows, `Period_Return_${tag}.csv`);
        } else if (kind === 'calendarYear') {
          const ad = ex.annualData;
          if (!ad || !ad.years || !ad.years.length || !ad.series || !ad.series.length) { showToast('No Calendar Year data available.', 'warn'); return; }
          const headers = ['Year', 'Range', ...ad.series.map(s => s.ticker || s.label || s.id)];
          const rows = ad.years.map((yr, yi) => [
            yr.year,
            yr.partialRange || yr.rangeLabel || 'Full Year',
            ...ad.series.map(s => {
              const v = s.values && s.values[yi];
              return (v !== null && v !== undefined && Number.isFinite(v)) ? v : '';
            })
          ]);
          downloadCsvRows(headers, rows, `Calendar_Year_Returns_${tag}.csv`);
        } else if (['rollReturn', 'rollVol', 'rollSharpe', 'rollActiveRet', 'rollTe', 'rollIr', 'rollBeta', 'rollAlpha', 'rollCorr'].includes(kind)) {
          const rd = ex.rollData || [];
          const wLbl = (ex.activeRoll && ex.activeRoll.key) || STATE.rollingWindow || '1Y';
          const propMap = {
            rollReturn: 'retPoints',
            rollVol: 'volPoints',
            rollSharpe: 'sharpePoints',
            rollActiveRet: 'activeRetPoints',
            rollTe: 'tePoints',
            rollIr: 'irPoints',
            rollBeta: 'betaPoints',
            rollAlpha: 'alphaPoints',
            rollCorr: 'corrPoints'
          };
          const nameMap = {
            rollReturn: 'Rolling_Return',
            rollVol: 'Rolling_Volatility',
            rollSharpe: 'Rolling_Sharpe',
            rollActiveRet: 'Rolling_Active_Return',
            rollTe: 'Rolling_Tracking_Error',
            rollIr: 'Rolling_Information_Ratio',
            rollBeta: 'Rolling_Beta',
            rollAlpha: 'Rolling_Alpha',
            rollCorr: 'Rolling_Correlation'
          };
          const prop = propMap[kind];
          const dateSet = new Set();
          const seriesMaps = rd.map(s => {
            const m = new Map();
            (s[prop] || []).forEach(p => { dateSet.add(p.date); m.set(p.date, p.value); });
            return { ticker: s.ticker, map: m };
          });
          const dates = Array.from(dateSet).sort();
          if (!dates.length) { showToast('No rolling series data available to export.', 'warn'); return; }
          const headers = ['Date', ...seriesMaps.map(s => s.ticker)];
          const rows = dates.map(d => [d, ...seriesMaps.map(s => s.map.has(d) ? s.map.get(d) : '')]);
          downloadCsvRows(headers, rows, `${nameMap[kind]}_${wLbl}_${tag}.csv`);
        } else if (kind === 'stressScenarios') {
          const sd = ex.stressData;
          if (!sd || !sd.rows) { showToast('No Stress Scenarios data available.', 'warn'); return; }
          const hasBench = ex.benchObj && ex.benchObj.seriesType !== 'annual_rate' && ex.benchObj.seriesType !== 'return';
          const headers = ['Scenario', 'Category', 'Start Date', 'End Date', 'Calendar Days', 'Notes'];
          flist.forEach(f => { headers.push(`${f.ticker} Cum Return`, `${f.ticker} Max Drawdown`); });
          if (hasBench) headers.push(`Bench (${ex.benchObj.ticker}) Cum Return`, `Bench (${ex.benchObj.ticker}) Max Drawdown`);
          const rows = sd.rows.map(r => {
            const row = [r.name, r.category, r.start, r.end, r.calDays, r.note];
            flist.forEach(f => {
              const res = r.byFund[f.id];
              row.push(res ? res.cumReturn : '', res ? res.maxDrawdown : '');
            });
            if (hasBench) row.push(r.bench ? r.bench.cumReturn : '', r.bench ? r.bench.maxDrawdown : '');
            return row;
          });
          downloadCsvRows(headers, rows, `Stress_Scenarios_Performance_${tag}.csv`);
        } else if (kind === 'scorecard') {
          const sc = ex.scorecard;
          if (!sc || !sc.items || !sc.items.length) { showToast('No scorecard data available.', 'warn'); return; }
          const headers = ['Rank', 'Ticker', 'Fund Name', 'Mode', 'Stars', 'Overall Score', 'Risk-Adjusted', 'Drawdown', 'Return', 'Consistency', 'Benchmark Alpha', 'Profile'];
          const rows = sc.items.map(it => [
            it.rank, it.ticker, it.name, sc.mode, it.stars,
            it.overall !== null ? Number(it.overall.toFixed(1)) : '',
            it.pillars.riskAdj !== null ? Math.round(it.pillars.riskAdj) : '',
            it.pillars.drawdown !== null ? Math.round(it.pillars.drawdown) : '',
            it.pillars.returnStr !== null ? Math.round(it.pillars.returnStr) : '',
            it.pillars.consistency !== null ? Math.round(it.pillars.consistency) : '',
            it.pillars.alpha !== null ? Math.round(it.pillars.alpha) : '',
            it.profile
          ]);
          downloadCsvRows(headers, rows, `Fund_Scorecard_${sc.mode}_${STATE.mainPeriod || '10Y'}_${tag}.csv`);
        } else if (kind === 'drawdownSeries' || kind === 'drawdownTop5') {
          const ddExp = ex.drawdownData || TRANSIENT.drawdownExport;
          if (!ddExp || !ddExp.data || !ddExp.data.dates || !ddExp.data.dates.length) {
            showToast('No drawdown data available.', 'warn'); return;
          }
          const tk = ddExp.fund ? ddExp.fund.ticker : 'Fund';
          const per = ddExp.period || '10Y';
          if (kind === 'drawdownSeries') {
            const d = ddExp.data;
            const headers = ['Date', `${tk} NAV`, 'Prior Peak NAV', 'Prior Peak Date', 'Drawdown'];
            const rows = d.dates.map((dt, i) => [dt, d.values[i], d.peakVals[i], d.peakDates[i], d.drawdowns[i]]);
            downloadCsvRows(headers, rows, `Historical_Drawdown_${tk}_${per}_${tag}.csv`);
          } else {
            const headers = ['Rank', 'Maximum Drawdown', 'Peak Date', 'Trough Date', 'Recovery Date', 'Peak-to-Trough Duration (Days)', 'Trough-to-Recovery Duration (Days)', 'Total Drawdown Duration (Days)'];
            const rows = (ddExp.data.top5 || []).map((ep, i) => [
              i + 1, ep.depth, ep.peakDate, ep.troughDate,
              ep.isUnrecovered ? 'Unrecovered' : ep.recoveryDate,
              ep.peakToTroughDays, ep.troughToRecoveryDays, ep.totalDays
            ]);
            downloadCsvRows(headers, rows, `Top5_Drawdowns_${tk}_${per}_${tag}.csv`);
          }
        } else if (['monthlyHeatmap', 'monthlyExcessHeatmap', 'monthlyDist', 'monthlyBestWorst', 'monthlyExcessDist', 'monthlyExcessBestWorst'].includes(kind)) {
          const mFund = flist.find(f => f.id === STATE.monthlyFundId) || flist[0];
          const mw = ex.mainWin;
          if (!mFund || !mw || !mw.startDate) { showToast('No monthly data available.', 'warn'); return; }
          const hmPeriod = STATE.monthlyHeatmapPeriod || '10Y';
          const hmEnd = mFund.series.dates[mFund.series.dates.length - 1];
          let hmStart = mFund.series.dates[0];
          if (hmPeriod !== 'SI') {
            const hmTarget = E.getTargetDateForPeriod(hmEnd, hmPeriod);
            const hmSIdx = E.findLastIndexLE(mFund.series.dates, hmTarget);
            hmStart = hmSIdx >= 0 ? mFund.series.dates[hmSIdx] : mFund.series.dates[0];
          }
          const hm = E.extractHeatmapMonths(mFund.series, hmStart, hmEnd);
          const complete = (hm.completeMonths || []);
          const safeTk = mFund.ticker.replace(/[^A-Za-z0-9_\-]+/g, '_');
          if (kind === 'monthlyHeatmap') {
            const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
            const byYr = new Map();
            complete.forEach(m => {
              const yr = m.ym.slice(0, 4), mo = parseInt(m.ym.slice(5, 7), 10) - 1;
              if (!byYr.has(yr)) byYr.set(yr, new Array(12).fill(null));
              byYr.get(yr)[mo] = m.ret;
            });
            const yrs = Array.from(byYr.keys()).sort();
            const headers = ['Year', ...MONTHS, 'Annual'];
            const rows = yrs.map(yr => {
              const arr = byYr.get(yr);
              let comp = 1, hasAny = false;
              arr.forEach(v => { if (v !== null) { comp *= (1 + v); hasAny = true; } });
              return [yr, ...arr.map(v => v === null ? '' : v), hasAny ? (comp - 1) : ''];
            });
            downloadCsvRows(headers, rows, `Monthly_Heatmap_${safeTk}_${hmPeriod}_${tag}.csv`);
          } else if (kind === 'monthlyDist') {
            const headers = ['Month', 'Monthly Return'];
            const rows = complete.map(m => [m.ym, m.ret]);
            downloadCsvRows(headers, rows, `Monthly_Distribution_${safeTk}_${hmPeriod}_${tag}.csv`);
          } else if (kind === 'monthlyBestWorst') {
            const best = complete.slice().sort((a, b) => b.ret - a.ret).slice(0, 10);
            const worst = complete.slice().sort((a, b) => a.ret - b.ret).slice(0, 10);
            const headers = ['Rank', 'Best Month', 'Best Return', 'Worst Month', 'Worst Return'];
            const rows = [];
            for (let i = 0; i < Math.max(best.length, worst.length); i++) {
              rows.push([
                i + 1,
                best[i] ? best[i].ym : '', best[i] ? best[i].ret : '',
                worst[i] ? worst[i].ym : '', worst[i] ? worst[i].ret : ''
              ]);
            }
            downloadCsvRows(headers, rows, `Top10_Best_Worst_Months_${safeTk}_${hmPeriod}_${tag}.csv`);
          } else {
            const bObj = ex.benchObj;
            if (!bObj || !bObj.series || bObj.seriesType === 'annual_rate' || bObj.seriesType === 'return') {
              showToast('No benchmark available for excess return export.', 'warn'); return;
            }
            const hmB = E.extractHeatmapMonths(bObj.series, hmStart, hmEnd);
            const bMap = new Map();
            (hmB.completeMonths || []).forEach(bm => bMap.set(bm.ym, bm.ret));
            const exMonths = [];
            for (const fm of complete) {
              if (bMap.has(fm.ym)) {
                const bRet = bMap.get(fm.ym);
                exMonths.push({ ym: fm.ym, ret: fm.ret - bRet, fundRet: fm.ret, benchRet: bRet });
              }
            }
            if (!exMonths.length) { showToast('No overlapping monthly excess return data.', 'warn'); return; }
            const safeBm = (bObj.ticker || 'Bench').replace(/[^A-Za-z0-9_\-]+/g, '_');
            if (kind === 'monthlyExcessHeatmap') {
              const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
              const byYr = new Map();
              exMonths.forEach(m => {
                const yr = m.ym.slice(0, 4), mo = parseInt(m.ym.slice(5, 7), 10) - 1;
                if (!byYr.has(yr)) byYr.set(yr, new Array(12).fill(null));
                byYr.get(yr)[mo] = m.ret;
              });
              const commonExDates = E.getCommonDates([mFund.series, bObj.series]).filter(d => d >= hmStart && d <= hmEnd);
              const benchPseudo = { id: '__bench__', ticker: bObj.ticker || 'Bench', name: bObj.name || 'Benchmark', series: bObj.series };
              const annExData = E.computeAnnualReturnsInWindow([mFund, benchPseudo], commonExDates);
              const annMap = new Map();
              annExData.years.forEach((ym, idx) => {
                const fA = annExData.series[0] ? annExData.series[0].values[idx] : null;
                const bA = annExData.series[1] ? annExData.series[1].values[idx] : null;
                if (fA !== null && bA !== null && Number.isFinite(fA) && Number.isFinite(bA)) annMap.set(ym.year, fA - bA);
              });
              const yrs = Array.from(byYr.keys()).sort();
              const headers = ['Year', ...MONTHS, 'Annual Excess'];
              const rows = yrs.map(yr => {
                const arr = byYr.get(yr);
                return [yr, ...arr.map(v => v === null ? '' : v), annMap.has(yr) ? annMap.get(yr) : ''];
              });
              downloadCsvRows(headers, rows, `Monthly_Excess_Heatmap_${safeTk}_vs_${safeBm}_${hmPeriod}_${tag}.csv`);
            } else if (kind === 'monthlyExcessDist') {
              const headers = ['Month', 'Fund Return', `Benchmark (${bObj.ticker}) Return`, 'Excess Return'];
              const rows = exMonths.map(m => [m.ym, m.fundRet, m.benchRet, m.ret]);
              downloadCsvRows(headers, rows, `Monthly_Excess_Distribution_${safeTk}_vs_${safeBm}_${hmPeriod}_${tag}.csv`);
            } else {
              const best = exMonths.slice().sort((a, b) => b.ret - a.ret).slice(0, 10);
              const worst = exMonths.slice().sort((a, b) => a.ret - b.ret).slice(0, 10);
              const headers = ['Rank', 'Best Month', 'Best Excess Return', 'Worst Month', 'Worst Excess Return'];
              const rows = [];
              for (let i = 0; i < Math.max(best.length, worst.length); i++) {
                rows.push([
                  i + 1,
                  best[i] ? best[i].ym : '', best[i] ? best[i].ret : '',
                  worst[i] ? worst[i].ym : '', worst[i] ? worst[i].ret : ''
                ]);
              }
              downloadCsvRows(headers, rows, `Top10_Best_Worst_Excess_Months_${safeTk}_vs_${safeBm}_${hmPeriod}_${tag}.csv`);
            }
          }
        }
      });
    });

    // Rolling 区间切换（1Y / 3Y / 5Y）
    document.querySelectorAll('[data-rolling-window]').forEach(btn => {
      btn.addEventListener('click', () => {
        STATE.rollingWindow = btn.getAttribute('data-rolling-window');
        renderAll();
      });
    });


    // 月度分析基金选择器
    const selMonth = document.getElementById('selMonthlyFund');
    if (selMonth) selMonth.addEventListener('change', () => {
      STATE.monthlyFundId = selMonth.value;
      renderAll();
    });
    document.querySelectorAll('[data-hm-period]').forEach(btn => {
      btn.addEventListener('click', () => {
        STATE.monthlyHeatmapPeriod = btn.getAttribute('data-hm-period') || '10Y';
        renderAll();
      });
    });

    // 自定义 Benchmark 导入
    const btnBmImp = document.getElementById('btnImportBenchmark');
    const inpBmImp = document.getElementById('inpBenchImportId');
    const selBmSrc = document.getElementById('selBenchImportSource');
    if (btnBmImp && inpBmImp) {
      btnBmImp.addEventListener('click', () => {
        handleCustomBenchmarkImport(inpBmImp.value, selBmSrc ? selBmSrc.value : 'yahoo');
      });
      inpBmImp.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          handleCustomBenchmarkImport(inpBmImp.value, selBmSrc ? selBmSrc.value : 'yahoo');
        }
      });
    }

    // Fund Scorecard 区间标签（与 Total Return 同步）、模式与权重调节
    document.querySelectorAll('[data-sc-period]').forEach(btn => {
      btn.addEventListener('click', () => {
        const p = btn.getAttribute('data-sc-period') || '10Y';
        STATE.mainPeriod = p;
        STATE.scorecardPeriod = p;
        TRANSIENT.mainDraftStart = '';
        TRANSIENT.mainDraftEnd = '';
        renderAll();
      });
    });
    document.querySelectorAll('[data-sc-mode]').forEach(btn => {
      btn.addEventListener('click', () => {
        STATE.scorecardMode = btn.getAttribute('data-sc-mode') === 'relative' ? 'relative' : 'absolute';
        renderAll();
      });
    });
    const btnScW = document.getElementById('btnToggleScWeights');
    if (btnScW) btnScW.addEventListener('click', () => {
      TRANSIENT.scorecardWeightsOpen = !TRANSIENT.scorecardWeightsOpen;
      renderAll();
    });
    const commitScWeights = () => {
      if (!STATE.scorecardWeights) STATE.scorecardWeights = { ...E.DEFAULT_SCORECARD_WEIGHTS };
      document.querySelectorAll('[data-sc-weight]').forEach(el => {
        const k = el.getAttribute('data-sc-weight');
        const v = Math.max(0, Math.min(100, Number(el.value) || 0));
        STATE.scorecardWeights[k] = v;
      });
      renderAll();
    };
    const updateScWeightTotalPreview = () => {
      let sum = 0;
      document.querySelectorAll('[data-sc-weight]').forEach(el => {
        sum += Math.max(0, Math.min(100, Number(el.value) || 0));
      });
      const valEl = document.getElementById('scWeightTotalVal');
      const wrapEl = document.getElementById('scWeightTotalWrap');
      if (valEl) valEl.textContent = Number(sum.toFixed(1)) + '%';
      if (wrapEl) {
        const ok = Math.abs(sum - 100) < 0.05;
        wrapEl.className = 'sc-weight-total ' + (ok ? 'is-ok' : 'is-warn');
        wrapEl.title = ok ? 'Weights sum to 100%' : 'Weights will be auto-normalized to 100%';
      }
    };
    document.querySelectorAll('[data-sc-weight]').forEach(inp => {
      inp.addEventListener('input', updateScWeightTotalPreview);
      inp.addEventListener('change', commitScWeights);
      inp.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          commitScWeights();
        }
      });
    });
    const btnScApply = document.getElementById('btnApplyScWeights');
    if (btnScApply) btnScApply.addEventListener('click', commitScWeights);
    const btnScReset = document.getElementById('btnResetScWeights');
    if (btnScReset) btnScReset.addEventListener('click', () => {
      STATE.scorecardWeights = { ...E.DEFAULT_SCORECARD_WEIGHTS };
      renderAll();
    });

    // Drawdown Analysis 基金与时间标签切换
    const selDd = document.getElementById('selDrawdownFund');
    if (selDd) selDd.addEventListener('change', () => {
      STATE.drawdownFundId = selDd.value;
      renderAll();
    });
    document.querySelectorAll('[data-dd-period]').forEach(btn => {
      btn.addEventListener('click', () => {
        STATE.drawdownPeriod = btn.getAttribute('data-dd-period') || '10Y';
        renderAll();
      });
    });

    // 风险矩阵单元格点击 -> 弹出公式/起止/原始值/原因
    document.querySelectorAll('[data-risk-fund]').forEach(td => {
      td.addEventListener('click', () => {
        const fid = td.getAttribute('data-risk-fund');
        const key = td.getAttribute('data-risk-key');
        const fund = funds.find(f => f.id === fid);
        const rowDef = E.ALL_RISK_ROWS.find(r => r.key === key);
        const cell = riskMatrixByFund[fid] ? riskMatrixByFund[fid][key] : null;
        if (!fund || !rowDef || !cell) return;
        const body = `
          <table class="modal-kv">
            <tr><th>Fund</th><td>${esc(fund.ticker)} · ${esc(fund.name)} (${esc(fund.currency)})</td></tr>
            <tr><th>Metric</th><td>${esc(rowDef.en)} (${esc(rowDef.groupEn)})</td></tr>
            <tr><th>Display Value</th><td><b>${esc(formatMetricDisplay(rowDef, cell))}</b></td></tr>
            <tr><th>Raw Value (CSV)</th><td><code>${cell.value !== null && cell.value !== undefined ? esc(String(cell.value)) : '(empty / N/A)'}</code></td></tr>
            <tr><th>Effective Span</th><td>${esc(cell.span || '—')}</td></tr>
            <tr><th>Data Frequency</th><td>${fund.series.isReliableDaily ? 'Daily' : (fund.series.isReliableWeekly ? 'Weekly' : (fund.series.isReliableBiweekly ? 'Biweekly' : (fund.series.isReliableMonthly ? 'Monthly' : 'Irregular')))} (median gap ${fund.series.medianGapDays ?? '—'}d)</td></tr>
            <tr><th>Formula / Rule</th><td><code>${esc(cell.formula || '—')}</code></td></tr>
            <tr><th>说明 / 不可计算原因</th><td>${esc(cell.reason || '计算正常，满足口径条件')}</td></tr>
          </table>
        `;
        openModal(`指标核验：${fund.ticker} · ${rowDef.zh}`, body);
      });
    });

    // 固定区间表单元格点击
    document.querySelectorAll('[data-fixed-fund]').forEach(td => {
      td.addEventListener('click', () => {
        const fid = td.getAttribute('data-fixed-fund');
        const colKey = td.getAttribute('data-fixed-col');
        const r = fixedTable.rows.find(x => x.id === fid);
        const colDef = E.FIXED_PERIOD_COLS.find(c => c.key === colKey);
        const cell = r ? r.cells[colKey] : null;
        if (!r || !colDef || !cell) return;
        openModal(`固定区间核验：${r.ticker} · ${colDef.label}`, `
          <table class="modal-kv">
            <tr><th>基金</th><td>${esc(r.ticker)}</td></tr>
            <tr><th>期限与口径</th><td>${colDef.label}（${colDef.kind}回报）</td></tr>
            <tr><th>展示值</th><td><b>${formatFixedCell(cell.value)}</b></td></tr>
            <tr><th>原始精确值</th><td><code>${cell.value !== null ? String(cell.value) : '（空）'}</code></td></tr>
            <tr><th>实际起止日</th><td>${cell.startDate || '—'} 至 ${cell.endDate || '—'}${cell.calDays ? `（${cell.calDays} 日历天）` : ''}</td></tr>
            <tr><th>说明 / 不可计算原因</th><td>${esc(cell.reason || '满足固定区间真实基点核验条件')}</td></tr>
          </table>
        `);
      });
    });

    // 基金基本信息表单元格点击 -> 逐字段溯源
    document.querySelectorAll('[data-info-fund]').forEach(el => {
      el.addEventListener('click', () => {
        const fid = el.getAttribute('data-info-fund');
        const fKey = el.getAttribute('data-info-field');
        const fund = funds.find(f => f.id === fid);
        const fDef = FUND_INFO_FIELDS.find(x => x.key === fKey);
        if (!fund || !fDef) return;
        if (fKey === 'latestClose') {
          const ci = getLatestCloseInfo(fund);
          openModal(`字段溯源：${fund.ticker} · ${fDef.label}`, `
            <table class="modal-kv">
              <tr><th>基金</th><td>${esc(fund.ticker)} · ${esc(fund.name)}</td></tr>
              <tr><th>最新收盘价</th><td><b>${esc(ci.display)}</b>${ci.raw !== null ? `（原始值：<code>${esc(String(ci.raw))}</code>）` : ''}</td></tr>
              <tr><th>数据来源</th><td>${esc(fund.source || STATE.meta.dataSource || '—')}</td></tr>
              <tr><th>最新观察日</th><td>${esc(ci.date)}</td></tr>
              <tr><th>币种</th><td>${esc(ci.currency)}</td></tr>
              <tr><th>作用范围</th><td>份额级（基金历史价格序列最新收盘价）</td></tr>
              <tr><th>口径说明</th><td>${esc(fund.returnBasis || '—')}</td></tr>
            </table>
          `);
          return;
        }
        const off = fund.meta && fund.meta.official ? fund.meta.official : null;
        const customFields = fund.meta && fund.meta.fields ? fund.meta.fields : null;
        const rec = (off && off.fields[fKey]) ? off.fields[fKey] : (customFields && customFields[fKey] ? customFields[fKey] : null);
        openModal(`字段溯源：${fund.ticker} · ${fDef.label}`, `
          <table class="modal-kv">
            <tr><th>基金</th><td>${esc(fund.ticker)}（${fund.isImported ? '用户导入记录，不继承官方未核实身份' : '内置官方资料底库'}）</td></tr>
            <tr><th>字段值</th><td><b>${escMultiline(getFundFactDisplayValue(fund, fKey))}</b></td></tr>
            <tr><th>官方来源</th><td>${esc(rec ? rec.source : (fund.isImported ? fund.source : '未核实'))}</td></tr>
            <tr><th>核验日期</th><td>${esc(rec ? rec.asOf : (fund.isImported ? fund.asOf : '—'))}</td></tr>
            <tr><th>币种</th><td>${esc(rec ? (rec.currency || '—') : fund.currency)}</td></tr>
            <tr><th>作用范围</th><td>${esc(rec ? (rec.scope || '—') : (fund.isImported ? '导入文件' : '—'))}</td></tr>
            <tr><th>备注</th><td>${esc(rec && rec.note ? rec.note : (off && off.strategyNote ? off.strategyNote : '—'))}</td></tr>
          </table>
        `);
      });
    });

    // 关闭弹窗
    const btnClose = document.getElementById('btnCloseModal');
    const modalEl = document.getElementById('detailModal');
    if (btnClose) btnClose.addEventListener('click', closeModal);
    if (modalEl) modalEl.addEventListener('click', (e) => { if (e.target === modalEl) closeModal(); });
  }

  // 响应式监听（900/901 CSS px 分界自动切换）
  let lastNarrow = isNarrowScreen();
  window.addEventListener('resize', () => {
    const nowNarrow = isNarrowScreen();
    if (nowNarrow !== lastNarrow) {
      lastNarrow = nowNarrow;
      renderAll();
    }
  });

  // 启动初始化
  async function boot() {
    const el = document.getElementById('DASHBOARD_STATE_PAYLOAD');
    if (!el) {
      document.getElementById('app').innerHTML = '<div style="padding:24px;color:#b91c1c">未找到内嵌状态数据载荷。</div>';
      return;
    }
    STATE = JSON.parse(el.textContent);
    try {
      const qsApi = (typeof URLSearchParams !== 'undefined' && location.search)
        ? normalizeApiBase(new URLSearchParams(location.search).get('api') || '')
        : '';
      if (qsApi) {
        RUNTIME_CLOUD_API_URL = qsApi;
        if (typeof localStorage !== 'undefined' && localStorage) {
          localStorage.setItem(CLOUD_API_LS_KEY, qsApi);
        }
      } else if (typeof localStorage !== 'undefined' && localStorage) {
        const lsApi = normalizeApiBase(localStorage.getItem(CLOUD_API_LS_KEY) || '');
        if (lsApi) RUNTIME_CLOUD_API_URL = lsApi;
      }
    } catch (_) {}
    if (!isLocalHttpEnv() && !RUNTIME_CLOUD_API_URL && typeof location !== 'undefined' && /^https?:$/i.test(location.protocol) && typeof fetch === 'function') {
      try {
        const cfgResp = await fetch('./cloud-config.json', { cache: 'no-store' });
        if (cfgResp && cfgResp.ok) {
          const cfg = await cfgResp.json();
          const base = normalizeApiBase(cfg && cfg.apiBaseUrl);
          if (base) RUNTIME_CLOUD_API_URL = base;
        }
      } catch (_) {}
    }
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        const rawLs = localStorage.getItem('FUND_ANALYSIS_BENCHMARKS_V1');
        if (rawLs) applySavedBenchmarkPayload(JSON.parse(rawLs));
      }
    } catch (_) {}
    if (isLocalHttpEnv() && typeof fetch === 'function') {
      try {
        const resp = await fetch('/api/custom-benchmarks', { cache: 'no-store' });
        if (resp && resp.ok) {
          const data = await resp.json();
          if (data && data.ok) applySavedBenchmarkPayload(data);
        }
      } catch (_) {}
    }
    loadCustomStressScenariosFromStorage();
    await Promise.allSettled([
      loadExternalStressScenarios(),
      hydrateDefaultUcitsFromFtBeforeInit()
    ]);
    renderAll();
    backfillMissingBbgTickers();
  }

  function resolveDefaultUcitsFtSymbol(fund) {
    if (!fund || fund.isImported) return null;
    if (fund.ftSymbol && typeof fund.ftSymbol === 'string') return fund.ftSymbol.trim();
    const cat = STATE && STATE.officialCatalog && (STATE.officialCatalog[fund.id] || STATE.officialCatalog[fund.ticker]);
    const isinField = (fund.meta && fund.meta.fields && fund.meta.fields.isinCusip && fund.meta.fields.isinCusip.value)
      || (cat && cat.fields && cat.fields.isinCusip && cat.fields.isinCusip.value)
      || '';
    const mIsin = String(isinField).toUpperCase().match(/\b((?:LU|IE|FR|DE|NL|ES|IT|AT|BE|FI|SE|DK|NO|CH|GB|LI)[A-Z0-9]{9}[0-9])\b/);
    if (!mIsin) return null;
    const rawCcy = String(fund.currency || 'USD').trim().toUpperCase();
    const ftCcy = rawCcy === 'GBP' && fund.currency === 'GBp' ? 'GBX' : rawCcy;
    return `${mIsin[1]}:${ftCcy}`;
  }

  function applyFtMetaToFundAndCatalog(fund, ftSym, fm, asOf, ccy) {
    if (!fund || !fm || typeof fm !== 'object') return;
    if (!fund.meta) fund.meta = {};
    if (!fund.meta.fields) fund.meta.fields = {};
    const cat = (!fund.isImported && STATE && STATE.officialCatalog && STATE.officialCatalog[fund.ticker]) ? STATE.officialCatalog[fund.ticker] : null;
    if (cat && !cat.fields) cat.fields = {};
    const srcLabel = `FT Markets Data (${ftSym})`;
    const setBoth = (k, val, scope) => {
      if (!val) return;
      const rec = { value: val, source: srcLabel, asOf, currency: ccy, scope };
      fund.meta.fields[k] = rec;
      if (cat) cat.fields[k] = { ...rec };
    };
    setBoth('name', fm.name, '份额级');
    setBoth('isinCusip', fm.isin, '份额级');
    setBoth('aum', fm.aum, '基金级');
    setBoth('expenseRatio', fm.expenseRatio, '份额级');
    setBoth('morningstarRating', fm.morningstarRating, '份额级');
    setBoth('manager', fm.manager, '基金级');
    setBoth('shareInceptionDate', fm.shareInceptionDate || fm.inceptionDate, '份额级');
    setBoth('fundInceptionDate', fm.inceptionDate || fm.shareInceptionDate, '基金级');
  }

  function isSeriesStaleForLiveRefresh(asOfIso) {
    if (!asOfIso || typeof asOfIso !== 'string') return true;
    const tAsOf = Date.parse(asOfIso + 'T00:00:00Z');
    if (!Number.isFinite(tAsOf)) return true;
    const now = new Date();
    const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    return ((todayUtc - tAsOf) / 86400000) >= 1;
  }

  function resolveLiveRefreshSpec(obj, kind) {
    if (!obj || typeof obj !== 'object') return null;
    if (kind === 'ref' && obj.id === 'FF_RF_DAILY') return null;
    const srcStr = String(obj.source || '');
    const idStr = String(obj.id || '');
    const sk = String(obj.sourceKind || '').toLowerCase();

    // Never auto-fetch local file uploads or offline pasted tables
    if (obj.isImported && /离线|粘贴|本地|上传|CSV|Excel|\.xlsx|\.csv/i.test(srcStr)) {
      return null;
    }

    // 1. Built-in default UCITS fund -> FT Markets
    if (kind === 'fund' && !obj.isImported) {
      const defFt = resolveDefaultUcitsFtSymbol(obj);
      if (defFt) {
        return { provider: 'ft', symbol: defFt, url: apiUrl(`/api/ft/chart?symbol=${encodeURIComponent(defFt)}&years=25`) };
      }
    }

    // 2. Online-imported FT Markets fund or custom benchmark
    if (sk === 'ft' || /FT Markets/i.test(srcStr) || idStr.startsWith('BM_FT_')) {
      // 已升级为 Yahoo Total Return 的自定义 Benchmark 直接走 Yahoo 复权收盘价刷新（单跳、含分红再投资）
      if (kind === 'ref' && obj.yahooTrSymbol) {
        const ySym = String(obj.yahooTrSymbol).trim().toUpperCase();
        return { provider: 'yahoo', symbol: ySym, url: apiUrl(`/api/yahoo/chart?symbol=${encodeURIComponent(ySym)}`) };
      }
      let ftSym = (obj.ftSymbol && String(obj.ftSymbol).trim()) || '';
      if (!ftSym) {
        const mParen = srcStr.match(/FT Markets[^()]*\(([^()]+)\)/i);
        if (mParen && mParen[1] && !/Custom Benchmark/i.test(mParen[1])) ftSym = mParen[1].trim();
      }
      if (!ftSym && obj.rawSymbol) {
        const rs = String(obj.rawSymbol).trim().toUpperCase();
        if (rs.includes(':')) ftSym = rs;
        else if (/^[A-Z]{2}[A-Z0-9]{9}[0-9]$/.test(rs)) ftSym = `${rs}:${String(obj.currency || 'USD').toUpperCase()}`;
        else if (rs) ftSym = rs;
      }
      if (!ftSym) {
        const ic = obj.meta && obj.meta.fields && obj.meta.fields.isinCusip && obj.meta.fields.isinCusip.value;
        const mIsin = String(ic || '').toUpperCase().match(/\b([A-Z]{2}[A-Z0-9]{9}[0-9])\b/);
        if (mIsin) ftSym = `${mIsin[1]}:${String(obj.currency || 'USD').toUpperCase()}`;
      }
      // 兼容旧版 localStorage 中仅保存了 Bloomberg Ticker（如 "SDHY LN"）的自定义 FT Benchmark
      if (!ftSym && obj.ticker) {
        const mapped = mapBbgOrFtTickerToYahoo(obj.ticker, null);
        if (mapped && mapped.symbol) ftSym = mapped.symbol;
        else ftSym = String(obj.ticker).trim().toUpperCase();
      }
      if (ftSym) {
        return { provider: 'ft', symbol: ftSym, url: apiUrl(`/api/ft/chart?symbol=${encodeURIComponent(ftSym)}&years=25`) };
      }
      return null;
    }

    // 3. Online-imported Eastmoney / 天天基金
    if (sk === 'eastmoney' || /Eastmoney|天天基金/i.test(srcStr) || idStr.startsWith('BM_EASTMONEY_')) {
      const mCode = srcStr.match(/\b(\d{6})\b/) || String(obj.rawSymbol || '').match(/\b(\d{6})\b/) || String(obj.ticker || '').match(/\b(\d{6})\b/);
      if (mCode) {
        return { provider: 'eastmoney', symbol: mCode[1], url: apiUrl(`/api/eastmoney/fund?code=${encodeURIComponent(mCode[1])}`) };
      }
      return null;
    }

    // 4. Built-in or online-imported Yahoo Finance fund / benchmark / RF
    if (!obj.isImported || sk === 'yahoo' || /Yahoo Finance/i.test(srcStr) || idStr.startsWith('BM_YAHOO_')) {
      const sym = String(obj.rawSymbol || obj.ticker || '').trim();
      if (!sym) return null;
      const isQueryLookup = /^[A-Z]{2}[A-Z0-9]{9}[0-9]$/i.test(sym);
      const qParam = isQueryLookup ? `query=${encodeURIComponent(sym)}` : `symbol=${encodeURIComponent(sym)}`;
      return { provider: 'yahoo', symbol: sym, url: apiUrl(`/api/yahoo/chart?${qParam}`) };
    }

    return null;
  }

  async function fetchAndUpdateBuiltInTarget(obj, kind, timeoutMs) {
    if (!obj) return false;
    const spec = resolveLiveRefreshSpec(obj, kind);
    if (!spec) return false;
    const key = `${kind}:${obj.id}`;
    if (!TRANSIENT.liveRefreshedKeys) TRANSIENT.liveRefreshedKeys = new Set();
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => { try { ctrl.abort(); } catch (_) {} }, timeoutMs || 12000) : null;
    try {
      const resp = await fetch(
        spec.url,
        ctrl ? { cache: 'no-store', signal: ctrl.signal } : { cache: 'no-store' }
      );
      if (!resp || !resp.ok) return false;
      const json = await resp.json();
      if (!json || !json.ok || !Array.isArray(json.rows) || json.rows.length < 2) return false;
      const ccy = json.currency || obj.currency || 'USD';
      let baseRows = json.rows;
      let trUp = { upgraded: false };
      if (spec.provider === 'ft') {
        trUp = await maybeUpgradeFtRowsToYahooTotalReturn(obj.rawSymbol || spec.symbol || obj.ticker, json, json.rows, ccy);
        if (trUp.upgraded) baseRows = trUp.rows;
      }
      const rawRows = (String(obj.ticker || '').toUpperCase() === '^IRX')
        ? convertAnnualYieldRowsToTri(baseRows)
        : baseRows;
      const cleaned = E.validateAndCleanSeries(rawRows, obj.seriesType || 'price');
      if (cleaned.dates.length < 2) return false;
      const encoded = encodeRowsIntoPool(cleaned.dates.map((d, i) => [d, cleaned.values[i]]));
      const asOf = cleaned.dates[cleaned.dates.length - 1];
      obj.idxArr = encoded.idxArr;
      obj.valArr = encoded.valArr;
      obj.asOf = asOf;
      obj.currency = ccy;
      if (spec.provider === 'ft') {
        obj.sourceKind = 'ft';
        obj.ftSymbol = json.symbol || spec.symbol;
        obj.trChecked = true;
        if (trUp.upgraded) {
          obj.yahooTrSymbol = trUp.yahooSymbol;
          obj.returnBasis = trUp.returnBasis;
          if (kind === 'ref') {
            obj.source = `FT Markets + Yahoo Total Return (${trUp.yahooSymbol})`;
          } else {
            obj.source = `FT Markets + Yahoo Total Return (${trUp.yahooSymbol})`;
          }
        } else if (!obj.isImported) {
          obj.source = `FT Markets Data (${spec.symbol})`;
          obj.returnBasis = 'FT Markets Data (Close / NAV)';
        }
        if (json.meta && typeof json.meta === 'object') {
          applyFtMetaToFundAndCatalog(obj, spec.symbol, json.meta, asOf, ccy);
        }
      }
      SERIES_CACHE.delete(obj.id);
      TRANSIENT.liveRefreshedKeys.add(key);
      return true;
    } catch (_) {
      return false;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  function refreshBuiltInTargetIfStale(obj, kind) {
    if (!canLiveFetch() || !obj) return;
    const spec = resolveLiveRefreshSpec(obj, kind);
    if (!spec) return;
    const key = `${kind}:${obj.id}`;
    if (TRANSIENT.liveRefreshedKeys && TRANSIENT.liveRefreshedKeys.has(key)) return;
    if (spec.provider !== 'ft' && !isSeriesStaleForLiveRefresh(obj.asOf)) return;
    fetchAndUpdateBuiltInTarget(obj, kind, 12000).then(ok => {
      if (ok) {
        STATE.meta.fetchedAtUtc = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
        if (obj.isImported) persistLocalBenchmarks();
        renderAll();
      }
    });
  }

  async function hydrateDefaultUcitsFromFtBeforeInit() {
    if (!canLiveFetch() || !STATE || !STATE.funds || !Array.isArray(STATE.selectedFundIds)) return;
    const targets = [];
    const seen = new Set();
    for (const fid of STATE.selectedFundIds) {
      const f = STATE.funds[fid];
      if (!f) continue;
      const spec = resolveLiveRefreshSpec(f, 'fund');
      if (!spec) continue;
      if (spec.provider === 'ft' || isSeriesStaleForLiveRefresh(f.asOf)) {
        targets.push({ kind: 'fund', obj: f });
        seen.add(`fund:${f.id}`);
      }
    }
    const activeRefIds = [STATE.benchmarkId, STATE.rfSeriesId].filter(Boolean);
    for (const rid of activeRefIds) {
      const r = STATE.references && STATE.references[rid];
      if (!r) continue;
      const rk = `ref:${r.id}`;
      if (seen.has(rk)) continue;
      const spec = resolveLiveRefreshSpec(r, 'ref');
      if (!spec) continue;
      if (isSeriesStaleForLiveRefresh(r.asOf) || (spec.provider === 'ft' && !r.trChecked)) {
        targets.push({ kind: 'ref', obj: r });
        seen.add(rk);
      }
    }
    if (!targets.length) return;
    const appEl = document.getElementById('app');
    if (appEl) {
      const lbls = targets.filter(t => t.kind === 'fund').map(t => esc(t.obj.ticker || t.obj.id)).join(', ');
      appEl.innerHTML = `<style>@keyframes ftInitSpin{to{transform:rotate(360deg)}}</style><div style="min-height:48vh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;color:#475569;font-size:13px;padding:24px;text-align:center"><div style="width:26px;height:26px;border:2.5px solid #e2e8f0;border-top-color:#1d4ed8;border-radius:50%;animation:ftInitSpin .8s linear infinite"></div><div>Updating latest market data${lbls ? ` (${lbls})` : ''}...</div></div>`;
    }
    const results = await Promise.allSettled(targets.map(t => fetchAndUpdateBuiltInTarget(t.obj, t.kind, 12000)));
    const anyOk = results.some(r => r.status === 'fulfilled' && r.value);
    const anyImportedOk = targets.some((t, i) => t.obj.isImported && results[i].status === 'fulfilled' && results[i].value);
    if (anyOk) {
      STATE.meta.fetchedAtUtc = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
    }
    if (anyImportedOk) {
      persistLocalBenchmarks();
    }
  }

  function extractLookupCodeFromFund(f) {
    if (!f) return null;
    const candidates = [
      f.rawSymbol,
      f.ticker,
      f.id,
      f.source,
      f.meta && f.meta.fields && f.meta.fields.isinCusip && f.meta.fields.isinCusip.value
    ];
    for (const c of candidates) {
      const s = String(c || '').toUpperCase();
      const mIsin = s.match(/\b([A-Z]{2}[A-Z0-9]{9}[0-9])\b/);
      if (mIsin) return mIsin[1];
    }
    for (const c of candidates) {
      const s = String(c || '').split(':')[0].trim().toUpperCase();
      if (/^[A-Z0-9]{9}$/.test(s) && /\d/.test(s) && !/^0P/.test(s)) return s;
    }
    return null;
  }

  async function backfillMissingBbgTickers() {
    if (!canLiveFetch() || !STATE || !STATE.funds) return;
    const targets = [];
    for (const f of Object.values(STATE.funds)) {
      if (!f || f.bbgTicker) continue;
      if (!f.isImported && !isOpaqueFundCode(f.ticker)) continue;
      const code = extractLookupCodeFromFund(f);
      if (code) targets.push({ fund: f, code });
    }
    if (!targets.length) return;
    const uniqueCodes = Array.from(new Set(targets.map(t => t.code)));
    try {
      const resp = await fetch(apiUrl(`/api/openfigi/lookup?ids=${encodeURIComponent(uniqueCodes.join(','))}`), { cache: 'no-store' });
      if (!resp.ok) return;
      const json = await resp.json();
      const map = (json && json.ok && json.results) ? json.results : null;
      if (!map) return;
      let changed = false;
      for (const { fund, code } of targets) {
        const bbg = map[code];
        if (!bbg) continue;
        fund.bbgTicker = bbg;
        fund.ticker = bbg;
        fund.tickerSource = 'bloomberg';
        if (!fund.meta) fund.meta = {};
        if (!fund.meta.fields) fund.meta.fields = {};
        fund.meta.fields.ticker = {
          value: bbg,
          source: `Bloomberg Ticker via OpenFIGI (${code})`,
          asOf: fund.asOf || '',
          currency: fund.currency || 'USD',
          scope: '份额级'
        };
        changed = true;
      }
      if (changed) {
        persistLocalBenchmarks();
        renderAll();
      }
    } catch (_) {}
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
