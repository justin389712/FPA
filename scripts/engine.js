// ============================================================================
// 多基金比较看板核心金融计算引擎 (纯 JS，零外部依赖，支持浏览器与 Node.js 独立复算)
// ============================================================================
(function(root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory();
  } else {
    root.FundEngine = factory();
  }
})(typeof self !== 'undefined' ? self : this, function() {
  'use strict';

  const EPS = 1e-14;
  const DD_TIE_EPS = 1e-12;
  const TRADING_DAYS_PER_YEAR = 252;
  const CALENDAR_DAYS_PER_YEAR = 365.25;
  const SQRT_252 = Math.sqrt(TRADING_DAYS_PER_YEAR);

  // ==========================================================================
  // 84 行风险与回报矩阵精确定义（6 组，前 4 组 56 行顺序不可更改）
  // ==========================================================================
  const RISK_MATRIX_GROUPS = [
    {
      id: 'core_return_risk',
      zh: '核心收益与风险调整表现',
      en: 'Core Return & Risk-Adjusted Performance',
      rows: [
        { key: 'fundTotalReturn', zh: '累计总收益', en: 'Total Return (Cumulative)', freq: 'Daily', fmt: 'pct' },
        { key: 'fundCagr', zh: '年化收益', en: 'Annualized Return (CAGR)', freq: 'Daily', fmt: 'pct' },
        { key: 'fundAnnVol', zh: '年化波动率', en: 'Annualized Volatility', freq: 'Monthly', fmt: 'pct' },
        { key: 'fundAnnDownsideDev', zh: '下行偏差', en: 'Downside Deviation (MAR = 0%)', freq: 'Monthly', fmt: 'pct' },
        { key: 'sharpeRatio', zh: '夏普比率', en: 'Sharpe Ratio', freq: 'Monthly', fmt: 'num2' },
        { key: 'sortinoRatio', zh: '索提诺比率', en: 'Sortino Ratio (MAR = 0%)', freq: 'Monthly', fmt: 'num2' },
        { key: 'calmarRatio', zh: '卡玛比率', en: 'Calmar Ratio', freq: 'Daily', fmt: 'num2' },
        { key: 'omegaRatioZero', zh: '欧米茄比率', en: 'Omega Ratio (L = 0%)', freq: 'Monthly', fmt: 'num2' }
      ]
    },
    {
      id: 'drawdown_tail',
      zh: '回撤与尾部风险',
      en: 'Drawdown & Tail Risk',
      rows: [
        { key: 'maxDrawdown', zh: '最大回撤', en: 'Maximum Drawdown', freq: 'Daily', fmt: 'pct' },
        { key: 'peakDate', zh: '峰值日', en: 'Peak Date', freq: 'Daily', fmt: 'date' },
        { key: 'troughDate', zh: '谷底日', en: 'Trough Date', freq: 'Daily', fmt: 'date' },
        { key: 'recoveryDate', zh: '修复日', en: 'Recovery Date', freq: 'Daily', fmt: 'recoveryDate' },
        { key: 'peakToTroughDays', zh: '峰值至谷底时间', en: 'Peak-to-Trough Duration', freq: 'Daily', fmt: 'days' },
        { key: 'troughToRecoveryDays', zh: '谷底至修复时间', en: 'Trough-to-Recovery Duration', freq: 'Daily', fmt: 'days' },
        { key: 'ulcerIndex', zh: '溃疡指数', en: 'Ulcer Index', freq: 'Daily', fmt: 'pct' },
        { key: 'pctTimeUnderwater', zh: '水下时间占比', en: '% Time Underwater', freq: 'Daily', fmt: 'pct' },
        { key: 'var95Monthly', zh: '历史在险价值 (95%)', en: 'Historical VaR (95%, Monthly)', freq: 'Monthly', fmt: 'pct' },
        { key: 'cvar95Monthly', zh: '条件在险价值 CVaR (95%)', en: 'CVaR / Expected Shortfall (95%, Monthly)', freq: 'Monthly', fmt: 'pct' }
      ]
    },
    {
      id: 'benchmark_capture',
      zh: '基准相对表现与上下行捕获',
      en: 'Benchmark-Relative & Capture',
      rows: [
        { key: 'jensensAlphaAnn', zh: '年化阿尔法', en: 'Alpha', freq: 'Monthly', fmt: 'pct' },
        { key: 'informationRatio', zh: '信息比率', en: 'Information Ratio', freq: 'Monthly', fmt: 'num2' },
        { key: 'annActiveReturn', zh: '年化主动收益', en: 'Active Return (Annualized)', freq: 'Daily', fmt: 'pct' },
        { key: 'annTrackingError', zh: '年化跟踪误差', en: 'Tracking Error (Annualized)', freq: 'Monthly', fmt: 'pct' },
        { key: 'battingAverage', zh: '月度跑赢基准占比', en: 'Batting Average (% Outperforming Months)', freq: 'Monthly', fmt: 'pct' },
        { key: 'beta', zh: '贝塔', en: 'Beta', freq: 'Monthly', fmt: 'num2' },
        { key: 'rSquared', zh: '决定系数', en: 'R-Squared (R²)', freq: 'Monthly', fmt: 'pct1' },
        { key: 'correlation', zh: '相关系数', en: 'Correlation', freq: 'Monthly', fmt: 'num2' },
        { key: 'treynorRatio', zh: '特雷诺比率', en: 'Treynor Ratio', freq: 'Monthly', fmt: 'num2' },
        { key: 'bullBeta', zh: '上涨贝塔', en: 'Bull Beta', freq: 'Monthly', fmt: 'num2' },
        { key: 'bearBeta', zh: '下跌贝塔', en: 'Bear Beta', freq: 'Monthly', fmt: 'num2' },
        { key: 'upsideCaptureRatio', zh: '上涨捕获率', en: 'Upside Capture Ratio', freq: 'Monthly', fmt: 'pct1' },
        { key: 'downsideCaptureRatio', zh: '下跌捕获率', en: 'Downside Capture Ratio', freq: 'Monthly', fmt: 'pct1' },
        { key: 'captureRatioUpDown', zh: '上下行捕获比', en: 'Capture Ratio (Up/Down)', freq: 'Monthly', fmt: 'num2' }
      ]
    },
    {
      id: 'distribution_consistency',
      zh: '月度收益分布与一致性',
      en: 'Monthly Distribution & Consistency',
      rows: [
        { key: 'monthlyHitRatio', zh: '月度胜率', en: 'Monthly Hit Ratio (% Positive)', freq: 'Monthly', fmt: 'pct1' },
        { key: 'pctPositiveYears', zh: '正收益自然年占比', en: '% Positive Calendar Years', freq: 'Annual', fmt: 'pct1' },
        { key: 'monthlyWinLossRatio', zh: '月度盈亏比', en: 'Win / Loss Ratio (Monthly)', freq: 'Monthly', fmt: 'num2' },
        { key: 'fundMeanMonthlyReturn', zh: '月均回报', en: 'Mean Monthly Return', freq: 'Monthly', fmt: 'pct' },
        { key: 'fundMeanPositiveMonthlyReturn', zh: '上涨月均回报', en: 'Mean Positive Month', freq: 'Monthly', fmt: 'pct' },
        { key: 'fundMeanNegativeMonthlyReturn', zh: '下跌月均回报', en: 'Mean Negative Month', freq: 'Monthly', fmt: 'pct' },
        { key: 'fundBestMonthlyReturn', zh: '最高单月回报', en: 'Best Monthly Return', freq: 'Monthly', fmt: 'pct' },
        { key: 'fundWorstMonthlyLoss', zh: '最差单月回报', en: 'Worst Monthly Loss', freq: 'Monthly', fmt: 'pct' },
        { key: 'monthlySkewness', zh: '月度偏度', en: 'Skewness (Monthly)', freq: 'Monthly', fmt: 'num3' },
        { key: 'monthlyExcessKurtosis', zh: '月度超额峰度', en: 'Excess Kurtosis (Monthly)', freq: 'Monthly', fmt: 'num3' },
        { key: 'longestWinStreakMo', zh: '最长连涨月数', en: 'Longest Winning Streak', freq: 'Monthly', fmt: 'months' },
        { key: 'longestLossStreakMo', zh: '最长连跌月数', en: 'Longest Losing Streak', freq: 'Monthly', fmt: 'months' }
      ]
    },
    {
      id: 'coverage',
      zh: '区间与样本覆盖',
      en: 'Period & Data Coverage',
      rows: [
        { key: 'effectiveDateRange', zh: '有效区间', en: 'Effective Date Range', freq: 'Daily', fmt: 'text' },
        { key: 'fundCompleteMonths', zh: '完整月数', en: 'Complete Months', freq: 'Monthly', fmt: 'int' },
        { key: 'fundReturnObs', zh: '日度观察数', en: 'Daily Return Observations', freq: 'Daily', fmt: 'int' }
      ]
    }
  ];

  // Flatten rows for quick lookup
  const ALL_RISK_ROWS = [];
  RISK_MATRIX_GROUPS.forEach(g => {
    g.rows.forEach(r => ALL_RISK_ROWS.push({ ...r, groupId: g.id, groupZh: g.zh, groupEn: g.en }));
  });

  // ==========================================================================
  // 日期与基础数学工具
  // ==========================================================================
  function parseIsoDate(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
    const [y, m, d] = s.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
    return dt;
  }

  function formatIsoDate(dt) {
    const y = dt.getUTCFullYear();
    const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const d = String(dt.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function diffCalendarDays(startIso, endIso) {
    const d1 = parseIsoDate(startIso);
    const d2 = parseIsoDate(endIso);
    if (!d1 || !d2) return null;
    return Math.round((d2.getTime() - d1.getTime()) / 86400000);
  }

  function addCalendarDays(iso, days) {
    const dt = parseIsoDate(iso);
    if (!dt) return null;
    dt.setUTCDate(dt.getUTCDate() + days);
    return formatIsoDate(dt);
  }

  function subtractCalendarYears(iso, years) {
    const dt = parseIsoDate(iso);
    if (!dt) return null;
    const y = dt.getUTCFullYear() - years;
    const m = dt.getUTCMonth();
    const d = dt.getUTCDate();
    // Handle Feb 29 -> Feb 28
    const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    return formatIsoDate(new Date(Date.UTC(y, m, Math.min(d, lastDay))));
  }

  function prevMonthEnd(iso) {
    const dt = parseIsoDate(iso);
    if (!dt) return null;
    return formatIsoDate(new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth(), 0)));
  }

  function prevQuarterEnd(iso) {
    const dt = parseIsoDate(iso);
    if (!dt) return null;
    const qStartMonth = Math.floor(dt.getUTCMonth() / 3) * 3;
    return formatIsoDate(new Date(Date.UTC(dt.getUTCFullYear(), qStartMonth, 0)));
  }

  function prevYearEnd(iso) {
    const dt = parseIsoDate(iso);
    if (!dt) return null;
    return `${dt.getUTCFullYear() - 1}-12-31`;
  }

  function lastDayOfMonthIso(ym) {
    const [y, m] = ym.split('-').map(Number);
    return formatIsoDate(new Date(Date.UTC(y, m, 0)));
  }

  function prevYearMonth(ym) {
    const [y, m] = ym.split('-').map(Number);
    if (m === 1) return `${y - 1}-12`;
    return `${y}-${String(m - 1).padStart(2, '0')}`;
  }

  function nextYearMonth(ym) {
    const [y, m] = ym.split('-').map(Number);
    if (m === 12) return `${y + 1}-01`;
    return `${y}-${String(m + 1).padStart(2, '0')}`;
  }

  // 二分查找：返回最后一个 <= target 的索引，找不到返回 -1
  function findLastIndexLE(dates, target) {
    let lo = 0, hi = dates.length - 1, ans = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (dates[mid] <= target) {
        ans = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    return ans;
  }

  // 二分查找：返回第一个 >= target 的索引，找不到返回 -1
  function findFirstIndexGE(dates, target) {
    let lo = 0, hi = dates.length - 1, ans = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (dates[mid] >= target) {
        ans = mid;
        hi = mid - 1;
      } else {
        lo = mid + 1;
      }
    }
    return ans;
  }

  function findExactIndex(dates, target) {
    let lo = 0, hi = dates.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (dates[mid] === target) return mid;
      if (dates[mid] < target) lo = mid + 1;
      else hi = mid - 1;
    }
    return -1;
  }

  function mean(arr) {
    if (!arr || arr.length === 0) return null;
    let s = 0;
    for (let i = 0; i < arr.length; i++) s += arr[i];
    return s / arr.length;
  }

  function sampleVariance(arr, m) {
    if (!arr || arr.length < 2) return null;
    const avg = m !== undefined ? m : mean(arr);
    let ss = 0;
    for (let i = 0; i < arr.length; i++) {
      const d = arr[i] - avg;
      ss += d * d;
    }
    return ss / (arr.length - 1);
  }

  function sampleStd(arr, m) {
    const v = sampleVariance(arr, m);
    return v === null ? null : Math.sqrt(Math.max(0, v));
  }


  // ==========================================================================
  // 序列清洗与频度可靠性验证
  // ==========================================================================
  function validateAndCleanSeries(rawRows, seriesType) {
    // seriesType: 'price' | 'return' | 'annual_rate'
    const issues = { invalidDates: 0, nonPositivePrices: 0, duplicates: 0, nonFinite: 0 };
    const map = new Map();
    for (let i = 0; i < (rawRows || []).length; i++) {
      const row = rawRows[i];
      const dtStr = Array.isArray(row) ? String(row[0] || '').trim() : String(row.date || '').trim();
      const valNum = Array.isArray(row) ? Number(row[1]) : Number(row.value);
      if (!parseIsoDate(dtStr)) {
        issues.invalidDates++;
        continue;
      }
      if (!Number.isFinite(valNum)) {
        issues.nonFinite++;
        continue;
      }
      if (seriesType === 'price' && valNum <= 0) {
        issues.nonPositivePrices++;
        continue;
      }
      if (map.has(dtStr)) {
        issues.duplicates++;
      }
      map.set(dtStr, valNum);
    }
    const dates = Array.from(map.keys()).sort();
    const values = dates.map(d => map.get(d));
    const freqInfo = assessDailyFrequency(dates);
    const monthEndMap = new Map();
    for (let i = 0; i < dates.length; i++) {
      monthEndMap.set(dates[i].slice(0, 7), { date: dates[i], value: values[i], index: i });
    }
    return {
      dates,
      values,
      map,
      monthEndMap,
      seriesType,
      issues,
      isReliableDaily: freqInfo.isReliableDaily,
      isReliableWeekly: freqInfo.isReliableWeekly,
      isReliableBiweekly: freqInfo.isReliableBiweekly,
      isReliableMonthly: freqInfo.isReliableMonthly,
      frequency: freqInfo.frequency,
      medianGapDays: freqInfo.medianGapDays,
      maxGapDays: freqInfo.maxGapDays
    };
  }

  function assessDailyFrequency(dates) {
    if (!dates || dates.length < 2) {
      return { isReliableDaily: false, isReliableWeekly: false, isReliableBiweekly: false, isReliableMonthly: false, frequency: 'irregular', medianGapDays: null, maxGapDays: null };
    }
    const gaps = [];
    let maxGap = 0;
    for (let i = 1; i < dates.length; i++) {
      const g = diffCalendarDays(dates[i - 1], dates[i]);
      if (g > 0) {
        gaps.push(g);
        if (g > maxGap) maxGap = g;
      }
    }
    if (gaps.length === 0) return { isReliableDaily: false, isReliableWeekly: false, isReliableBiweekly: false, isReliableMonthly: false, frequency: 'irregular', medianGapDays: null, maxGapDays: null };
    gaps.sort((a, b) => a - b);
    const mid = gaps.length >> 1;
    const medianGap = gaps.length % 2 === 1 ? gaps[mid] : (gaps[mid - 1] + gaps[mid]) / 2;
    const p90 = gaps[Math.min(gaps.length - 1, Math.floor(gaps.length * 0.9))];
    const isReliableDaily = medianGap <= 3 && p90 <= 5;
    const isReliableWeekly = !isReliableDaily && medianGap >= 4 && medianGap <= 10 && p90 <= 14;
    const isReliableBiweekly = !isReliableDaily && !isReliableWeekly && medianGap >= 11 && medianGap <= 18 && p90 <= 22;
    const isReliableMonthly = !isReliableDaily && !isReliableWeekly && !isReliableBiweekly && medianGap >= 25 && medianGap <= 35 && p90 <= 38;
    const frequency = isReliableDaily ? 'daily' : (isReliableWeekly ? 'weekly' : (isReliableBiweekly ? 'biweekly' : (isReliableMonthly ? 'monthly' : 'irregular')));
    return { isReliableDaily, isReliableWeekly, isReliableBiweekly, isReliableMonthly, frequency, medianGapDays: medianGap, maxGapDays: maxGap };
  }

  // Resolve end index at or before commonEnd (exact match first; in mixed-frequency month-end mode, use that month's true month-end or latest obs within 18 days)
  function resolveEndIndexAtOrBefore(series, commonEnd) {
    if (!series || !series.dates || series.dates.length === 0 || !commonEnd) return -1;
    const exact = findExactIndex(series.dates, commonEnd);
    if (exact >= 0) return exact;
    const ym = commonEnd.slice(0, 7);
    if (series.monthEndMap && series.monthEndMap.has(ym)) {
      const rec = series.monthEndMap.get(ym);
      if (rec && rec.date <= commonEnd && rec.index >= 0) return rec.index;
    }
    const le = findLastIndexLE(series.dates, commonEnd);
    if (le >= 0 && diffCalendarDays(series.dates[le], commonEnd) <= 18) {
      return le;
    }
    return -1;
  }

  function getSeriesValueAt(series, dateIso) {
    if (!series || !dateIso) return undefined;
    if (series.map && series.map.has(dateIso)) return series.map.get(dateIso);
    const ym = dateIso.slice(0, 7);
    if (series.dates && series.dates.length > 0) {
      const le = findLastIndexLE(series.dates, dateIso);
      if (le >= 0 && series.dates[le].slice(0, 7) === ym) {
        return series.values[le];
      }
    }
    if (series.monthEndMap) {
      const rec = series.monthEndMap.get(ym);
      if (rec) return rec.value;
    }
    return undefined;
  }

  // ==========================================================================
  // 真实月末判定（基于来源原始全历史）
  // ==========================================================================
  function extractOriginalMonthEnds(dates, values) {
    // 规则：
    // 1. 按自然月 YYYY-MM 分组，取该月最后一条真实观察。
    // 2. 若某月后面还有更晚自然月的观察，则该月最后一条观察必为该来源在该月的真实月末。
    // 3. 若某月是原始历史的最后一个月，仅当该观察日为该自然月最后 1 个工作日（即距自然月最后一日 <= 2 天且之后无工作日）时视为真实月末，否则为尾部残月。
    // 4. 对于原始历史首月，其月末仍可作为“下个月的基点”，但首月本身没有前月月末基点，故首月本身不算完整收益月（首月残月）。
    if (!dates || dates.length === 0) return { monthEnds: new Map(), orderedMonths: [] };
    const byMonth = new Map();
    for (let i = 0; i < dates.length; i++) {
      const ym = dates[i].slice(0, 7);
      byMonth.set(ym, { date: dates[i], value: values[i], index: i });
    }
    const orderedMonths = Array.from(byMonth.keys()).sort();
    const monthEnds = new Map();
    const lastYm = orderedMonths[orderedMonths.length - 1];
    for (let i = 0; i < orderedMonths.length; i++) {
      const ym = orderedMonths[i];
      const rec = byMonth.get(ym);
      let isTrueMonthEnd = true;
      if (ym === lastYm) {
        const calEnd = lastDayOfMonthIso(ym);
        const remDays = diffCalendarDays(rec.date, calEnd);
        // 检查 rec.date 到 calEnd 之间是否还有工作日（周一到周五）
        let hasLaterWeekday = false;
        for (let offset = 1; offset <= remDays; offset++) {
          const dt = parseIsoDate(addCalendarDays(rec.date, offset));
          const dow = dt.getUTCDay();
          if (dow !== 0 && dow !== 6) {
            hasLaterWeekday = true;
            break;
          }
        }
        isTrueMonthEnd = !hasLaterWeekday;
      }
      if (isTrueMonthEnd) {
        monthEnds.set(ym, rec);
      }
    }
    return { monthEnds, orderedMonths };
  }

  // 从价格序列提取落在 [windowStart, windowEnd] 内的完整月收益
  // 要求：前月真实月末基点 >= windowStart 且当月真实月末 <= windowEnd，且两月连续（prevYm === prevYearMonth(ym)）
  function extractCompleteMonthsFromPrice(series, windowStart, windowEnd) {
    const { monthEnds } = extractOriginalMonthEnds(series.dates, series.values);
    const months = [];
    const map = new Map();
    const sortedYms = Array.from(monthEnds.keys()).sort();
    for (let i = 0; i < sortedYms.length; i++) {
      const ym = sortedYms[i];
      const cur = monthEnds.get(ym);
      if (cur.date > windowEnd) continue;
      const pYm = prevYearMonth(ym);
      const prev = monthEnds.get(pYm);
      if (!prev) continue;
      if (prev.date < windowStart) continue;
      if (prev.value <= 0 || cur.value <= 0) continue;
      const ret = cur.value / prev.value - 1;
      const item = {
        ym,
        startDate: prev.date,
        endDate: cur.date,
        startVal: prev.value,
        endVal: cur.value,
        ret
      };
      months.push(item);
      map.set(ym, item);
    }
    return { months, map, monthEnds };
  }

  // 提取全部月度视图数据（含首尾残月标注，供热力图展示；残月不纳入统计）
  function extractHeatmapMonths(series, windowStart, windowEnd) {
    const { monthEnds } = extractOriginalMonthEnds(series.dates, series.values);
    const sIdx = findFirstIndexGE(series.dates, windowStart);
    const eIdx = findLastIndexLE(series.dates, windowEnd);
    if (sIdx < 0 || eIdx < 0 || sIdx > eIdx) return { cells: new Map(), completeMonths: [], years: [] };

    // 按月分组窗口内所有观察
    const winByMonth = new Map();
    for (let i = sIdx; i <= eIdx; i++) {
      const ym = series.dates[i].slice(0, 7);
      if (!winByMonth.has(ym)) winByMonth.set(ym, []);
      winByMonth.get(ym).push({ date: series.dates[i], value: series.values[i] });
    }
    const yms = Array.from(winByMonth.keys()).sort();
    const cells = new Map();
    const completeMonths = [];
    const yearsSet = new Set();

    for (const ym of yms) {
      yearsSet.add(ym.slice(0, 4));
      const pts = winByMonth.get(ym);
      const curEnd = monthEnds.get(ym);
      const pYm = prevYearMonth(ym);
      const prevEnd = monthEnds.get(pYm);
      const isComplete = Boolean(
        curEnd && curEnd.date <= windowEnd &&
        prevEnd && prevEnd.date >= windowStart
      );
      if (isComplete) {
        const ret = curEnd.value / prevEnd.value - 1;
        const item = { ym, ret, isPartial: false, startDate: prevEnd.date, endDate: curEnd.date };
        cells.set(ym, item);
        completeMonths.push(item);
      } else {
        // 残月：如有前月真实月末落在窗口内，以前月月末为基点，否则以当月窗口内首点为基点
        const base = (prevEnd && prevEnd.date >= windowStart) ? prevEnd : pts[0];
        const endPt = pts[pts.length - 1];
        const ret = (base && endPt && base.date < endPt.date && base.value > 0) ? (endPt.value / base.value - 1) : null;
        cells.set(ym, {
          ym,
          ret,
          isPartial: true,
          startDate: base ? base.date : null,
          endDate: endPt ? endPt.date : null
        });
      }
    }
    const years = Array.from(yearsSet).sort();
    return { cells, completeMonths, years };
  }

  // ==========================================================================
  // 回撤精确计算（含十进制浮点容差：同深度取最早谷底，谷底前同高峰取最近峰）
  // ==========================================================================
  function computeDrawdown(dates, values) {
    if (!dates || dates.length < 2) {
      return {
        maxDrawdown: null,
        peakDate: null,
        troughDate: null,
        recoveryDate: null,
        isUnrecovered: false,
        peakToTroughDays: null,
        troughToRecoveryDays: null,
        totalDrawdownDays: null,
        drawdownAtEnd: null,
        elapsedDrawdownDays: null,
        hasNegativeDrawdown: false,
        series: []
      };
    }

    let runPeak = values[0];
    let runPeakIdx = 0;
    let minDd = 0;
    let bestPeakIdx = -1;
    let bestTroughIdx = -1;
    const ddSeries = [];

    for (let i = 0; i < values.length; i++) {
      const p = values[i];
      // 同高峰取最近一次（处理十进制浮点舍入）
      if (p > runPeak * (1 + DD_TIE_EPS) || Math.abs(p - runPeak) <= Math.max(1, Math.abs(runPeak)) * DD_TIE_EPS) {
        if (p >= runPeak - Math.max(1, Math.abs(runPeak)) * DD_TIE_EPS) {
          runPeak = Math.max(runPeak, p);
          runPeakIdx = i;
        }
      }
      const dd = p / runPeak - 1;
      const cleanDd = Math.abs(dd) <= DD_TIE_EPS ? 0 : dd;
      ddSeries.push(cleanDd);

      // 同深度最大回撤取最早谷底：只有严格更深（超过容差）才更新
      if (cleanDd < minDd - DD_TIE_EPS) {
        minDd = cleanDd;
        bestPeakIdx = runPeakIdx;
        bestTroughIdx = i;
      }
    }

    const drawdownAtEnd = ddSeries[ddSeries.length - 1];
    if (minDd >= -EPS || bestTroughIdx < 0) {
      // 没有负回撤：不创造事件
      return {
        maxDrawdown: 0,
        peakDate: null,
        troughDate: null,
        recoveryDate: null,
        isUnrecovered: false,
        peakToTroughDays: null,
        troughToRecoveryDays: null,
        totalDrawdownDays: null,
        drawdownAtEnd: 0,
        elapsedDrawdownDays: null,
        hasNegativeDrawdown: false,
        series: ddSeries
      };
    }

    const peakVal = values[bestPeakIdx];
    const peakDate = dates[bestPeakIdx];
    const troughDate = dates[bestTroughIdx];
    const endDate = dates[dates.length - 1];

    // 修复日：谷底后区间内首次达到原峰日（处理浮点舍入）
    let recIdx = -1;
    for (let i = bestTroughIdx + 1; i < values.length; i++) {
      if (values[i] >= peakVal - Math.max(1, Math.abs(peakVal)) * DD_TIE_EPS) {
        recIdx = i;
        break;
      }
    }

    const peakToTroughDays = diffCalendarDays(peakDate, troughDate);
    if (recIdx >= 0) {
      const recoveryDate = dates[recIdx];
      const troughToRecoveryDays = diffCalendarDays(troughDate, recoveryDate);
      const totalDrawdownDays = diffCalendarDays(peakDate, recoveryDate);
      return {
        maxDrawdown: minDd,
        peakDate,
        troughDate,
        recoveryDate,
        isUnrecovered: false,
        peakToTroughDays,
        troughToRecoveryDays,
        totalDrawdownDays,
        drawdownAtEnd,
        elapsedDrawdownDays: totalDrawdownDays,
        hasNegativeDrawdown: true,
        series: ddSeries
      };
    } else {
      // 未修复：仅修复日显示“未修复”，修复日期与完成时长导出为空，已持续时间 = 峰值日至期末
      const elapsedDrawdownDays = diffCalendarDays(peakDate, endDate);
      return {
        maxDrawdown: minDd,
        peakDate,
        troughDate,
        recoveryDate: null,
        isUnrecovered: true,
        peakToTroughDays,
        troughToRecoveryDays: null,
        totalDrawdownDays: null,
        drawdownAtEnd,
        elapsedDrawdownDays,
        hasNegativeDrawdown: true,
        series: ddSeries
      };
    }
  }

  // ==========================================================================
  // 共同日期、区间起止解析与固定区间回报表
  // ==========================================================================
  function getCommonDates(seriesList) {
    if (!seriesList || seriesList.length === 0) return [];
    const anyMonthly = seriesList.some(s => !s.isReliableDaily);
    if (!anyMonthly) {
      let common = new Set(seriesList[0].dates);
      for (let i = 1; i < seriesList.length; i++) {
        const s = seriesList[i].map;
        const next = new Set();
        common.forEach(d => { if (s.has(d)) next.add(d); });
        common = next;
      }
      return Array.from(common).sort();
    }
    // Monthly or mixed daily+weekly/biweekly/monthly mode: align on common calendar months (YYYY-MM)
    let commonYms = new Set(seriesList[0].monthEndMap ? Array.from(seriesList[0].monthEndMap.keys()) : seriesList[0].dates.map(d => d.slice(0, 7)));
    for (let i = 1; i < seriesList.length; i++) {
      const ymMap = seriesList[i].monthEndMap;
      const next = new Set();
      commonYms.forEach(ym => { if (ymMap && ymMap.has(ym)) next.add(ym); });
      commonYms = next;
    }
    const sortedYms = Array.from(commonYms).sort();
    if (sortedYms.length === 0) return [];
    const out = sortedYms.map(ym => lastDayOfMonthIso(ym));
    // For the final common month, anchor to the earliest actual last observation date across series
    // so a trailing partial month (e.g. weekly fund ending Dec 18 vs daily fund Dec 24) aligns on Dec 18 rather than future Dec 31
    const lastYm = sortedYms[sortedYms.length - 1];
    let minLastDate = null;
    for (let i = 0; i < seriesList.length; i++) {
      const rec = seriesList[i].monthEndMap && seriesList[i].monthEndMap.get(lastYm);
      if (rec && rec.date) {
        if (!minLastDate || rec.date < minLastDate) minLastDate = rec.date;
      }
    }
    if (minLastDate && minLastDate < out[out.length - 1]) {
      out[out.length - 1] = minLastDate;
    }
    return out;
  }

  function getCommonAsOfDate(seriesList, maxDate) {
    const common = getCommonDates(seriesList);
    if (common.length === 0) return null;
    if (!maxDate) return common[common.length - 1];
    const idx = findLastIndexLE(common, maxDate);
    return idx >= 0 ? common[idx] : null;
  }

  function getTargetDateForPeriod(endDate, period) {
    switch (period) {
      case '1W': return addCalendarDays(endDate, -7);
      case 'MTD': return prevMonthEnd(endDate);
      case 'QTD': return prevQuarterEnd(endDate);
      case 'YTD': return prevYearEnd(endDate);
      case '1Y': return subtractCalendarYears(endDate, 1);
      case '3Y': return subtractCalendarYears(endDate, 3);
      case '5Y': return subtractCalendarYears(endDate, 5);
      case '10Y': return subtractCalendarYears(endDate, 10);
      case '20Y': return subtractCalendarYears(endDate, 20);
      case '30Y': return subtractCalendarYears(endDate, 30);
      default: return null;
    }
  }

  // 解析单只基金已核验的成立日（优先份额成立日，无份额成立日时才允许回退已核验基金成立日）
  function resolveVerifiedInceptionDate(fundMeta) {
    if (!fundMeta) return { date: null, scope: null, reason: '缺少官方核验成立日资料' };
    if (fundMeta.shareInceptionDate && parseIsoDate(fundMeta.shareInceptionDate)) {
      return { date: fundMeta.shareInceptionDate, scope: '份额成立日', reason: null };
    }
    if (fundMeta.fundInceptionDate && parseIsoDate(fundMeta.fundInceptionDate)) {
      return { date: fundMeta.fundInceptionDate, scope: '基金成立日', reason: null };
    }
    return { date: null, scope: null, reason: '未核验份额或基金成立日，不以首条行情替代' };
  }

  // 解析单只基金「成立以来 (SI)」基点索引：
  // 1) 若有官方核验成立日：优先精确匹配；若因 ETF 设立日至交易所上市首日存在短暂间隔（≤31个自然日），
  //    自动对齐至成立日后的首个真实交易日（如 SPY 1993-01-22 -> 1993-01-29、EFA 2001-08-14 -> 2001-08-27）；
  //    若行情首日显著晚于成立日（>31天），仍拒绝以截断历史替代。
  // 2) 若无官方成立日元数据（如用户导入的 Excel/CSV 基金），使用序列首条真实观察点。
  function resolveInceptionBaseIndex(fund) {
    const s = fund && fund.series;
    if (!s || !s.dates || s.dates.length < 2) {
      return { idx: -1, reason: '缺少有效历史观察序列', note: null };
    }
    const inc = resolveVerifiedInceptionDate(fund.meta);
    if (!inc.date) {
      return { idx: 0, reason: null, note: `未提供官方成立日，按序列首条真实观察 ${s.dates[0]} 起算` };
    }
    const exact = findExactIndex(s.dates, inc.date);
    if (exact >= 0) {
      return { idx: exact, reason: null, note: `${inc.scope} ${inc.date}` };
    }
    const ge = findFirstIndexGE(s.dates, inc.date);
    if (ge >= 0) {
      const lagDays = diffCalendarDays(inc.date, s.dates[ge]);
      if (lagDays >= 0 && lagDays <= 31) {
        return {
          idx: ge,
          reason: null,
          note: `官方${inc.scope} ${inc.date}，按首个真实交易日 ${s.dates[ge]} 起算（间隔 ${lagDays} 天）`
        };
      }
    }
    return {
      idx: 0,
      reason: null,
      note: `官方${inc.scope} ${inc.date} 早于可用净值起始日，按基金净值起始日 ${s.dates[0]} 起算`
    };
  }

  // 主图（累计图等）共同日期区间解析：超出共同历史时允许缩短并标注
  function resolveMainChartWindow(seriesList, period, customRange) {
    const commonDates = getCommonDates(seriesList);
    if (commonDates.length < 2) {
      return { dates: [], startDate: null, endDate: null, shortened: false, note: '所选基金缺少足够精确共同交易日' };
    }
    const maxEnd = commonDates[commonDates.length - 1];
    const minStart = commonDates[0];

    if (period === 'CUSTOM') {
      if (!customRange || !customRange.start || !customRange.end) {
        return { dates: [], startDate: null, endDate: null, shortened: false, note: '请先输入并应用自定义起止日期' };
      }
      const sIdx = findFirstIndexGE(commonDates, customRange.start);
      const eIdx = findLastIndexLE(commonDates, customRange.end);
      if (sIdx < 0 || eIdx < 0 || sIdx >= eIdx) {
        return { dates: [], startDate: null, endDate: null, shortened: false, note: '自定义区间内共同观察点不足2个' };
      }
      const sliced = commonDates.slice(sIdx, eIdx + 1);
      return {
        dates: sliced,
        startDate: sliced[0],
        endDate: sliced[sliced.length - 1],
        shortened: false,
        note: `自定义共同区间：${sliced[0]} 至 ${sliced[sliced.length - 1]}`
      };
    }

    if (period === 'SI') {
      return {
        dates: commonDates,
        startDate: minStart,
        endDate: maxEnd,
        shortened: false,
        note: `全部可比共同历史：${minStart} 至 ${maxEnd}`
      };
    }

    const target = getTargetDateForPeriod(maxEnd, period);
    const sIdx = findLastIndexLE(commonDates, target);
    if (sIdx < 0) {
      // 超出共同历史 -> 使用实际共同区间并明确标注缩短
      return {
        dates: commonDates,
        startDate: minStart,
        endDate: maxEnd,
        shortened: true,
        targetDate: target,
        note: `所选 ${period} 超出共同历史（目标基点 ${target}），已缩短至实际共同区间 ${minStart} 至 ${maxEnd}`
      };
    }
    const sliced = commonDates.slice(sIdx);
    return {
      dates: sliced,
      startDate: sliced[0],
      endDate: sliced[sliced.length - 1],
      shortened: false,
      targetDate: target,
      note: `${period} 精确共同区间：${sliced[0]} 至 ${sliced[sliced.length - 1]}`
    };
  }

  // 固定区间回报表计算（统一实际共同截止日、每只基金各自序列，不缩短）
  const FIXED_PERIOD_COLS = [
    { key: '1D', label: '1D', kind: '累计', annualized: false },
    { key: '1W', label: '1W', kind: '累计', annualized: false },
    { key: 'MTD', label: 'MTD', kind: '累计', annualized: false },
    { key: 'QTD', label: 'QTD', kind: '累计', annualized: false },
    { key: 'YTD', label: 'YTD', kind: '累计', annualized: false },
    { key: '1Y', label: '1Y', kind: '累计', annualized: false },
    { key: '3Y', label: '3Y', kind: '年化', annualized: true },
    { key: '5Y', label: '5Y', kind: '年化', annualized: true },
    { key: '10Y', label: '10Y', kind: '年化', annualized: true },
    { key: '20Y', label: '20Y', kind: '年化', annualized: true },
    { key: '30Y', label: '30Y', kind: '年化', annualized: true },
    { key: 'SI', label: 'Since Inception', kind: '年化', annualized: true }
  ];

  function computeFixedPeriodTable(funds) {
    const seriesList = funds.map(f => f.series);
    const commonEnd = getCommonAsOfDate(seriesList);
    if (!commonEnd) return { commonEnd: null, rows: [] };

    const rows = funds.map(fund => {
      const s = fund.series;
      const endIdx = resolveEndIndexAtOrBefore(s, commonEnd);
      const endVal = endIdx >= 0 ? s.values[endIdx] : null;
      const actualEndDate = endIdx >= 0 ? s.dates[endIdx] : commonEnd;
      const freqLabelZh = s.isReliableWeekly ? '周度' : (s.isReliableBiweekly ? '双周' : (s.isReliableMonthly ? '月度' : '非日度'));
      const cells = {};

      for (const col of FIXED_PERIOD_COLS) {
        if (endIdx < 0 || endVal === null) {
          cells[col.key] = { value: null, startDate: null, endDate: commonEnd, reason: '截止日无观察值' };
          continue;
        }
        if (col.key === '1D' && !s.isReliableDaily) {
          cells[col.key] = { value: null, startDate: null, endDate: actualEndDate, reason: `${freqLabelZh}净值数据，无日度收益（1D）` };
          continue;
        }
        if (col.key === '1W' && !s.isReliableDaily && !s.isReliableWeekly) {
          cells[col.key] = { value: null, startDate: null, endDate: actualEndDate, reason: `${freqLabelZh}净值数据，无周度收益（1W）` };
          continue;
        }
        let baseIdx = -1;
        let reason = null;
        if (col.key === '1D') {
          baseIdx = endIdx - 1;
          if (baseIdx < 0) reason = '缺少前一条观察记录';
        } else if (col.key === '1W' && s.isReliableWeekly) {
          baseIdx = endIdx - 1;
          if (baseIdx < 0) reason = '缺少前一周观察记录';
        } else if (col.key === 'SI') {
          const incRes = resolveInceptionBaseIndex(fund);
          baseIdx = incRes.idx;
          reason = incRes.reason;
        } else {
          const target = getTargetDateForPeriod(col.key === '1W' ? actualEndDate : commonEnd, col.key);
          baseIdx = findLastIndexLE(s.dates, target);
          if (baseIdx < 0) {
            reason = `历史不足：目标基点 ${target}，基金最早观察为 ${s.dates[0]}，不缩短`;
          }
        }

        if (baseIdx < 0 || baseIdx >= endIdx) {
          cells[col.key] = { value: null, startDate: null, endDate: actualEndDate, reason: reason || '有效基点不足' };
          continue;
        }
        const startDate = s.dates[baseIdx];
        const startVal = s.values[baseIdx];
        const cumRet = endVal / startVal - 1;
        const calDays = diffCalendarDays(startDate, actualEndDate);
        if (col.annualized) {
          if (calDays < 330) {
            cells[col.key] = { value: null, startDate, endDate: actualEndDate, reason: `跨度 ${calDays} 天不足 1 年，不外推年化` };
          } else {
            const cagr = Math.pow(1 + cumRet, CALENDAR_DAYS_PER_YEAR / calDays) - 1;
            cells[col.key] = { value: cagr, cumRet, startDate, endDate: actualEndDate, calDays, reason: null };
          }
        } else {
          cells[col.key] = { value: cumRet, cumRet, startDate, endDate: actualEndDate, calDays, reason: null };
        }
      }
      return { id: fund.id, ticker: fund.ticker, name: fund.name, cells };
    });

    return { commonEnd, rows };
  }

  // ==========================================================================
  // 独立风险矩阵单基金计算核心（严格执行第 4 节全部口径）
  // ==========================================================================
  function makeCell(val, formula, reason, extra) {
    return {
      value: (val !== undefined && val !== null && (typeof val !== 'number' || Number.isFinite(val))) ? val : null,
      formula: formula || '',
      reason: reason || null,
      ...(extra || {})
    };
  }

  // 解析独立风险矩阵单基金窗口（不缩短）
  function resolveRiskFundWindow(fund, commonEnd, period, customRange) {
    const s = fund.series;
    if (!commonEnd) return { ok: false, reason: '缺少共同截止日' };
    const endIdx = resolveEndIndexAtOrBefore(s, commonEnd);
    if (endIdx < 0) return { ok: false, reason: `基金在共同截止日 ${commonEnd} 附近无观察` };

    let startIdx = -1;
    let reason = null;
    if (period === 'CUSTOM') {
      if (!customRange || !customRange.start || !customRange.end) {
        return { ok: false, reason: '自定义日期未应用' };
      }
      // 自定义起始向后找首个真实观察，不向前借用
      startIdx = findFirstIndexGE(s.dates, customRange.start);
      if (startIdx < 0 || startIdx >= endIdx) {
        reason = `自定义区间 ${customRange.start} 至 ${commonEnd} 内不足 2 个真实观察`;
      }
    } else if (period === 'SI') {
      const incRes = resolveInceptionBaseIndex(fund);
      startIdx = incRes.idx;
      reason = incRes.reason;
    } else {
      const target = getTargetDateForPeriod(commonEnd, period);
      startIdx = findLastIndexLE(s.dates, target);
      if (startIdx < 0) {
        startIdx = 0;
        reason = `shortened_to_inception:${target}`;
      }
    }

    if (startIdx < 0 || startIdx >= endIdx) {
      return { ok: false, reason: (reason && !reason.startsWith('shortened_to_inception:')) ? reason : '有效观察不足' };
    }
    const shortenedToInception = Boolean(reason && reason.startsWith('shortened_to_inception:'));
    const requestedTarget = shortenedToInception ? reason.split(':')[1] : null;
    return {
      ok: true,
      startIdx,
      endIdx,
      startDate: s.dates[startIdx],
      endDate: s.dates[endIdx],
      shortenedToInception,
      requestedTarget,
      dates: s.dates.slice(startIdx, endIdx + 1),
      values: s.values.slice(startIdx, endIdx + 1)
    };
  }

  // 构建 RF 在基金观察区间上的日收益与完整月收益
  function buildRfForWindow(rfConfig, fundDates, fundCompleteMonths, fundCurrency) {
    // rfConfig:
    //   { mode: 'fixed', annualRate: 0.04 }
    //   { mode: 'series', seriesObj: { id, ticker, currency, seriesType: 'annual_rate'|'price'|'return', series } }
    const nRet = fundDates.length - 1;
    if (!rfConfig) {
      return { dailyOk: false, dailyReason: '未配置无风险参考', dailyReturns: null, totalReturn: null, monthlyMap: new Map(), monthlyReason: '未配置无风险参考' };
    }

    if (rfConfig.mode === 'fixed') {
      const rAnn = Number(rfConfig.annualRate);
      if (!Number.isFinite(rAnn) || rAnn <= -1) {
        return { dailyOk: false, dailyReason: '固定无风险年利率无效', dailyReturns: null, totalReturn: null, monthlyMap: new Map(), monthlyReason: '固定无风险年利率无效' };
      }
      const rDaily = Math.pow(1 + rAnn, 1 / TRADING_DAYS_PER_YEAR) - 1;
      const dailyReturns = new Array(nRet).fill(rDaily);
      const fundFreqCheck = assessDailyFrequency(fundDates);
      const totalCalDays = fundDates.length >= 2 ? diffCalendarDays(fundDates[0], fundDates[fundDates.length - 1]) : 0;
      const totalReturn = fundFreqCheck.isReliableDaily
        ? (Math.pow(1 + rDaily, nRet) - 1)
        : (Math.pow(1 + rAnn, totalCalDays / CALENDAR_DAYS_PER_YEAR) - 1);
      // 完整月 RF 收益：日频按观察步数复合，周/双周/月频按真实自然日跨度复合
      const monthlyMap = new Map();
      for (const m of fundCompleteMonths) {
        const sIdx = findExactIndex(fundDates, m.startDate);
        const eIdx = findExactIndex(fundDates, m.endDate);
        if (sIdx >= 0 && eIdx > sIdx) {
          if (fundFreqCheck.isReliableDaily) {
            const steps = eIdx - sIdx;
            monthlyMap.set(m.ym, Math.pow(1 + rDaily, steps) - 1);
          } else {
            const md = diffCalendarDays(m.startDate, m.endDate);
            monthlyMap.set(m.ym, Math.pow(1 + rAnn, md / CALENDAR_DAYS_PER_YEAR) - 1);
          }
        }
      }
      return {
        dailyOk: true,
        dailyReason: null,
        dailyReturns,
        totalReturn,
        monthlyMap,
        monthlyReason: null,
        label: `固定年利率 ${(rAnn * 100).toFixed(2)}%`
      };
    }

    // 序列型 RF
    const rfObj = rfConfig.seriesObj;
    if (!rfObj || !rfObj.series || rfObj.series.dates.length < 2) {
      return { dailyOk: false, dailyReason: '所选无风险参考序列数据不可用（不回退固定RF）', dailyReturns: null, totalReturn: null, monthlyMap: new Map(), monthlyReason: '所选无风险参考序列数据不可用' };
    }
    if (rfObj.currency && fundCurrency && rfObj.currency !== fundCurrency) {
      const msg = `币种不匹配：基金为 ${fundCurrency}，无风险参考为 ${rfObj.currency}，不自动换汇`;
      return { dailyOk: false, dailyReason: msg, dailyReturns: null, totalReturn: null, monthlyMap: new Map(), monthlyReason: msg };
    }

    const rs = rfObj.series;
    if (rfObj.seriesType === 'annual_rate') {
      // 有效年利率序列：必须为明确可靠日频；每个区间 (t-1 -> t) 使用起点 t-1 已知的真实利率
      if (!rs.isReliableDaily) {
        const msg = '有效年利率序列非可靠日频，不能用于日频无风险计算（不回退固定RF）';
        return { dailyOk: false, dailyReason: msg, dailyReturns: null, totalReturn: null, monthlyMap: new Map(), monthlyReason: msg };
      }
      const dailyReturns = [];
      let missingStartRate = null;
      let compound = 1;
      for (let i = 1; i < fundDates.length; i++) {
        const startDt = fundDates[i - 1];
        if (!rs.map.has(startDt)) {
          missingStartRate = startDt;
          break;
        }
        // Yahoo ^IRX 单位为百分点（如 4.50 表示 4.50%）；导入小数或百分点由 scaleFactor 统一为小数
        const rawRate = rs.map.get(startDt) * (rfObj.rateScale || 1);
        if (!Number.isFinite(rawRate) || rawRate <= -1) {
          missingStartRate = startDt;
          break;
        }
        const rDay = Math.pow(1 + rawRate, 1 / TRADING_DAYS_PER_YEAR) - 1;
        dailyReturns.push(rDay);
        compound *= (1 + rDay);
      }

      // 完整月统计：某一完整月缺起点利率就排除该月，不一刀切抹掉其他有效月
      const monthlyMap = new Map();
      for (const m of fundCompleteMonths) {
        const sIdx = findExactIndex(fundDates, m.startDate);
        const eIdx = findExactIndex(fundDates, m.endDate);
        if (sIdx < 0 || eIdx <= sIdx) continue;
        let okMonth = true;
        let mComp = 1;
        for (let k = sIdx + 1; k <= eIdx; k++) {
          const dtStart = fundDates[k - 1];
          if (!rs.map.has(dtStart)) { okMonth = false; break; }
          const rawRate = rs.map.get(dtStart) * (rfObj.rateScale || 1);
          if (!Number.isFinite(rawRate) || rawRate <= -1) { okMonth = false; break; }
          mComp *= Math.pow(1 + rawRate, 1 / TRADING_DAYS_PER_YEAR);
        }
        if (okMonth) {
          monthlyMap.set(m.ym, mComp - 1);
        }
      }

      if (missingStartRate !== null) {
        return {
          dailyOk: false,
          dailyReason: `有效年利率序列在区间起点 ${missingStartRate} 缺失真实利率，停算日频/累计 RF（不回退固定RF）`,
          dailyReturns: null,
          totalReturn: null,
          monthlyMap,
          monthlyReason: monthlyMap.size === 0 ? '所有完整月均存在起点利率缺失' : null,
          label: rfObj.ticker
        };
      }
      return {
        dailyOk: true,
        dailyReason: null,
        dailyReturns,
        totalReturn: compound - 1,
        monthlyMap,
        monthlyReason: null,
        label: rfObj.ticker
      };
    }

    if (rfObj.seriesType === 'price') {
      // 价格型 RF（如 BIL ETF 代理）：完整月可独立计算；日频需可靠日频且精确覆盖
      const rfMonths = extractCompleteMonthsFromPrice(rs, addCalendarDays(fundDates[0], -18), addCalendarDays(fundDates[fundDates.length - 1], 18));
      const monthlyMap = new Map();
      for (const m of fundCompleteMonths) {
        const rm = rfMonths.map.get(m.ym);
        if (rm) {
          monthlyMap.set(m.ym, rm.ret);
        }
      }
      if (!rs.isReliableDaily) {
        return {
          dailyOk: false,
          dailyReason: '价格型无风险序列非可靠日频，不冒充日频（完整月已独立统计）',
          dailyReturns: null,
          totalReturn: null,
          monthlyMap,
          monthlyReason: monthlyMap.size === 0 ? '无精确端点匹配的完整月' : null,
          label: rfObj.ticker
        };
      }
      // 检查精确覆盖全部基金观察日
      let missingDt = null;
      const dailyReturns = [];
      for (let i = 0; i < fundDates.length; i++) {
        if (!rs.map.has(fundDates[i])) { missingDt = fundDates[i]; break; }
        if (i > 0) {
          dailyReturns.push(rs.map.get(fundDates[i]) / rs.map.get(fundDates[i - 1]) - 1);
        }
      }
      if (missingDt !== null) {
        return {
          dailyOk: false,
          dailyReason: `价格型 RF 在 ${missingDt} 缺失观察，无法精确配对日频（不回退固定RF）`,
          dailyReturns: null,
          totalReturn: null,
          monthlyMap,
          monthlyReason: monthlyMap.size === 0 ? '无精确端点匹配的完整月' : null,
          label: rfObj.ticker
        };
      }
      const totalReturn = rs.map.get(fundDates[fundDates.length - 1]) / rs.map.get(fundDates[0]) - 1;
      return {
        dailyOk: true,
        dailyReason: null,
        dailyReturns,
        totalReturn,
        monthlyMap,
        monthlyReason: null,
        label: rfObj.ticker
      };
    }

    if (rfObj.seriesType === 'return') {
      // 期间收益型 RF（如日收益或月收益序列）
      const monthlyMap = new Map();
      if (!rs.isReliableDaily) {
        // 可能是月频期间收益：仅当精确匹配完整月终点日期时纳入
        for (const m of fundCompleteMonths) {
          if (rs.map.has(m.endDate)) {
            monthlyMap.set(m.ym, rs.map.get(m.endDate));
          }
        }
        return {
          dailyOk: false,
          dailyReason: '期间收益型 RF 非可靠日频，不冒充日频（完整月已独立统计）',
          dailyReturns: null,
          totalReturn: null,
          monthlyMap,
          monthlyReason: monthlyMap.size === 0 ? '无匹配完整月期间收益' : null,
          label: rfObj.ticker
        };
      }
      const dailyReturns = [];
      let comp = 1;
      let missingDt = null;
      for (let i = 1; i < fundDates.length; i++) {
        if (!rs.map.has(fundDates[i])) { missingDt = fundDates[i]; break; }
        const r = rs.map.get(fundDates[i]);
        dailyReturns.push(r);
        comp *= (1 + r);
      }
      const fundFreqCheckRet = assessDailyFrequency(fundDates);
      for (const m of fundCompleteMonths) {
        if (fundFreqCheckRet.isReliableDaily) {
          const sIdx = findExactIndex(fundDates, m.startDate);
          const eIdx = findExactIndex(fundDates, m.endDate);
          if (sIdx < 0 || eIdx <= sIdx) continue;
          let ok = true, mc = 1;
          for (let k = sIdx + 1; k <= eIdx; k++) {
            if (!rs.map.has(fundDates[k])) { ok = false; break; }
            mc *= (1 + rs.map.get(fundDates[k]));
          }
          if (ok) monthlyMap.set(m.ym, mc - 1);
        } else {
          let mc = 1, cnt = 0;
          for (let k = 0; k < rs.dates.length; k++) {
            const d = rs.dates[k];
            if (d.slice(0, 7) === m.ym) {
              mc *= (1 + rs.values[k]);
              cnt++;
            }
          }
          if (cnt >= 15) monthlyMap.set(m.ym, mc - 1);
        }
      }
      if (missingDt !== null) {
        return {
          dailyOk: false,
          dailyReason: `期间收益型 RF 在 ${missingDt} 缺失观察`,
          dailyReturns: null,
          totalReturn: null,
          monthlyMap,
          monthlyReason: null,
          label: rfObj.ticker
        };
      }
      return { dailyOk: true, dailyReason: null, dailyReturns, totalReturn: comp - 1, monthlyMap, monthlyReason: null, label: rfObj.ticker };
    }

    return { dailyOk: false, dailyReason: '不支持的无风险序列类型', dailyReturns: null, totalReturn: null, monthlyMap: new Map(), monthlyReason: '不支持的无风险序列类型' };
  }

  // 主计算函数：计算单只基金全部 47 项机构级风险与回报指标（日度/月度频率自适应）

  function buildRfPriceSeries(rfConfig, refDates) {
    if (!rfConfig) return null;
    const wrapPrice = (rows, label) => {
      if (!rows || rows.length < 2) return null;
      const cleaned = validateAndCleanSeries(rows, 'price');
      if (!cleaned || !cleaned.dates || cleaned.dates.length < 2) return null;
      cleaned.label = label;
      return cleaned;
    };
    if (rfConfig.mode === 'fixed') {
      const rAnn = Number(rfConfig.annualRate);
      if (!Number.isFinite(rAnn) || rAnn <= -1) return null;
      const dates = (refDates && refDates.length >= 2) ? refDates.slice() : null;
      if (!dates) return null;
      const d0 = dates[0];
      const rows = dates.map(d => [d, 100 * Math.pow(1 + rAnn, diffCalendarDays(d0, d) / CALENDAR_DAYS_PER_YEAR)]);
      return wrapPrice(rows, `RF (${(rAnn * 100).toFixed(2)}%)`);
    }
    const rfObj = rfConfig.seriesObj;
    if (!rfObj || !rfObj.series || !rfObj.series.dates || rfObj.series.dates.length < 2) return null;
    const s = rfObj.series;
    if (rfObj.seriesType === 'price') {
      const out = Object.assign({}, s);
      out.label = `RF (${rfObj.ticker || 'BIL'})`;
      return out;
    }
    if (rfObj.seriesType === 'return') {
      const rows = [[s.dates[0], 100]];
      for (let i = 1; i < s.dates.length; i++) {
        const r = Number(s.values[i]);
        const prev = rows[i - 1][1];
        rows.push([s.dates[i], Number.isFinite(r) ? prev * (1 + r) : prev]);
      }
      return wrapPrice(rows, `RF (${rfObj.id === 'FF_RF_DAILY' ? 'Fama-French' : (rfObj.ticker || 'RF')})`);
    }
    if (rfObj.seriesType === 'annual_rate') {
      const scale = Number(rfObj.rateScale) || 100;
      const rows = [[s.dates[0], 100]];
      for (let i = 1; i < s.dates.length; i++) {
        const dtDays = Math.max(0, diffCalendarDays(s.dates[i - 1], s.dates[i]));
        const rAnn = Number(s.values[i - 1]) / scale;
        const prev = rows[i - 1][1];
        rows.push([s.dates[i], Number.isFinite(rAnn) && rAnn > -1 ? prev * Math.pow(1 + rAnn, dtDays / CALENDAR_DAYS_PER_YEAR) : prev]);
      }
      return wrapPrice(rows, `RF (${rfObj.ticker || '^IRX'})`);
    }
    return null;
  }

  function computeRiskMatrixForFund(fund, commonEnd, period, customRange, benchObj, rfConfig, marConfig) {
    const cells = {};
    const setEmptyAll = (reason) => {
      for (const r of ALL_RISK_ROWS) cells[r.key] = makeCell(null, '', reason);
      return cells;
    };

    const win = resolveRiskFundWindow(fund, commonEnd, period, customRange);
    if (!win.ok) return setEmptyAll(win.reason);
    cells.__windowMeta = {
      shortenedToInception: Boolean(win.shortenedToInception),
      startDate: win.startDate,
      endDate: win.endDate,
      requestedTarget: win.requestedTarget || null,
      period
    };

    const fDates = win.dates;
    const fVals = win.values;
    const nObs = fDates.length - 1;
    const calDays = diffCalendarDays(win.startDate, win.endDate);
    const spanStr = `${win.startDate} ~ ${win.endDate}`;
    const fundReliableDaily = fund.series.isReliableDaily;
    const fundReliableWeekly = Boolean(fund.series.isReliableWeekly);
    const fundReliableBiweekly = Boolean(fund.series.isReliableBiweekly);
    const fundReliableMonthly = Boolean(fund.series.isReliableMonthly);
    const annEligible = (calDays >= 365 && nObs >= 200 && fundReliableDaily)
      || (calDays >= 340 && nObs >= 45 && fundReliableWeekly)
      || (calDays >= 335 && nObs >= 22 && fundReliableBiweekly)
      || (calDays >= 330 && nObs >= 12 && fundReliableMonthly);
    const annIneligibleReason = (!fundReliableDaily && !fundReliableWeekly && !fundReliableBiweekly && !fundReliableMonthly)
      ? '基金序列非可靠日频/周频/双周/月频，不外推年化'
      : (calDays < 330
          ? `实际跨度 ${calDays} 天不足 1 年，不外推年化`
          : `收益观察数 ${nObs} 不足，不外推年化`);

    // 1. 净值曲线级指标（总回报、CAGR、最大回撤、Ulcer Index、水下时间占比）
    const fundTotalReturn = fVals[fVals.length - 1] / fVals[0] - 1;
    const fundCagr = annEligible ? (Math.pow(1 + fundTotalReturn, CALENDAR_DAYS_PER_YEAR / calDays) - 1) : null;
    const fDD = computeDrawdown(fDates, fVals);

    let sumDdSq = 0, uwCount = 0, runPeak = fVals[0];
    for (let i = 0; i < fVals.length; i++) {
      if (fVals[i] > runPeak) runPeak = fVals[i];
      const dd = fVals[i] / runPeak - 1;
      sumDdSq += dd * dd;
      if (dd < -1e-12) uwCount++;
    }
    const ulcerIdx = fVals.length > 0 ? Math.sqrt(sumDdSq / fVals.length) : null;
    const pctUnderwater = fVals.length > 0 ? (uwCount / fVals.length) : null;

    let calmarRatio = null, calmarReason = null;
    if (!annEligible) calmarReason = annIneligibleReason;
    else if (!fDD.hasNegativeDrawdown || Math.abs(fDD.maxDrawdown) <= EPS) calmarReason = '区间内无负回撤或最大回撤接近零（≤1e-14），卡玛比率无定义';
    else calmarRatio = fundCagr / Math.abs(fDD.maxDrawdown);

    // 2. 完整自然月收益序列与无风险利率 RF
    const fMonthRes = extractCompleteMonthsFromPrice(fund.series, win.startDate, win.endDate);
    const fMonths = fMonthRes.months;
    const fMonthRets = fMonths.map(m => m.ret);
    const fPosMonths = fMonthRets.filter(r => r > 0);
    const fNegMonths = fMonthRets.filter(r => r < 0);
    const nMo = fMonthRets.length;
    const noFundMonthsReason = nMo === 0 ? '区间内无完整自然月' : null;

    const rf = buildRfForWindow(rfConfig, fDates, fMonths, fund.currency);
    let rfTotalReturn = rf.dailyOk ? rf.totalReturn : null;
    if (rfTotalReturn === null && rf.monthlyMap && fMonths.length >= 1) {
      let comp = 1, matched = 0;
      for (const fm of fMonths) {
        if (rf.monthlyMap.has(fm.ym)) { comp *= (1 + rf.monthlyMap.get(fm.ym)); matched++; }
      }
      if (matched === fMonths.length && matched > 0) rfTotalReturn = comp - 1;
    }
    const rfCagr = (annEligible && rfTotalReturn !== null && (1 + rfTotalReturn) > 0)
      ? (Math.pow(1 + rfTotalReturn, CALENDAR_DAYS_PER_YEAR / calDays) - 1)
      : null;

    // 3. 业绩基准校验、完整月配对与基准 CAGR
    let benchDisabledReason = null;
    if (!benchObj) benchDisabledReason = '未选择业绩基准';
    else if (benchObj.seriesType === 'annual_rate') benchDisabledReason = '有效年利率序列不能直接用作价格型业绩基准';
    else if (!benchObj.series || benchObj.series.dates.length < 2) benchDisabledReason = '所选基准数据不可用';
    else if (benchObj.currency && fund.currency && benchObj.currency !== fund.currency) {
      benchDisabledReason = `币种不匹配：基金为 ${fund.currency}，基准为 ${benchObj.currency}，不能静默比较`;
    }

    const benchPairedMonths = [];
    let benchTotalReturn = null, benchCagr = null;
    let benchDailyReason = benchDisabledReason;
    if (!benchDisabledReason) {
      const bs = benchObj.series;
      const bMonthRes = extractCompleteMonthsFromPrice(bs, addCalendarDays(win.startDate, -18), addCalendarDays(win.endDate, 18));
      for (const fm of fMonths) {
        const bm = bMonthRes.map.get(fm.ym);
        if (bm) benchPairedMonths.push({ ym: fm.ym, fRet: fm.ret, bRet: bm.ret });
      }

      const bStartIdx = findExactIndex(bs.dates, win.startDate);
      const bEndIdx = findExactIndex(bs.dates, win.endDate);
      if (bStartIdx >= 0 && bEndIdx >= 0) {
        benchTotalReturn = bs.values[bEndIdx] / bs.values[bStartIdx] - 1;
        let allPaired = true;
        for (let i = 0; i < fDates.length; i++) {
          if (!bs.map.has(fDates[i])) {
            allPaired = false;
            benchDailyReason = `配对日频内部缺失：基准在 ${fDates[i]} 无真实观察，停算配对日频与年化指标`;
            break;
          }
        }
        if (allPaired && annEligible && bs.isReliableDaily) {
          benchCagr = Math.pow(1 + benchTotalReturn, CALENDAR_DAYS_PER_YEAR / calDays) - 1;
          benchDailyReason = null;
        }
      } else {
        benchDailyReason = `基准未覆盖基金精确起止日（基金 ${win.startDate}~${win.endDate}，基准 ${bs.dates[0]}~${bs.dates[bs.dates.length - 1]}），不截短`;
      }

      // 完整月基准总收益与 CAGR 回退（适用于月度基金或跨市场节假日差异的日度基金）
      if (benchPairedMonths.length === fMonths.length && fMonths.length > 0) {
        if (benchTotalReturn === null) {
          let compB = 1;
          for (const p of benchPairedMonths) compB *= (1 + p.bRet);
          benchTotalReturn = compB - 1;
        }
        if (benchCagr === null && annEligible && benchTotalReturn !== null && (1 + benchTotalReturn) > 0) {
          benchCagr = Math.pow(1 + benchTotalReturn, CALENDAR_DAYS_PER_YEAR / calDays) - 1;
        }
      }
    }

    // 4. 上涨 / 下跌捕获率（基于完整配对月）
    const upPairs = benchPairedMonths.filter(x => x.bRet > 0);
    const downPairs = benchPairedMonths.filter(x => x.bRet < 0);
    function calcCapture(pairs, label) {
      if (benchDisabledReason) return { value: null, reason: benchDisabledReason };
      if (!pairs.length) return { value: null, reason: `窗口内无基准${label}完整配对月` };
      let fComp = 1, bComp = 1;
      for (const p of pairs) { fComp *= (1 + p.fRet); bComp *= (1 + p.bRet); }
      if (fComp <= 0 || bComp <= 0) return { value: null, reason: `${label}月条件复合净值非正，无法几何年化` };
      const fGeo = Math.pow(fComp, 12 / pairs.length) - 1;
      const bGeo = Math.pow(bComp, 12 / pairs.length) - 1;
      if (Math.abs(bGeo) <= EPS) return { value: null, reason: `基准${label}月条件年化收益接近零（≤1e-14）` };
      return { value: fGeo / bGeo, reason: null };
    }
    const upCap = calcCapture(upPairs, '上涨');
    const downCap = calcCapture(downPairs, '下跌');
    let capRatio = null, capRatioReason = null;
    if (upCap.value === null) capRatioReason = upCap.reason;
    else if (downCap.value === null) capRatioReason = downCap.reason;
    else if (Math.abs(downCap.value) <= EPS) capRatioReason = 'Downside Capture is near zero';
    else capRatio = upCap.value / downCap.value;

    // 5. 连涨/连跌月数 & 正收益日历年占比
    let maxWinSt = 0, curWinSt = 0, maxLossSt = 0, curLossSt = 0;
    for (let i = 0; i < nMo; i++) {
      const mr = fMonthRets[i];
      if (mr > 0) { curWinSt++; curLossSt = 0; if (curWinSt > maxWinSt) maxWinSt = curWinSt; }
      else if (mr < 0) { curLossSt++; curWinSt = 0; if (curLossSt > maxLossSt) maxLossSt = curLossSt; }
      else { curWinSt = 0; curLossSt = 0; }
    }
    const streakReason = nMo === 0 ? 'No complete calendar months in window' : null;

    const yrBuckets = new Map();
    for (let i = 0; i < fDates.length; i++) {
      const yr = fDates[i].slice(0, 4);
      if (!yrBuckets.has(yr)) yrBuckets.set(yr, { first: fVals[i], last: fVals[i], cnt: 1 });
      else { const b = yrBuckets.get(yr); b.last = fVals[i]; b.cnt++; }
    }
    let posYrCnt = 0, totYrCnt = 0;
    const yrsSorted = Array.from(yrBuckets.keys()).sort();
    for (let yi = 0; yi < yrsSorted.length; yi++) {
      const b = yrBuckets.get(yrsSorted[yi]);
      if (b.cnt < (fundReliableMonthly ? 6 : 20)) continue;
      const baseVal = yi > 0 ? yrBuckets.get(yrsSorted[yi - 1]).last : b.first;
      if (baseVal > 0) {
        totYrCnt++;
        if (b.last / baseVal - 1 > 0) posYrCnt++;
      }
    }
    const pctPosYrs = totYrCnt > 0 ? (posYrCnt / totYrCnt) : null;
    const posYrReason = totYrCnt === 0 ? 'No calendar years with sufficient observations in window' : null;

    // 6. 机构级月频风险、比率与回归指标（√12 / ×12，与 Morningstar/Bloomberg 口径对齐）
    const SQRT_12 = Math.sqrt(12);
    const quantileSorted = (arr, q) => {
      if (!arr.length) return null;
      const pos = (arr.length - 1) * q;
      const lo = Math.floor(pos), hi = Math.ceil(pos);
      return lo === hi ? arr[lo] : arr[lo] + (arr[hi] - arr[lo]) * (pos - lo);
    };
    const moMin6Reason = nMo < 6 ? `Requires at least 6 complete months (currently ${nMo})` : null;
    const moMin12Reason = nMo < 12 ? `Requires at least 12 complete months (currently ${nMo})` : null;

    const moStd = nMo >= 6 ? sampleStd(fMonthRets) : null;
    const moAnnVol = moStd !== null ? moStd * SQRT_12 : null;
    let moDdAnn = null;
    if (nMo >= 6) {
      let sumNegSq = 0;
      for (let i = 0; i < nMo; i++) if (fMonthRets[i] < 0) sumNegSq += fMonthRets[i] * fMonthRets[i];
      moDdAnn = Math.sqrt(sumNegSq / nMo) * SQRT_12;
    }

    const moExcessArr = [];
    for (const fm of fMonths) {
      if (rf.monthlyMap && rf.monthlyMap.has(fm.ym)) moExcessArr.push(fm.ret - rf.monthlyMap.get(fm.ym));
    }
    let moSharpe = null, moSharpeReason = null;
    if (moExcessArr.length < 6) {
      moSharpeReason = rf.monthlyReason || `Requires at least 6 RF-paired complete months (currently ${moExcessArr.length})`;
    } else {
      const exSd = sampleStd(moExcessArr);
      if (exSd === null || exSd <= EPS) moSharpeReason = 'Monthly excess return volatility is near zero';
      else moSharpe = (mean(moExcessArr) / exSd) * SQRT_12;
    }

    let moSortino = null, moSortinoReason = moMin6Reason;
    if (!moSortinoReason) {
      const moMean = mean(fMonthRets);
      if (moDdAnn === null || moDdAnn <= EPS) moSortinoReason = 'No negative complete months in window (downside deviation = 0)';
      else moSortino = (moMean * 12) / moDdAnn;
    }

    let moSumPos = 0, moSumNegAbs = 0;
    for (let i = 0; i < nMo; i++) {
      if (fMonthRets[i] > 0) moSumPos += fMonthRets[i];
      else if (fMonthRets[i] < 0) moSumNegAbs += Math.abs(fMonthRets[i]);
    }
    const moOmega = (nMo >= 6 && moSumNegAbs > EPS) ? (moSumPos / moSumNegAbs) : null;
    const moOmegaReason = nMo < 6 ? moMin6Reason : (moSumNegAbs <= EPS ? 'No negative complete months in window' : null);

    const sortedMo = fMonthRets.slice().sort((a, b) => a - b);
    const moVar95 = nMo >= 12 ? quantileSorted(sortedMo, 0.05) : null;
    let moCvar95 = null;
    if (moVar95 !== null) {
      const tMo = sortedMo.filter(r => r <= moVar95);
      moCvar95 = tMo.length > 0 ? mean(tMo) : moVar95;
    }

    let moSkew = null, moKurt = null;
    const moMomReason = nMo < 12 ? moMin12Reason : ((moStd === null || moStd <= EPS) ? 'Zero monthly volatility' : null);
    if (!moMomReason) {
      const moMean = mean(fMonthRets);
      let m3 = 0, m4 = 0;
      for (let i = 0; i < nMo; i++) {
        const z = (fMonthRets[i] - moMean) / moStd;
        const z2 = z * z;
        m3 += z2 * z;
        m4 += z2 * z2;
      }
      moSkew = (nMo / ((nMo - 1) * (nMo - 2))) * m3;
      moKurt = (nMo * (nMo + 1)) / ((nMo - 1) * (nMo - 2) * (nMo - 3)) * m4
        - (3 * (nMo - 1) * (nMo - 1)) / ((nMo - 2) * (nMo - 3));
    }

    const moHit = nMo > 0 ? (fPosMonths.length / nMo) : null;
    let moWL = null, moWLReason = nMo === 0 ? 'No complete months in window' : null;
    if (!moWLReason) {
      if (fPosMonths.length === 0 || fNegMonths.length === 0) moWLReason = 'Requires both positive and negative complete months';
      else {
        const mn = Math.abs(mean(fNegMonths));
        moWL = mn > EPS ? (mean(fPosMonths) / mn) : null;
      }
    }

    const nBm = benchPairedMonths.length;
    const bmMin6Reason = benchDisabledReason || (nBm < 6 ? `Requires at least 6 benchmark-paired complete months (currently ${nBm})` : null);
    let moTeAnn = null, moIr = null, moIrReason = bmMin6Reason;
    let moBeta = null, moCorr = null, moR2 = null, moAlphaAnn = null, moAlphaReason = bmMin6Reason;
    let moBullBeta = null, moBullReason = benchDisabledReason, moBearBeta = null, moBearReason = benchDisabledReason;
    let moBatting = null, moBattingReason = benchDisabledReason || (nBm === 0 ? 'No benchmark-paired complete months' : null);

    if (nBm > 0) {
      let beatCnt = 0;
      for (const p of benchPairedMonths) if (p.fRet > p.bRet) beatCnt++;
      moBatting = beatCnt / nBm;
    }

    if (!bmMin6Reason) {
      const fArr = benchPairedMonths.map(p => p.fRet);
      const bArr = benchPairedMonths.map(p => p.bRet);
      const actArr = benchPairedMonths.map(p => p.fRet - p.bRet);
      const actSd = sampleStd(actArr);
      if (actSd !== null) {
        moTeAnn = actSd * SQRT_12;
        if (actSd > EPS) moIr = (mean(actArr) / actSd) * SQRT_12;
        else moIrReason = 'Monthly tracking error is near zero';
      }
      const mf = mean(fArr), mb = mean(bArr);
      let cov = 0, vf = 0, vb = 0;
      for (let i = 0; i < nBm; i++) {
        const df = fArr[i] - mf, db = bArr[i] - mb;
        cov += df * db; vf += df * df; vb += db * db;
      }
      if (vb > EPS) moBeta = cov / vb;
      if (vf > EPS && vb > EPS) {
        moCorr = cov / Math.sqrt(vf * vb);
        moR2 = moCorr * moCorr;
      }

      const capmPairs = [];
      for (const p of benchPairedMonths) {
        if (rf.monthlyMap && rf.monthlyMap.has(p.ym)) {
          const rfM = rf.monthlyMap.get(p.ym);
          capmPairs.push({ fx: p.fRet - rfM, bx: p.bRet - rfM });
        }
      }
      if (capmPairs.length < 6) {
        moAlphaReason = rf.monthlyReason || `Requires at least 6 RF+benchmark paired months (currently ${capmPairs.length})`;
      } else {
        const mfx = mean(capmPairs.map(x => x.fx));
        const mbx = mean(capmPairs.map(x => x.bx));
        let covX = 0, vbX = 0;
        for (const x of capmPairs) {
          covX += (x.fx - mfx) * (x.bx - mbx);
          vbX += (x.bx - mbx) * (x.bx - mbx);
        }
        if (vbX > EPS) {
          moAlphaAnn = (mfx - (covX / vbX) * mbx) * 12;
          moAlphaReason = null;
        } else {
          moAlphaReason = 'Benchmark excess return variance is near zero';
        }
      }
    }

    const calcCondBeta = (pairs, lbl) => {
      if (benchDisabledReason) return { val: null, reason: benchDisabledReason };
      if (pairs.length < 4) return { val: null, reason: `Requires at least 4 ${lbl} months (currently ${pairs.length})` };
      const mf = mean(pairs.map(x => x.fRet)), mb = mean(pairs.map(x => x.bRet));
      let cov = 0, vb = 0;
      for (const x of pairs) {
        cov += (x.fRet - mf) * (x.bRet - mb);
        vb += (x.bRet - mb) * (x.bRet - mb);
      }
      if (vb <= EPS) return { val: null, reason: `Benchmark variance is near zero in ${lbl} months` };
      return { val: cov / vb, reason: null };
    };
    const bullRes = calcCondBeta(upPairs, 'up-market');
    const bearRes = calcCondBeta(downPairs, 'down-market');
    moBullBeta = bullRes.val; moBullReason = bullRes.reason;
    moBearBeta = bearRes.val; moBearReason = bearRes.reason;

    let moTreynor = null, moTreynorReason = null;
    if (fundCagr === null) moTreynorReason = annIneligibleReason;
    else if (rfCagr === null) moTreynorReason = rf.dailyReason || 'Risk-free CAGR unavailable';
    else if (moBeta === null) moTreynorReason = bmMin6Reason || 'Monthly Beta unavailable';
    else if (Math.abs(moBeta) <= EPS) moTreynorReason = 'Monthly Beta is near zero';
    else moTreynor = (fundCagr - rfCagr) / moBeta;

    // 7. 装配 5 组共 47 项展示指标
    // Group 1: Return & Risk-Adjusted Performance (8)
    cells.fundTotalReturn = makeCell(fundTotalReturn, 'P(end)/P(start) - 1', null, { span: spanStr });
    cells.fundCagr = makeCell(fundCagr, '(1 + R_fund)^(365.25/日历天) - 1', annEligible ? null : annIneligibleReason, { span: spanStr });
    cells.fundAnnVol = makeCell(moAnnVol, 'Monthly: std_sample(r_f,m) × √12', moMin6Reason, { span: spanStr });
    cells.fundAnnDownsideDev = makeCell(moDdAnn, 'Monthly: √[mean(min(0, r_f,m)²)] × √12 (MAR = 0%)', moMin6Reason, { span: spanStr });
    cells.sharpeRatio = makeCell(moSharpe, 'Monthly: [mean(r_f,m − r_rf,m) / std_sample(r_f,m − r_rf,m)] × √12', moSharpeReason, { span: spanStr });
    cells.sortinoRatio = makeCell(moSortino, 'Monthly: [mean(r_f,m) × 12] / DownsideDev_ann(0%)', moSortinoReason, { span: spanStr });
    cells.calmarRatio = makeCell(calmarRatio, 'CAGR_fund / |MaxDrawdown|', calmarReason, { span: spanStr });
    cells.omegaRatioZero = makeCell(moOmega, 'Monthly: Σ max(r_f,m, 0) / Σ |min(r_f,m, 0)| (L = 0%)', moOmegaReason, { span: spanStr });

    // Group 2: Drawdown & Tail Risk (10)
    cells.maxDrawdown = makeCell(fDD.maxDrawdown, 'min_t (P(t) / RunningPeak(t) - 1)', null, { span: spanStr });
    cells.peakDate = makeCell(fDD.peakDate, '触发最大回撤的峰值观察日', fDD.hasNegativeDrawdown ? null : '区间内无负回撤事件', { span: spanStr });
    cells.troughDate = makeCell(fDD.troughDate, '最大回撤谷底观察日', fDD.hasNegativeDrawdown ? null : '区间内无负回撤事件', { span: spanStr });
    cells.recoveryDate = makeCell(fDD.recoveryDate, '谷底后首次恢复≥原峰值的观察日', !fDD.hasNegativeDrawdown ? '区间内无负回撤事件' : (fDD.isUnrecovered ? '截至期末尚未修复至原峰' : null), { span: spanStr, isUnrecovered: fDD.isUnrecovered });
    cells.peakToTroughDays = makeCell(fDD.peakToTroughDays, '谷底日 − 峰值日（日历天）', fDD.hasNegativeDrawdown ? null : '区间内无负回撤事件', { span: spanStr });
    cells.troughToRecoveryDays = makeCell(fDD.troughToRecoveryDays, '修复日 − 谷底日（日历天）', !fDD.hasNegativeDrawdown ? '区间内无负回撤事件' : (fDD.isUnrecovered ? '最大回撤尚未修复，完成时长为空' : null), { span: spanStr });
    cells.ulcerIndex = makeCell(ulcerIdx, '√[mean(DD_t²)] across all window observations', null, { span: spanStr });
    cells.pctTimeUnderwater = makeCell(pctUnderwater, 'count(DD_t < 0) / N across all window observations', null, { span: spanStr });
    cells.var95Monthly = makeCell(moVar95, 'Monthly: Empirical 5th percentile of complete monthly returns', moMin12Reason, { span: spanStr });
    cells.cvar95Monthly = makeCell(moCvar95, 'Monthly: Mean return conditional on r_f,m ≤ VaR(95%)', moMin12Reason, { span: spanStr });

    // Group 3: Benchmark-Relative & Market Sensitivity (13)
    cells.annActiveReturn = makeCell((fundCagr !== null && benchCagr !== null) ? (fundCagr - benchCagr) : null, 'CAGR_fund - CAGR_bench', (fundCagr !== null && benchCagr !== null) ? null : (!annEligible ? annIneligibleReason : (benchDailyReason || '基准年化收益不可用')), { span: spanStr });
    cells.annTrackingError = makeCell(moTeAnn, 'Monthly: std_sample(r_f,m − r_b,m) × √12', bmMin6Reason, { span: spanStr });
    cells.informationRatio = makeCell(moIr, 'Monthly: [mean(r_f,m − r_b,m) / std_sample(r_f,m − r_b,m)] × √12', moIrReason, { span: spanStr });
    cells.beta = makeCell(moBeta, 'Monthly: Cov(r_f,m, r_b,m) / Var(r_b,m)', bmMin6Reason, { span: spanStr });
    cells.jensensAlphaAnn = makeCell(moAlphaAnn, 'Monthly CAPM: 12 × [mean(r_f,m − r_rf,m) − β × mean(r_b,m − r_rf,m)]', moAlphaReason, { span: spanStr });
    cells.bullBeta = makeCell(moBullBeta, 'Monthly: Cov(r_f,m, r_b,m) / Var(r_b,m) for r_b,m > 0', moBullReason, { span: spanStr });
    cells.bearBeta = makeCell(moBearBeta, 'Monthly: Cov(r_f,m, r_b,m) / Var(r_b,m) for r_b,m < 0', moBearReason, { span: spanStr });
    cells.rSquared = makeCell(moR2, 'Monthly: Corr(r_f,m, r_b,m)²', bmMin6Reason, { span: spanStr });
    cells.correlation = makeCell(moCorr, 'Monthly: Corr(r_f,m, r_b,m)', bmMin6Reason, { span: spanStr });
    cells.upsideCaptureRatio = makeCell(upCap.value, '[Π(1+r_f,m)^(12/n)−1] / [Π(1+r_b,m)^(12/n)−1]（r_b,m>0完整配对月）', upCap.reason, { span: spanStr });
    cells.downsideCaptureRatio = makeCell(downCap.value, '[Π(1+r_f,m)^(12/n)−1] / [Π(1+r_b,m)^(12/n)−1]（r_b,m<0完整配对月）', downCap.reason, { span: spanStr });
    cells.captureRatioUpDown = makeCell(capRatio, 'Upside Capture Ratio / Downside Capture Ratio', capRatioReason, { span: spanStr });
    cells.treynorRatio = makeCell(moTreynor, '(Fund CAGR − RF CAGR) / Monthly β', moTreynorReason, { span: spanStr });

    // Group 4: Monthly Distribution & Consistency (13)
    cells.fundMeanMonthlyReturn = makeCell(mean(fMonthRets), 'arithmetic_mean(r_fund,complete_month)', noFundMonthsReason, { span: spanStr });
    cells.fundBestMonthlyReturn = makeCell(nMo > 0 ? Math.max(...fMonthRets) : null, 'max(r_fund,complete_month)', noFundMonthsReason, { span: spanStr });
    cells.fundWorstMonthlyLoss = makeCell(fNegMonths.length > 0 ? Math.min(...fNegMonths) : null, 'min(r_fund,m | r_fund,m < 0)', fNegMonths.length === 0 ? '完整月内无负收益月份（不显示为 0）' : null, { span: spanStr });
    cells.monthlyHitRatio = makeCell(moHit, 'Monthly: count(r_f,m > 0) / complete_months', noFundMonthsReason, { span: spanStr });
    cells.fundMeanPositiveMonthlyReturn = makeCell(mean(fPosMonths), 'mean(r_fund,m | r_fund,m > 0)', fPosMonths.length === 0 ? '完整月内无上涨月份' : null, { span: spanStr });
    cells.fundMeanNegativeMonthlyReturn = makeCell(mean(fNegMonths), 'mean(r_fund,m | r_fund,m < 0)', fNegMonths.length === 0 ? '完整月内无下跌月份' : null, { span: spanStr });
    cells.monthlyWinLossRatio = makeCell(moWL, 'Monthly: mean(r_f,m > 0) / |mean(r_f,m < 0)|', moWLReason, { span: spanStr });
    cells.monthlySkewness = makeCell(moSkew, 'Monthly: Sample skewness of complete monthly returns', moMomReason, { span: spanStr });
    cells.monthlyExcessKurtosis = makeCell(moKurt, 'Monthly: Sample excess kurtosis (kurtosis − 3)', moMomReason, { span: spanStr });
    cells.longestWinStreakMo = makeCell(nMo > 0 ? maxWinSt : null, 'Max consecutive positive complete calendar months', streakReason, { span: spanStr });
    cells.longestLossStreakMo = makeCell(nMo > 0 ? maxLossSt : null, 'Max consecutive negative complete calendar months', streakReason, { span: spanStr });
    cells.battingAverage = makeCell(moBatting, 'Monthly: count(r_f,m > r_b,m) / benchmark_paired_months', moBattingReason, { span: spanStr });
    cells.pctPositiveYears = makeCell(pctPosYrs, 'Positive calendar years / total calendar years in window', posYrReason, { span: spanStr });

    // Group 5: Data & Sample Audit (3)
    cells.effectiveDateRange = makeCell(spanStr, 'Actual start date ~ end date in window', null, { span: spanStr });
    cells.fundCompleteMonths = makeCell(nMo, '窗口内有效完整自然月数', null, { span: spanStr });
    cells.fundReturnObs = makeCell(nObs, '有效净值观察点数 − 1', null, { span: spanStr });

    return cells;
  }

  // ==========================================================================
  // 年度回报与 12/36 个月滚动分析（严格落在主图选区内，不借用区间外观察）
  // ==========================================================================
  function computeAnnualReturnsInWindow(funds, commonDates, benchObj) {
    if (!commonDates || commonDates.length < 2) return { years: [], series: [] };
    // 按年份划分 commonDates
    const byYear = new Map();
    for (let i = 0; i < commonDates.length; i++) {
      const y = commonDates[i].slice(0, 4);
      if (!byYear.has(y)) byYear.set(y, []);
      byYear.get(y).push(commonDates[i]);
    }
    const years = Array.from(byYear.keys()).sort();
    const yearMeta = years.map((y, idx) => {
      const arr = byYear.get(y);
      const firstDt = arr[0];
      const lastDt = arr[arr.length - 1];
      // 上一年最后一个共同观察日作为该年基点（若无上一年，则用该年首个共同观察日并标为部分年）
      const prevYearDates = idx > 0 ? byYear.get(years[idx - 1]) : null;
      const baseDt = prevYearDates ? prevYearDates[prevYearDates.length - 1] : firstDt;
      const isStartPartial = !prevYearDates && firstDt > `${y}-01-10`;
      const isEndPartial = lastDt < `${y}-12-20`;
      const isPartial = isStartPartial || isEndPartial;
      const fmtMd = dt => dt ? `${dt.slice(5, 7)}/${dt.slice(8, 10)}` : '';
      const partialRange = isPartial ? `${fmtMd(firstDt)}-${fmtMd(lastDt)}` : '';
      return {
        year: y,
        firstDt,
        baseDt,
        endDt: lastDt,
        isPartial,
        partialRange,
        label: isPartial ? `${y} (${partialRange})` : y
      };
    });

    const calcSeriesYearRet = (sObj, ym) => {
      if (!sObj || !sObj.dates || sObj.dates.length < 2) return null;
      const fFirst = sObj.dates[0];
      const fLast = sObj.dates[sObj.dates.length - 1];
      if (fLast < ym.firstDt || fFirst > ym.endDt) return null;
      // Find end observation for this fund in year (<= ym.endDt and >= ym.firstDt)
      const endIdx = findLastIndexLE(sObj.dates, ym.endDt);
      if (endIdx < 0 || sObj.dates[endIdx] < ym.firstDt) return null;
      const endDt = sObj.dates[endIdx];
      const p1 = sObj.values[endIdx];
      // Base observation: prefer ym.baseDt (prev year end) if fund existed then, else fund's first obs in this year
      let baseIdx = -1;
      if (ym.baseDt < ym.firstDt && fFirst <= ym.baseDt) {
        baseIdx = findLastIndexLE(sObj.dates, ym.baseDt);
      } else {
        baseIdx = findFirstIndexGE(sObj.dates, ym.firstDt);
      }
      if (baseIdx < 0 || baseIdx >= endIdx) return null;
      const p0 = sObj.values[baseIdx];
      if (!p0 || !p1 || p0 <= 0) return null;
      return p1 / p0 - 1;
    };

    const series = funds.map(fund => {
      const vals = yearMeta.map(ym => calcSeriesYearRet(fund.series, ym));
      return { id: fund.id, ticker: fund.ticker, values: vals };
    });
    if (benchObj && benchObj.seriesType !== 'annual_rate' && benchObj.series && benchObj.series.dates && benchObj.series.dates.length >= 2) {
      const bmVals = yearMeta.map(ym => calcSeriesYearRet(benchObj.series, ym));
      if (bmVals.some(v => v !== null && Number.isFinite(v))) {
        series.push({
          id: '__REF_BM__',
          ticker: `BM (${benchObj.ticker})`,
          label: `BM (${benchObj.ticker})`,
          values: bmVals,
          isBenchmark: true,
          color: '#475569'
        });
      }
    }
    return { years: yearMeta, series };
  }

  // 12 / 36 个月滚动年化回报与波动率（基于选区内完整月，严格不借用选区外观察）
  // ==========================================================================
  // Drawdown Analysis：完整水下回撤曲线 + 历史前 5 大独立回撤事件（与 Return & Risk Matrix 完全同口径）
  // ==========================================================================
  function computeDrawdownAnalysis(series, startDate, endDate) {
    if (!series || !series.dates || series.dates.length < 2) {
      return { dates: [], values: [], peakVals: [], peakDates: [], drawdowns: [], top5: [], maxDrawdown: null };
    }
    const dates = [];
    const values = [];
    for (let i = 0; i < series.dates.length; i++) {
      const d = series.dates[i];
      if (startDate && d < startDate) continue;
      if (endDate && d > endDate) break;
      dates.push(d);
      values.push(series.values[i]);
    }
    if (dates.length < 2) {
      return { dates: [], values: [], peakVals: [], peakDates: [], drawdowns: [], top5: [], maxDrawdown: null };
    }

    const drawdowns = [];
    const peakVals = [];
    const peakDates = [];
    const episodes = [];

    let runPeakVal = values[0];
    let runPeakIdx = 0;
    let inEpisode = false;
    let epPeakIdx = 0;
    let epTroughIdx = 0;
    let epMinDd = 0;

    for (let i = 0; i < dates.length; i++) {
      const v = values[i];
      const tol = Math.max(1, Math.abs(runPeakVal)) * DD_TIE_EPS;
      if (v >= runPeakVal - tol) {
        if (inEpisode && epMinDd < -EPS) {
          const pkDt = dates[epPeakIdx];
          const trDt = dates[epTroughIdx];
          const recDt = dates[i];
          episodes.push({
            depth: epMinDd,
            peakDate: pkDt,
            troughDate: trDt,
            recoveryDate: recDt,
            isUnrecovered: false,
            peakToTroughDays: diffCalendarDays(pkDt, trDt),
            troughToRecoveryDays: diffCalendarDays(trDt, recDt),
            totalDays: diffCalendarDays(pkDt, recDt)
          });
        }
        inEpisode = false;
        epMinDd = 0;
        if (v > runPeakVal) runPeakVal = v;
        runPeakIdx = i;
        drawdowns.push(0);
        peakVals.push(runPeakVal);
        peakDates.push(dates[runPeakIdx]);
      } else {
        const rawDd = v / runPeakVal - 1;
        const cleanDd = rawDd > -DD_TIE_EPS ? 0 : rawDd;
        drawdowns.push(cleanDd);
        peakVals.push(runPeakVal);
        peakDates.push(dates[runPeakIdx]);
        if (cleanDd < -EPS) {
          if (!inEpisode) {
            inEpisode = true;
            epPeakIdx = runPeakIdx;
            epTroughIdx = i;
            epMinDd = cleanDd;
          } else if (cleanDd < epMinDd - DD_TIE_EPS) {
            epMinDd = cleanDd;
            epTroughIdx = i;
          }
        }
      }
    }

    if (inEpisode && epMinDd < -EPS) {
      const pkDt = dates[epPeakIdx];
      const trDt = dates[epTroughIdx];
      const endDt = dates[dates.length - 1];
      episodes.push({
        depth: epMinDd,
        peakDate: pkDt,
        troughDate: trDt,
        recoveryDate: null,
        isUnrecovered: true,
        peakToTroughDays: diffCalendarDays(pkDt, trDt),
        troughToRecoveryDays: null,
        totalDays: diffCalendarDays(pkDt, endDt)
      });
    }

    episodes.sort((a, b) => {
      if (Math.abs(a.depth - b.depth) > DD_TIE_EPS) return a.depth - b.depth;
      return a.troughDate.localeCompare(b.troughDate);
    });

    const top5 = episodes.slice(0, 5);
    const maxEp = top5.length > 0 ? top5[0] : null;
    return {
      startDate: dates[0],
      endDate: dates[dates.length - 1],
      dates,
      values,
      peakVals,
      peakDates,
      drawdowns,
      top5,
      maxDrawdown: maxEp ? maxEp.depth : 0,
      maxEpisode: maxEp
    };
  }

  function computeRollingMetricsInWindow(funds, windowStart, windowEnd, windowMonths, benchObj, rfConfig) {
    const SQRT_12 = Math.sqrt(12);
    const out = [];
    for (const fund of funds) {
      const mRes = extractCompleteMonthsFromPrice(fund.series, windowStart, windowEnd);
      const months = mRes.months;
      const retPoints = [];
      const volPoints = [];
      const sharpePoints = [];
      const activeRetPoints = [];
      const tePoints = [];
      const irPoints = [];
      const betaPoints = [];
      const alphaPoints = [];
      const corrPoints = [];
      let posCount = 0;

      // Pre-compute monthly RF map & monthly Benchmark map by YYYY-MM (aligned with Return & Risk Matrix monthly methodology)
      const rfMonthlyMap = new Map();
      if (rfConfig && months.length >= windowMonths) {
        const rfAll = buildRfForWindow(rfConfig, fund.series.dates, months, fund.currency);
        if (rfAll && rfAll.monthlyMap && rfAll.monthlyMap.size > 0) {
          rfAll.monthlyMap.forEach((v, k) => rfMonthlyMap.set(k, v));
        } else if (rfConfig.mode === 'series' && rfConfig.seriesObj && rfConfig.seriesObj.series && rfConfig.seriesObj.seriesType === 'price') {
          const rfM = extractCompleteMonthsFromPrice(rfConfig.seriesObj.series, months[0].startDate, months[months.length - 1].endDate);
          if (rfM && rfM.map) rfM.map.forEach((v, k) => rfMonthlyMap.set(k, v.ret));
        }
      }
      const benchMonthlyMap = new Map();
      if (benchObj && benchObj.series && benchObj.currency === fund.currency && months.length >= windowMonths) {
        const bmRes = extractCompleteMonthsFromPrice(benchObj.series, months[0].startDate, months[months.length - 1].endDate);
        if (bmRes && bmRes.map) bmRes.map.forEach((v, k) => benchMonthlyMap.set(k, v));
      }

      if (months.length >= windowMonths) {
        const minMonthlyPts = Math.min(6, windowMonths);
        for (let i = windowMonths - 1; i < months.length; i++) {
          const slice = months.slice(i - windowMonths + 1, i + 1);
          // 确认窗口内月份严格连续
          let contiguous = true;
          for (let k = 1; k < slice.length; k++) {
            if (slice[k].ym !== nextYearMonth(slice[k - 1].ym)) {
              contiguous = false;
              break;
            }
          }
          if (!contiguous) continue;

          const winStartDt = slice[0].startDate;
          const winEndDt = slice[slice.length - 1].endDate;
          const ymEnd = slice[slice.length - 1].ym;
          const startVal = slice[0].startVal;
          const endVal = slice[slice.length - 1].endVal;
          const calDays = diffCalendarDays(winStartDt, winEndDt);
          const annRet = Math.pow(endVal / startVal, CALENDAR_DAYS_PER_YEAR / calDays) - 1;
          if (annRet > 0) posCount++;
          retPoints.push({ date: winEndDt, ym: ymEnd, value: annRet });

          const mRets = slice.map(m => m.ret);

          // 1) Rolling Annualized Volatility (Monthly: std_sample(r_f,m) x sqrt(12))
          const mSd = sampleStd(mRets);
          if (mSd !== null) volPoints.push({ date: winEndDt, ym: ymEnd, value: mSd * SQRT_12 });

          // 2) Rolling Sharpe Ratio (Monthly: [mean(r_f,m - r_rf,m) / std_sample(r_f,m - r_rf,m)] x sqrt(12))
          if (rfMonthlyMap.size > 0) {
            const exM = [];
            for (const m of slice) {
              if (rfMonthlyMap.has(m.ym)) exM.push(m.ret - rfMonthlyMap.get(m.ym));
            }
            const exMSd = sampleStd(exM);
            if (exM.length >= minMonthlyPts && exMSd !== null && exMSd > EPS) {
              sharpePoints.push({ date: winEndDt, ym: ymEnd, value: (mean(exM) / exMSd) * SQRT_12 });
            }
          }

          // 3) Benchmark-relative rolling metrics (Active Return, Tracking Error, Information Ratio, Beta, Alpha, Correlation)
          if (benchMonthlyMap.size > 0) {
            const pf = [], pb = [], pDiff = [], bmSlice = [];
            const exF = [], exB = [];
            for (const m of slice) {
              if (benchMonthlyMap.has(m.ym)) {
                const bm = benchMonthlyMap.get(m.ym);
                bmSlice.push(bm);
                pf.push(m.ret);
                pb.push(bm.ret);
                pDiff.push(m.ret - bm.ret);
                if (rfMonthlyMap.has(m.ym)) {
                  const rfv = rfMonthlyMap.get(m.ym);
                  exF.push(m.ret - rfv);
                  exB.push(bm.ret - rfv);
                }
              }
            }
            // Rolling Annualized Active Return (CAGR_fund - CAGR_bench over identical rolling window)
            if (bmSlice.length === slice.length) {
              const bStartVal = bmSlice[0].startVal;
              const bEndVal = bmSlice[bmSlice.length - 1].endVal;
              const bCalDays = diffCalendarDays(bmSlice[0].startDate, bmSlice[bmSlice.length - 1].endDate);
              if (bStartVal > 0 && bEndVal > 0 && bCalDays > 0) {
                const bAnnRet = Math.pow(bEndVal / bStartVal, CALENDAR_DAYS_PER_YEAR / bCalDays) - 1;
                activeRetPoints.push({ date: winEndDt, ym: ymEnd, value: annRet - bAnnRet });
              }
            }
            if (pf.length >= minMonthlyPts) {
              // Rolling Annualized Tracking Error & Information Ratio
              const teSd = sampleStd(pDiff);
              if (teSd !== null) {
                tePoints.push({ date: winEndDt, ym: ymEnd, value: teSd * SQRT_12 });
                if (teSd > EPS) {
                  irPoints.push({ date: winEndDt, ym: ymEnd, value: (mean(pDiff) / teSd) * SQRT_12 });
                }
              }
              // Rolling Beta, Correlation, and Annualized Jensen's Alpha
              const mf = mean(pf), mb = mean(pb);
              let cov = 0, vb = 0, vf = 0;
              for (let k = 0; k < pf.length; k++) {
                const df = pf[k] - mf, db = pb[k] - mb;
                cov += df * db;
                vb += db * db;
                vf += df * df;
              }
              let betaVal = null;
              if (vb > EPS) {
                betaVal = cov / vb;
                betaPoints.push({ date: winEndDt, ym: ymEnd, value: betaVal });
              }
              if (vf > EPS && vb > EPS) {
                const rawCorr = cov / Math.sqrt(vf * vb);
                corrPoints.push({ date: winEndDt, ym: ymEnd, value: Math.max(-1, Math.min(1, rawCorr)) });
              }
              if (betaVal !== null) {
                if (exF.length >= minMonthlyPts) {
                  const alphaAnn = 12 * (mean(exF) - betaVal * mean(exB));
                  alphaPoints.push({ date: winEndDt, ym: ymEnd, value: alphaAnn });
                } else {
                  const alphaAnn = 12 * (mf - betaVal * mb);
                  alphaPoints.push({ date: winEndDt, ym: ymEnd, value: alphaAnn });
                }
              }
            }
          }
        }
      }
      out.push({
        id: fund.id,
        ticker: fund.ticker,
        retPoints,
        volPoints,
        sharpePoints,
        activeRetPoints,
        tePoints,
        irPoints,
        betaPoints,
        alphaPoints,
        corrPoints,
        posWindows: posCount,
        totalWindows: retPoints.length,
        posRatio: retPoints.length > 0 ? posCount / retPoints.length : null
      });
    }
    return out;
  }

  function computeBenchmarkRollingInWindow(benchObj, windowStart, windowEnd, windowMonths) {
    if (!benchObj || benchObj.seriesType === 'annual_rate' || !benchObj.series || !benchObj.series.dates || benchObj.series.dates.length < 2) {
      return null;
    }
    const SQRT_12 = Math.sqrt(12);
    const mRes = extractCompleteMonthsFromPrice(benchObj.series, windowStart, windowEnd);
    const months = mRes.months || [];
    const retPoints = [];
    const volPoints = [];
    let posCount = 0;
    if (months.length >= windowMonths) {
      for (let i = windowMonths - 1; i < months.length; i++) {
        const slice = months.slice(i - windowMonths + 1, i + 1);
        let contiguous = true;
        for (let k = 1; k < slice.length; k++) {
          if (slice[k].ym !== nextYearMonth(slice[k - 1].ym)) {
            contiguous = false;
            break;
          }
        }
        if (!contiguous) continue;
        const winStartDt = slice[0].startDate;
        const winEndDt = slice[slice.length - 1].endDate;
        const ymEnd = slice[slice.length - 1].ym;
        const startVal = slice[0].startVal;
        const endVal = slice[slice.length - 1].endVal;
        const calDays = diffCalendarDays(winStartDt, winEndDt);
        const annRet = Math.pow(endVal / startVal, CALENDAR_DAYS_PER_YEAR / calDays) - 1;
        if (annRet > 0) posCount++;
        retPoints.push({ date: winEndDt, ym: ymEnd, value: annRet });
        const mSd = sampleStd(slice.map(m => m.ret));
        if (mSd !== null) volPoints.push({ date: winEndDt, ym: ymEnd, value: mSd * SQRT_12 });
      }
    }
    if (retPoints.length < 2 && volPoints.length < 2) return null;
    return {
      id: '__REF_BM__',
      ticker: `BM (${benchObj.ticker})`,
      isBenchmark: true,
      color: '#475569',
      retPoints,
      volPoints,
      sharpePoints: [],
      betaPoints: [],
      posWindows: posCount,
      totalWindows: retPoints.length,
      posRatio: retPoints.length > 0 ? posCount / retPoints.length : null
    };
  }

  // ==========================================================================
  // CSV 原始导出生成（不四舍五入、缺失留空不写 0、包含不可计算原因）
  // ==========================================================================
  function csvEscape(v) {
    if (v === null || v === undefined) return '';
    const s = String(v);
    if (/[",\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function buildRiskMatrixCsv(funds, matrixByFundId) {
    const header = ['Group', 'Metric', 'Frequency'];
    for (const f of funds) {
      header.push(`${f.ticker} Raw Value`, `${f.ticker} Note`);
    }
    const lines = [header.map(csvEscape).join(',')];
    for (const g of RISK_MATRIX_GROUPS) {
      for (const r of g.rows) {
        const row = [g.en, r.en, r.freq || 'Daily'];
        for (const f of funds) {
          const cell = matrixByFundId[f.id] ? matrixByFundId[f.id][r.key] : null;
          if (!cell || cell.value === null || cell.value === undefined) {
            row.push('', cell && cell.reason ? cell.reason : '');
          } else {
            // 原始未四舍五入数值 / 比率 / 整数 / ISO 日期
            row.push(String(cell.value), cell.reason || '');
          }
        }
        lines.push(row.map(csvEscape).join(','));
      }
    }
    return '\uFEFF' + lines.join('\r\n');
  }


  // ============================================================================
  // Historical Stress Scenarios Performance (22 Daily Peak-to-Trough Events)
  // ============================================================================

  // =========================================================================
  // 8.5 Fund Scorecard & Star Rating (5 Pillars, Institutional Absolute / Peer Relative)
  // =========================================================================
  const DEFAULT_SCORECARD_WEIGHTS = {
    riskAdj: 30,
    drawdown: 25,
    returnStr: 20,
    consistency: 15,
    alpha: 10
  };

  function scorePiecewise(val, knots) {
    if (val === null || val === undefined || !Number.isFinite(val)) return null;
    if (val <= knots[0][0]) return knots[0][1];
    const last = knots[knots.length - 1];
    if (val >= last[0]) return last[1];
    for (let i = 0; i < knots.length - 1; i++) {
      const [x0, y0] = knots[i];
      const [x1, y1] = knots[i + 1];
      if (val >= x0 && val <= x1) {
        const t = (val - x0) / Math.max(1e-12, x1 - x0);
        return y0 + t * (y1 - y0);
      }
    }
    return last[1];
  }

  function scoreToStars(score) {
    if (score === null || !Number.isFinite(score)) return null;
    if (score >= 85) return 5.0;
    if (score >= 77) return 4.5;
    if (score >= 70) return 4.0;
    if (score >= 62) return 3.5;
    if (score >= 55) return 3.0;
    if (score >= 47) return 2.5;
    if (score >= 40) return 2.0;
    if (score >= 30) return 1.5;
    return 1.0;
  }

  function computeFundScorecard(funds, riskMatrixByFund, opts) {
    const mode = (opts && opts.mode === 'absolute') ? 'absolute' : 'relative';
    const rawW = (opts && opts.weights) ? opts.weights : DEFAULT_SCORECARD_WEIGHTS;
    const weights = {
      riskAdj: Math.max(0, Number(rawW.riskAdj) || 0),
      drawdown: Math.max(0, Number(rawW.drawdown) || 0),
      returnStr: Math.max(0, Number(rawW.returnStr) || 0),
      consistency: Math.max(0, Number(rawW.consistency) || 0),
      alpha: Math.max(0, Number(rawW.alpha) || 0)
    };
    const wSum = weights.riskAdj + weights.drawdown + weights.returnStr + weights.consistency + weights.alpha;
    const effW = wSum > 0 ? {
      riskAdj: weights.riskAdj / wSum,
      drawdown: weights.drawdown / wSum,
      returnStr: weights.returnStr / wSum,
      consistency: weights.consistency / wSum,
      alpha: weights.alpha / wSum
    } : { riskAdj: 0.30, drawdown: 0.25, returnStr: 0.20, consistency: 0.15, alpha: 0.10 };

    const getVal = (fid, key) => {
      const m = riskMatrixByFund && riskMatrixByFund[fid];
      const cell = m && m[key];
      return (cell && cell.value !== null && cell.value !== undefined && Number.isFinite(cell.value)) ? cell.value : null;
    };

    // Absolute institutional piecewise knots (all sorted ascending by x)
    const ABS_KNOTS = {
      sharpeRatio:       [[-0.5, 0], [0.0, 20], [0.4, 48], [0.8, 72], [1.2, 88], [1.8, 100]],
      sortinoRatio:      [[-0.5, 0], [0.0, 20], [0.6, 48], [1.2, 72], [2.0, 88], [3.0, 100]],
      omegaRatioZero:    [[0.8, 0], [1.0, 20], [1.3, 50], [1.7, 75], [2.3, 90], [3.2, 100]],
      maxDrawdown:       [[-0.65, 0], [-0.45, 22], [-0.30, 48], [-0.18, 72], [-0.10, 88], [-0.03, 100]],
      calmarRatio:       [[-0.2, 0], [0.0, 18], [0.25, 45], [0.55, 70], [1.0, 88], [1.8, 100]],
      ulcerIndex:        [[0.005, 100], [0.02, 93], [0.05, 78], [0.09, 55], [0.15, 25], [0.25, 0]],
      fundCagr:          [[-0.10, 0], [0.0, 22], [0.04, 45], [0.08, 68], [0.13, 86], [0.20, 100]],
      fundTotalReturn:   [[-0.25, 0], [0.0, 25], [0.15, 50], [0.50, 72], [1.20, 88], [2.50, 100]],
      monthlyHitRatio:   [[0.35, 0], [0.48, 30], [0.55, 55], [0.62, 76], [0.70, 92], [0.80, 100]],
      pctPositiveYears:  [[0.30, 0], [0.50, 35], [0.65, 60], [0.80, 82], [0.92, 95], [1.0, 100]],
      fundAnnVol:        [[0.02, 100], [0.05, 94], [0.10, 80], [0.16, 58], [0.24, 30], [0.35, 5]],
      jensensAlphaAnn:   [[-0.06, 0], [-0.02, 28], [0.0, 50], [0.02, 72], [0.05, 90], [0.08, 100]],
      informationRatio:  [[-1.0, 0], [-0.3, 28], [0.0, 50], [0.35, 72], [0.75, 90], [1.2, 100]],
      captureRatioUpDown:[[0.6, 0], [0.85, 30], [1.0, 50], [1.15, 72], [1.35, 90], [1.6, 100]]
    };

    const LOWER_IS_BETTER = new Set(['ulcerIndex', 'fundAnnVol']);

    // Precompute peer min/max for relative mode
    const peerRanges = {};
    if (mode === 'relative') {
      for (const k of Object.keys(ABS_KNOTS)) {
        const vals = [];
        for (const f of funds) {
          const v = getVal(f.id, k);
          if (v !== null) vals.push(v);
        }
        if (vals.length >= 2) {
          peerRanges[k] = { min: Math.min(...vals), max: Math.max(...vals) };
        } else {
          peerRanges[k] = null;
        }
      }
    }

    const scoreMetric = (fid, key) => {
      const v = getVal(fid, key);
      if (v === null) return null;
      if (mode === 'relative') {
        const rng = peerRanges[key];
        if (!rng || Math.abs(rng.max - rng.min) <= 1e-12) return 55;
        let frac = (v - rng.min) / (rng.max - rng.min);
        if (LOWER_IS_BETTER.has(key)) frac = 1 - frac;
        return 20 + frac * 75;
      }
      return scorePiecewise(v, ABS_KNOTS[key]);
    };

    const weightedAvg = (pairs) => {
      let num = 0, den = 0;
      for (const [val, w] of pairs) {
        if (val !== null && Number.isFinite(val) && w > 0) {
          num += val * w;
          den += w;
        }
      }
      return den > 0 ? num / den : null;
    };

    const fmtTipNum = (v, type) => {
      if (v === null) return 'N/A';
      if (type === 'pct') return (v * 100).toFixed(1) + '%';
      return v.toFixed(2);
    };

    const items = funds.map((f, origIdx) => {
      const fid = f.id;
      const riskAdj = weightedAvg([
        [scoreMetric(fid, 'sharpeRatio'), 0.45],
        [scoreMetric(fid, 'sortinoRatio'), 0.35],
        [scoreMetric(fid, 'omegaRatioZero'), 0.20]
      ]);
      const drawdown = weightedAvg([
        [scoreMetric(fid, 'maxDrawdown'), 0.45],
        [scoreMetric(fid, 'calmarRatio'), 0.30],
        [scoreMetric(fid, 'ulcerIndex'), 0.25]
      ]);
      const cagrSc = scoreMetric(fid, 'fundCagr');
      const returnStr = cagrSc !== null ? cagrSc : scoreMetric(fid, 'fundTotalReturn');
      const consistency = weightedAvg([
        [scoreMetric(fid, 'monthlyHitRatio'), 0.40],
        [scoreMetric(fid, 'pctPositiveYears'), 0.30],
        [scoreMetric(fid, 'fundAnnVol'), 0.30]
      ]);
      const alpha = weightedAvg([
        [scoreMetric(fid, 'jensensAlphaAnn'), 0.40],
        [scoreMetric(fid, 'informationRatio'), 0.35],
        [scoreMetric(fid, 'captureRatioUpDown'), 0.25]
      ]);

      const overall = weightedAvg([
        [riskAdj, effW.riskAdj],
        [drawdown, effW.drawdown],
        [returnStr, effW.returnStr],
        [consistency, effW.consistency],
        [alpha, effW.alpha]
      ]);

      const stars = scoreToStars(overall);
      let profile = 'Balanced';
      if (overall === null) profile = 'Insufficient Data';
      else if (riskAdj !== null && drawdown !== null && riskAdj >= 74 && drawdown >= 70) profile = 'All-Weather';
      else if (drawdown !== null && consistency !== null && drawdown >= 76 && consistency >= 68) profile = 'Defensive';
      else if (returnStr !== null && returnStr >= 78 && (drawdown === null || drawdown < 58)) profile = 'High Growth';
      else if (riskAdj !== null && riskAdj >= 72) profile = 'High Efficiency';
      else if (consistency !== null && consistency >= 72) profile = 'Consistent';
      else if (alpha !== null && alpha >= 72) profile = 'Alpha Driver';
      else if (overall < 48) profile = 'Lagging';

      const tips = {
        riskAdj: `Sharpe ${fmtTipNum(getVal(fid, 'sharpeRatio'), 'num')} · Sortino ${fmtTipNum(getVal(fid, 'sortinoRatio'), 'num')} · Omega ${fmtTipNum(getVal(fid, 'omegaRatioZero'), 'num')}`,
        drawdown: `Max DD ${fmtTipNum(getVal(fid, 'maxDrawdown'), 'pct')} · Calmar ${fmtTipNum(getVal(fid, 'calmarRatio'), 'num')} · Ulcer ${fmtTipNum(getVal(fid, 'ulcerIndex'), 'pct')}`,
        returnStr: getVal(fid, 'fundCagr') !== null
          ? `CAGR ${fmtTipNum(getVal(fid, 'fundCagr'), 'pct')} · Cumulative ${fmtTipNum(getVal(fid, 'fundTotalReturn'), 'pct')}`
          : `Cumulative ${fmtTipNum(getVal(fid, 'fundTotalReturn'), 'pct')}`,
        consistency: `Hit Ratio ${fmtTipNum(getVal(fid, 'monthlyHitRatio'), 'pct')} · Pos. Years ${fmtTipNum(getVal(fid, 'pctPositiveYears'), 'pct')} · Vol ${fmtTipNum(getVal(fid, 'fundAnnVol'), 'pct')}`,
        alpha: `Alpha ${fmtTipNum(getVal(fid, 'jensensAlphaAnn'), 'pct')} · IR ${fmtTipNum(getVal(fid, 'informationRatio'), 'num')} · Up/Down ${fmtTipNum(getVal(fid, 'captureRatioUpDown'), 'num')}`
      };

      return {
        fundId: fid,
        ticker: f.ticker,
        name: f.name,
        origIdx,
        overall,
        stars,
        profile,
        pillars: { riskAdj, drawdown, returnStr, consistency, alpha },
        tips
      };
    });

    items.sort((a, b) => {
      if (a.overall === null && b.overall === null) return a.origIdx - b.origIdx;
      if (a.overall === null) return 1;
      if (b.overall === null) return -1;
      if (Math.abs(b.overall - a.overall) > 1e-9) return b.overall - a.overall;
      return a.origIdx - b.origIdx;
    });
    items.forEach((it, i) => { it.rank = it.overall !== null ? i + 1 : null; });

    return { mode, weights, normalizedWeights: effW, items };
  }

  const STRESS_SCENARIOS = [
    { id: 'bond_rout_1994', name: 'Global Bond Rout 1994', shortLabel: '1994 Bond', category: 'Rates', start: '1994-02-04', end: '1994-05-09', note: 'Fed surprise tightening cycle; 10Y Treasury yield surged' },
    { id: 'asian_crisis_1997', name: 'Asian Currency Crisis 1997', shortLabel: '1997 Asia', category: 'Macro', start: '1997-07-02', end: '1997-10-27', note: 'Thai Baht float triggered EM FX contagion & global Oct mini-crash' },
    { id: 'russia_ltcm_1998', name: 'Russia & LTCM Crisis 1998', shortLabel: '1998 LTCM', category: 'Credit', start: '1998-07-17', end: '1998-10-08', note: 'Russian sovereign default & LTCM hedge fund liquidity crisis' },
    { id: 'it_bubble_2000', name: 'IT Bubble Burst 2000–01', shortLabel: '2000 Tech', category: 'Equity', start: '2000-03-24', end: '2001-04-04', note: 'Dot-com peak to initial bear trough (S&P 500 -27.8%, Nasdaq -67%)' },
    { id: 'sep11_2001', name: '9/11 Attacks 2001', shortLabel: '2001 9/11', category: 'Macro', start: '2001-09-10', end: '2001-09-21', note: 'Pre-attack close to post-reopening trough' },
    { id: 'corp_credit_2002', name: 'Corporate Credit Event 2002', shortLabel: '2002 Credit', category: 'Credit', start: '2002-05-17', end: '2002-10-09', note: 'WorldCom / accounting scandals & dot-com cycle final bottom' },
    { id: 'bond_corr_2004', name: 'Bond Correction 2004', shortLabel: '2004 Bond', category: 'Rates', start: '2004-03-16', end: '2004-06-14', note: 'Pre-Fed rate hike bond repricing as 10Y yields jumped' },
    { id: 'qemn_2007', name: 'Quant Meltdown (QEMN) 2007', shortLabel: '2007 Quant', category: 'Credit', start: '2007-07-19', end: '2007-08-15', note: 'Subprime hedge fund stress & Aug 2007 quant deleveraging' },
    { id: 'gfc_2008', name: 'Global Financial Crisis (GFC) 2008', shortLabel: '2008 GFC', category: 'Equity', start: '2007-10-09', end: '2009-03-09', note: 'Lehman collapse & systemic global bear market (S&P 500 -56.8%)' },
    { id: 'flash_crash_2010', name: 'Flash Crash & Euro Contagion 2010', shortLabel: '2010 Flash', category: 'Equity', start: '2010-04-23', end: '2010-07-02', note: 'Greek bailout shock & May 6 Flash Crash (S&P 500 -16.0%)' },
    { id: 'euro_debt_2011', name: 'European Debt Crisis 2011', shortLabel: '2011 Euro', category: 'Credit', start: '2011-04-29', end: '2011-10-03', note: 'Eurozone sovereign crisis & US S&P credit downgrade (-19.4%)' },
    { id: 'taper_2013', name: 'Taper Tantrum 2013', shortLabel: '2013 Taper', category: 'Rates', start: '2013-05-02', end: '2013-09-05', note: 'Fed QE tapering signal triggered sharp bond & EM sell-off' },
    { id: 'china_2015', name: 'China Devaluation & Oil Rout 2015–16', shortLabel: '2015 China', category: 'Macro', start: '2015-05-21', end: '2016-02-11', note: 'CNY 811 reform, China A-share sell-off & crude oil plunge' },
    { id: 'eq_corr_2018', name: 'Q4 Equity Correction 2018', shortLabel: '2018 Q4', category: 'Equity', start: '2018-09-20', end: '2018-12-24', note: 'Fed QT & US-China trade friction (S&P 500 -19.8%)' },
    { id: 'covid_2020', name: 'COVID-19 Pandemic Crash 2020', shortLabel: '2020 COVID', category: 'Equity', start: '2020-02-19', end: '2020-03-23', note: 'Fastest bear market in modern history (S&P 500 -33.9% in 33d)' },
    { id: 'ukraine_2022', name: 'Ukraine War & Inflation Bear 2022', shortLabel: '2022 Bear', category: 'Macro', start: '2022-01-03', end: '2022-10-12', note: 'Inflation shock, Ukraine war & simultaneous stock/bond bear market' },
    { id: 'fed_hike_2022', name: 'Fed Rate Hike Cycle 2022–23', shortLabel: '22–23 Hike', category: 'Rates', start: '2022-03-16', end: '2023-07-26', note: 'Fed lifted policy rate from 0.25% to 5.50% (fastest hike in 40y)' },
    { id: 'svb_2023', name: 'US Regional Banking Crisis (SVB) 2023', shortLabel: '2023 SVB', category: 'Credit', start: '2023-03-06', end: '2023-03-13', note: 'Silicon Valley Bank collapse & Credit Suisse emergency rescue', isNew: true },
    { id: 'hfl_2023', name: 'Higher-for-Longer Bond Rout 2023', shortLabel: '2023 H4L', category: 'Rates', start: '2023-07-31', end: '2023-10-27', note: 'US 10Y yield broke 5.0%; S&P 500 -10.3% & duration sell-off', isNew: true },
    { id: 'yen_carry_2024', name: 'Yen Carry Trade Unwind 2024', shortLabel: '2024 Yen', category: 'Macro', start: '2024-07-16', end: '2024-08-05', note: 'BoJ rate hike + US Sahm Rule trigger; Nikkei -12% single day', isNew: true },
    { id: 'tariff_2025', name: 'US Tariff Shock ("Liberation Day") 2025', shortLabel: '2025 Tariff', category: 'Macro', start: '2025-02-19', end: '2025-04-08', note: 'Reciprocal tariff shock sent S&P 500 down -18.9% peak-to-trough', isNew: true },
    { id: 'tech_corr_2026', name: 'Tech & Valuation Correction 2026', shortLabel: '2026 Corr', category: 'Equity', start: '2026-10-06', end: '2026-11-20', note: 'S&P 500 -11.6% & Nasdaq ~-18% valuation pullback', isNew: true }
  ];

  function findLastDateOnOrBefore(dates, targetIso) {
    let lo = 0, hi = dates.length - 1, ans = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (dates[mid] <= targetIso) {
        ans = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    return ans;
  }

  function evalSeriesOnStressWindow(series, startIso, endIso) {
    if (!series || !series.dates || series.dates.length < 2) return null;
    const dates = series.dates;
    const vals = series.values;
    const isWeekly = Boolean(series.isReliableWeekly);
    const isBiweekly = Boolean(series.isReliableBiweekly);
    const isMonthly = !series.isReliableDaily && !isWeekly && !isBiweekly;
    let targetStart = startIso;
    let targetEnd = endIso;
    let maxTol = isWeekly ? 12 : (isBiweekly ? 18 : 10);
    if (isMonthly) {
      // Snap monthly/irregular series to enclosing monthly boundary: prevMonthEnd(start) -> monthEnd(end)
      targetStart = prevMonthEnd(startIso);
      targetEnd = lastDayOfMonthIso(endIso.slice(0, 7));
      maxTol = 35;
    }
    let i0 = findLastDateOnOrBefore(dates, targetStart);
    if (i0 < 0) {
      if (diffCalendarDays(targetStart, dates[0]) <= (isMonthly ? 5 : (isBiweekly ? 14 : (isWeekly ? 7 : 4)))) {
        i0 = 0;
      } else {
        return null;
      }
    } else if (diffCalendarDays(dates[i0], targetStart) > maxTol) {
      return null;
    }
    let i1 = findLastDateOnOrBefore(dates, targetEnd);
    // For short stress events (e.g. 6-7 day shocks) on weekly/biweekly funds, if no obs falls inside (start, end],
    // advance to the first observation on or after targetEnd within one sampling interval
    if ((isWeekly || isBiweekly) && i1 <= i0) {
      const ge = findFirstIndexGE(dates, targetEnd);
      const fwdLim = isWeekly ? 8 : 16;
      if (ge > i0 && diffCalendarDays(targetEnd, dates[ge]) <= fwdLim) {
        i1 = ge;
      }
    }
    if (i1 <= i0) return null;
    if (dates[i1] <= targetEnd && diffCalendarDays(dates[i1], targetEnd) > maxTol) return null;

    // Guard against huge internal data gaps (e.g. a paused track record)
    for (let i = i0 + 1; i <= i1; i++) {
      if (diffCalendarDays(dates[i - 1], dates[i]) > 65) return null;
    }

    const p0 = vals[i0];
    const p1 = vals[i1];
    if (!Number.isFinite(p0) || !Number.isFinite(p1) || p0 <= 0) return null;
    const cumReturn = (p1 / p0) - 1;

    let peak = p0;
    let maxDd = 0;
    for (let i = i0; i <= i1; i++) {
      const v = vals[i];
      if (v > peak) peak = v;
      const dd = (v / peak) - 1;
      if (dd < maxDd) maxDd = dd;
    }

    return {
      cumReturn,
      maxDrawdown: maxDd,
      actualStart: dates[i0],
      actualEnd: dates[i1],
      tradingDays: i1 - i0
    };
  }

  function computeStressScenarios(funds, benchObj, scenarios) {
    const list = scenarios || STRESS_SCENARIOS;
    const benchSeries = (benchObj && benchObj.series && benchObj.seriesType !== 'annual_rate' && benchObj.seriesType !== 'return')
      ? benchObj.series
      : null;

    const rows = list.map(sc => {
      const calDays = Math.max(1, Math.round(diffCalendarDays(sc.start, sc.end)));
      const byFund = {};
      for (const f of funds) {
        byFund[f.id] = evalSeriesOnStressWindow(f.series, sc.start, sc.end);
      }
      const benchRes = benchSeries ? evalSeriesOnStressWindow(benchSeries, sc.start, sc.end) : null;
      return {
        ...sc,
        calDays,
        byFund,
        bench: benchRes
      };
    });

    const summarize = (getter) => {
      const vals = [];
      let worstRet = null, worstRetName = '';
      let worstDd = null, worstDdName = '';
      for (const r of rows) {
        const res = getter(r);
        if (!res) continue;
        vals.push(res);
        if (worstRet === null || res.cumReturn < worstRet) {
          worstRet = res.cumReturn;
          worstRetName = r.shortLabel;
        }
        if (worstDd === null || res.maxDrawdown < worstDd) {
          worstDd = res.maxDrawdown;
          worstDdName = r.shortLabel;
        }
      }
      if (!vals.length) return { count: 0, avgReturn: null, avgMaxDrawdown: null, worstReturn: null, worstRetName: '', worstMaxDrawdown: null, worstDdName: '' };
      const avgReturn = vals.reduce((a, x) => a + x.cumReturn, 0) / vals.length;
      const avgMaxDrawdown = vals.reduce((a, x) => a + x.maxDrawdown, 0) / vals.length;
      return { count: vals.length, avgReturn, avgMaxDrawdown, worstReturn: worstRet, worstRetName, worstMaxDrawdown: worstDd, worstDdName };
    };

    const summaryByFund = {};
    for (const f of funds) {
      summaryByFund[f.id] = summarize(r => r.byFund[f.id]);
    }
    const benchSummary = benchSeries ? summarize(r => r.bench) : null;

    return { rows, summaryByFund, benchSummary };
  }

  return {
    EPS,
    DD_TIE_EPS,
    TRADING_DAYS_PER_YEAR,
    CALENDAR_DAYS_PER_YEAR,
    RISK_MATRIX_GROUPS,
    ALL_RISK_ROWS,
    FIXED_PERIOD_COLS,
    parseIsoDate,
    diffCalendarDays,
    addCalendarDays,
    subtractCalendarYears,
    prevMonthEnd,
    prevQuarterEnd,
    prevYearEnd,
    validateAndCleanSeries,
    assessDailyFrequency,
    extractOriginalMonthEnds,
    extractCompleteMonthsFromPrice,
    extractHeatmapMonths,
    computeDrawdown,
    getSeriesValueAt,
    getCommonDates,
    getCommonAsOfDate,
    resolveVerifiedInceptionDate,
    getTargetDateForPeriod,
    findLastIndexLE,
    resolveMainChartWindow,
    computeFixedPeriodTable,
    resolveRiskFundWindow,
    computeRiskMatrixForFund,
    computeAnnualReturnsInWindow,
    buildRfPriceSeries,
    computeDrawdownAnalysis,
    DEFAULT_SCORECARD_WEIGHTS,
    computeFundScorecard,
    computeRollingMetricsInWindow,
    computeBenchmarkRollingInWindow,
    STRESS_SCENARIOS,
    computeStressScenarios,
    buildRiskMatrixCsv
  };
});
