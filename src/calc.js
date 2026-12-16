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
