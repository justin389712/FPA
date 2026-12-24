// ============================================================================
// 零依赖离线 CSV / Excel (.xlsx) / FT Markets Data / Ken French 解析器
// 支持：UTF-8 BOM、引号转义、ZIP Deflate 解压、FT 日期与表格粘贴、Ken French YYYYMMDD/RF
// ============================================================================
(function(root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory();
  } else {
    root.FundParsers = factory();
  }
})(typeof self !== 'undefined' ? self : this, function() {
  'use strict';

  // ---------------- 纯 JS RFC-1951 Raw Deflate 解压（离线无依赖回退） ----------------
  function inflateRawPureJS(src) {
    const out = [];
    let bitBuf = 0, bitCnt = 0, pos = 0;

    function readBits(n) {
      while (bitCnt < n) {
        if (pos >= src.length) throw new Error('Deflate stream truncated');
        bitBuf |= src[pos++] << bitCnt;
        bitCnt += 8;
      }
      const val = bitBuf & ((1 << n) - 1);
      bitBuf >>>= n;
      bitCnt -= n;
      return val;
    }

    function buildTree(lengths) {
      const maxBits = 15;
      const blCount = new Int32Array(maxBits + 1);
      for (let i = 0; i < lengths.length; i++) {
        if (lengths[i] > 0) blCount[lengths[i]]++;
      }
      const nextCode = new Int32Array(maxBits + 1);
      let code = 0;
      for (let bits = 1; bits <= maxBits; bits++) {
        code = (code + blCount[bits - 1]) << 1;
        nextCode[bits] = code;
      }
      const map = new Map();
      for (let sym = 0; sym < lengths.length; sym++) {
        const len = lengths[sym];
        if (len > 0) {
          map.set((len << 16) | nextCode[len], sym);
          nextCode[len]++;
        }
      }
      return map;
    }

    function decodeSym(tree) {
      let code = 0;
      for (let len = 1; len <= 15; len++) {
        code = (code << 1) | readBits(1);
        const key = (len << 16) | code;
        if (tree.has(key)) return tree.get(key);
      }
      throw new Error('Invalid Huffman code');
    }

    const fixedLitLen = new Uint8Array(288);
    for (let i = 0; i <= 143; i++) fixedLitLen[i] = 8;
    for (let i = 144; i <= 255; i++) fixedLitLen[i] = 9;
    for (let i = 256; i <= 279; i++) fixedLitLen[i] = 7;
    for (let i = 280; i <= 287; i++) fixedLitLen[i] = 8;
    const fixedDist = new Uint8Array(32).fill(5);
    const fixedLitTree = buildTree(fixedLitLen);
    const fixedDistTree = buildTree(fixedDist);

    const lenBase = [3,4,5,6,7,8,9,10,11,13,15,17,19,23,27,31,35,43,51,59,67,83,99,115,131,163,195,227,258];
    const lenExtra = [0,0,0,0,0,0,0,0,1,1,1,1,2,2,2,2,3,3,3,3,4,4,4,4,5,5,5,5,0];
    const distBase = [1,2,3,4,5,7,9,13,17,25,33,49,65,97,129,193,257,385,513,769,1025,1537,2049,3073,4097,6145,8193,12289,16385,24577];
    const distExtra = [0,0,0,0,1,1,2,2,3,3,4,4,5,5,6,6,7,7,8,8,9,9,10,10,11,11,12,12,13,13];
    const clOrder = [16,17,18,0,8,7,9,6,10,5,11,4,12,3,13,2,14,1,15];

    let bfinal = 0;
    while (!bfinal) {
      bfinal = readBits(1);
      const btype = readBits(2);
      if (btype === 0) {
        bitBuf = 0; bitCnt = 0;
        const len = src[pos] | (src[pos + 1] << 8);
        pos += 4;
        for (let i = 0; i < len; i++) out.push(src[pos++]);
      } else if (btype === 1 || btype === 2) {
        let litTree, distTree;
        if (btype === 1) {
          litTree = fixedLitTree;
          distTree = fixedDistTree;
        } else {
          const hlit = readBits(5) + 257;
          const hdist = readBits(5) + 1;
          const hclen = readBits(4) + 4;
          const clLens = new Uint8Array(19);
          for (let i = 0; i < hclen; i++) clLens[clOrder[i]] = readBits(3);
          const clTree = buildTree(clLens);
          const allLens = new Uint8Array(hlit + hdist);
          let idx = 0;
          while (idx < allLens.length) {
            const sym = decodeSym(clTree);
            if (sym < 16) {
              allLens[idx++] = sym;
            } else if (sym === 16) {
              const rep = readBits(2) + 3;
              const prev = allLens[idx - 1];
              for (let r = 0; r < rep; r++) allLens[idx++] = prev;
            } else if (sym === 17) {
              const rep = readBits(3) + 3;
              for (let r = 0; r < rep; r++) allLens[idx++] = 0;
            } else {
              const rep = readBits(7) + 11;
              for (let r = 0; r < rep; r++) allLens[idx++] = 0;
            }
          }
          litTree = buildTree(allLens.subarray(0, hlit));
          distTree = buildTree(allLens.subarray(hlit));
        }
        while (true) {
          const sym = decodeSym(litTree);
          if (sym === 256) break;
          if (sym < 256) {
            out.push(sym);
          } else {
            const li = sym - 257;
            const length = lenBase[li] + readBits(lenExtra[li]);
            const di = decodeSym(distTree);
            const dist = distBase[di] + readBits(distExtra[di]);
            for (let k = 0; k < length; k++) {
              out.push(out[out.length - dist]);
            }
          }
        }
      } else {
        throw new Error('Invalid deflate block type');
      }
    }
    return new Uint8Array(out);
  }

  async function decompressRaw(bytes) {
    if (typeof DecompressionStream !== 'undefined') {
      try {
        const ds = new DecompressionStream('deflate-raw');
        const writer = ds.writable.getWriter();
        writer.write(bytes);
        writer.close();
        const ab = await new Response(ds.readable).arrayBuffer();
        return new Uint8Array(ab);
      } catch (e) {
        return inflateRawPureJS(bytes);
      }
    }
    return inflateRawPureJS(bytes);
  }

  async function unzipEntries(arrayBuffer) {
    const bytes = new Uint8Array(arrayBuffer);
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let eocd = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('无效的 ZIP / .xlsx 文件结构');
    const cdCount = dv.getUint16(eocd + 10, true);
    const cdOffset = dv.getUint32(eocd + 16, true);
    const dec = new TextDecoder('utf-8');
    const entries = new Map();
    let ptr = cdOffset;
    for (let i = 0; i < cdCount; i++) {
      if (dv.getUint32(ptr, true) !== 0x02014b50) break;
      const method = dv.getUint16(ptr + 10, true);
      const compSize = dv.getUint32(ptr + 20, true);
      const nameLen = dv.getUint16(ptr + 28, true);
      const extraLen = dv.getUint16(ptr + 30, true);
      const commentLen = dv.getUint16(ptr + 32, true);
      const localOff = dv.getUint32(ptr + 42, true);
      const name = dec.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
      ptr += 46 + nameLen + extraLen + commentLen;

      const lNameLen = dv.getUint16(localOff + 26, true);
      const lExtraLen = dv.getUint16(localOff + 28, true);
      const dataStart = localOff + 30 + lNameLen + lExtraLen;
      const compData = bytes.subarray(dataStart, dataStart + compSize);
      if (method === 0) entries.set(name, compData);
      else if (method === 8) entries.set(name, await decompressRaw(compData));
    }
    return entries;
  }

  function excelSerialToIso(serial) {
    const n = Math.floor(serial);
    const utcDays = n > 59 ? n - 25569 : n - 25568;
    const dt = new Date(utcDays * 86400000);
    if (isNaN(dt.getTime())) return null;
    return dt.toISOString().slice(0, 10);
  }

  function decodeXmlEntities(s) {
    return s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'");
  }

  function colLettersToIndex(letters) {
    let idx = 0;
    for (let i = 0; i < letters.length; i++) idx = idx * 26 + (letters.charCodeAt(i) - 64);
    return idx - 1;
  }

  async function parseXlsxToRows(arrayBuffer) {
    const entries = await unzipEntries(arrayBuffer);
    const dec = new TextDecoder('utf-8');

    const sharedStrings = [];
    if (entries.has('xl/sharedStrings.xml')) {
      const ssXml = dec.decode(entries.get('xl/sharedStrings.xml'));
      const siRe = /<si[^>]*>([\s\S]*?)<\/si>/g;
      let m;
      while ((m = siRe.exec(ssXml)) !== null) {
        let txt = '';
        const tRe = /<t[^>]*>([\s\S]*?)<\/t>/g;
        let tm;
        while ((tm = tRe.exec(m[1])) !== null) txt += decodeXmlEntities(tm[1]);
        sharedStrings.push(txt);
      }
    }

    const parseSheetXml = (sheetXml) => {
      const rows = [];
      const rowRe = /<row[^>]*>([\s\S]*?)<\/row>/g;
      let rm;
      while ((rm = rowRe.exec(sheetXml)) !== null) {
        const arr = [];
        const cRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
        let cm;
        while ((cm = cRe.exec(rm[1])) !== null) {
          const attrs = cm[1], body = cm[2] || '';
          const refM = /r="([A-Z]+)\d+"/.exec(attrs);
          const colIdx = refM ? colLettersToIndex(refM[1]) : arr.length;
          const tM = /\bt="([^"]+)"/.exec(attrs);
          const cellType = tM ? tM[1] : '';
          let val = '';
          if (cellType === 'inlineStr') {
            const isM = /<t[^>]*>([\s\S]*?)<\/t>/.exec(body);
            val = isM ? decodeXmlEntities(isM[1]) : '';
          } else {
            const vM = /<v[^>]*>([\s\S]*?)<\/v>/.exec(body);
            if (vM) {
              const raw = vM[1];
              if (cellType === 's') val = sharedStrings[parseInt(raw, 10)] ?? '';
              else if (cellType === 'str' || cellType === 'b' || cellType === 'e') val = decodeXmlEntities(raw);
              else val = Number(raw);
            }
          }
          arr[colIdx] = val;
        }
        if (arr.some(x => x !== undefined && x !== '')) rows.push(arr);
      }
      return rows;
    };

    const sheetKeys = Array.from(entries.keys())
      .filter(k => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))
      .sort((a, b) => {
        const na = Number((/sheet(\d+)/i.exec(a) || [0, 0])[1]);
        const nb = Number((/sheet(\d+)/i.exec(b) || [0, 0])[1]);
        return na - nb;
      });
    if (!sheetKeys.length) throw new Error('Excel 文件中未找到工作表');

    // Parse sheet1 first; if it lacks valid numeric time-series data (e.g. uncached BBG formulas), automatically fall back to subsequent sheets (e.g. NBBG)
    const countValidNumericCells = (rows) => {
      let cnt = 0;
      for (let r = 0; r < Math.min(rows.length, 250); r++) {
        const row = rows[r];
        if (!row || row.length < 2) continue;
        if (!normalizeDateCell(row[0])) continue;
        for (let c = 1; c < row.length; c++) {
          if (typeof row[c] === 'number' && Number.isFinite(row[c])) cnt++;
        }
      }
      return cnt;
    };

    let bestRows = null;
    let bestScore = -1;
    for (const sk of sheetKeys) {
      const rws = parseSheetXml(dec.decode(entries.get(sk)));
      const sc = countValidNumericCells(rws);
      if (sc > bestScore) {
        bestScore = sc;
        bestRows = rws;
      }
      if (sc >= 10) break;
    }
    return bestRows || [];
  }

  // 解析 Ken French ZIP (直接解压内含 .csv)
  async function parseZipFirstCsvText(arrayBuffer) {
    const entries = await unzipEntries(arrayBuffer);
    const dec = new TextDecoder('utf-8');
    for (const [name, bytes] of entries.entries()) {
      if (/\.csv$/i.test(name)) return { fileName: name, text: dec.decode(bytes) };
    }
    throw new Error('ZIP 压缩包中未找到 CSV 文件');
  }

  function parseCsvToRows(text) {
    const clean = text.replace(/^\uFEFF/, '');
    const sampleLines = clean.split(/\r?\n/).slice(0, 5).join('\n');
    const delim = sampleLines.includes('\t') ? '\t' : ',';
    const rows = [];
    let row = [], cur = '', inQ = false;
    for (let i = 0; i < clean.length; i++) {
      const ch = clean[i];
      if (inQ) {
        if (ch === '"') {
          if (clean[i + 1] === '"') { cur += '"'; i++; }
          else inQ = false;
        } else cur += ch;
      } else {
        if (ch === '"') inQ = true;
        else if (ch === delim) { row.push(cur.trim()); cur = ''; }
        else if (ch === '\r' || ch === '\n') {
          if (ch === '\r' && clean[i + 1] === '\n') i++;
          row.push(cur.trim());
          if (row.some(x => x !== '')) rows.push(row);
          row = []; cur = '';
        } else cur += ch;
      }
    }
    if (cur !== '' || row.length > 0) {
      row.push(cur.trim());
      if (row.some(x => x !== '')) rows.push(row);
    }
    return rows;
  }

  const MONTH_MAP = {
    jan: '01', january: '01', feb: '02', february: '02', mar: '03', march: '03',
    apr: '04', april: '04', may: '05', jun: '06', june: '06', jul: '07', july: '07',
    aug: '08', august: '08', sep: '09', sept: '09', september: '09',
    oct: '10', october: '10', nov: '11', november: '11', dec: '12', december: '12'
  };

  function normalizeDateCell(v) {
    if (v === null || v === undefined || v === '') return null;
    if (typeof v === 'number' && v > 20000 && v < 80000) return excelSerialToIso(v);
    const s = String(v).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    // Ken French YYYYMMDD
    if (/^\d{8}$/.test(s)) {
      const y = Number(s.slice(0, 4)), m = Number(s.slice(4, 6)), d = Number(s.slice(6, 8));
      if (y >= 1900 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
        return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
      }
    }
    // FT Markets Data: "Wednesday, December 09, 2026Wed, Dec 09, 2026" or "December 09, 2026" or "Dec 09, 2026"
    const mFt1 = /([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})/.exec(s);
    if (mFt1) {
      const mm = MONTH_MAP[mFt1[1].toLowerCase()];
      if (mm) return `${mFt1[3]}-${mm}-${mFt1[2].padStart(2, '0')}`;
    }
    // FT / UK format: "09 Dec 2026" or "09-Dec-2026"
    const mFt2 = /(\d{1,2})[\s\-]([A-Za-z]+)[\s\-](\d{4})/.exec(s);
    if (mFt2) {
      const mm = MONTH_MAP[mFt2[2].toLowerCase()];
      if (mm) return `${mFt2[3]}-${mm}-${mFt2[1].padStart(2, '0')}`;
    }
    const m1 = /^(\d{4})[\/.](\d{1,2})[\/.](\d{1,2})$/.exec(s);
    if (m1) return `${m1[1]}-${m1[2].padStart(2, '0')}-${m1[3].padStart(2, '0')}`;
    const m2 = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
    if (m2) return `${m2[3]}-${m2[1].padStart(2, '0')}-${m2[2].padStart(2, '0')}`;
    if (/^\d{5}(\.\d+)?$/.test(s)) {
      const n = Number(s);
      if (n > 20000 && n < 80000) return excelSerialToIso(n);
    }
    return null;
  }

  // 解析 Ken French Data Library CSV（自动跳过顶部说明行，识别 RF 百分比列并转为小数）
  function tryExtractKenFrenchRf(rows) {
    let headerIdx = -1;
    let rfCol = -1;
    for (let i = 0; i < Math.min(25, rows.length); i++) {
      const r = rows[i].map(x => String(x || '').trim().toUpperCase());
      const idx = r.indexOf('RF');
      if (idx >= 1 && (r.includes('MKT-RF') || r.includes('SMB') || r.includes('HML'))) {
        headerIdx = i;
        rfCol = idx;
        break;
      }
    }
    if (headerIdx < 0) return null;
    const out = [];
    for (let i = headerIdx + 1; i < rows.length; i++) {
      const r = rows[i];
      if (!r || r.length <= rfCol) continue;
      const rawDt = String(r[0] || '').trim();
      if (!/^\d{8}$/.test(rawDt)) {
        // 遇到说明行或年度汇总段即停止日频读取
        if (out.length > 0 && /annual|copyright/i.test(rawDt)) break;
        continue;
      }
      const dt = normalizeDateCell(rawDt);
      const val = Number(String(r[rfCol] || '').trim());
      if (dt && Number.isFinite(val)) {
        out.push([dt, val / 100]); // Ken French RF 单位为百分点 (%)
      }
    }
    if (out.length < 2) return null;
    return {
      isKenFrenchRf: true,
      rows: out,
      detectedBasis: 'Ken French Daily RF (日简单期间无风险收益率，原值/100)',
      detectedTicker: 'FF_RF_DAILY',
      detectedCurrency: 'USD',
      headerRow: rows[headerIdx]
    };
  }

  function prevMonthEndIso(iso) {
    const [y, m] = iso.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, 0));
    const yy = dt.getUTCFullYear();
    const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(dt.getUTCDate()).padStart(2, '0');
    return `${yy}-${mm}-${dd}`;
  }

  function prevDayIso(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d - 1));
    const yy = dt.getUTCFullYear();
    const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(dt.getUTCDate()).padStart(2, '0');
    return `${yy}-${mm}-${dd}`;
  }

  function detectIfReturnSeries(rawItems) {
    // rawItems: [{ date, val, hadPct }]
    if (!rawItems || rawItems.length < 2) return { isReturn: false, scale: 1 };
    const pctCount = rawItems.filter(x => x.hadPct).length;
    const vals = rawItems.map(x => x.val);
    const hasNeg = vals.some(v => v < 0);
    const absVals = vals.map(v => Math.abs(v)).sort((a, b) => a - b);
    const medAbs = absVals[absVals.length >> 1];
    const maxAbs = absVals[absVals.length - 1];
    if (pctCount >= rawItems.length * 0.5) {
      return { isReturn: true, scale: 0.01 };
    }
    if (hasNeg) {
      // Negative numbers cannot be NAV/price; determine decimal vs percentage points
      if (maxAbs <= 1.5 && medAbs <= 0.35) return { isReturn: true, scale: 1 };
      return { isReturn: true, scale: 0.01 };
    }
    // All non-negative: if all values look like small decimal returns (e.g. 0.005 ~ 0.15)
    if (maxAbs <= 0.6 && medAbs <= 0.12) {
      return { isReturn: true, scale: 1 };
    }
    return { isReturn: false, scale: 1 };
  }

  function compoundReturnsToNav(rawItems, scale) {
    const sorted = rawItems.slice().sort((a, b) => a.date.localeCompare(b.date));
    // Deduplicate same date (keep last)
    const dedup = [];
    const seen = new Map();
    for (const item of sorted) {
      if (seen.has(item.date)) {
        dedup[seen.get(item.date)] = item;
      } else {
        seen.set(item.date, dedup.length);
        dedup.push(item);
      }
    }
    if (dedup.length === 0) return [];
    // Detect monthly vs daily spacing to anchor Base=100 accurately
    let isMonthly = false;
    if (dedup.length >= 2) {
      const gaps = [];
      for (let i = 1; i < Math.min(dedup.length, 30); i++) {
        const t0 = Date.parse(dedup[i - 1].date + 'T00:00:00Z');
        const t1 = Date.parse(dedup[i].date + 'T00:00:00Z');
        const g = (t1 - t0) / 86400000;
        if (g > 0) gaps.push(g);
      }
      gaps.sort((a, b) => a - b);
      const med = gaps.length ? gaps[gaps.length >> 1] : 0;
      if (med >= 20 && med <= 38) isMonthly = true;
    }
    const anchorDate = isMonthly ? prevMonthEndIso(dedup[0].date) : prevDayIso(dedup[0].date);
    let nav = 100.0;
    const out = [[anchorDate, 100.0]];
    for (const item of dedup) {
      const r = item.val * scale;
      if (!Number.isFinite(r) || r <= -0.999999) continue;
      nav = nav * (1 + r);
      out.push([item.date, Number(nav.toFixed(6))]);
    }
    return { rows: out, isMonthly };
  }

  function parseNumericCell(rawV) {
    if (rawV === null || rawV === undefined || rawV === '') return null;
    if (typeof rawV === 'number') {
      return Number.isFinite(rawV) ? { val: rawV, hadPct: false } : null;
    }
    const s = String(rawV).trim();
    if (!s || s === '-' || s === '—' || /^n\/?a$/i.test(s)) return null;
    const hadPct = s.endsWith('%');
    const cleaned = s.replace(/[,%\s]/g, '');
    const num = Number(cleaned);
    return Number.isFinite(num) ? { val: num, hadPct } : null;
  }

  function isEmptyOrNaCell(v) {
    if (v === null || v === undefined || v === '') return true;
    const s = String(v).trim();
    if (!s || s === '-' || s === '—' || /^#n\/a/i.test(s) || /^#name\?/i.test(s) || /^#value!/i.test(s) || /^n\/?a$/i.test(s)) return true;
    return false;
  }

  function inferCurrencyFromMeta(shareClass, ticker) {
    const sc = String(shareClass || '').toUpperCase();
    const m = /\b(USD|HKD|EUR|GBP|JPY|CNH|CNY|SGD|AUD|CAD|CHF|NZD)\b/.exec(sc);
    if (m) return m[1];
    return 'USD';
  }

  function formatTemplateAum(v, currency) {
    if (isEmptyOrNaCell(v)) return null;
    if (typeof v === 'number' && Number.isFinite(v)) {
      if (v >= 1000) return `${currency} ${(v / 1000).toFixed(2)} B`;
      return `${currency} ${v.toFixed(2)} M`;
    }
    return String(v).trim();
  }

  function formatTemplatePct(v) {
    if (isEmptyOrNaCell(v)) return null;
    if (typeof v === 'number' && Number.isFinite(v)) {
      return `${v.toFixed(2)}%`;
    }
    const s = String(v).trim();
    if (/^\d+(\.\d+)?$/.test(s)) return `${Number(s).toFixed(2)}%`;
    return s;
  }

  // 解析带 Fund Facts 元数据头的 Bloomberg 基金下载模版（BBG / NBBG）
  function tryExtractBloombergMetadataWideTable(rows) {
    if (!rows || rows.length < 5) return null;
    let dataStartIdx = -1;
    for (let i = 2; i < Math.min(30, rows.length); i++) {
      const r = rows[i];
      if (r && r.length >= 2 && normalizeDateCell(r[0])) {
        dataStartIdx = i;
        break;
      }
    }
    if (dataStartIdx < 2) return null;

    const LABEL_MAP = [
      { key: 'ticker', re: /^(ticker|bloomberg\s*ticker|代码)$/i },
      { key: 'name', re: /^(fund\s*name|name|基金名称)$/i },
      { key: 'latestClose', re: /^(close\s*price|latest\s*close|nav|收盘价)$/i },
      { key: 'fundInceptionDate', re: /^(fund\s*inception(\s*date)?|基金成立日)$/i },
      { key: 'shareInceptionDate', re: /^(share\s*class\s*inception(\s*date)?|份额成立日)$/i },
      { key: 'aum', re: /^(aum|fund\s*aum|assets|规模)$/i },
      { key: 'manager', re: /^(fund\s*manager|manager|管理人)$/i },
      { key: 'shareClass', re: /^(share\s*class|class|份额类别)$/i },
      { key: 'managementFee', re: /^(management\s*fee|mgmt\s*fee|管理费)$/i },
      { key: 'expenseRatio', re: /^(expense\s*ratio|ter|ongoing\s*charge|费用率)$/i },
      { key: 'isinCusip', re: /^(isin\s*\/\s*cusip|isin|cusip)$/i },
      { key: 'morningstarRating', re: /^(morningstar(\s*rating)?|晨星)$/i },
      { key: 'lipperRating', re: /^(lipper(\s*rating)?|理柏)$/i }
    ];

    const metaRows = {};
    let matchedLabels = 0;
    for (let i = 0; i < dataStartIdx; i++) {
      const lbl = String((rows[i] && rows[i][0]) || '').trim();
      if (!lbl) continue;
      for (const spec of LABEL_MAP) {
        if (spec.re.test(lbl) && !(spec.key in metaRows)) {
          metaRows[spec.key] = rows[i];
          matchedLabels++;
          break;
        }
      }
    }
    if (matchedLabels < 3 || (!metaRows.ticker && !metaRows.name)) return null;

    const idRow = metaRows.ticker || metaRows.name;
    const maxCol = idRow.length;
    const funds = [];

    for (let c = 1; c < maxCol; c++) {
      const rawTickerCell = metaRows.ticker ? metaRows.ticker[c] : '';
      const rawNameCell = metaRows.name ? metaRows.name[c] : '';
      if (isEmptyOrNaCell(rawTickerCell) && isEmptyOrNaCell(rawNameCell)) continue;

      const rawItems = [];
      for (let r = dataStartIdx; r < rows.length; r++) {
        const row = rows[r];
        if (!row || row.length <= c) continue;
        const dt = normalizeDateCell(row[0]);
        if (!dt) continue;
        if (isEmptyOrNaCell(row[c])) continue;
        const parsed = parseNumericCell(row[c]);
        if (!parsed) continue;
        rawItems.push({ date: dt, val: parsed.val, hadPct: parsed.hadPct });
      }
      if (rawItems.length < 2) continue;

      const det = detectIfReturnSeries(rawItems);
      let finalRows;
      let basis;
      if (det.isReturn) {
        const comp = compoundReturnsToNav(rawItems, det.scale);
        finalRows = comp.rows;
        basis = comp.isMonthly
          ? 'Monthly Return Series (Compounded to Synthetic NAV, Base=100)'
          : 'Return Series (Compounded to Synthetic NAV, Base=100)';
      } else {
        finalRows = rawItems.map(x => [x.date, x.val]);
        basis = 'Bloomberg Template NAV / Price Series';
      }

      const rawTickerStr = !isEmptyOrNaCell(rawTickerCell) ? String(rawTickerCell).trim() : String(rawNameCell).trim();
      const strippedTicker = rawTickerStr.replace(/\s+(Equity|Index|Corp|Govt|Curncy|Comdty|Pfd|Mtge|Muni)$/i, '').trim();
      const ticker = strippedTicker.length <= 18 ? strippedTicker : strippedTicker.slice(0, 18).trim();
      const fundName = !isEmptyOrNaCell(rawNameCell) ? String(rawNameCell).trim() : rawTickerStr;

      const shareClassVal = (metaRows.shareClass && !isEmptyOrNaCell(metaRows.shareClass[c])) ? String(metaRows.shareClass[c]).trim() : null;
      const currency = inferCurrencyFromMeta(shareClassVal, rawTickerStr);

      const fields = {};
      const setField = (k, val) => {
        if (val !== null && val !== undefined && String(val).trim() !== '') {
          fields[k] = { value: String(val).trim(), source: 'Bloomberg Excel Template' };
        }
      };
      setField('ticker', ticker);
      setField('name', fundName);
      if (metaRows.fundInceptionDate && !isEmptyOrNaCell(metaRows.fundInceptionDate[c])) {
        const d = normalizeDateCell(metaRows.fundInceptionDate[c]);
        setField('fundInceptionDate', d || String(metaRows.fundInceptionDate[c]).trim());
      }
      if (metaRows.shareInceptionDate && !isEmptyOrNaCell(metaRows.shareInceptionDate[c])) {
        const d = normalizeDateCell(metaRows.shareInceptionDate[c]);
        setField('shareInceptionDate', d || String(metaRows.shareInceptionDate[c]).trim());
      }
      if (metaRows.aum) setField('aum', formatTemplateAum(metaRows.aum[c], currency));
      if (metaRows.manager && !isEmptyOrNaCell(metaRows.manager[c])) setField('manager', String(metaRows.manager[c]).trim());
      if (shareClassVal) setField('shareClass', shareClassVal);
      if (metaRows.managementFee) setField('managementFee', formatTemplatePct(metaRows.managementFee[c]));
      if (metaRows.expenseRatio) setField('expenseRatio', formatTemplatePct(metaRows.expenseRatio[c]));
      if (metaRows.isinCusip && !isEmptyOrNaCell(metaRows.isinCusip[c])) setField('isinCusip', String(metaRows.isinCusip[c]).trim());
      if (metaRows.morningstarRating && !isEmptyOrNaCell(metaRows.morningstarRating[c])) setField('morningstarRating', String(metaRows.morningstarRating[c]).trim());
      if (metaRows.lipperRating && !isEmptyOrNaCell(metaRows.lipperRating[c])) setField('lipperRating', String(metaRows.lipperRating[c]).trim());

      funds.push({
        isKenFrenchRf: false,
        rows: finalRows,
        detectedBasis: basis,
        detectedTicker: ticker,
        detectedName: fundName,
        detectedCurrency: currency,
        isReturnCompounded: det.isReturn,
        metaFields: fields,
        headerRow: idRow
      });
    }

    if (funds.length === 0) return null;
    return {
      isMultiFund: true,
      isBloombergTemplate: true,
      funds,
      headerRow: idRow
    };
  }

  function tryExtractMultiFundWideTable(rows) {
    if (!rows || rows.length < 3) return null;
    // Find header row (row 0..4) where next row has a valid date in col 0 (or dateCol)
    let headerIdx = -1;
    let dateCol = 0;
    for (let i = 0; i < Math.min(5, rows.length - 1); i++) {
      const nextRow = rows[i + 1];
      if (!nextRow || nextRow.length < 3) continue;
      // Find which col in nextRow is a date
      let dc = -1;
      for (let c = 0; c < Math.min(3, nextRow.length); c++) {
        if (normalizeDateCell(nextRow[c])) { dc = c; break; }
      }
      if (dc >= 0) {
        headerIdx = i;
        dateCol = dc;
        break;
      }
    }
    if (headerIdx < 0) return null;

    const headerRow = rows[headerIdx] || [];
    const OHLCV_RE = /^(date|日期|交易日|观察日|time|datetime|open|high|low|close|adj[\s_]*close|adjusted[\s_]*close|volume|vol|nav|price|currency|ccy|ticker|symbol|isin|change|%\s*change|开盘|最高|最低|收盘|成交量|净值|币种|代码)$/i;

    const fundCols = [];
    for (let c = 0; c < headerRow.length; c++) {
      if (c === dateCol) continue;
      const rawName = String(headerRow[c] || '').trim();
      if (!rawName) continue;
      if (OHLCV_RE.test(rawName)) continue;
      fundCols.push({ col: c, name: rawName });
    }
    // Must have at least 2 distinct fund columns to qualify as a multi-fund wide table
    if (fundCols.length < 2) return null;

    const funds = [];
    for (const fc of fundCols) {
      const rawItems = [];
      for (let r = headerIdx + 1; r < rows.length; r++) {
        const row = rows[r];
        if (!row || row.length <= Math.max(dateCol, fc.col)) continue;
        const dt = normalizeDateCell(row[dateCol]);
        if (!dt) continue;
        const parsed = parseNumericCell(row[fc.col]);
        if (!parsed) continue;
        rawItems.push({ date: dt, val: parsed.val, hadPct: parsed.hadPct });
      }
      if (rawItems.length < 2) continue;

      const det = detectIfReturnSeries(rawItems);
      let finalRows;
      let basis;
      if (det.isReturn) {
        const comp = compoundReturnsToNav(rawItems, det.scale);
        finalRows = comp.rows;
        basis = comp.isMonthly
          ? 'Monthly Return Series (Compounded to Synthetic NAV, Base=100)'
          : 'Return Series (Compounded to Synthetic NAV, Base=100)';
      } else {
        finalRows = rawItems.map(x => [x.date, x.val]);
        basis = 'Imported NAV / Price Series';
      }

      // Build clean short ticker from fund name (strip Bloomberg yellow-key suffix if present; preserve full header as detectedName)
      const cleanName = fc.name;
      const strippedBbg = cleanName.replace(/\s+(Equity|Index|Corp|Govt|Curncy|Comdty|Pfd|Mtge|Muni)$/i, '').trim();
      const ticker = strippedBbg.length <= 16 ? strippedBbg : strippedBbg.slice(0, 16).trim();
      funds.push({
        isKenFrenchRf: false,
        rows: finalRows,
        detectedBasis: basis,
        detectedTicker: ticker,
        detectedName: cleanName,
        detectedCurrency: 'USD',
        isReturnCompounded: det.isReturn,
        headerRow
      });
    }

    if (funds.length < 2) return null;
    return {
      isMultiFund: true,
      funds,
      headerRow
    };
  }

  function extractSeriesFromTable(rows) {
    if (!rows || rows.length < 2) throw new Error('表格行数不足，至少需要表头和 1 行数据');

    // 优先检测 Ken French Data Library 格式
    const kf = tryExtractKenFrenchRf(rows);
    if (kf) return kf;

    // 优先检测带 Fund Facts 元数据头的 Bloomberg 基金下载模版（BBG / NBBG）
    const bbgMeta = tryExtractBloombergMetadataWideTable(rows);
    if (bbgMeta) return bbgMeta;

    // 其次检测常规多基金宽表格式（如对冲基金月度业绩矩阵）
    const multi = tryExtractMultiFundWideTable(rows);
    if (multi) return multi;

    // 自动定位表头行（FT 复制有时前面带 1-2 行标题）
    let headerIdx = 0;
    for (let i = 0; i < Math.min(8, rows.length); i++) {
      const joined = rows[i].map(x => String(x || '').toLowerCase()).join('|');
      if (/(date|日期|交易日|close|adj|nav|price|收盘|净值|rf)/.test(joined)) {
        headerIdx = i;
        break;
      }
    }
    const header = rows[headerIdx].map(h => String(h || '').trim().toLowerCase());
    let dateCol = header.findIndex(h => /^(date|日期|交易日|观察日|time|datetime)$/.test(h) || h.includes('date') || h.includes('日期'));
    if (dateCol < 0) dateCol = 0;

    let valCol = header.findIndex(h => /(adj[\s_]*close|adjusted[\s_]*close|复权|总回报|total[\s_]*return)/.test(h));
    let detectedBasis = 'Adjusted Close (复权总回报)';
    if (valCol < 0) {
      valCol = header.findIndex(h => /(nav|净值)/.test(h));
      detectedBasis = 'NAV (未调整净值)';
    }
    if (valCol < 0) {
      valCol = header.findIndex(h => /^(close|收盘|收盘价)$/.test(h) || h.includes('close'));
      detectedBasis = 'Close / Price (未调整收盘价)';
    }
    if (valCol < 0) {
      valCol = header.findIndex(h => /(price|价格|value|数值|rate|利率|return|收益|rf)/.test(h));
      detectedBasis = 'Close / Price (未调整价格)';
    }
    if (valCol < 0) valCol = dateCol === 0 ? 1 : 0;

    const tickerCol = header.findIndex(h => /(ticker|symbol|代码|isin)/.test(h));
    const currCol = header.findIndex(h => /(currency|ccy|币种)/.test(h));

    const outRows = [];
    let detectedTicker = null;
    let detectedCurrency = null;
    for (let i = headerIdx + 1; i < rows.length; i++) {
      const r = rows[i];
      if (!r || r.length <= Math.max(dateCol, valCol)) continue;
      const dt = normalizeDateCell(r[dateCol]);
      const rawV = r[valCol];
      const numV = typeof rawV === 'number' ? rawV : Number(String(rawV || '').replace(/[,%\s]/g, ''));
      if (dt && Number.isFinite(numV)) outRows.push([dt, numV]);
      if (!detectedTicker && tickerCol >= 0 && r[tickerCol]) detectedTicker = String(r[tickerCol]).trim().toUpperCase();
      if (!detectedCurrency && currCol >= 0 && r[currCol]) {
        let ccy = String(r[currCol]).trim();
        if (ccy.toUpperCase() === 'GBX') ccy = 'GBp'; // FT 使用 GBX 表示便士，统一映射到 GBp 不与 GBP 混用
        detectedCurrency = ccy;
      }
    }
    let finalRows = outRows;
    let finalBasis = detectedBasis;
    const rawItems = outRows.map(([d, v]) => ({ date: d, val: v, hadPct: false }));
    const detSingle = detectIfReturnSeries(rawItems);
    if (detSingle.isReturn && !/rate|利率|yield|rf/i.test(String(header[valCol] || ''))) {
      const comp = compoundReturnsToNav(rawItems, detSingle.scale);
      if (comp.rows && comp.rows.length >= 2) {
        finalRows = comp.rows;
        finalBasis = comp.isMonthly
          ? 'Monthly Return Series (Compounded to Synthetic NAV, Base=100)'
          : 'Return Series (Compounded to Synthetic NAV, Base=100)';
      }
    }
    return {
      isKenFrenchRf: false,
      rows: finalRows,
      detectedBasis: finalBasis,
      detectedTicker,
      detectedCurrency,
      headerRow: rows[headerIdx]
    };
  }

  return {
    inflateRawPureJS,
    parseXlsxToRows,
    parseZipFirstCsvText,
    parseCsvToRows,
    normalizeDateCell,
    extractSeriesFromTable
  };
});
