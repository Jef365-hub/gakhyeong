// 각형덕트 풍량 계산 (순수 함수)

export function cellCount(length) {
  return Math.min(8, Math.max(4, Math.ceil(length / 150)));
}

export function markings(length) {
  if (!(length > 0)) return { count: 0, first: 0, step: 0, positions: [] };
  const count = cellCount(length);
  const first = Math.round(length / count / 2);
  const step = Math.round(length / count);
  return { count, first, step, positions: Array.from({ length: count }, (_, i) => first + step * i) };
}

const fin = (n) => (Number.isFinite(n) ? n : null);
const ok = (n) => typeof n === 'number' && Number.isFinite(n) && n > 0;

// 크기를 줄여도 입력값은 저장소에 남겨 두고, 화면·계산·내보내기에는 현재 크기만 쓴다.
export function visibleValues({ w, h, values }) {
  const rows = ok(h) ? cellCount(h) : 0;
  const cols = ok(w) ? cellCount(w) : 0;
  if (!rows || !cols) return [];
  return resizeValues(values, rows, cols);
}

export function calculate({ w, h, designCmh, values }) {
  const flat = visibleValues({ w, h, values }).flat();
  const entered = flat.filter((v) => typeof v === 'number' && Number.isFinite(v));
  const area = ok(w) && ok(h) ? (w * h) / 1e6 : null;
  const designVel = fin(area !== null && ok(designCmh) ? designCmh / area / 3600 : null);
  const avgVel = fin(entered.length ? entered.reduce((a, b) => a + b, 0) / entered.length : null);
  const flowCmh = fin(area !== null && avgVel !== null ? avgVel * area * 3600 : null);
  const pct = fin(flowCmh !== null && ok(designCmh) ? (flowCmh / designCmh) * 100 : null);
  // 화면·엑셀에 보이는 소수 1자리 % 기준으로 판정한다
  const out = pct !== null && Math.abs(Math.round(pct * 10) / 10 - 100) > 10;
  return { area, designVel, avgVel, flowCmh, pct, filled: entered.length, total: flat.length, out };
}

export function resizeValues(values, rows, cols) {
  return Array.from({ length: rows }, (_, r) =>
    Array.from({ length: cols }, (_, c) => values[r]?.[c] ?? null));
}

export function parseNum(text) {
  let s = String(text ?? '').trim();
  if (s === '') return null;
  // 8,000 / 12,345.5 는 천 단위 쉼표, 3,5 는 소수점 쉼표
  s = /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s) ? s.replace(/,/g, '') : s.replace(',', '.');
  if (!/^(\d+(\.\d*)?|\.\d+)$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

// 엔터 이동: 같은 열 아래로, 열 끝이면 다음 열 맨 위로(피토관을 한 구멍에서 내려가며 잰 뒤 다음 구멍으로). 마지막이면 null.
export function nextCell(r, c, rows, cols) {
  if (r + 1 < rows) return [r + 1, c];
  if (c + 1 < cols) return [0, c + 1];
  return null;
}

// 앞 칸: nextCell의 반대(같은 열 위 칸, 맨 위면 앞 열의 맨 아래 칸, 처음이면 null)
export function prevCell(r, c, rows) {
  if (r > 0) return [r - 1, c];
  if (c > 0) return [rows - 1, c - 1];
  return null;
}

// 로컬 날짜 YYYY-MM-DD
export function isoDate(t = Date.now()) {
  const d = new Date(t);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// 정압처럼 음수가 가능한 값: 앞의 -(또는 유니코드 −) 한 개만 허용, 나머지는 parseNum 규칙
// 소수점 자동: 숫자만 치면 끝 두 자리가 소수점 아래 (123 → 1.23, 1230 → 12.30)
// deleting=true 이고 숫자가 모두 0이면 칸을 비운다(백스페이스로 끝까지 지울 수 있게)
export function autoDecimal(text, deleting = false) {
  const s = String(text ?? '').trim();
  const neg = s.startsWith('-') || s.startsWith('\u2212');
  const digits = s.replace(/\D/g, '').slice(0, 7);
  if (digits === '' || (deleting && /^0+$/.test(digits))) return { text: neg ? '-' : '', value: null };
  const n = Number(digits) / 100;
  return { text: (neg ? '-' : '') + n.toFixed(2), value: neg && n !== 0 ? -n : n };
}

export function parseSigned(text) {
  let s = String(text ?? '').trim();
  let neg = false;
  if (s.startsWith('-') || s.startsWith('\u2212')) { neg = true; s = s.slice(1); if (/^\s/.test(s)) return null; }
  const n = parseNum(s);
  if (n === null) return null;
  return neg && n !== 0 ? -n : n;
}

// 팬 상사법칙(풍량 ∝ 회전수 ∝ 주파수): 풀부하(기본 60Hz)에서 잰 풍량이 설계보다 많을 때
// 설계풍량이 되는 주파수 = 60 × 설계 / 실측. 실측이 설계 이하이면 null.
export function freqEstimate(flowCmh, designCmh, full = 60) {
  if (!(flowCmh > 0) || !(designCmh > 0) || flowCmh <= designCmh) return null;
  const hz = Math.round((full * designCmh / flowCmh) * 10) / 10;
  return Number.isFinite(hz) ? hz : null;
}

// 풍량 과다일 때 설계풍량으로 맞추기 위한 예상값 (상사법칙, 비율 q = 설계/실측 < 1)
//  주파수·회전수·전압(인버터 출력, V/f 일정)은 q, 전류는 q², 덕트정압(저항 일정)은 q² 에 비례.
// 풍량이 설계 이하이면 null. 입력이 없는 항목은 null.
export function estimates(flowCmh, designCmh, vals = {}, full = 60) {
  const hz = freqEstimate(flowCmh, designCmh, full);
  if (hz === null) return null;
  const q = designCmh / flowCmh;
  const pick = (v, f, d) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * f * d) / d : null);
  return { hz, ratio: Math.round(q * 1000) / 1000, rpm: pick(vals.rpmM, q, 1), volt: pick(vals.voltM, q, 1), amp: pick(vals.ampM, q * q, 10), duct: pick(vals.duct, q * q, 10) };
}

// 풍속 칸 앞에 눈에 안 보이는 글자(ZW)를 하나 넣어 둔다. 폰 키보드는 빈 칸에서 백스페이스를 눌러도
// 이벤트를 안 보내는 경우가 많은데, 이 글자 덕분에 "빈 칸에서 백스페이스"를 감지할 수 있다.
export const ZW = '\u200B';
export const stripZw = (s) => String(s ?? '').split(ZW).join('');
