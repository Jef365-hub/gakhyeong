import { cellCount, resizeValues, isoDate } from './calc.js';
import { itemsOf, POSITIONS } from './model.js';

const KEY = 'gak-sheet-v2';
const V1_KEY = 'gak-sheet-v1';
const BACKUP_KEY = 'gak-sheet-v2-backup';
const LEGACY = { id: 'legacy', name: '미분류' };
const MAX_NAME = 40;

const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);
const dims = (w, h) => ({ rows: h > 0 ? cellCount(h) : 0, cols: w > 0 ? cellCount(w) : 0 });
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const kindOf = (k) => (k === 'fan' ? 'fan' : 'ahu');

export function createStore(storage) {
  let state = { sites: [], records: [], statics: {}, author: '' };

  const blank = (siteId, kind = 'ahu') => ({
    id: newId(), siteId, kind, pos: POSITIONS[kind][0][0], ducts: {}, date: isoDate(), equipNo: '', location: '', zone: '', adjust: 'inv', kindLocked: false,
    w: null, h: null, designCmh: null, note: '', values: [], own: {}, updatedAt: Date.now(),
  });
  const normRec = (r, siteId) => ({
    ...blank(siteId), ...r, siteId, kind: kindOf(r.kind), pos: String(r.pos ?? ''),
    date: typeof r.date === 'string' && r.date ? r.date : isoDate(Number(r.updatedAt) || Date.now()),
    values: Array.isArray(r.values) && r.values.every(Array.isArray) ? r.values : [],
    own: isObj(r.own) ? r.own : {},
    ducts: isObj(r.ducts) ? r.ducts : {},
    kindLocked: r.kindLocked === true,
    kindStash: isObj(r.kindStash) ? r.kindStash : {},
    adjust: ['inv', 'damper', 'pulley'].includes(r.adjust) ? r.adjust : 'inv',
    updatedAt: Number(r.updatedAt) || Date.now(),
  });
  const ensureLegacy = () => {
    if (!state.sites.some((s) => s.id === LEGACY.id)) state.sites.push({ ...LEGACY, createdAt: Date.now() });
  };

  const save = () => storage.setItem(KEY, JSON.stringify(state));
  const find = (id) => state.records.find((r) => r.id === id);
  const site = (id) => state.sites.find((s) => s.id === id);
  const skey = (r) => `${r.siteId}|${r.kind}|${String(r.equipNo ?? '').trim()}`;
  const equip = (r) => String(r.equipNo ?? '').trim() !== '';

  // ---- 불러오기 ----
  const load = (p) => {
    if (!isObj(p)) return;
    const sites = (Array.isArray(p.sites) ? p.sites : [])
      .filter((s) => isObj(s) && typeof s.id === 'string' && typeof s.name === 'string')
      .map((s) => ({ id: s.id, name: s.name, createdAt: Number(s.createdAt) || Date.now() }));
    state = { sites, records: [], statics: isObj(p.statics) ? p.statics : {}, author: String(p.author ?? '') };
    const recs = (Array.isArray(p.records) ? p.records : []).filter((r) => isObj(r) && typeof r.id === 'string');
    for (const r of recs) {
      if (!sites.some((s) => s.id === r.siteId)) { ensureLegacy(); }
      const sid = sites.some((s) => s.id === r.siteId) ? r.siteId : LEGACY.id;
      state.records.push(normRec(r, sid));
    }
  };
  let hasV2 = false;
  try {
    const raw = storage.getItem(KEY);
    hasV2 = raw !== null;
    load(JSON.parse(raw));
  } catch { /* 깨진 데이터는 빈 상태로 시작 */ }

  // ---- 저장 지점(백업) : 수동 저장 + 삭제 직전 자동 저장 ----
  const MAX_BACKUPS = 20;
  const readBackups = () => {
    try { const b = JSON.parse(storage.getItem(BACKUP_KEY)); return Array.isArray(b) ? b.filter((x) => isObj(x) && typeof x.data === 'string') : []; } catch { return []; }
  };
  const writeBackups = (list) => {
    let l = list;
    for (;;) {
      try { storage.setItem(BACKUP_KEY, JSON.stringify(l)); return; } catch {
        if (l.length <= 1) return; // 저장 공간이 모자라면 오래된 것부터 버린다(본 데이터 저장은 막지 않는다)
        l = l.slice(1);
      }
    }
  };
  const snap = (label, auto) => {
    if (!state.sites.length && !state.records.length) return null;
    const entry = { id: newId(), t: Date.now(), label, auto, sites: state.sites.length, records: state.records.length, data: JSON.stringify(state) };
    let list = [...readBackups(), entry];
    while (list.length > MAX_BACKUPS) {
      const i = list.findIndex((x) => x.auto);
      list.splice(i >= 0 ? i : 0, 1);
    }
    writeBackups(list);
    return entry;
  };

  const checkName = (name, exceptId) => {
    const n = String(name ?? '').trim();
    if (!n) throw new Error('현장명을 입력하세요');
    if ([...n].length > MAX_NAME) throw new Error(`현장명은 ${MAX_NAME}자까지 입력할 수 있습니다`);
    if (state.sites.some((s) => s.id !== exceptId && s.name.toLowerCase() === n.toLowerCase())) throw new Error('이미 있는 현장명입니다');
    return n;
  };

  const api = {
    // ---- 현장 ----
    sites: () => [...state.sites],
    addSite(name) {
      const s = { id: newId(), name: checkName(name), createdAt: Date.now() };
      state.sites.push(s); save(); return s;
    },
    renameSite(id, name) {
      const s = site(id);
      if (!s) throw new Error('현장을 찾을 수 없습니다');
      s.name = checkName(name, id); save(); return s;
    },
    removeSite(id) {
      snap('현장 삭제 직전 자동 저장', true);
      state.sites = state.sites.filter((s) => s.id !== id);
      state.records = state.records.filter((r) => r.siteId !== id);
      for (const k of Object.keys(state.statics)) if (k.startsWith(id + '|')) delete state.statics[k];
      save();
    },
    countIn: (siteId) => state.records.filter((r) => r.siteId === siteId).length,

    // ---- 측정 ----
    list: (siteId) => state.records.filter((r) => r.siteId === siteId).sort((a, b) => b.updatedAt - a.updatedAt),
    get: find,
    // locked=true: 현장 화면에서 공조기/송풍기 필터를 고르고 만든 측정. 시트에 그 대상만 보인다.
    create(siteId, kind = 'ahu', locked = false) {
      if (!site(siteId)) throw new Error('현장을 먼저 등록하세요');
      const r = blank(siteId, kindOf(kind));
      r.kindLocked = locked === true;
      state.records.push(r); save(); return r;
    },
    update(id, patch) {
      const r = find(id);
      if (!r) throw new Error('기록 없음: ' + id);
      const { id: _i, siteId: _s, own: _o, ...rest } = patch;
      if ('kind' in rest) {
        rest.kind = kindOf(rest.kind);
        if (rest.kind !== r.kind) {
          // 공조기↔송풍기를 오가도 각자 입력했던 장비번호·위치·각형이 남도록 대상별로 보관한다
          const take = (x) => ({ equipNo: x.equipNo, pos: x.pos, ducts: x.ducts, w: x.w, h: x.h, designCmh: x.designCmh, values: x.values });
          r.kindStash = isObj(r.kindStash) ? r.kindStash : {};
          r.kindStash[r.kind] = take(r);
          const prev = r.kindStash[rest.kind];
          if (prev) Object.assign(rest, take(prev));
          else Object.assign(rest, { equipNo: '', pos: POSITIONS[rest.kind][0][0], ducts: {} });
        }
      }
      if ('pos' in rest && rest.pos !== r.pos && !('ducts' in rest)) {
        // 위치를 바꾸면 현재 각형을 보관하고, 새 위치의 각형을 불러온다(없으면 빈 각형).
        // 위치를 아직 안 고른 기록(v1 가져온 것)이면 지금 입력한 각형을 새 위치로 넘긴다.
        const np = rest.pos;
        if (r.pos !== '') r.ducts[r.pos] = { w: r.w, h: r.h, designCmh: r.designCmh, values: r.values };
        const nd = r.ducts[np];
        delete r.ducts[np];
        if (nd || r.pos !== '') Object.assign(r, { w: null, h: null, designCmh: null, values: [] }, nd || {});
      }
      Object.assign(r, rest);
      if ('w' in rest || 'h' in rest) {
        // 늘리기만 한다: 줄어든 구간의 값은 숨겨진 채 보존(크기 입력 중간 단계에서 값이 사라지지 않게)
        const d = dims(r.w, r.h);
        const rows = Math.max(d.rows, r.values.length);
        const cols = Math.max(d.cols, ...r.values.map((x) => x.length), 0);
        r.values = resizeValues(r.values, rows, cols);
      }
      r.updatedAt = Date.now(); save(); return r;
    },
    duplicate(id) {
      const src = find(id);
      const r = { ...blank(src.siteId, src.kind), pos: src.pos, equipNo: src.equipNo, location: src.location,
        zone: src.zone, w: src.w, h: src.h, designCmh: src.designCmh };
      const { rows, cols } = dims(r.w, r.h);
      r.values = resizeValues([], rows, cols);
      state.records.push(r); save(); return r;
    },
    remove(id) { snap('기록 삭제 직전 자동 저장', true); state.records = state.records.filter((r) => r.id !== id); save(); },
    moveRecord(id, siteId) {
      const r = find(id);
      if (!r) throw new Error('기록 없음: ' + id);
      if (!site(siteId)) throw new Error('이동할 현장을 찾을 수 없습니다');
      if (equip(r)) {
        const oldKey = skey(r);
        const nk = skey({ ...r, siteId });
        if (state.statics[oldKey] && !state.statics[nk]) state.statics[nk] = { ...state.statics[oldKey] };
      }
      r.siteId = siteId; r.updatedAt = Date.now(); save(); return r;
    },

    // ---- 정압(공유) ----
    getStatic(id) {
      const r = find(id);
      const out = {};
      if (!r) return out;
      const src = equip(r) ? (isObj(state.statics[skey(r)]) ? state.statics[skey(r)] : {}) : r.own;
      for (const [k] of itemsOf(r.kind)) out[k] = typeof src[k] === 'number' && Number.isFinite(src[k]) ? src[k] : null;
      return out;
    },
    setStatic(id, field, value) {
      const r = find(id);
      if (!r) throw new Error('기록 없음: ' + id);
      if (!itemsOf(r.kind).some(([k]) => k === field)) throw new Error('알 수 없는 정압 항목: ' + field);
      let t;
      if (equip(r)) { const k = skey(r); if (!isObj(state.statics[k])) state.statics[k] = {}; t = state.statics[k]; } else t = r.own;
      if (value === null) delete t[field]; else t[field] = value;
      r.updatedAt = Date.now(); save();
    },
    staticRows(records) {
      const rows = []; const seen = new Set();
      for (const r of records) {
        let src;
        if (equip(r)) { const k = skey(r); if (seen.has(k)) continue; seen.add(k); src = state.statics[k]; } else src = r.own;
        if (!isObj(src)) continue;
        const items = itemsOf(r.kind).filter(([k]) => typeof src[k] === 'number').map(([k, label]) => [label, src[k]]);
        if (items.length) rows.push({ siteId: r.siteId, kind: r.kind, equipNo: String(r.equipNo ?? '').trim(), items });
      }
      return rows;
    },

    // ---- 버전1 기록 가져오기(원본은 읽기만) ----
    importV1() {
      let p;
      try { p = JSON.parse(storage.getItem(V1_KEY)); } catch { return 0; }
      if (!isObj(p) || !Array.isArray(p.records)) return 0;
      const have = new Set(state.records.map((r) => r.id));
      const add = p.records.filter((r) => isObj(r) && typeof r.id === 'string' && !have.has(r.id));
      if (!add.length) return 0;
      ensureLegacy();
      for (const r of add) state.records.push(normRec({ ...r, kind: 'ahu', pos: '', own: {} }, LEGACY.id));
      if (!state.author && p.author) state.author = String(p.author);
      save(); return add.length;
    },

    // ---- 시트 열기 전 상태(저장 전 변경 취소용) ----
    // 기록 + 그 기록이 쓰는 공유 정압을 문자열로 찍어 두고(수정시각 제외), 같은 문자열이면 "변경 없음"이다.
    snapshotRecord(id) {
      const r = find(id);
      if (!r) return null;
      const { updatedAt: _u, ...rec } = r;
      return JSON.stringify({ rec, key: equip(r) ? skey(r) : null, st: equip(r) ? state.statics[skey(r)] ?? null : null });
    },
    restoreRecord(id, snapStr) {
      const i = state.records.findIndex((r) => r.id === id);
      if (i < 0) return false;
      const p = JSON.parse(snapStr);
      state.records[i] = normRec({ ...p.rec, updatedAt: Date.now() }, state.records[i].siteId);
      if (p.key) { if (p.st === null) delete state.statics[p.key]; else state.statics[p.key] = p.st; }
      save(); return true;
    },

    // ---- 저장 지점 ----
    backups: () => readBackups().map(({ data, ...m }) => m).reverse(),
    saveBackup(label = '직접 저장') { return snap(label, false) !== null; },
    restoreBackup(id) {
      const b = readBackups().find((x) => x.id === id);
      if (!b) throw new Error('저장 지점을 찾을 수 없습니다');
      snap('되돌리기 직전 자동 저장', true); // 되돌리기도 다시 되돌릴 수 있게
      load(JSON.parse(b.data));
      save();
    },

    getAuthor: () => state.author,
    setAuthor(s) { state.author = String(s); save(); },
  };

  if (!hasV2) api.importV1();
  return api;
}
