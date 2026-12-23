// 화면과 같은 모양의 엑셀(측정 한 건 = 시트 한 장 + 맨 앞 요약 시트). 외부 라이브러리 없음.
import { calculate, visibleValues, markings } from './calc.js';
import { KINDS, MOTOR_ITEMS, STATIC_ITEMS, posLabel, ductsOf } from './model.js';
import { buildZip } from './zip.js';

const clean = (s) => [...String(s)].filter((ch) => { const c = ch.charCodeAt(0); return !(c < 9 || c === 11 || c === 12 || (c >= 14 && c < 32)); }).join('');
const esc = (s) => clean(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const colL = (i) => String.fromCharCode(64 + i); // 1 → A
const round = (n, d) => (n === null || n === undefined ? null : Math.round(n * 10 ** d) / 10 ** d);
const BLUE = '1D4E89', LIGHT = 'EAF1FA', GRAY = 'F2F4F7', OKFILL = 'DDEFD9', RED = 'FF1030';

// ---- 스타일 모음 ----
class Styles {
  constructor() { this.fonts = ['<font><sz val="10"/><name val="맑은 고딕"/></font>']; this.fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'];
    this.borders = ['<border><left/><right/><top/><bottom/><diagonal/></border>']; this.nf = []; this.xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>']; this.cache = new Map(); }
  idx(list, xml) { let i = list.indexOf(xml); if (i < 0) { list.push(xml); i = list.length - 1; } return i; }
  get(sp = {}) {
    const key = JSON.stringify(sp);
    if (this.cache.has(key)) return this.cache.get(key);
    const f = this.idx(this.fonts, `<font>${sp.b ? '<b/>' : ''}<sz val="${sp.sz || 10}"/>${sp.color ? `<color rgb="FF${sp.color}"/>` : ''}<name val="맑은 고딕"/></font>`);
    const fl = sp.bg ? this.idx(this.fills, `<fill><patternFill patternType="solid"><fgColor rgb="FF${sp.bg}"/><bgColor indexed="64"/></patternFill></fill>`) : 0;
    const bd = sp.bd ? this.idx(this.borders, `<border>${['left', 'right', 'top', 'bottom'].map((s) => `<${s} style="thin"><color rgb="FF8C9BB0"/></${s}>`).join('')}<diagonal/></border>`) : 0;
    let nf = 0;
    if (sp.nf) { let k = this.nf.indexOf(sp.nf); if (k < 0) { this.nf.push(sp.nf); k = this.nf.length - 1; } nf = 164 + k; }
    const al = `<alignment horizontal="${{ l: 'left', c: 'center', r: 'right' }[sp.al || 'l']}" vertical="center"${sp.wrap ? ' wrapText="1"' : ''}/>`;
    this.xfs.push(`<xf numFmtId="${nf}" fontId="${f}" fillId="${fl}" borderId="${bd}" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"${nf ? ' applyNumberFormat="1"' : ''}>${al}</xf>`);
    this.cache.set(key, this.xfs.length - 1);
    return this.xfs.length - 1;
  }
  xml() {
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      (this.nf.length ? `<numFmts count="${this.nf.length}">${this.nf.map((x, i) => `<numFmt numFmtId="${164 + i}" formatCode="${esc(x)}"/>`).join('')}</numFmts>` : '') +
      `<fonts count="${this.fonts.length}">${this.fonts.join('')}</fonts><fills count="${this.fills.length}">${this.fills.join('')}</fills>` +
      `<borders count="${this.borders.length}">${this.borders.join('')}</borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
      `<cellXfs count="${this.xfs.length}">${this.xfs.join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  }
}

class Sheet {
  constructor(name, tab = BLUE) { this.name = name; this.tab = tab; this.cells = new Map(); this.merges = []; this.rowH = {}; this.colW = []; this.freeze = 0; }
  set(r, c, v, s) { this.cells.set(r * 100 + c, { r, c, v, s }); }
  box(r1, c1, r2, c2, v, s) {
    for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) this.set(r, c, r === r1 && c === c1 ? v : null, s);
    if (r1 !== r2 || c1 !== c2) this.merges.push(`${colL(c1)}${r1}:${colL(c2)}${r2}`);
  }
  xml(landscape) {
    const rows = new Map();
    for (const x of this.cells.values()) { if (!rows.has(x.r)) rows.set(x.r, []); rows.get(x.r).push(x); }
    const body = [...rows.keys()].sort((a, b) => a - b).map((r) => {
      const ht = this.rowH[r] ? ` ht="${this.rowH[r]}" customHeight="1"` : '';
      const cs = rows.get(r).sort((a, b) => a.c - b.c).map(({ c, v, s }) => {
        const ref = colL(c) + r, sa = s ? ` s="${s}"` : '';
        if (v === null || v === undefined || v === '') return `<c r="${ref}"${sa}/>`;
        if (typeof v === 'number') return Number.isFinite(v) ? `<c r="${ref}"${sa}><v>${v}</v></c>` : `<c r="${ref}"${sa}/>`;
        return `<c r="${ref}"${sa} t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
      }).join('');
      return `<row r="${r}"${ht}>${cs}</row>`;
    }).join('');
    const cols = this.colW.length ? `<cols>${this.colW.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` : '';
    const pane = this.freeze ? `<pane ySplit="${this.freeze}" topLeftCell="A${this.freeze + 1}" activePane="bottomLeft" state="frozen"/>` : '';
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      `<sheetPr><tabColor rgb="FF${this.tab}"/><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView showGridLines="0" workbookViewId="0">${pane}</sheetView></sheetViews>` +
      `<sheetFormatPr defaultRowHeight="18"/>${cols}<sheetData>${body}</sheetData>` +
      (this.merges.length ? `<mergeCells count="${this.merges.length}">${this.merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : '') +
      '<printOptions horizontalCentered="1"/><pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/>' +
      `<pageSetup paperSize="9" orientation="${landscape ? 'landscape' : 'portrait'}" fitToWidth="1" fitToHeight="0"/></worksheet>`;
  }
}

const ADJ = { inv: '인버터', damper: '댐퍼', pulley: '풀리' };
const dif = (v, a, b) => (typeof v[a] === 'number' && typeof v[b] === 'number' ? v[a] - v[b] : null);

function recordSheet(S, rec, no, ctx, author, name) {
  const sh = new Sheet(name);
  const st = (o) => S.get(o);
  const COLS = 10;
  sh.colW = Array(COLS).fill(11.5);
  let r = 1;
  sh.box(r, 1, r, COLS, '각형덕트 풍량 측정 기록', st({ b: 1, sz: 16, color: 'FFFFFF', bg: BLUE, al: 'c' })); sh.rowH[r] = 30; r++;
  const lab = st({ b: 1, bg: LIGHT, bd: 1, al: 'c' }), val = st({ bd: 1, al: 'l' });
  const kv = (rr, items) => items.forEach(([l, v, c1, c2, lc]) => { sh.set(rr, lc, l, lab); sh.box(rr, c1, rr, c2, v, val); });
  kv(r, [['현장명', ctx.siteName(rec.siteId), 2, 4, 1], ['작성자', author, 6, 7, 5], ['측정일', rec.date, 9, 10, 8]]); sh.rowH[r] = 22; r++;
  kv(r, [['대상', KINDS[rec.kind] ?? '', 2, 4, 1], ['장비번호', rec.equipNo, 6, 7, 5], [rec.kind === 'fan' ? '측정위치' : '세부위치', rec.location, 9, 10, 8]]); sh.rowH[r] = 22; r++;
  kv(r, [['공조지역', rec.zone, 2, 4, 1], ['풍량 조절', ADJ[rec.adjust] || '인버터', 6, 7, 5]]); sh.rowH[r] = 22; r += 2;

  for (const d of ductsOf(rec)) {
    const dr = { ...rec, ...d };
    const c = calculate(dr), mw = markings(dr.w), mh = markings(dr.h);
    sh.box(r, 1, r, COLS, `▶ ${rec.kind === 'fan' ? '송풍기' : (posLabel(rec.kind, d.pos) || d.pos)}   각형 ${dr.w || '-'} × ${dr.h || '-'} mm   ·   설계풍량 ${dr.designCmh ? Number(dr.designCmh).toLocaleString('en-US') : '-'} CMH`,
      st({ b: 1, sz: 11, color: 'FFFFFF', bg: '3F6EA8' })); sh.rowH[r] = 24; r++;
    if (mw.count && mh.count) {
      sh.box(r, 1, r, COLS, `덕트 표기: 첫 ${mw.first} · 간격 ${mw.step} mm  |  피토관 표기: 첫 ${mh.first} · 간격 ${mh.step} mm  |  측정 ${c.filled}/${c.total}점`, st({ sz: 9, color: '555555', bg: GRAY })); r++;
      sh.set(r, 1, '구분', st({ b: 1, bg: LIGHT, bd: 1, al: 'c' }));
      mw.positions.forEach((p, i) => sh.set(r, 2 + i, `${i + 1}\n${p}`, st({ b: 1, bg: LIGHT, bd: 1, al: 'c', wrap: 1 })));
      sh.rowH[r] = 30; r++;
      const vv = visibleValues(dr);
      vv.forEach((row, ri) => {
        sh.set(r, 1, `${'ABCDEFGH'[ri]}\n${mh.positions[ri]}`, st({ b: 1, bg: LIGHT, bd: 1, al: 'c', wrap: 1 }));
        row.forEach((v, ci) => sh.set(r, 2 + ci, typeof v === 'number' ? v : null, st({ bd: 1, al: 'c', nf: '0.00', ...(v < 0 ? { color: RED, b: 1 } : {}) })));
        sh.rowH[r] = 28; r++;
      });
    }
    const hd = st({ b: 1, bg: LIGHT, bd: 1, al: 'c' });
    const n2 = st({ bd: 1, al: 'c', nf: '0.00', b: 1, sz: 11 }), n0 = st({ bd: 1, al: 'c', nf: '#,##0', b: 1, sz: 11 });
    const heads = ['설계풍량(CMH)', '실측풍량(CMH)', '설계풍속(m/s)', '실측풍속(m/s)', '설계 대비(%)'];
    heads.forEach((h, i) => sh.box(r, 1 + i * 2, r, 2 + i * 2, h, hd)); r++;
    const out = c.pct === null ? null : c.out;
    const pctStyle = st({ bd: 1, al: 'c', b: 1, sz: 12, nf: '0.0"%"', ...(out === null ? {} : out ? { bg: RED, color: 'FFFFFF' } : { bg: OKFILL, color: '1E6B2E' }) });
    [[dr.designCmh ?? null, n0], [c.flowCmh === null ? null : Math.round(c.flowCmh), n0], [round(c.designVel, 2), n2], [round(c.avgVel, 2), n2], [round(c.pct, 1), pctStyle]]
      .forEach(([v, s], i) => sh.box(r, 1 + i * 2, r, 2 + i * 2, v, s));
    sh.rowH[r] = 26; r += 2;
  }

  // 부속장치별 정압
  const v = ctx.staticOf ? ctx.staticOf(rec) || {} : {};
  sh.box(r, 1, r, COLS, (rec.kind === 'fan' ? '정압측정(Pa)' : '부속장치별 정압 측정결과 (Pa)'), st({ b: 1, sz: 11, color: 'FFFFFF', bg: '3F6EA8' })); sh.rowH[r] = 24; r++;
  const hd = st({ b: 1, bg: LIGHT, bd: 1, al: 'c' }), nv = st({ bd: 1, al: 'c', nf: '0.0' });
  const items = STATIC_ITEMS[rec.kind] || [];
  const fanAct = dif(v, 'fanOut', 'fanIn');
  const cols = rec.kind === 'fan'
    ? [['설계', v.fanD], ['실측', fanAct], ['흡입', v.fanIn], ['토출', v.fanOut]]
    : items.map(([k, l]) => [l, v[k]]);
  sh.set(r, 1, '항목', hd); cols.forEach(([l], i) => sh.set(r, 2 + i, l, hd)); r++;
  sh.set(r, 1, '측정값', hd); cols.forEach(([, x], i) => sh.set(r, 2 + i, typeof x === 'number' ? x : null, nv)); sh.rowH[r] = 22; r++;
  if (rec.kind === 'ahu') {
    const sums = [['RF 합산', dif(v, 'rfOut', 'rfIn')], ['필터 차압', (() => { const x = dif(v, 'filtBefore', 'filtAfter'); return x === null ? null : Math.abs(x); })()], ['SF 합산', dif(v, 'sfOut', 'sfIn')]];
    sh.set(r, 1, '합산', hd); sums.forEach(([l], i) => sh.box(r, 2 + i * 2, r, 1 + (i + 1) * 2, l, hd)); r++;
    sh.set(r, 1, '결과', hd); sums.forEach(([, x], i) => sh.box(r, 2 + i * 2, r, 1 + (i + 1) * 2, round(x, 1), st({ bd: 1, al: 'c', b: 1, nf: '0.0' }))); sh.rowH[r] = 22; r += 2;
  } else r++;

  // 덕트정압·전류·전압·회전수
  sh.box(r, 1, r, COLS, '덕트정압 · 전류 · 전압 · 회전수', st({ b: 1, sz: 11, color: 'FFFFFF', bg: '3F6EA8' })); sh.rowH[r] = 24; r++;
  sh.set(r, 1, '구분', hd); sh.box(r, 2, r, 3, '설계', hd); sh.box(r, 4, r, 5, '측정', hd); r++;
  const mv = (k) => (typeof v[k] === 'number' ? v[k] : null), nm = st({ bd: 1, al: 'c', nf: 'General' });
  for (const [lab2, d, m] of [['전류(A)', 'ampD', 'ampM'], ['전압(V)', 'voltD', 'voltM'], ['회전수(rpm)', 'rpmD', 'rpmM']]) {
    sh.set(r, 1, lab2, hd); sh.box(r, 2, r, 3, mv(d), nm); sh.box(r, 4, r, 5, mv(m), nm); sh.rowH[r] = 22; r++;
  }
  sh.set(r, 1, '덕트정압(Pa)', hd); sh.box(r, 2, r, 5, mv('duct'), nm); sh.rowH[r] = 22; r += 2;
  sh.set(r, 1, '비고', hd); sh.box(r, 2, r, COLS, rec.note, st({ bd: 1, al: 'l', wrap: 1 })); sh.rowH[r] = 48;
  return sh;
}

export async function buildXlsx(records, author, ctx) {
  const S = new Styles();
  const used = new Set();
  const sheets = records.map((rec, i) => {
    let base = `${String(i + 1).padStart(2, '0')} ${String(rec.equipNo || '장비번호없음').trim()}`.replace(/[\\/?*[\]:]/g, '_').slice(0, 28);
    let nm = base, k = 2;
    while (used.has(nm)) nm = `${base.slice(0, 26)}_${k++}`;
    used.add(nm);
    return { rec, name: nm };
  });
  // 요약 시트
  const sum = new Sheet('요약', '2E7D32');
  const SC = 14;
  sum.colW = [6, 9, 13, 11, 13, 11, 9, 9, 13, 8, 11, 13, 11, 22];
  const site = records.length ? ctx.siteName(records[0].siteId) : '';
  sum.box(1, 1, 1, SC, `${site} 각형덕트 풍량 측정 요약`, S.get({ b: 1, sz: 16, color: 'FFFFFF', bg: BLUE, al: 'c' })); sum.rowH[1] = 30;
  sum.box(2, 1, 2, SC, `작성자 ${author || '-'}   ·   측정 ${records.length}건`, S.get({ sz: 10, color: '555555', al: 'r' }));
  const hd = S.get({ b: 1, bg: LIGHT, bd: 1, al: 'c', wrap: 1 });
  ['번호', '대상', '장비번호', '측정위치', '세부위치', '공조지역', '가로(mm)', '세로(mm)', '설계풍량(CMH)', '측정점수', '평균풍속(m/s)', '실측풍량(CMH)', '설계대비(%)', '비고']
    .forEach((h, i) => sum.set(3, 1 + i, h, hd));
  sum.rowH[3] = 32; sum.freeze = 3;
  let row = 4, no = 0;
  for (const { rec, name } of sheets) for (const d of ductsOf(rec)) {
    const dr = { ...rec, ...d }, c = calculate(dr), out = c.pct === null ? null : c.out;
    const t = S.get({ bd: 1, al: 'c' }), tl = S.get({ bd: 1, al: 'l' });
    const pcs = S.get({ bd: 1, al: 'c', b: 1, nf: '0.0', ...(out === null ? {} : out ? { bg: RED, color: 'FFFFFF' } : { bg: OKFILL, color: '1E6B2E' }) });
    const cells = [[++no, t], [KINDS[rec.kind] ?? '', t], [rec.equipNo, tl], [posLabel(rec.kind, d.pos), t], [rec.location, tl], [rec.zone, tl], [dr.w ?? null, t], [dr.h ?? null, t],
      [dr.designCmh ?? null, S.get({ bd: 1, al: 'c', nf: '#,##0' })], [c.filled, t], [round(c.avgVel, 2), S.get({ bd: 1, al: 'c', nf: '0.00' })],
      [c.flowCmh === null ? null : Math.round(c.flowCmh), S.get({ bd: 1, al: 'c', nf: '#,##0' })], [round(c.pct, 1), pcs], [rec.note, S.get({ bd: 1, al: 'l', wrap: 1 })]];
    cells.forEach(([v, s], i) => sum.set(row, 1 + i, v, s)); sum.rowH[row] = 22; row++;
  }
  const rsheets = sheets.map(({ rec, name }, i) => recordSheet(S, rec, i + 1, ctx, author, name));
  const all = [sum, ...rsheets];
  const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const ct = X + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
    all.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') + '</Types>';
  const files = [
    ['[Content_Types].xml', ct],
    ['_rels/.rels', X + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
    ['xl/workbook.xml', X + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' +
      all.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') + '</sheets></workbook>'],
    ['xl/_rels/workbook.xml.rels', X + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      all.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') +
      `<Relationship Id="rId${all.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', S.xml()],
    ...all.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, s.xml(i === 0)]),
  ];
  const enc = new TextEncoder();
  const z = await buildZip(files.map(([name, text]) => ({ name, data: enc.encode(text) })));
  return new Uint8Array(await z.arrayBuffer());
}
