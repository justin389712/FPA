// ============================================================================
// 零依赖交互式 SVG 图表渲染引擎 (charts.js)
// ============================================================================
(function(root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory();
  } else {
    root.FundCharts = factory();
  }
})(typeof self !== 'undefined' ? self : this, function() {
  'use strict';

  function fmtPct(v, d = 2) {
    if (v === null || v === undefined || !Number.isFinite(v)) return '—';
    const sign = v > 0 ? '+' : '';
    return `${sign}${(v * 100).toFixed(d)}%`;
  }

  function fmtPctNoSign(v, d = 2) {
    if (v === null || v === undefined || !Number.isFinite(v)) return '—';
    return `${(v * 100).toFixed(d)}%`;
  }

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function niceTicks(minV, maxV, count = 5) {
    if (!Number.isFinite(minV) || !Number.isFinite(maxV)) return [0, 1];
    if (Math.abs(maxV - minV) < 1e-9) {
      const pad = Math.abs(minV) * 0.1 || 1;
      minV -= pad; maxV += pad;
    }
    const span = maxV - minV;
    const rawStep = span / Math.max(1, count - 1);
    const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
    const norm = rawStep / mag;
    let step = mag;
    if (norm > 5) step = 10 * mag;
    else if (norm > 2) step = 5 * mag;
    else if (norm > 1) step = 2 * mag;
    const start = Math.floor(minV / step) * step;
    const end = Math.ceil(maxV / step) * step;
    const ticks = [];
    for (let v = start; v <= end + step * 0.5; v += step) {
      ticks.push(Math.abs(v) < 1e-12 ? 0 : v);
    }
    return ticks;
  }

  // 防重叠垂直标签排布
  function resolveLabelCollisions(items, minGap, minY, maxY) {
    const sorted = items.slice().sort((a, b) => a.y - b.y);
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i].y - sorted[i - 1].y < minGap) {
        sorted[i].y = sorted[i - 1].y + minGap;
      }
    }
    if (sorted.length > 0 && sorted[sorted.length - 1].y > maxY) {
      sorted[sorted.length - 1].y = maxY;
      for (let i = sorted.length - 2; i >= 0; i--) {
        if (sorted[i + 1].y - sorted[i].y < minGap) {
          sorted[i].y = sorted[i + 1].y - minGap;
        }
      }
    }
    for (let i = 0; i < sorted.length; i++) {
      sorted[i].y = Math.max(minY, Math.min(maxY, sorted[i].y));
    }
    return sorted;
  }

  // ---------------- 1. 累计总回报曲线（基点 100，末端标回报 + 交互十字线） ----------------
  // Unified auto-wrapped bottom-centered SVG legend helper (used across all multi-series charts)
  function layoutBottomLegend(items, maxW, fontSize = 11) {
    const rows = [[]];
    let curW = 0;
    const gapX = 14;
    const rowH = Math.ceil(fontSize + 7);
    const charW = fontSize * 0.60;
    const limW = Math.max(180, maxW);
    for (const it of (items || [])) {
      const label = String(it.label || '');
      const swatchW = it.shape === 'line' ? 16 : 11;
      const iw = Math.ceil(swatchW + 5 + label.length * charW + gapX);
      if (rows[rows.length - 1].length > 0 && curW + iw > limW) {
        rows.push([]);
        curW = 0;
      }
      rows[rows.length - 1].push({ ...it, label, swatchW, iw });
      curW += iw;
    }
    const cleanRows = rows.filter(r => r.length > 0);
    return { rows: cleanRows, rowH, gapX, totalH: cleanRows.length ? (cleanRows.length * rowH + 6) : 0, fontSize };
  }

  function renderBottomLegendSvg(layout, leftX, plotW, startY) {
    if (!layout || !layout.rows || !layout.rows.length) return '';
    let out = '';
    const fs = layout.fontSize;
    layout.rows.forEach((row, ri) => {
      const rowW = row.reduce((a, it) => a + it.iw, 0) - layout.gapX;
      let lx = leftX + Math.max(0, (plotW - rowW) / 2);
      const cy = startY + ri * layout.rowH + Math.round(fs * 0.65);
      for (const it of row) {
        if (it.shape === 'line') {
          const dash = it.dashed ? ' stroke-dasharray="4.5,2.5"' : (it.dotted ? ' stroke-dasharray="2,2"' : '');
          out += `<line x1="${lx.toFixed(1)}" y1="${cy.toFixed(1)}" x2="${(lx + it.swatchW).toFixed(1)}" y2="${cy.toFixed(1)}" stroke="${it.color}" stroke-width="2"${dash}/>`;
        } else if (it.shape === 'diamond') {
          const cx = lx + 5;
          out += `<polygon points="${cx.toFixed(1)},${(cy - 4.5).toFixed(1)} ${(cx + 4.5).toFixed(1)},${cy.toFixed(1)} ${cx.toFixed(1)},${(cy + 4.5).toFixed(1)} ${(cx - 4.5).toFixed(1)},${cy.toFixed(1)}" fill="${it.color}"/>`;
        } else if (it.shape === 'triangle') {
          const cx = lx + 5;
          out += `<polygon points="${cx.toFixed(1)},${(cy - 4.5).toFixed(1)} ${(cx + 4.5).toFixed(1)},${(cy + 3.8).toFixed(1)} ${(cx - 4.5).toFixed(1)},${(cy + 3.8).toFixed(1)}" fill="${it.color}"/>`;
        } else if (it.shape === 'dot') {
          out += `<circle cx="${(lx + 4.5).toFixed(1)}" cy="${cy.toFixed(1)}" r="4" fill="${it.color}"/>`;
        } else {
          out += `<rect x="${lx.toFixed(1)}" y="${(cy - 4.5).toFixed(1)}" width="9" height="9" rx="2" fill="${it.color}"/>`;
        }
        out += `<text x="${(lx + it.swatchW + 5).toFixed(1)}" y="${(cy + 3.6).toFixed(1)}" class="axis-text" font-size="${fs}" style="font-size:${fs}px;fill:#000000;font-weight:500">${esc(it.label)}</text>`;
        lx += it.iw;
      }
    });
    return out;
  }

  function renderCumulativeChart(container, seriesList, dates, colors) {
    if (!container) return;
    if (!dates || dates.length < 2 || !seriesList || seriesList.length === 0) {
      container.innerHTML = '<div class="chart-empty">当前区间内缺少足够共同观察日，无法绘制累计总回报曲线。</div>';
      return;
    }

    // 抽样渲染（保留首尾与关键极值，保证超过 5000 点也丝滑流畅）
    const maxPts = 420;
    const step = dates.length > maxPts ? Math.ceil(dates.length / maxPts) : 1;
    const idxs = [];
    for (let i = 0; i < dates.length; i += step) idxs.push(i);
    if (idxs[idxs.length - 1] !== dates.length - 1) idxs.push(dates.length - 1);

    let minY = 100, maxY = 100;
    const normSeries = seriesList.map((s, si) => {
      const base = s.values[0];
      const pts = idxs.map(idx => {
        const v = (s.values[idx] / base) * 100;
        if (v < minY) minY = v;
        if (v > maxY) maxY = v;
        return { idx, date: dates[idx], val: v };
      });
      const lastVal = pts[pts.length - 1].val;
      const totRet = lastVal / 100 - 1;
      return {
        ticker: s.ticker,
        label: s.label || s.ticker,
        fullLabel: s.fullLabel || s.label || s.ticker,
        color: s.color || colors[si % colors.length],
        isBenchmark: Boolean(s.isBenchmark),
        isRf: Boolean(s.isRf),
        pts,
        lastVal,
        totRet
      };
    });

    // Dynamically size right margin for bold uppercase Microsoft YaHei (e.g. "SCHGMAA LX +44.5%") with generous clearance
    const calcTextUnits = (str) => {
      let u = 0;
      for (const c of String(str || '')) {
        if (c.charCodeAt(0) > 255) u += 1.75;
        else if (/[MWGHDQOSU%+]/.test(c)) u += 1.18;
        else if (/[A-Z0-9]/.test(c)) u += 1.02;
        else if (/[ilI1., ]/.test(c)) u += 0.58;
        else u += 0.85;
      }
      return u;
    };
    let maxEndUnits = 12;
    for (const s of normSeries) {
      const lbl = `${s.label} ${fmtPct(s.totRet, 1)}`;
      maxEndUnits = Math.max(maxEndUnits, calcTextUnits(lbl));
    }
    const endFontPx = maxEndUnits > 22 ? 9.8 : (maxEndUnits > 16 ? 10.5 : 11.5);
    const charPx = endFontPx * 0.68;
    const padRight = Math.max(120, Math.min(275, Math.ceil(maxEndUnits * charPx) + 16));

    const W = 820;
    const cumLegItems = normSeries.map(s => ({
      label: s.label,
      color: s.color,
      shape: 'line',
      dashed: s.isBenchmark,
      dotted: s.isRf
    }));
    const cumLeg = layoutBottomLegend(cumLegItems, W - 54 - padRight, 10.5);
    const H = 438 + cumLeg.totalH;
    const pad = { top: 20, right: padRight, bottom: 46 + cumLeg.totalH, left: 54 };
    const plotW = W - pad.left - pad.right;
    const plotH = H - pad.top - pad.bottom;

    const rawLo = Math.min(100, minY);
    const rawHi = Math.max(100, maxY);
    const cleanSteps = [5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000];
    let yStep = cleanSteps[cleanSteps.length - 1];
    for (const st of cleanSteps) {
      const loCand = Math.floor(rawLo / st) * st;
      const hiCand = Math.ceil(rawHi / st) * st;
      const nSteps = Math.round((hiCand - loCand) / st);
      if (nSteps >= 4 && nSteps <= 8) {
        yStep = st;
        break;
      }
      if (nSteps <= 8) {
        yStep = st;
        break;
      }
    }
    let yLo = Math.floor(rawLo / yStep) * yStep;
    let yHi = Math.ceil(rawHi / yStep) * yStep;
    if (yLo === yHi) { yLo -= yStep; yHi += yStep; }
    const ticks = [];
    for (let v = yLo; v <= yHi + 1e-6; v += yStep) {
      ticks.push(Math.round(v));
    }
    if (!ticks.includes(100) && 100 >= yLo && 100 <= yHi) {
      ticks.push(100);
      ticks.sort((a, b) => a - b);
    }
    const xMap = idx => pad.left + (idx / (dates.length - 1)) * plotW;
    const yMap = v => pad.top + plotH - ((v - yLo) / Math.max(1e-9, yHi - yLo)) * plotH;

    let svg = `<div class="chart-wrap"><svg viewBox="0 0 ${W} ${H}" class="svg-chart" role="img" aria-label="累计总回报曲线">`;
    // Grid
    for (const t of ticks) {
      const y = yMap(t);
      const isBase = Math.abs(t - 100) < 1e-6;
      svg += `<line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${W - pad.right}" y2="${y.toFixed(1)}" stroke="${isBase ? 'var(--axis-strong)' : 'var(--grid-line)'}" stroke-dasharray="${isBase ? '4,3' : ''}" stroke-width="${isBase ? 1.2 : 1}"/>`;
      svg += `<text x="${pad.left - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" class="axis-text">${t.toFixed(0)}</text>`;
    }

    // X ticks (YYYY-MM, denser 9 ticks for clear reading)
    const xTickCount = Math.min(9, dates.length);
    const plotBottom = pad.top + plotH;
    for (let i = 0; i < xTickCount; i++) {
      const idx = Math.round((i / Math.max(1, xTickCount - 1)) * (dates.length - 1));
      const x = xMap(idx);
      svg += `<line x1="${x.toFixed(1)}" y1="${plotBottom.toFixed(1)}" x2="${x.toFixed(1)}" y2="${(plotBottom + 3.5).toFixed(1)}" stroke="var(--axis-strong)"/>`;
      svg += `<text x="${x.toFixed(1)}" y="${(plotBottom + 18).toFixed(1)}" text-anchor="${i === 0 ? 'start' : (i === xTickCount - 1 ? 'end' : 'middle')}" class="axis-text">${dates[idx].slice(0, 7)}</text>`;
    }
    svg += renderBottomLegendSvg(cumLeg, pad.left, plotW, plotBottom + 38);

    // Lines
    const endLabels = [];
    for (const s of normSeries) {
      const dPath = s.pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${xMap(p.idx).toFixed(1)},${yMap(p.val).toFixed(1)}`).join('');
      const strokeW = s.isRf ? '1.6' : (s.isBenchmark ? '1.8' : '2');
      const dashAttr = s.isRf ? ' stroke-dasharray="2.5,2.5"' : (s.isBenchmark ? ' stroke-dasharray="5,3"' : '');
      svg += `<path d="${dPath}" fill="none" stroke="${s.color}" stroke-width="${strokeW}"${dashAttr} stroke-linejoin="round"/>`;
      const lastPt = s.pts[s.pts.length - 1];
      svg += `<circle cx="${xMap(lastPt.idx).toFixed(1)}" cy="${yMap(lastPt.val).toFixed(1)}" r="${s.isRf || s.isBenchmark ? '2.8' : '3.2'}" fill="${s.color}"/>`;
      endLabels.push({
        ticker: s.label,
        color: s.color,
        text: `${s.label} ${fmtPct(s.totRet, 1)}`,
        y: yMap(lastPt.val)
      });
    }

    // End labels with collision avoidance
    const placed = resolveLabelCollisions(endLabels, 14, pad.top + 8, H - pad.bottom - 4);
    for (const lb of placed) {
      svg += `<text x="${W - pad.right + 7}" y="${(lb.y + 4).toFixed(1)}" fill="#000000" class="end-label" font-size="${endFontPx}" style="font-size:${endFontPx}px">${esc(lb.text)}</text>`;
    }

    // Hover overlay
    svg += `<line class="hover-line" x1="0" y1="${pad.top}" x2="0" y2="${H - pad.bottom}" stroke="var(--text-muted)" stroke-dasharray="3,3" visibility="hidden"/>`;
    svg += `<rect class="hover-rect" x="${pad.left}" y="${pad.top}" width="${plotW}" height="${plotH}" fill="transparent" style="cursor:crosshair"/>`;
    svg += `</svg><div class="chart-tooltip" style="display:none"></div></div>`;
    container.innerHTML = svg;

    // Bind hover + live getBBox() safety check so end labels never clip on any OS/font
    const wrap = container.querySelector('.chart-wrap');
    const svgEl = container.querySelector('svg');
    try {
      const lblEls = svgEl ? svgEl.querySelectorAll('.end-label') : [];
      let maxRightEdge = W;
      for (const el of lblEls) {
        if (typeof el.getBBox === 'function') {
          const bb = el.getBBox();
          if (bb && Number.isFinite(bb.x + bb.width)) {
            maxRightEdge = Math.max(maxRightEdge, bb.x + bb.width + 8);
          }
        }
      }
      if (svgEl && maxRightEdge > W + 1) {
        svgEl.setAttribute('viewBox', `0 0 ${Math.ceil(maxRightEdge)} ${H}`);
      }
    } catch (_) {}
    const hLine = container.querySelector('.hover-line');
    const hRect = container.querySelector('.hover-rect');
    const tip = container.querySelector('.chart-tooltip');

    hRect.addEventListener('mousemove', (ev) => {
      const rect = svgEl.getBoundingClientRect();
      const relX = ((ev.clientX - rect.left) / rect.width) * W;
      const frac = Math.max(0, Math.min(1, (relX - pad.left) / plotW));
      const pIdx = Math.round(frac * (idxs.length - 1));
      const realIdx = idxs[pIdx];
      const xPos = xMap(realIdx);
      hLine.setAttribute('x1', xPos.toFixed(1));
      hLine.setAttribute('x2', xPos.toFixed(1));
      hLine.setAttribute('visibility', 'visible');

      let html = `<div class="tt-date">${dates[realIdx]}</div>`;
      for (const s of normSeries) {
        const pt = s.pts[pIdx];
        const r = pt.val / 100 - 1;
        html += `<div class="tt-row"><span class="tt-dot" style="background:${s.color}"></span><span>${esc(s.label)}</span><strong>${pt.val.toFixed(2)} (${fmtPct(r, 2)})</strong></div>`;
      }
      tip.innerHTML = html;
      tip.style.display = 'block';
      const wRect = wrap.getBoundingClientRect();
      let left = ev.clientX - wRect.left + 14;
      if (left + 200 > wRect.width) left = ev.clientX - wRect.left - 210;
      tip.style.left = Math.max(4, left) + 'px';
      tip.style.top = Math.max(4, ev.clientY - wRect.top - 10) + 'px';
    });
    hRect.addEventListener('mouseleave', () => {
      hLine.setAttribute('visibility', 'hidden');
      tip.style.display = 'none';
    });
  }

  // ---------------- 2. 收益–风险定位图（年化回报 vs 年化波动率） ----------------
  function renderRiskReturnScatter(container, points, colors) {
    if (!container) return;
    const valid = (points || []).filter(p => p.cagr !== null && p.vol !== null && Number.isFinite(p.cagr) && Number.isFinite(p.vol));
    if (valid.length === 0) {
      container.innerHTML = '<div class="chart-empty">Selected window must span at least 1 year (≥365 days) with sufficient observations to display annualized Return/Risk.</div>';
      return;
    }

    const W = 520;
    const scatLegItems = valid.map(p => ({
      label: String(p.label || p.ticker || ''),
      color: p.color || colors[p.colorIndex % colors.length],
      shape: p.isBenchmark ? 'diamond' : (p.isRf ? 'triangle' : 'dot')
    }));
    const scatLeg = layoutBottomLegend(scatLegItems, W - 58 - 34, 10);
    const H = 418 + scatLeg.totalH;
    const pad = { top: 24, right: 34, bottom: 56 + scatLeg.totalH, left: 58 };
    const plotW = W - pad.left - pad.right;
    const plotH = H - pad.top - pad.bottom;

    let minX = Math.min(...valid.map(p => p.vol));
    let maxX = Math.max(...valid.map(p => p.vol));
    let minY = Math.min(...valid.map(p => p.cagr));
    let maxY = Math.max(...valid.map(p => p.cagr));
    const padX = Math.max(0.02, (maxX - minX) * 0.25);
    const padY = Math.max(0.02, (maxY - minY) * 0.25);

    const xTicks = niceTicks(Math.max(0, minX - padX), maxX + padX, 5);
    const yTicks = niceTicks(minY - padY, maxY + padY, 5);
    const xLo = xTicks[0], xHi = xTicks[xTicks.length - 1];
    const yLo = yTicks[0], yHi = yTicks[yTicks.length - 1];

    const xMap = v => pad.left + ((v - xLo) / Math.max(1e-9, xHi - xLo)) * plotW;
    const yMap = v => pad.top + plotH - ((v - yLo) / Math.max(1e-9, yHi - yLo)) * plotH;

    let svg = `<div class="chart-wrap"><svg viewBox="0 0 ${W} ${H}" class="svg-chart" role="img" aria-label="收益风险定位图">`;
    for (const t of yTicks) {
      const y = yMap(t);
      svg += `<line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${W - pad.right}" y2="${y.toFixed(1)}" stroke="${Math.abs(t) < 1e-9 ? 'var(--axis-strong)' : 'var(--grid-line)'}" stroke-width="1"/>`;
      svg += `<text x="${pad.left - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" class="axis-text">${fmtPctNoSign(t, 1)}</text>`;
    }
    for (const t of xTicks) {
      const x = xMap(t);
      svg += `<line x1="${x.toFixed(1)}" y1="${pad.top}" x2="${x.toFixed(1)}" y2="${H - pad.bottom}" stroke="var(--grid-line)" stroke-width="1"/>`;
      svg += `<text x="${x.toFixed(1)}" y="${H - pad.bottom + 16}" text-anchor="middle" class="axis-text">${fmtPctNoSign(t, 1)}</text>`;
    }
    svg += `<text x="${pad.left + plotW / 2}" y="${(pad.top + plotH + 34).toFixed(1)}" text-anchor="middle" class="axis-title">Annualized Volatility</text>`;
    svg += renderBottomLegendSvg(scatLeg, pad.left, plotW, pad.top + plotH + 54);
    svg += `<text x="14" y="${pad.top + plotH / 2}" text-anchor="middle" transform="rotate(-90 14 ${pad.top + plotH / 2})" class="axis-title">Annualized Return</text>`;

    // Points + 2D anti-overlap pill labels with leader lines
    const dots = valid.map((p) => {
      const cx = xMap(p.vol), cy = yMap(p.cagr);
      const color = p.color || colors[p.colorIndex % colors.length];
      const line1 = String(p.label || p.ticker || '');
      const fullName = String(p.fullLabel || line1);
      const line2 = `${fmtPct(p.cagr, 1)} / ${fmtPctNoSign(p.vol, 1)}`;
      const f1 = line1.length > 18 ? 8.8 : (line1.length > 13 ? 9.4 : 10);
      const charW1 = f1 * 0.58;
      const w = Math.max(60, Math.min(185, Math.ceil(Math.max(line1.length * charW1, line2.length * 5.6)) + 12));
      const h = 25;
      return { p, cx, cy, color, line1, fullName, f1, line2, w, h };
    });

    const minBX = pad.left + 2;
    const maxBX = W - pad.right - 2;
    const minBY = pad.top + 2;
    const maxBY = H - pad.bottom - 2;
    const clampX = (x, w) => Math.max(minBX, Math.min(maxBX - w, x));
    const clampY = (y, h) => Math.max(minBY, Math.min(maxBY - h, y));

    const boxOverlapArea = (a, b, margin) => {
      const ox = Math.min(a.x + a.w + margin, b.x + b.w + margin) - Math.max(a.x - margin, b.x - margin);
      const oy = Math.min(a.y + a.h + margin, b.y + b.h + margin) - Math.max(a.y - margin, b.y - margin);
      return (ox > 0 && oy > 0) ? ox * oy : 0;
    };

    const dotOverlapPenalty = (box, dot, rPad) => {
      const nearX = Math.max(box.x, Math.min(dot.cx, box.x + box.w));
      const nearY = Math.max(box.y, Math.min(dot.cy, box.y + box.h));
      const dist = Math.hypot(dot.cx - nearX, dot.cy - nearY);
      return dist < rPad ? (rPad - dist) * 180 + 400 : 0;
    };

    // Place most-crowded dots first so tight clusters fan out cleanly
    const order = dots.map((d, idx) => {
      let crowd = 0;
      for (let j = 0; j < dots.length; j++) {
        if (j === idx) continue;
        crowd += 1 / Math.max(12, Math.hypot(d.cx - dots[j].cx, d.cy - dots[j].cy));
      }
      return { idx, crowd };
    }).sort((a, b) => b.crowd - a.crowd);

    const placedBoxes = new Array(dots.length);
    for (const item of order) {
      const d = dots[item.idx];
      const gap1 = 12, gap2 = 26, gap3 = 44;
      const candidates = [
        { x: d.cx + gap1, y: d.cy - d.h / 2 },                   // E
        { x: d.cx - d.w - gap1, y: d.cy - d.h / 2 },             // W
        { x: d.cx - d.w / 2, y: d.cy - d.h - gap1 },             // N
        { x: d.cx - d.w / 2, y: d.cy + gap1 },                   // S
        { x: d.cx + gap1, y: d.cy - d.h - 6 },                   // NE
        { x: d.cx - d.w - gap1, y: d.cy - d.h - 6 },             // NW
        { x: d.cx + gap1, y: d.cy + 6 },                         // SE
        { x: d.cx - d.w - gap1, y: d.cy + 6 },                   // SW
        { x: d.cx - d.w / 2, y: d.cy - d.h - gap2 },             // N far
        { x: d.cx - d.w / 2, y: d.cy + gap2 },                   // S far
        { x: d.cx + gap2, y: d.cy - d.h - 14 },                  // NE far
        { x: d.cx - d.w - gap2, y: d.cy - d.h - 14 },            // NW far
        { x: d.cx + gap2, y: d.cy + 14 },                        // SE far
        { x: d.cx - d.w - gap2, y: d.cy + 14 },                  // SW far
        { x: d.cx - d.w / 2, y: d.cy - d.h - gap3 },             // N wider
        { x: d.cx - d.w / 2, y: d.cy + gap3 }                    // S wider
      ];
      let bestBox = null, bestScore = Infinity;
      for (const cand of candidates) {
        const bx = clampX(cand.x, d.w);
        const by = clampY(cand.y, d.h);
        const box = { x: bx, y: by, w: d.w, h: d.h };
        let score = 0;
        for (let k = 0; k < placedBoxes.length; k++) {
          if (!placedBoxes[k]) continue;
          const area = boxOverlapArea(box, placedBoxes[k], 3);
          if (area > 0) score += 2000 + area * 12;
        }
        for (let k = 0; k < dots.length; k++) {
          score += dotOverlapPenalty(box, dots[k], 9);
        }
        // Slight penalty for distance from own dot & for being pushed away by wall clamping
        const bcx = bx + d.w / 2, bcy = by + d.h / 2;
        score += Math.hypot(bcx - d.cx, bcy - d.cy) * 0.65;
        score += (Math.abs(bx - cand.x) + Math.abs(by - cand.y)) * 1.5;
        if (score < bestScore) { bestScore = score; bestBox = box; }
      }
      placedBoxes[item.idx] = bestBox;
    }

    // Iterative 2D relaxation to eliminate any residual box-box or box-dot overlap
    const margin = 4;
    for (let iter = 0; iter < 50; iter++) {
      let moved = false;
      for (let i = 0; i < placedBoxes.length; i++) {
        const a = placedBoxes[i];
        for (let j = i + 1; j < placedBoxes.length; j++) {
          const b = placedBoxes[j];
          const ox = Math.min(a.x + a.w + margin, b.x + b.w + margin) - Math.max(a.x, b.x);
          const oy = Math.min(a.y + a.h + margin, b.y + b.h + margin) - Math.max(a.y, b.y);
          if (ox > 0 && oy > 0) {
            moved = true;
            const acx = a.x + a.w / 2, acy = a.y + a.h / 2;
            const bcx = b.x + b.w / 2, bcy = b.y + b.h / 2;
            if (oy <= ox) {
              const push = oy / 2 + 0.6;
              const dir = acy <= bcy ? -1 : 1;
              a.y = clampY(a.y + dir * push, a.h);
              b.y = clampY(b.y - dir * push, b.h);
            } else {
              const push = ox / 2 + 0.6;
              const dir = acx <= bcx ? -1 : 1;
              a.x = clampX(a.x + dir * push, a.w);
              b.x = clampX(b.x - dir * push, b.w);
            }
          }
        }
        // Keep clear of all plotted dots
        for (let k = 0; k < dots.length; k++) {
          const dt = dots[k];
          const nearX = Math.max(a.x, Math.min(dt.cx, a.x + a.w));
          const nearY = Math.max(a.y, Math.min(dt.cy, a.y + a.h));
          const dx = (a.x + a.w / 2) - dt.cx;
          const dy = (a.y + a.h / 2) - dt.cy;
          const dist = Math.hypot(dt.cx - nearX, dt.cy - nearY);
          if (dist < 9) {
            moved = true;
            const push = (9 - dist) + 0.8;
            if (Math.abs(dy) >= Math.abs(dx)) {
              a.y = clampY(a.y + (dy >= 0 ? push : -push), a.h);
            } else {
              a.x = clampX(a.x + (dx >= 0 ? push : -push), a.w);
            }
          }
        }
      }
      if (!moved) break;
    }

    // 1) Render leader lines first (behind dots & pills)
    dots.forEach((d, idx) => {
      const box = placedBoxes[idx];
      const nearX = Math.max(box.x, Math.min(d.cx, box.x + box.w));
      const nearY = Math.max(box.y, Math.min(d.cy, box.y + box.h));
      const dist = Math.hypot(d.cx - nearX, d.cy - nearY);
      if (dist > 7) {
        svg += `<line x1="${d.cx.toFixed(1)}" y1="${d.cy.toFixed(1)}" x2="${nearX.toFixed(1)}" y2="${nearY.toFixed(1)}" stroke="${d.color}" stroke-width="0.9" stroke-dasharray="2,2" opacity="0.65"/>`;
      }
    });

    // 2) Render dots
    dots.forEach((d) => {
      const tip = `${d.fullName} | Annualized Return: ${fmtPct(d.p.cagr, 1)} | Annualized Volatility: ${fmtPctNoSign(d.p.vol, 1)}`;
      if (d.p.isBenchmark) {
        const s = 6.2;
        svg += `<polygon points="${d.cx.toFixed(1)},${(d.cy - s).toFixed(1)} ${(d.cx + s).toFixed(1)},${d.cy.toFixed(1)} ${d.cx.toFixed(1)},${(d.cy + s).toFixed(1)} ${(d.cx - s).toFixed(1)},${d.cy.toFixed(1)}" fill="${d.color}" stroke="#fff" stroke-width="1.5"><title>${esc(tip)}</title></polygon>`;
      } else if (d.p.isRf) {
        const s = 6.0;
        svg += `<polygon points="${d.cx.toFixed(1)},${(d.cy - s).toFixed(1)} ${(d.cx + s).toFixed(1)},${(d.cy + s * 0.85).toFixed(1)} ${(d.cx - s).toFixed(1)},${(d.cy + s * 0.85).toFixed(1)}" fill="${d.color}" stroke="#fff" stroke-width="1.5"><title>${esc(tip)}</title></polygon>`;
      } else {
        svg += `<circle cx="${d.cx.toFixed(1)}" cy="${d.cy.toFixed(1)}" r="5.5" fill="${d.color}" stroke="#fff" stroke-width="1.5"><title>${esc(tip)}</title></circle>`;
      }
    });

    // 3) Render crisp 2-line pill labels on top
    dots.forEach((d, idx) => {
      const box = placedBoxes[idx];
      const midX = box.x + box.w / 2;
      const tip = `${d.fullName} | Annualized Return: ${fmtPct(d.p.cagr, 1)} | Annualized Volatility: ${fmtPctNoSign(d.p.vol, 1)}`;
      svg += `<g><title>${esc(tip)}</title>`;
      svg += `<rect x="${box.x.toFixed(1)}" y="${box.y.toFixed(1)}" width="${box.w.toFixed(1)}" height="${box.h.toFixed(1)}" rx="4" fill="rgba(255,255,255,0.92)" stroke="${d.color}" stroke-width="0.75" stroke-opacity="0.45"/>`;
      svg += `<text x="${midX.toFixed(1)}" y="${(box.y + 10.8).toFixed(1)}" text-anchor="middle" fill="#000000" font-size="${d.f1}" font-weight="700" style="font-size:${d.f1}px;font-weight:700">${esc(d.line1)}</text>`;
      svg += `<text x="${midX.toFixed(1)}" y="${(box.y + 21.2).toFixed(1)}" text-anchor="middle" fill="#000000" font-size="9" style="font-size:9px;font-variant-numeric:tabular-nums">${esc(d.line2)}</text>`;
      svg += `</g>`;
    });

    svg += '</svg></div>';
    container.innerHTML = svg;
  }

  // ---------------- 3. 年度回报分组柱形图（带柱上数字标签，区分全年与部分） ----------------
  function renderAnnualBarChart(container, annualData, colors) {
    if (!container) return;
    if (!annualData || !annualData.years || annualData.years.length === 0) {
      container.innerHTML = '<div class="chart-empty">当前主图区间内暂无可展示的年度回报。</div>';
      return;
    }

    const years = annualData.years;
    const series = annualData.series;
    const nYears = years.length;
    const nFunds = series.length;
    const BASE_YEARS = 10;
    const containerW = (container.clientWidth && container.clientWidth > 200) ? Math.floor(container.clientWidth) : 1240;
    const pad = { top: 28, right: 20, bottom: 48, left: 52 };
    // Keep viewBox width >= 820 (matching Total Return) so mobile CSS scaling never magnifies axis/legend fonts
    const baseW = Math.max(820, containerW);
    const basePlotW = baseW - pad.left - pad.right;
    // 10-year baseline (including 10Y + YTD = 11 calendar columns):
    // <= 9 years: chart width scales naturally to nYears (does not stretch full-row);
    // 10-11 years: fits container width cleanly without horizontal scroll;
    // > 11 years: expands proportionally with horizontal scroll.
    const needsScroll = nYears > 11;
    const isFullFit = nYears >= BASE_YEARS && nYears <= 11;
    const slotW = isFullFit ? (basePlotW / nYears) : (basePlotW / BASE_YEARS);
    const W = isFullFit
      ? baseW
      : Math.max(460, Math.ceil(nYears * slotW + pad.left + pad.right));
    const plotW = W - pad.left - pad.right;

    const annLegItems = series.map((s, fi) => ({
      label: String(s.label || s.ticker || ''),
      color: s.color || colors[fi % colors.length],
      shape: 'rect'
    }));
    const annLeg = layoutBottomLegend(annLegItems, plotW, 10.5);
    pad.top = 24;
    pad.bottom = 56 + annLeg.totalH;
    const H = 296 + annLeg.totalH;
    const plotH = H - pad.top - pad.bottom;

    let minV = 0, maxV = 0;
    for (const s of series) {
      for (const v of s.values) {
        if (v !== null && Number.isFinite(v)) {
          if (v < minV) minV = v;
          if (v > maxV) maxV = v;
        }
      }
    }
    const ticks = niceTicks(minV * 1.24 - 0.03, maxV * 1.24 + 0.03, 5);
    const yLo = ticks[0], yHi = ticks[ticks.length - 1];
    const yMap = v => pad.top + plotH - ((v - yLo) / Math.max(1e-9, yHi - yLo)) * plotH;
    const yZero = yMap(0);

    const svgAttrs = needsScroll
      ? `width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" class="svg-chart-fixed"`
      : (isFullFit
        ? `viewBox="0 0 ${W} ${H}" class="svg-chart" style="width:100%;height:auto;display:block"`
        : `width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" class="svg-chart-fixed" style="max-width:100%;height:auto;display:block"`);
    let svg = `<div class="${needsScroll ? 'chart-scroll-x' : 'chart-wrap'}"><svg ${svgAttrs} role="img" aria-label="Calendar Year Returns">`;

    for (const t of ticks) {
      const y = yMap(t);
      const isZero = Math.abs(t) < 1e-9;
      svg += `<line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${W - pad.right}" y2="${y.toFixed(1)}" stroke="${isZero ? 'var(--axis-strong)' : 'var(--grid-line)'}" stroke-width="${isZero ? 1.3 : 1}"/>`;
      svg += `<text x="${pad.left - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" class="axis-text" font-size="10.5" style="font-size:10.5px">${fmtPctNoSign(t, 0)}</text>`;
    }

    const groupW = plotW / nYears;
    const innerPad = Math.min(14, groupW * 0.10);
    const barGap = nFunds <= 5 ? 3 : 2;
    const barW = Math.max(5, Math.min(48, (groupW - innerPad * 2 - (nFunds - 1) * barGap) / Math.max(1, nFunds)));

    for (let yi = 0; yi < nYears; yi++) {
      const gx = pad.left + yi * groupW;
      const totalBarsW = nFunds * barW + (nFunds - 1) * barGap;
      const startX = gx + (groupW - totalBarsW) / 2;

      const annFontPx = Math.max(6.5, Math.min(9.5, (barW + barGap) / 3.4));
      const placedLbls = [];
      for (let fi = 0; fi < nFunds; fi++) {
        const val = series[fi].values[yi];
        if (val === null || !Number.isFinite(val)) continue;
        const bx = startX + fi * (barW + barGap);
        const yVal = yMap(val);
        const topY = Math.min(yZero, yVal);
        const barH = Math.max(1, Math.abs(yVal - yZero));
        const color = series[fi].color || colors[fi % colors.length];
        const barLbl = series[fi].fullLabel || series[fi].label || series[fi].ticker;
        svg += `<rect x="${bx.toFixed(1)}" y="${topY.toFixed(1)}" width="${barW.toFixed(1)}" height="${barH.toFixed(1)}" rx="2" fill="${color}" opacity="${series[fi].isBenchmark ? '0.82' : '0.9'}"><title>${esc(barLbl)} ${esc(years[yi].label)}: ${fmtPct(val, 2)}</title></rect>`;
        // 柱上数字标签（统一保留 1 位小数，自适应字号 + 相邻防重叠错位）
        const lblTxt = (val * 100).toFixed(1) + '%';
        const lblW = lblTxt.length * annFontPx * 0.58 + 2;
        const cx = bx + barW / 2;
        let lblY = val >= 0 ? (topY - 3.5) : (topY + barH + annFontPx + 1.5);
        for (let tries = 0; tries < 4; tries++) {
          const hit = placedLbls.some(p => Math.abs(cx - p.cx) < (lblW + p.w) / 2 && Math.abs(lblY - p.y) < annFontPx + 1.5);
          if (!hit) break;
          lblY = val >= 0 ? (lblY - (annFontPx + 1.8)) : (lblY + (annFontPx + 1.8));
        }
        lblY = Math.max(pad.top + annFontPx, Math.min(H - pad.bottom + 12, lblY));
        placedLbls.push({ cx, y: lblY, w: lblW });
        svg += `<text x="${cx.toFixed(1)}" y="${lblY.toFixed(1)}" text-anchor="middle" class="bar-val-label" font-size="${annFontPx.toFixed(1)}" style="font-size:${annFontPx.toFixed(1)}px">${lblTxt}</text>`;
      }

      const ym = years[yi];
      const yAxisBottom = pad.top + plotH;
      svg += `<text x="${(gx + groupW / 2).toFixed(1)}" y="${(yAxisBottom + 20).toFixed(1)}" text-anchor="middle" class="axis-text ${ym.isPartial ? 'axis-partial' : ''}" font-size="10.5" style="font-size:10.5px">${esc(ym.year)}</text>`;
      if (ym.isPartial) {
        const pr = ym.partialRange || `${(ym.firstDt || ym.baseDt || '').slice(5, 7)}/${(ym.firstDt || ym.baseDt || '').slice(8, 10)}-${(ym.endDt || '').slice(5, 7)}/${(ym.endDt || '').slice(8, 10)}`;
        svg += `<text x="${(gx + groupW / 2).toFixed(1)}" y="${(yAxisBottom + 33).toFixed(1)}" text-anchor="middle" class="axis-sub" font-size="9" fill="#000000" style="font-size:9px;fill:#000000">${esc(pr)}</text>`;
      }
    }
    svg += renderBottomLegendSvg(annLeg, pad.left, plotW, pad.top + plotH + 52);

    svg += '</svg></div>';
    container.innerHTML = svg;
  }

  // ---------------- 4. 滚动年化回报 / 滚动年化波动率图 ----------------
  function renderRollingLineChart(container, rollingSeries, colors, opts) {
    if (!container) return;
    const kind = opts.kind || 'return';
    const isRet = kind === 'return';
    const isVol = kind === 'vol';
    const isSharpe = kind === 'sharpe';
    const isActiveRet = kind === 'activeReturn';
    const isTe = kind === 'te';
    const isIr = kind === 'ir';
    const isBeta = kind === 'beta';
    const isAlpha = kind === 'alpha';
    const isCorr = kind === 'corr';
    const isPctAxis = isRet || isVol || isActiveRet || isTe || isAlpha;
    const isSignedPct = isRet || isActiveRet || isAlpha;
    const isBenchMetric = isActiveRet || isTe || isIr || isBeta || isAlpha || isCorr;
    const propLookup = {
      return: 'retPoints',
      vol: 'volPoints',
      sharpe: 'sharpePoints',
      activeReturn: 'activeRetPoints',
      te: 'tePoints',
      ir: 'irPoints',
      beta: 'betaPoints',
      alpha: 'alphaPoints',
      corr: 'corrPoints'
    };
    const getPts = (s) => (s && s[propLookup[kind] || 'retPoints']) || [];
    const allPts = [];
    for (const s of rollingSeries) {
      for (const p of getPts(s)) allPts.push(p);
    }
    if (allPts.length < 2) {
      const labelMap = {
        return: 'annualized return',
        vol: 'annualized volatility',
        sharpe: 'Sharpe ratio',
        activeReturn: 'annualized active return',
        te: 'annualized tracking error',
        ir: 'annualized information ratio',
        beta: 'beta vs. benchmark',
        alpha: 'annualized alpha',
        corr: 'correlation vs. benchmark'
      };
      const extraHint = isBenchMetric ? ' (requires an active same-currency benchmark)' : '';
      container.innerHTML = `<div class="chart-empty">Insufficient complete calendar months (${opts.windowMonths}M required) within the selected window to compute rolling ${labelMap[kind] || kind}${extraHint}.</div>`;
      return;
    }

    const allDates = Array.from(new Set(allPts.map(p => p.date))).sort();
    const dateIndex = new Map(allDates.map((d, i) => [d, i]));
    let minV = Math.min(...allPts.map(p => p.value));
    let maxV = Math.max(...allPts.map(p => p.value));
    if (isRet || isSharpe || isActiveRet || isIr || isAlpha) {
      minV = Math.min(minV, 0);
      maxV = Math.max(maxV, 0);
    } else if (isCorr) {
      minV = Math.max(-1, Math.min(minV, 0));
      maxV = Math.min(1, Math.max(maxV, 0));
      if (Math.abs(maxV - minV) < 1e-6) { minV = Math.max(-1, minV - 0.1); maxV = Math.min(1, maxV + 0.1); }
    } else if (isBeta) {
      if (Math.abs(maxV - minV) < 1e-6) { minV -= 0.1; maxV += 0.1; }
    } else {
      minV = Math.max(0, minV * 0.9);
    }

    const nSeries = rollingSeries.length;
    const rollCols = nSeries <= 1 ? 1 : ((nSeries === 2 || nSeries === 4) ? 2 : 3);
    const pillRows = Math.max(1, Math.ceil(nSeries / rollCols));
    const W = 680;
    const rollLegItems = rollingSeries.map((s, si) => ({
      label: String(s.label || s.ticker || ''),
      color: s.color || colors[si % colors.length],
      shape: 'line',
      dashed: Boolean(s.isBenchmark)
    }));
    const hasPosTable = isRet || isActiveRet;
    const rollLeg = hasPosTable ? { rows: [], totalH: 0 } : layoutBottomLegend(rollLegItems, W - 48 - 18, 10.5);
    const baseH = hasPosTable ? 255 : ((isVol || isTe) ? 345 : 262);
    const H = baseH + (hasPosTable ? 0 : (12 + rollLeg.totalH));
    const pad = { top: 14, right: 18, bottom: hasPosTable ? 26 : (40 + rollLeg.totalH), left: 48 };
    const plotW = W - pad.left - pad.right;
    const plotH = H - pad.top - pad.bottom;

    const ticks = niceTicks(minV, maxV, 7);
    const yLo = ticks[0], yHi = ticks[ticks.length - 1];
    const yStep = ticks.length > 1 ? Math.abs(ticks[1] - ticks[0]) : 0.01;
    const pctDecimals = yStep < 0.01 - 1e-9 ? 1 : 0;
    const xMap = d => pad.left + (dateIndex.get(d) / Math.max(1, allDates.length - 1)) * plotW;
    const yMap = v => pad.top + plotH - ((v - yLo) / Math.max(1e-9, yHi - yLo)) * plotH;

    let badgesHtml = '';
    if (hasPosTable) {
      const statBySeries = rollingSeries.map(s => {
        if (isRet) {
          return { total: Number(s.totalWindows) || 0, pos: Number(s.posWindows) || 0 };
        }
        const pts = getPts(s).filter(p => p && Number.isFinite(p.value));
        return { total: pts.length, pos: pts.filter(p => p.value > 0).length };
      });
      const totals = statBySeries.map(st => st.total).filter(v => Number.isFinite(v) && v > 0);
      const minTot = totals.length ? Math.min(...totals) : 0;
      const maxTot = totals.length ? Math.max(...totals) : 0;
      const totHeader = minTot === maxTot ? `Total: ${maxTot}` : `Total: ${minTot}–${maxTot}`;
      const colgroup = `<colgroup><col class="roll-col-first"/>${rollingSeries.map(() => '<col class="roll-col-data"/>').join('')}</colgroup>`;
      const hdrCells = rollingSeries.map((s, si) => {
        const c = s.color || colors[si % colors.length];
        const lbl = String(s.label || s.ticker || '');
        if (s.isBenchmark) {
          const iconStyle = `display:inline-block;width:12px;height:0;border-top:2px dashed ${c};vertical-align:middle;margin-right:3px;flex-shrink:0`;
          const bmM = lbl.match(/^BM\s*(\(.+\))$/i);
          const line1 = bmM ? 'BM' : lbl;
          const line2 = bmM ? bmM[1] : '';
          return `<th class="roll-th-bm" title="${esc(lbl)}"><div class="roll-th-inner"><i style="${iconStyle}"></i><span>${esc(line1)}</span></div>${line2 ? `<div class="roll-bm-sub">${esc(line2)}</div>` : ''}</th>`;
        }
        const iconStyle = `display:inline-block;width:8px;height:8px;border-radius:50%;background:${c}`;
        return `<th class="roll-th-fund" title="${esc(lbl)}"><div class="roll-th-dot"><i style="${iconStyle}"></i></div><div class="roll-th-name">${esc(lbl)}</div></th>`;
      }).join('');
      const cntCells = statBySeries.map(st => {
        const diffNote = (minTot !== maxTot && st.total > 0) ? `/${st.total}` : '';
        return `<td>${st.total > 0 ? `${st.pos}${diffNote}` : '—'}</td>`;
      }).join('');
      const pctCells = statBySeries.map(st => {
        const ratio = st.total > 0 ? `${((st.pos / st.total) * 100).toFixed(1)}%` : '—';
        return `<td>${ratio}</td>`;
      }).join('');
      badgesHtml = `<div class="roll-pos-table-wrap"><table class="roll-pos-table">${colgroup}<thead><tr><th class="roll-pos-corner">${esc(totHeader)}</th>${hdrCells}</tr></thead><tbody><tr><td class="roll-pos-rowlbl">Pos. Per.</td>${cntCells}</tr><tr><td class="roll-pos-rowlbl">Pos. %</td>${pctCells}</tr></tbody></table></div>`;
    }

    let svg = `${badgesHtml}<div class="chart-wrap"><svg viewBox="0 0 ${W} ${H}" class="svg-chart">`;
    for (const t of ticks) {
      const y = yMap(t);
      const isRef = ((isRet || isSharpe || isActiveRet || isIr || isAlpha || isCorr) && Math.abs(t) < 1e-9) || (isBeta && Math.abs(t - 1) < 1e-9);
      svg += `<line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${W - pad.right}" y2="${y.toFixed(1)}" stroke="${isRef ? 'var(--axis-strong)' : 'var(--grid-line)'}" stroke-dasharray="${isRef ? '4,3' : ''}"/>`;
      const yLbl = isPctAxis ? fmtPctNoSign(t, pctDecimals) : Number(t).toFixed(2);
      svg += `<text x="${pad.left - 6}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" class="axis-text rolling-axis" font-size="10.5">${yLbl}</text>`;
    }

    const plotBottom = pad.top + plotH;
    const xCount = Math.min(9, allDates.length);
    for (let i = 0; i < xCount; i++) {
      const idx = Math.round((i / Math.max(1, xCount - 1)) * (allDates.length - 1));
      const x = pad.left + (idx / Math.max(1, allDates.length - 1)) * plotW;
      svg += `<line x1="${x.toFixed(1)}" y1="${plotBottom.toFixed(1)}" x2="${x.toFixed(1)}" y2="${(plotBottom + 3.5).toFixed(1)}" stroke="var(--axis-strong)"/>`;
      svg += `<text x="${x.toFixed(1)}" y="${(plotBottom + 17).toFixed(1)}" text-anchor="${i === 0 ? 'start' : (i === xCount - 1 ? 'end' : 'middle')}" class="axis-text rolling-axis" font-size="10.5">${allDates[idx].slice(0, 7)}</text>`;
    }
    if (!hasPosTable) svg += renderBottomLegendSvg(rollLeg, pad.left, plotW, plotBottom + 36);

    const seriesMeta = rollingSeries.map((s, si) => {
      const pts = getPts(s);
      const byDate = new Map();
      const byYm = new Map();
      for (const p of pts) {
        byDate.set(p.date, p.value);
        byYm.set(p.ym || p.date.slice(0, 7), p.value);
      }
      return { ticker: s.label || s.ticker, color: s.color || colors[si % colors.length], isBenchmark: Boolean(s.isBenchmark), pts, byDate, byYm };
    });

    seriesMeta.forEach((sm) => {
      if (sm.pts.length < 2) return;
      const dPath = sm.pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${xMap(p.date).toFixed(1)},${yMap(p.value).toFixed(1)}`).join('');
      const dashAttr = sm.isBenchmark ? ' stroke-dasharray="5,3"' : '';
      svg += `<path d="${dPath}" fill="none" stroke="${sm.color}" stroke-width="1.8"${dashAttr}/>`;
    });

    // Hover crosshair + active dots + floating tooltip (same UX as Total Return)
    svg += `<line class="hover-line" x1="0" y1="${pad.top}" x2="0" y2="${plotBottom.toFixed(1)}" stroke="var(--text-muted)" stroke-dasharray="3,3" visibility="hidden"/>`;
    seriesMeta.forEach((sm, si) => {
      svg += `<circle class="hover-dot" data-si="${si}" cx="0" cy="0" r="3.4" fill="${sm.color}" stroke="#fff" stroke-width="1.3" visibility="hidden"/>`;
    });
    svg += `<rect class="hover-rect" x="${pad.left}" y="${pad.top}" width="${plotW}" height="${plotH}" fill="transparent" style="cursor:crosshair"/>`;
    svg += `</svg><div class="chart-tooltip" style="display:none"></div></div>`;

    container.innerHTML = svg;

    if (hasPosTable) {
      const posWrap = container.querySelector('.roll-pos-table-wrap');
      const posTbl = posWrap ? posWrap.querySelector('.roll-pos-table') : null;
      if (posTbl && posWrap && posWrap.clientWidth > 0) {
        const avail = posWrap.clientWidth;
        const firstCol = posTbl.querySelector('.roll-col-first');
        const allCells = Array.from(posTbl.querySelectorAll('th, td'));
        const checkCells = Array.from(posTbl.querySelectorAll('th.roll-th-fund, th.roll-th-bm, td'));
        let fs = 10.5;
        let padH = 6;
        const applyStyle = () => {
          posTbl.style.fontSize = `${fs}px`;
          if (firstCol) {
            const c1w = Math.max(54, Math.ceil(fs * 6.8 + padH * 2));
            firstCol.style.width = `${c1w}px`;
          }
          allCells.forEach(cell => {
            cell.style.paddingLeft = `${padH}px`;
            cell.style.paddingRight = `${padH}px`;
          });
        };
        const hasOverflow = () => {
          if (posTbl.scrollWidth > avail + 1) return true;
          return checkCells.some(cell => cell.scrollWidth > cell.clientWidth + 1);
        };
        applyStyle();
        while (hasOverflow() && (padH > 2 || fs > 6.5)) {
          if (padH > 2) padH = Math.max(2, padH - 1);
          else fs = Math.max(6.5, Math.round((fs - 0.5) * 10) / 10);
          applyStyle();
        }
      }
    }

    const wrap = container.querySelector('.chart-wrap');
    const svgEl = container.querySelector('svg');
    const hLine = container.querySelector('.hover-line');
    const hRect = container.querySelector('.hover-rect');
    const tip = container.querySelector('.chart-tooltip');
    const hDots = container.querySelectorAll('.hover-dot');
    if (!hRect || !svgEl || !wrap || !tip) return;

    const fmtHoverVal = (v) => {
      if (v === null || v === undefined || !Number.isFinite(v)) return '—';
      if (isSignedPct) return fmtPct(v, 2);
      if (isVol || isTe) return fmtPctNoSign(v, 2);
      if (isBeta || isCorr) return Number(v).toFixed(3);
      return Number(v).toFixed(2);
    };

    hRect.addEventListener('mousemove', (ev) => {
      const rect = svgEl.getBoundingClientRect();
      if (!rect.width) return;
      const relX = ((ev.clientX - rect.left) / rect.width) * W;
      const frac = Math.max(0, Math.min(1, (relX - pad.left) / Math.max(1, plotW)));
      const dIdx = Math.round(frac * (allDates.length - 1));
      const dt = allDates[dIdx];
      const ym = dt.slice(0, 7);
      const xPos = xMap(dt);

      hLine.setAttribute('x1', xPos.toFixed(1));
      hLine.setAttribute('x2', xPos.toFixed(1));
      hLine.setAttribute('visibility', 'visible');

      let html = `<div class="tt-date">${esc(dt)}</div>`;
      seriesMeta.forEach((sm, si) => {
        const val = sm.byDate.has(dt) ? sm.byDate.get(dt) : (sm.byYm.has(ym) ? sm.byYm.get(ym) : null);
        const dotEl = hDots[si];
        if (val !== null && Number.isFinite(val)) {
          if (dotEl) {
            dotEl.setAttribute('cx', xPos.toFixed(1));
            dotEl.setAttribute('cy', yMap(val).toFixed(1));
            dotEl.setAttribute('visibility', 'visible');
          }
          html += `<div class="tt-row"><span class="tt-dot" style="background:${sm.color}"></span><span>${esc(sm.ticker)}</span><strong>${fmtHoverVal(val)}</strong></div>`;
        } else if (dotEl) {
          dotEl.setAttribute('visibility', 'hidden');
        }
      });

      tip.innerHTML = html;
      tip.style.display = 'block';
      const wRect = wrap.getBoundingClientRect();
      const tipW = tip.offsetWidth || 175;
      const tipH = tip.offsetHeight || 90;
      let left = ev.clientX - wRect.left + 12;
      if (left + tipW > wRect.width - 4) left = ev.clientX - wRect.left - tipW - 12;
      let top = ev.clientY - wRect.top - 12;
      if (top + tipH > wRect.height - 4) top = wRect.height - tipH - 4;
      tip.style.left = Math.max(4, left) + 'px';
      tip.style.top = Math.max(4, top) + 'px';
    });

    hRect.addEventListener('mouseleave', () => {
      hLine.setAttribute('visibility', 'hidden');
      hDots.forEach(d => d.setAttribute('visibility', 'hidden'));
      tip.style.display = 'none';
    });
  }

  // ---------------- 5. 月收益分布直方图（仅完整月） ----------------
  function renderMonthlyHistogram(container, completeMonths, color) {
    if (!container) return;
    if (!completeMonths || completeMonths.length === 0) {
      container.innerHTML = '<div class="chart-empty">No complete calendar months in selected window (partial months excluded).</div>';
      return;
    }

    const rets = completeMonths.map(m => m.ret).filter(Number.isFinite);
    const sorted = rets.slice().sort((a, b) => a - b);
    const n = sorted.length;
    const minR = sorted[0];
    const maxR = sorted[n - 1];
    const qVal = (p) => sorted[Math.max(0, Math.min(n - 1, Math.floor(p * (n - 1))))];

    // Symmetric 0%-centered binning + automatic outlier tail grouping when a single shock stretches the axis
    let coreLo = Math.min(0, minR);
    let coreHi = Math.max(0, maxR);
    let clipLeft = false;
    let clipRight = false;
    if (n >= 18) {
      const p02 = sorted[Math.max(1, Math.round(0.02 * (n - 1)))];
      const p98 = sorted[Math.min(n - 2, Math.round(0.98 * (n - 1)))];
      const iqr = Math.max(qVal(0.75) - qVal(0.25), 0.004);
      if (minR < 0 && Math.abs(minR) > Math.max(Math.abs(p02) * 2.2, iqr * 4.5)) {
        coreLo = Math.min(0, p02);
        clipLeft = true;
      }
      if (maxR > 0 && maxR > Math.max(p98 * 2.2, iqr * 4.5)) {
        coreHi = Math.max(0, p98);
        clipRight = true;
      }
    }

    const coreAbs = Math.max(Math.abs(coreLo), Math.abs(coreHi), 0.001);
    // 9 bins per side: 8 inner symmetric bins + 1 outer tail bin (< -X% / > +X%)
    const sideBins = 8;
    const NICE_STEPS = [0.0005, 0.001, 0.0015, 0.002, 0.0025, 0.003, 0.004, 0.005, 0.006, 0.0075, 0.01, 0.0125, 0.015, 0.02, 0.025, 0.03, 0.04, 0.05, 0.06, 0.08, 0.10];
    let binSize = NICE_STEPS[NICE_STEPS.length - 1];
    for (const step of NICE_STEPS) {
      if (sideBins * step >= coreAbs - 1e-9) {
        binSize = step;
        break;
      }
    }

    const negBins = sideBins;
    const posBins = sideBins;
    const innerLo = -sideBins * binSize;
    const innerHi = sideBins * binSize;

    const hasLeftTail = true;
    const hasRightTail = true;

    const bins = [];
    if (hasLeftTail) {
      bins.push({ lo: -Infinity, hi: innerLo, count: 0, isNeg: true, isTail: 'left' });
    }
    for (let i = 0; i < negBins; i++) {
      bins.push({ lo: (-negBins + i) * binSize, hi: (-negBins + i + 1) * binSize, count: 0, isNeg: true, isTail: null });
    }
    const zeroIdx = bins.length;
    for (let i = 0; i < posBins; i++) {
      bins.push({ lo: i * binSize, hi: (i + 1) * binSize, count: 0, isNeg: false, isTail: null });
    }
    if (hasRightTail) {
      bins.push({ lo: innerHi, hi: Infinity, count: 0, isNeg: false, isTail: 'right' });
    }
    if (bins.length === 0) {
      bins.push({ lo: 0, hi: binSize, count: 0, isNeg: false, isTail: null });
    }

    for (const r of rets) {
      if (hasLeftTail && r < innerLo - 1e-12) {
        bins[0].count++;
        continue;
      }
      if (hasRightTail && r > innerHi + 1e-12) {
        bins[bins.length - 1].count++;
        continue;
      }
      const offset = hasLeftTail ? 1 : 0;
      let bi = offset + Math.floor((r - innerLo) / binSize);
      if (r < 0 && bi >= zeroIdx) bi = Math.max(offset, zeroIdx - 1);
      if (r >= 0 && bi < zeroIdx) bi = Math.min(bins.length - 1, zeroIdx);
      const maxInner = hasRightTail ? bins.length - 2 : bins.length - 1;
      bi = Math.max(offset, Math.min(maxInner, bi));
      bins[bi].count++;
    }

    const fmtBinPct = (v) => {
      const p = v * 100;
      if (Math.abs(p) < 1e-9) return '0%';
      const rounded = Math.round(p * 100) / 100;
      const dec = Number.isInteger(rounded) ? 0 : (Math.abs(rounded * 10 - Math.round(rounded * 10)) < 1e-6 ? 1 : 2);
      return `${rounded.toFixed(dec)}%`;
    };

    const maxCnt = Math.max(1, ...bins.map(b => b.count));
    const W = 680, H = 310;
    const pad = { top: 22, right: 20, bottom: 42, left: 36 };
    const plotW = W - pad.left - pad.right;
    const plotH = H - pad.top - pad.bottom;
    const bw = plotW / bins.length;
    const baseY = pad.top + plotH;

    let svg = `<div class="chart-wrap"><svg viewBox="0 0 ${W} ${H}" class="svg-chart">`;
    const yTicks = niceTicks(0, maxCnt, 4);
    const yHi = yTicks[yTicks.length - 1];
    for (const t of yTicks) {
      if (!Number.isInteger(t)) continue;
      const y = pad.top + plotH - (t / Math.max(1, yHi)) * plotH;
      svg += `<line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${W - pad.right}" y2="${y.toFixed(1)}" stroke="${t === 0 ? 'var(--axis-strong)' : 'var(--grid-line)'}"/>`;
      svg += `<text x="${pad.left - 6}" y="${(y + 4).toFixed(1)}" text-anchor="end" class="axis-text">${t}</text>`;
    }

    if (zeroIdx > 0 && zeroIdx < bins.length) {
      const xz = pad.left + zeroIdx * bw;
      svg += `<line x1="${xz.toFixed(1)}" y1="${pad.top}" x2="${xz.toFixed(1)}" y2="${baseY.toFixed(1)}" stroke="var(--axis-strong)" stroke-width="1.1" stroke-dasharray="3,3"/>`;
    }

    const barGap = Math.max(2, Math.min(4.5, bw * 0.14));
    const barW = Math.max(4, bw - barGap);
    bins.forEach((b, i) => {
      const x = pad.left + i * bw + barGap / 2;
      const h = (b.count / Math.max(1, yHi)) * plotH;
      const y = baseY - h;
      const fill = b.isNeg ? '#dc2626' : (color || '#1e40af');
      const rangeLbl = b.isTail === 'left'
        ? `< ${fmtBinPct(b.hi)} (min ${fmtPct(minR, 2)})`
        : (b.isTail === 'right' ? `> ${fmtBinPct(b.lo)} (max ${fmtPct(maxR, 2)})` : `${fmtBinPct(b.lo)} to ${fmtBinPct(b.hi)}`);
      svg += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="2" fill="${fill}" opacity="${b.isTail ? '0.68' : '0.86'}"><title>${esc(rangeLbl)}: ${b.count} ${b.count === 1 ? 'month' : 'months'}</title></rect>`;
      if (b.count > 0) {
        svg += `<text x="${(x + barW / 2).toFixed(1)}" y="${(y - 4).toFixed(1)}" text-anchor="middle" class="bar-val-label" style="font-size:10px">${b.count}</text>`;
      }
    });

    const boundaryLabels = [];
    for (let k = 0; k <= bins.length; k++) {
      if (k === 0 && hasLeftTail) {
        boundaryLabels.push(`≤${fmtBinPct(innerLo)}`);
      } else if (k === bins.length && hasRightTail) {
        boundaryLabels.push(`≥${fmtBinPct(innerHi)}`);
      } else {
        const bIdx = k < bins.length ? k : bins.length - 1;
        const val = k < bins.length ? bins[bIdx].lo : bins[bIdx].hi;
        boundaryLabels.push(Number.isFinite(val) ? fmtBinPct(val) : '');
      }
    }
    const maxLblLen = Math.max(...boundaryLabels.map(l => l.length));
    const estPx = maxLblLen * 6.2 + 8;
    const labelStep = bw >= estPx ? 1 : (bw * 2 >= estPx ? 2 : 4);
    for (let k = 0; k <= bins.length; k++) {
      if (hasLeftTail && k === 0) continue;
      if (hasRightTail && k === bins.length) continue;
      const xk = pad.left + k * bw;
      const isZero = k === zeroIdx;
      const isOuterEdge = (hasLeftTail && k === 1) || (hasRightTail && k === bins.length - 1);
      const showLabel = !isOuterEdge && (isZero || (Math.abs(k - zeroIdx) % labelStep === 0));
      svg += `<line x1="${xk.toFixed(1)}" y1="${baseY.toFixed(1)}" x2="${xk.toFixed(1)}" y2="${(baseY + (showLabel ? 5 : 3)).toFixed(1)}" stroke="${isZero ? '#000000' : 'var(--axis-strong)'}" stroke-width="${isZero ? 1.3 : 1}"/>`;
      if (showLabel && boundaryLabels[k]) {
        svg += `<text x="${xk.toFixed(1)}" y="${(baseY + 18).toFixed(1)}" text-anchor="middle" class="axis-text" style="font-size:10px;fill:#000000;${isZero ? 'font-weight:700;' : ''}">${esc(boundaryLabels[k])}</text>`;
      }
    }
    if (hasLeftTail) {
      svg += `<text x="${(pad.left + bw / 2).toFixed(1)}" y="${(baseY + 18).toFixed(1)}" text-anchor="middle" class="axis-text" style="font-size:9.5px;fill:#000000;font-weight:600">&lt;${esc(fmtBinPct(innerLo))}</text>`;
    }
    if (hasRightTail) {
      svg += `<text x="${(pad.left + (bins.length - 0.5) * bw).toFixed(1)}" y="${(baseY + 18).toFixed(1)}" text-anchor="middle" class="axis-text" style="font-size:9.5px;fill:#000000;font-weight:600">&gt;${esc(fmtBinPct(innerHi))}</text>`;
    }

    svg += '</svg></div>';
    container.innerHTML = svg;
  }


  // ---------------- 5b. 历史回撤水下图（Drawdown Chart，带悬停浮层） ----------------
  function renderDrawdownChart(container, ddData, opts) {
    if (!container) return;
    if (!ddData || !ddData.dates || ddData.dates.length < 2) {
      container.innerHTML = '<div class="chart-empty">No sufficient data in the selected window to display historical drawdown.</div>';
      return;
    }

    const dates = ddData.dates;
    const dds = ddData.drawdowns;
    const vals = ddData.values;
    const pkVals = ddData.peakVals || [];
    const pkDates = ddData.peakDates || [];
    const ticker = (opts && opts.ticker) ? opts.ticker : '';
    const benchDd = (opts && opts.benchDd && opts.benchDd.dates && opts.benchDd.dates.length >= 2) ? opts.benchDd : null;
    const benchTicker = (opts && opts.benchTicker) ? opts.benchTicker : 'Benchmark';

    // Align benchmark drawdown onto fund dates (carry-last <= date)
    let benchAligned = null;
    if (benchDd) {
      benchAligned = new Array(dates.length).fill(null);
      const bDates = benchDd.dates;
      const bDds = benchDd.drawdowns;
      let bi = 0;
      for (let i = 0; i < dates.length; i++) {
        const dt = dates[i];
        while (bi + 1 < bDates.length && bDates[bi + 1] <= dt) bi++;
        if (bDates[bi] <= dt) benchAligned[i] = bDds[bi];
      }
      if (!benchAligned.some(v => v !== null && Number.isFinite(v))) benchAligned = null;
    }

    // Downsample cleanly while preserving exact Top 5 trough extremes (max 450 points)
    const top5List = (ddData.top5 || []).filter(ep => ep && ep.depth < -1e-6);
    const mustKeep = new Set([0, dates.length - 1]);
    top5List.forEach(ep => {
      const ti = dates.indexOf(ep.troughDate);
      if (ti >= 0) mustKeep.add(ti);
    });
    const maxPts = 450;
    let idxs = [];
    if (dates.length <= maxPts) {
      for (let i = 0; i < dates.length; i++) idxs.push(i);
    } else {
      const idxSet = new Set(mustKeep);
      const bucket = Math.ceil(dates.length / maxPts);
      for (let start = 0; start < dates.length; start += bucket) {
        const end = Math.min(dates.length - 1, start + bucket - 1);
        let minI = start;
        for (let j = start + 1; j <= end; j++) {
          if (dds[j] < dds[minI]) minI = j;
        }
        idxSet.add(minI);
      }
      idxs = Array.from(idxSet).sort((a, b) => a - b);
    }

    let minDd = Math.min(0, ...dds);
    if (benchAligned) {
      for (const v of benchAligned) {
        if (v !== null && Number.isFinite(v) && v < minDd) minDd = v;
      }
    }
    const absMax = Math.abs(minDd);
    let step;
    if (absMax <= 0.025) step = 0.005;
    else if (absMax <= 0.06) step = 0.01;
    else if (absMax <= 0.12) step = 0.02;
    else if (absMax <= 0.35) step = 0.05;
    else if (absMax <= 0.75) step = 0.10;
    else step = 0.20;

    const yHi = 0;
    const yLo = absMax < 1e-6 ? -0.05 : -Math.ceil((absMax + 1e-9) / step) * step;
    const pctDecimals = step < 0.01 - 1e-9 ? 1 : 0;

    const W = 760;
    const ddLegItems = [{ label: ticker || 'Fund', color: '#dc2626', shape: 'line', dashed: false }];
    if (benchAligned) ddLegItems.push({ label: benchTicker, color: '#475569', shape: 'line', dashed: true });
    const ddLeg = layoutBottomLegend(ddLegItems, W - 48 - 20, 10.5);
    const H = 306 + ddLeg.totalH;
    const pad = { top: 18, right: 20, bottom: 44 + ddLeg.totalH, left: 48 };
    const plotW = W - pad.left - pad.right;
    const plotH = H - pad.top - pad.bottom;
    const plotBottom = pad.top + plotH;

    const xMap = (idx) => pad.left + (idx / Math.max(1, dates.length - 1)) * plotW;
    const yMap = (v) => pad.top + ((yHi - v) / Math.max(1e-9, yHi - yLo)) * plotH;

    let svg = `<div class="chart-wrap"><svg viewBox="0 0 ${W} ${H}" class="svg-chart" role="img" aria-label="Historical Drawdown">`;
    // Horizontal grid & Y ticks
    const kMin = Math.round(yLo / step);
    for (let k = kMin; k <= 0; k++) {
      const t = k * step;
      const y = yMap(t);
      const isZero = k === 0;
      svg += `<line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${W - pad.right}" y2="${y.toFixed(1)}" stroke="${isZero ? 'var(--axis-strong)' : 'var(--grid-line)'}" stroke-width="${isZero ? '1.2' : '1'}" stroke-dasharray="${isZero ? '' : '3,3'}"/>`;
      const lbl = isZero ? '0%' : `${(t * 100).toFixed(pctDecimals)}%`;
      svg += `<text x="${pad.left - 6}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" class="axis-text" font-size="10.5" style="font-size:10.5px">${lbl}</text>`;
    }

    // X ticks (YYYY-MM, up to 9 ticks)
    const xCount = Math.min(9, dates.length);
    for (let i = 0; i < xCount; i++) {
      const idx = Math.round((i / Math.max(1, xCount - 1)) * (dates.length - 1));
      const x = xMap(idx);
      svg += `<line x1="${x.toFixed(1)}" y1="${plotBottom.toFixed(1)}" x2="${x.toFixed(1)}" y2="${(plotBottom + 3.5).toFixed(1)}" stroke="var(--axis-strong)"/>`;
      svg += `<text x="${x.toFixed(1)}" y="${(plotBottom + 18).toFixed(1)}" text-anchor="${i === 0 ? 'start' : (i === xCount - 1 ? 'end' : 'middle')}" class="axis-text" font-size="10.5" style="font-size:10.5px">${dates[idx].slice(0, 7)}</text>`;
    }
    svg += renderBottomLegendSvg(ddLeg, pad.left, plotW, plotBottom + 37);

    // Underwater filled area + crisp line
    const yZero = yMap(0);
    const linePath = idxs.map((idx, i) => `${i === 0 ? 'M' : 'L'}${xMap(idx).toFixed(1)},${yMap(dds[idx]).toFixed(1)}`).join('');
    const areaPath = `M${xMap(idxs[0]).toFixed(1)},${yZero.toFixed(1)} `
      + idxs.map(idx => `L${xMap(idx).toFixed(1)},${yMap(dds[idx]).toFixed(1)}`).join(' ')
      + ` L${xMap(idxs[idxs.length - 1]).toFixed(1)},${yZero.toFixed(1)} Z`;

    svg += `<path d="${areaPath}" fill="rgba(220, 38, 38, 0.14)"/>`;
    if (benchAligned) {
      let bPath = '';
      let started = false;
      for (const idx of idxs) {
        const bv = benchAligned[idx];
        if (bv !== null && Number.isFinite(bv)) {
          bPath += `${started ? 'L' : 'M'}${xMap(idx).toFixed(1)},${yMap(bv).toFixed(1)}`;
          started = true;
        }
      }
      if (bPath) {
        svg += `<path d="${bPath}" fill="none" stroke="#475569" stroke-width="1.5" stroke-dasharray="5,3" stroke-linejoin="round"/>`;
      }

    }
    svg += `<path d="${linePath}" fill="none" stroke="#dc2626" stroke-width="1.6" stroke-linejoin="round"/>`;

    // Highlight Top 5 drawdown troughs with 2D anti-overlap pill labels
    const ddPoints = [];
    top5List.slice(0, 5).forEach((ep, idx) => {
      const trIdx = dates.indexOf(ep.troughDate);
      if (trIdx < 0) return;
      ddPoints.push({
        rank: idx + 1,
        ep,
        x: xMap(trIdx),
        y: yMap(dds[trIdx]),
        label: fmtPct(ep.depth, absMax < 0.03 ? 2 : 1)
      });
    });

    const placedBoxes = [];
    const pillH = 16;
    const minX = pad.left + 2;
    const maxX = W - pad.right - 2;
    const minY = pad.top + 3;
    const maxY = plotBottom - 3;

    const boxesOverlap = (a, b, gap) => !(a.x2 + gap <= b.x1 || b.x2 + gap <= a.x1 || a.y2 + gap <= b.y1 || b.y2 + gap <= a.y1);
    const pointInBox = (px, py, b, r) => (px >= b.x1 - r && px <= b.x2 + r && py >= b.y1 - r && py <= b.y2 + r);

    const placements = [];
    ddPoints.forEach((pt) => {
      const pillW = Math.max(38, Math.round(pt.label.length * 6.0 + 10));
      const candidates = [
        { dx: 0, dy: 16, pref: 0 },
        { dx: 12, dy: 14, pref: 1 },
        { dx: -12, dy: 14, pref: 1 },
        { dx: pillW * 0.5 + 9, dy: 0, pref: 2 },
        { dx: -(pillW * 0.5 + 9), dy: 0, pref: 2 },
        { dx: 0, dy: -16, pref: 3 },
        { dx: pillW * 0.5 + 10, dy: 14, pref: 4 },
        { dx: -(pillW * 0.5 + 10), dy: 14, pref: 4 },
        { dx: pillW * 0.5 + 10, dy: -14, pref: 5 },
        { dx: -(pillW * 0.5 + 10), dy: -14, pref: 5 },
        { dx: 0, dy: 30, pref: 6 },
        { dx: 0, dy: -30, pref: 6 },
        { dx: pillW * 0.65 + 14, dy: -22, pref: 7 },
        { dx: -(pillW * 0.65 + 14), dy: -22, pref: 7 },
        { dx: pillW * 0.65 + 14, dy: 24, pref: 8 },
        { dx: -(pillW * 0.65 + 14), dy: 24, pref: 8 },
        { dx: 0, dy: -46, pref: 9 },
        { dx: pillW + 16, dy: 0, pref: 10 },
        { dx: -(pillW + 16), dy: 0, pref: 10 }
      ];

      let best = null;
      for (const c of candidates) {
        let cx = pt.x + c.dx;
        let cy = pt.y + c.dy;
        cx = Math.max(minX + pillW / 2, Math.min(maxX - pillW / 2, cx));
        cy = Math.max(minY + pillH / 2, Math.min(maxY - pillH / 2, cy));
        const box = { x1: cx - pillW / 2, y1: cy - pillH / 2, x2: cx + pillW / 2, y2: cy + pillH / 2, cx, cy, w: pillW, h: pillH };

        let score = c.pref * 6 + Math.hypot(cx - pt.x, cy - pt.y) * 0.25;
        for (const pb of placedBoxes) {
          if (boxesOverlap(box, pb, 3)) score += 2000;
        }
        for (const other of ddPoints) {
          if (pointInBox(other.x, other.y, box, 6)) score += 450;
        }
        if (Math.abs(cy - pt.y) < 10 && Math.abs(cx - pt.x) < pillW * 0.5 + 4) score += 600;
        if (!best || score < best.score) best = { box, score };
      }
      placedBoxes.push(best.box);
      placements.push({ pt, box: best.box });
    });

    // Draw leader lines first, then dots, then crisp pills on top
    placements.forEach(({ pt, box }) => {
      const nearX = Math.max(box.x1, Math.min(pt.x, box.x2));
      const nearY = Math.max(box.y1, Math.min(pt.y, box.y2));
      if (Math.hypot(nearX - pt.x, nearY - pt.y) > 4.5) {
        svg += `<line x1="${pt.x.toFixed(1)}" y1="${pt.y.toFixed(1)}" x2="${nearX.toFixed(1)}" y2="${nearY.toFixed(1)}" stroke="#dc2626" stroke-opacity="0.55" stroke-width="0.9" stroke-dasharray="2,2"/>`;
      }
    });
    placements.forEach(({ pt }) => {
      const isTop1 = pt.rank === 1;
      svg += `<circle cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="${isTop1 ? '4.2' : '3.3'}" fill="${isTop1 ? '#991b1b' : '#dc2626'}" stroke="#fff" stroke-width="${isTop1 ? '1.5' : '1.3'}"/>`;
    });
    placements.forEach(({ pt, box }) => {
      const isTop1 = pt.rank === 1;
      svg += `<rect x="${box.x1.toFixed(1)}" y="${box.y1.toFixed(1)}" width="${box.w.toFixed(1)}" height="${box.h.toFixed(1)}" rx="3.5" fill="rgba(255,255,255,0.93)" stroke="${isTop1 ? '#dc2626' : '#fca5a5'}" stroke-width="${isTop1 ? '1.0' : '0.85'}"/>`;
      svg += `<text x="${box.cx.toFixed(1)}" y="${(box.cy + 3.4).toFixed(1)}" text-anchor="middle" fill="#000000" font-size="9.8" font-weight="${isTop1 ? '700' : '600'}" style="font-size:9.8px;font-weight:${isTop1 ? '700' : '600'};font-variant-numeric:tabular-nums">${pt.label}</text>`;
    });

    // Hover crosshair + dot + tooltip
    svg += `<line class="hover-line" x1="0" y1="${pad.top}" x2="0" y2="${plotBottom.toFixed(1)}" stroke="var(--text-muted)" stroke-dasharray="3,3" visibility="hidden"/>`;
    svg += `<circle class="hover-dot" cx="0" cy="0" r="3.6" fill="#dc2626" stroke="#fff" stroke-width="1.4" visibility="hidden"/>`;
    if (benchAligned) {
      svg += `<circle class="hover-dot-bm" cx="0" cy="0" r="3.2" fill="#475569" stroke="#fff" stroke-width="1.3" visibility="hidden"/>`;
    }
    svg += `<rect class="hover-rect" x="${pad.left}" y="${pad.top}" width="${plotW}" height="${plotH}" fill="transparent" style="cursor:crosshair"/>`;
    svg += `</svg><div class="chart-tooltip" style="display:none"></div></div>`;

    container.innerHTML = svg;

    const wrap = container.querySelector('.chart-wrap');
    const svgEl = container.querySelector('svg');
    const hLine = container.querySelector('.hover-line');
    const hDot = container.querySelector('.hover-dot');
    const hDotBm = container.querySelector('.hover-dot-bm');
    const hRect = container.querySelector('.hover-rect');
    const tip = container.querySelector('.chart-tooltip');
    if (!hRect || !svgEl || !wrap || !tip) return;

    hRect.addEventListener('mousemove', (ev) => {
      const rect = svgEl.getBoundingClientRect();
      if (!rect.width) return;
      const relX = ((ev.clientX - rect.left) / rect.width) * W;
      const frac = Math.max(0, Math.min(1, (relX - pad.left) / Math.max(1, plotW)));
      const pPos = Math.round(frac * (idxs.length - 1));
      const realIdx = idxs[pPos];
      const xPos = xMap(realIdx);
      const yPos = yMap(dds[realIdx]);

      hLine.setAttribute('x1', xPos.toFixed(1));
      hLine.setAttribute('x2', xPos.toFixed(1));
      hLine.setAttribute('visibility', 'visible');
      if (hDot) {
        hDot.setAttribute('cx', xPos.toFixed(1));
        hDot.setAttribute('cy', yPos.toFixed(1));
        hDot.setAttribute('visibility', 'visible');
      }

      const ddVal = dds[realIdx];
      const navVal = vals[realIdx];
      const pkVal = pkVals[realIdx];
      const pkDt = pkDates[realIdx];
      const bmDdVal = benchAligned ? benchAligned[realIdx] : null;
      if (hDotBm) {
        if (bmDdVal !== null && Number.isFinite(bmDdVal)) {
          hDotBm.setAttribute('cx', xPos.toFixed(1));
          hDotBm.setAttribute('cy', yMap(bmDdVal).toFixed(1));
          hDotBm.setAttribute('visibility', 'visible');
        } else {
          hDotBm.setAttribute('visibility', 'hidden');
        }
      }
      let html = `<div class="tt-date">${esc(dates[realIdx])}</div>`;
      html += `<div class="tt-row"><span class="tt-dot" style="background:#dc2626"></span><span>${esc(ticker || 'Drawdown')}</span><strong>${fmtPct(ddVal, 2)}</strong></div>`;
      if (bmDdVal !== null && Number.isFinite(bmDdVal)) {
        html += `<div class="tt-row"><span class="tt-dot" style="background:#475569"></span><span>${esc(benchTicker)}</span><strong>${fmtPct(bmDdVal, 2)}</strong></div>`;
      }
      if (Number.isFinite(navVal)) {
        html += `<div class="tt-row"><span style="color:var(--text-muted)">NAV</span><strong>${navVal.toFixed(2)}</strong></div>`;
      }
      if (Number.isFinite(pkVal) && pkDt) {
        html += `<div class="tt-row"><span style="color:var(--text-muted)">Prior Peak (${esc(pkDt)})</span><strong>${pkVal.toFixed(2)}</strong></div>`;
      }
      tip.innerHTML = html;
      tip.style.display = 'block';
      const wRect = wrap.getBoundingClientRect();
      const tipW = tip.offsetWidth || 190;
      const tipH = tip.offsetHeight || 80;
      let left = ev.clientX - wRect.left + 12;
      if (left + tipW > wRect.width - 4) left = ev.clientX - wRect.left - tipW - 12;
      let top = ev.clientY - wRect.top - 12;
      if (top + tipH > wRect.height - 4) top = wRect.height - tipH - 4;
      tip.style.left = Math.max(4, left) + 'px';
      tip.style.top = Math.max(4, top) + 'px';
    });

    hRect.addEventListener('mouseleave', () => {
      hLine.setAttribute('visibility', 'hidden');
      if (hDot) hDot.setAttribute('visibility', 'hidden');
      if (hDotBm) hDotBm.setAttribute('visibility', 'hidden');
      tip.style.display = 'none';
    });
  }

  // ============================================================================
  // 6. Stress Scenarios Grouped Bar Chart
  // ============================================================================
  function renderStressBarChart(container, stressRows, funds, palette, metricKey, benchObj) {
    if (!container) return;
    const key = metricKey === 'maxDrawdown' ? 'maxDrawdown' : 'cumReturn';
    const hasBench = Boolean(benchObj && benchObj.seriesType !== 'annual_rate' && benchObj.seriesType !== 'return');
    // Keep scenarios where at least 1 selected fund (or benchmark) has data; cap chart to 12 most recent for readability
    const covered = (stressRows || []).filter(r =>
      funds.some(f => r.byFund[f.id] && Number.isFinite(r.byFund[f.id][key])) ||
      (hasBench && r.bench && Number.isFinite(r.bench[key]))
    );
    if (!covered.length) {
      container.innerHTML = '<div class="chart-empty">No historical stress scenarios overlap with the selected funds\' inception dates.</div>';
      return;
    }
    const chartRows = covered;
    const benchHasData = hasBench && chartRows.some(r => r.bench && Number.isFinite(r.bench[key]));
    const barItems = funds.map((f, idx) => ({
      id: f.id,
      ticker: f.bbgTicker || f.chartLabel || f.ticker,
      color: palette[idx % palette.length],
      isBenchmark: false,
      getRes: (r) => r.byFund[f.id]
    }));
    if (benchHasData) {
      barItems.push({
        id: '__REF_BM__',
        ticker: `BM (${benchObj.ticker})`,
        color: '#475569',
        isBenchmark: true,
        getRes: (r) => r.bench
      });
    }

    const VISIBLE_EVENTS = 8;
    const needsScroll = chartRows.length > VISIBLE_EVENTS;
    const baseViewW = Math.max(container.clientWidth || 1200, 960);
    const pad = { top: 22, right: 20, bottom: 42, left: 52 };
    const basePlotW = baseViewW - pad.left - pad.right;
    const W = needsScroll
      ? Math.ceil(pad.left + pad.right + chartRows.length * (basePlotW / VISIBLE_EVENTS))
      : baseViewW;
    const H = 310;
    const plotW = W - pad.left - pad.right;
    const plotH = H - pad.top - pad.bottom;

    let rawMin = 0, rawMax = 0;
    for (const r of chartRows) {
      for (const item of barItems) {
        const res = item.getRes(r);
        if (res && Number.isFinite(res[key])) {
          if (res[key] < rawMin) rawMin = res[key];
          if (res[key] > rawMax) rawMax = res[key];
        }
      }
    }
    if (rawMin === 0 && rawMax === 0) { rawMin = -0.10; rawMax = 0.05; }
    const rawSpan = Math.max(rawMax - rawMin, 0.05);
    const step = rawSpan <= 0.45 ? 0.05 : (rawSpan <= 1.05 ? 0.10 : 0.20);
    let minY = Math.min(0, Math.floor((rawMin - step * 0.25) / step) * step);
    let maxY = rawMax > 1e-9 ? Math.ceil((rawMax + step * 0.25) / step) * step : 0;
    if (Math.abs(maxY - minY) < 1e-9) minY = -step;

    const yOf = v => pad.top + plotH * (1 - (v - minY) / (maxY - minY));
    const zeroY = yOf(0);
    const groupW = plotW / chartRows.length;
    const innerPad = Math.max(6, groupW * 0.14);
    const barAreaW = Math.max(10, groupW - innerPad * 2);
    const barW = Math.max(4, Math.min(22, barAreaW / Math.max(1, barItems.length) - 2));
    const totalBarsW = barItems.length * barW + (barItems.length - 1) * 2;

    const svgStyle = needsScroll ? ` style="width:${W}px;max-width:none;height:auto;display:block"` : '';
    let svg = `<div class="chart-wrap stress-scroll-wrap"><svg viewBox="0 0 ${W} ${H}" class="svg-chart"${svgStyle} role="img" aria-label="Stress Scenarios Performance">`;

    // Horizontal grid & Y labels (clean 5% / 10% multiples)
    const kStart = Math.round(minY / step);
    const kEnd = Math.round(maxY / step);
    for (let k = kStart; k <= kEnd; k++) {
      const v = k * step;
      const y = yOf(v);
      const isZero = k === 0;
      svg += `<line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${W - pad.right}" y2="${y.toFixed(1)}" stroke="${isZero ? 'var(--axis-strong)' : 'var(--grid-line)'}" stroke-width="${isZero ? '1.2' : '1'}" stroke-dasharray="${isZero ? '' : '3 3'}"/>`;
      const pctInt = Math.round(v * 100);
      const lbl = pctInt > 0 ? `+${pctInt}%` : `${pctInt}%`;
      svg += `<text x="${pad.left - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" class="axis-text" font-size="11.5" style="font-size:11.5px">${lbl}</text>`;
    }



    // Bars + adaptive 1-decimal % data labels with anti-overlap stagger
    const stressLblFont = Math.max(6.2, Math.min(9.2, (barW + 2) / 3.3));
    chartRows.forEach((r, gi) => {
      const gx = pad.left + gi * groupW + (groupW - totalBarsW) / 2;
      const placedLbls = [];
      barItems.forEach((item, fi) => {
        const res = item.getRes(r);
        if (!res || !Number.isFinite(res[key])) return;
        const val = res[key];
        const bx = gx + fi * (barW + 2);
        const yVal = yOf(val);
        const by = Math.min(zeroY, yVal);
        const bh = Math.max(1.2, Math.abs(zeroY - yVal));
        const col = item.color;
        const tip = `${r.name} (${r.start} ~ ${r.end}) | ${item.ticker}: ${fmtPct(val)}`;
        svg += `<rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" rx="1.5" fill="${col}" opacity="${item.isBenchmark ? '0.82' : '0.92'}"><title>${esc(tip)}</title></rect>`;

        const lblTxt = (val * 100).toFixed(1) + '%';
        const lblW = lblTxt.length * stressLblFont * 0.58 + 2;
        const lcx = bx + barW / 2;
        let lblY = val >= 0 ? (by - 3) : (by + bh + stressLblFont + 1.2);
        for (let tries = 0; tries < 4; tries++) {
          const hit = placedLbls.some(p => Math.abs(lcx - p.cx) < (lblW + p.w) / 2 && Math.abs(lblY - p.y) < stressLblFont + 1.4);
          if (!hit) break;
          lblY = val >= 0 ? (lblY - (stressLblFont + 1.6)) : (lblY + (stressLblFont + 1.6));
        }
        lblY = Math.max(pad.top - 4 + stressLblFont, Math.min(H - pad.bottom + 11, lblY));
        placedLbls.push({ cx: lcx, y: lblY, w: lblW });
        svg += `<text x="${lcx.toFixed(1)}" y="${lblY.toFixed(1)}" text-anchor="middle" class="bar-val-label" font-size="${stressLblFont.toFixed(1)}" style="font-size:${stressLblFont.toFixed(1)}px">${lblTxt}</text>`;
      });
      const cx = pad.left + gi * groupW + groupW / 2;
      svg += `<text x="${cx.toFixed(1)}" y="${(pad.top + plotH + 22).toFixed(1)}" text-anchor="middle" class="axis-text" font-size="11.5" style="font-size:11.5px">${esc(r.shortLabel)}</text>`;
    });
    svg += '</svg></div>';
    const stressLegHtml = `<div class="stress-legend-bar">` + barItems.map(it =>
      `<span class="stress-leg-item"><i style="background:${it.color}"></i><span>${esc(it.ticker)}</span></span>`
    ).join('') + `</div>`;
    const scrollHintHtml = needsScroll
      ? `<div class="stress-scroll-hint">Showing all ${chartRows.length} events (8 per view — scroll horizontally to explore earlier crises)</div>`
      : '';
    container.innerHTML = svg + stressLegHtml + scrollHintHtml;
  }

  return {
    fmtPct,
    fmtPctNoSign,
    renderCumulativeChart,
    renderRiskReturnScatter,
    renderAnnualBarChart,
    renderRollingLineChart,
    renderMonthlyHistogram,
    renderDrawdownChart,
    renderStressBarChart
  };
});
