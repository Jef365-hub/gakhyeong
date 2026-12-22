// 가벼운 xlsx 생성기: 무압축 zip + inline string. 외부 라이브러리 없음.
import { calculate, visibleValues } from './calc.js';
import { KINDS, posLabel, ductsOf } from './model.js';

const enc = new TextEncoder();
// XML 1.0이 허용하지 않는 제어문자(0-8, 11, 12, 14-31)는 버린다
const clean = (s) => [...String(s)].filter((ch) => { const c = ch.charCodeAt(0); return !(c < 9 || c === 11 || c === 12 || (c >= 14 && c < 32)); }).join('');
const esc = (s) => clean(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const col = (i) => String.fromCharCode(65 + i); // 0..25
const round = (n, d) => (n === null ? null : Math.round(n * 10 ** d) / 10 ** d);

function cell(ref, v) {
  if (v === null || v === undefined || v === '') return '';
  if (typeof v === 'number') return !Number.isFinite(v) ? '' : `<c r="${ref}"><v>${v}</v></c>`;
  return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
}

function sheetXml(rows) {
  const body = rows.map((r, i) =>
    `<row r="${i + 1}">${r.map((v, j) => cell(col(j) + (i + 1), v)).join('')}</row>`).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${body}</sheetData></worksheet>`;
}

const pad = (n) => String(n).padStart(2, '0');
const stamp = (t) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

// ---- zip (store) ----
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(b) {
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function zip(files) {
  const parts = [];
  const central = [];
  let offset = 0;
  const u16 = (v) => [v & 255, (v >> 8) & 255];
  const u32 = (v) => [v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255];
  for (const [name, text] of files) {
    const nameB = enc.encode(name);
    const data = enc.encode(text);
    const crc = crc32(data);
    const head = [...u32(0x04034b50), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21),
      ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(nameB.length), ...u16(0)];
    parts.push(Uint8Array.from(head), nameB, data);
    central.push(Uint8Array.from([...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21),
      ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(nameB.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0),
      ...u32(0), ...u32(offset)]), nameB);
    offset += head.length + nameB.length + data.length;
  }
  const cdSize = central.reduce((a, b) => a + b.length, 0);
  const end = Uint8Array.from([...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length),
    ...u32(cdSize), ...u32(offset), ...u16(0)]);
  const all = [...parts, ...central, end];
  const out = new Uint8Array(all.reduce((a, b) => a + b.length, 0));
  let p = 0;
  for (const b of all) { out.set(b, p); p += b.length; }
  return out;
}

export function buildXlsx(recordsIn, author, ctx = { siteName: () => '', statics: [] }) {
  // 한 기록에 SA·RA 등 여러 위치의 각형이 있으면 위치마다 한 줄로 푼다
  const records = recordsIn.flatMap((rec) => ductsOf(rec).map((d) => ({ ...rec, ...d })));
  const summary = [['번호', '현장명', '대상', '장비번호', '측정위치', '세부위치', '공조지역', '작성일자', '가로(mm)', '세로(mm)', '설계풍량(CMH)',
    '측정점수', '평균풍속(m/s)', '실측풍량(CMH)', '설계대비(%)', '비고', '작성자', '수정시각']];
  const values = [['번호', '장비번호', '행', '열', '풍속(m/s)']];
  records.forEach((rec, i) => {
    const no = i + 1;
    const c = calculate(rec);
    summary.push([no, ctx.siteName(rec.siteId), KINDS[rec.kind] ?? '', rec.equipNo, posLabel(rec.kind, rec.pos), rec.location, rec.zone,
      rec.date, rec.w, rec.h, rec.designCmh, c.filled,
      round(c.avgVel, 2), c.flowCmh === null ? null : Math.round(c.flowCmh), round(c.pct, 1),
      rec.note, author, stamp(rec.updatedAt)]);
    visibleValues(rec).forEach((row, r) => row.forEach((v, k) => {
      if (typeof v === 'number') values.push([no, rec.equipNo, 'ABCDEFGH'[r], k + 1, v]);
    }));
  });
  const statics = [['현장명', '대상', '장비번호', '항목', '값']];
  for (const g of ctx.statics) for (const [label, v] of g.items) statics.push([ctx.siteName(g.siteId), KINDS[g.kind] ?? '', g.equipNo, label, v]);
  const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  return zip([
    ['[Content_Types].xml', X + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
      '<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
      '<Override PartName="/xl/worksheets/sheet3.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'],
    ['_rels/.rels', X + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
    ['xl/workbook.xml', X + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
      'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' +
      '<sheet name="기록 요약" sheetId="1" r:id="rId1"/><sheet name="측정값" sheetId="2" r:id="rId2"/><sheet name="정압(Pa)" sheetId="3" r:id="rId3"/></sheets></workbook>'],
    ['xl/_rels/workbook.xml.rels', X + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>' +
      '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet3.xml"/></Relationships>'],
    ['xl/worksheets/sheet1.xml', sheetXml(summary)],
    ['xl/worksheets/sheet2.xml', sheetXml(values)],
    ['xl/worksheets/sheet3.xml', sheetXml(statics)],
  ]);
}
