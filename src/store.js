import { cellCount, resizeValues, isoDate } from './calc.js';

const KEY = 'gak-sheet-v1';

function dims(w, h) {
  return { rows: h > 0 ? cellCount(h) : 0, cols: w > 0 ? cellCount(w) : 0 };
}

export function createStore(storage) {
  let state = { records: [], author: '' };
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const blank = () => ({
    id: newId(), date: isoDate(), equipNo: '', location: '', zone: '', w: null, h: null,
    designCmh: null, note: '', values: [], updatedAt: Date.now(),
  });
  try {
    const p = JSON.parse(storage.getItem(KEY));
    if (p && Array.isArray(p.records)) {
      const clean = p.records.filter((r) => r && typeof r === 'object' && !Array.isArray(r))
        .map((r) => ({ ...blank(), ...r, date: typeof r.date === 'string' && r.date ? r.date : isoDate(Number(r.updatedAt) || Date.now()), values: Array.isArray(r.values) && r.values.every(Array.isArray) ? r.values : [] }));
      state = { records: clean, author: String(p.author ?? '') };
    }
  } catch { /* 깨진 데이터는 빈 상태로 시작 */ }

  const save = () => storage.setItem(KEY, JSON.stringify(state));
  const find = (id) => state.records.find((r) => r.id === id);

  return {
    list: () => [...state.records].sort((a, b) => b.updatedAt - a.updatedAt),
    get: find,
    create() {
      const r = blank();
      state.records.push(r);
      save();
      return r;
    },
    update(id, patch) {
      const r = find(id);
      if (!r) throw new Error('기록 없음: ' + id);
      Object.assign(r, patch);
      if ('w' in patch || 'h' in patch) {
        // 늘리기만 한다: 줄어든 구간의 값은 숨겨진 채 보존(크기 입력 중간 단계에서 값이 사라지지 않게)
        const d = dims(r.w, r.h);
        const rows = Math.max(d.rows, r.values.length);
        const cols = Math.max(d.cols, ...r.values.map((x) => x.length), 0);
        r.values = resizeValues(r.values, rows, cols);
      }
      r.updatedAt = Date.now();
      save();
      return r;
    },
    duplicate(id) {
      const src = find(id);
      const r = { ...blank(), equipNo: src.equipNo, location: src.location, zone: src.zone,
        w: src.w, h: src.h, designCmh: src.designCmh };
      const { rows, cols } = dims(r.w, r.h);
      r.values = resizeValues([], rows, cols);
      state.records.push(r);
      save();
      return r;
    },
    remove(id) {
      state.records = state.records.filter((r) => r.id !== id);
      save();
    },
    getAuthor: () => state.author,
    setAuthor(s) { state.author = String(s); save(); },
  };
}
