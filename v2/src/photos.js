// 명판 사진 보관: 폰 안의 IndexedDB(큰 용량용)에 저장한다. 측정값 저장소와 분리되어 있다.
// 사진 한 장 = { id, recId, slot, label, blob, thumb, createdAt, saved }
const DB = 'gak-photos', ST = 'photos';
let dbp;
const open = () => dbp || (dbp = new Promise((res, rej) => {
  const r = indexedDB.open(DB, 1);
  r.onupgradeneeded = () => { const s = r.result.createObjectStore(ST, { keyPath: 'id' }); s.createIndex('recId', 'recId'); };
  r.onsuccess = () => res(r.result);
  r.onerror = () => { dbp = null; rej(r.error || new Error('사진 저장소를 열지 못했습니다')); };
}));
async function run(mode, fn) {
  const db = await open();
  return new Promise((res, rej) => {
    const t = db.transaction(ST, mode);
    const req = fn(t.objectStore(ST));
    t.oncomplete = () => res(req ? req.result : undefined);
    t.onerror = t.onabort = () => rej(t.error || new Error('사진 저장소 오류(저장 공간이 부족할 수 있습니다)'));
  });
}
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export const photoDb = {
  add: (p) => run('readwrite', (s) => s.add({ id: newId(), createdAt: Date.now(), saved: false, ...p })),
  remove: (id) => run('readwrite', (s) => s.delete(id)),
  async setLabel(id, label) { const p = await run('readonly', (s) => s.get(id)); if (p) await run('readwrite', (s) => s.put({ ...p, label })); },
  async byRecs(recIds) {
    const all = await Promise.all(recIds.map((rid) => run('readonly', (s) => s.index('recId').getAll(rid))));
    return all.flat().sort((a, b) => a.createdAt - b.createdAt);
  },
  async removeByRec(recId) { for (const p of await run('readonly', (s) => s.index('recId').getAll(recId))) await this.remove(p.id); },
  async reassign(recId, toRecId) {
    for (const p of await run('readonly', (s) => s.index('recId').getAll(recId))) await run('readwrite', (s) => s.put({ ...p, recId: toRecId }));
  },
  async markSaved(ids) {
    for (const id of ids) { const p = await run('readonly', (s) => s.get(id)); if (p) await run('readwrite', (s) => s.put({ ...p, saved: true })); }
  },
  async clearSaved() {
    const all = await run('readonly', (s) => s.getAll());
    const del = all.filter((p) => p.saved);
    for (const p of del) await this.remove(p.id);
    return del.length;
  },
  async stats() {
    const all = await run('readonly', (s) => s.getAll());
    return { count: all.length, bytes: all.reduce((n, p) => n + (p.blob?.size || 0) + (p.thumb?.size || 0), 0), saved: all.filter((p) => p.saved).length };
  },
};

// 가로 1000×750 이내(세로 사진은 750×1000) JPEG + 240px 미리보기
export async function processImage(file) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  // 긴 변 최대 1000px, 짧은 변 최대 750px(가로 사진 1000×750, 세로 사진 750×1000). 비율은 유지하고 키우지는 않는다.
  const scale = (long, short) => Math.min(1, long / Math.max(bmp.width, bmp.height), short / Math.min(bmp.width, bmp.height));
  const make = (long, short, q) => {
    const k = scale(long, short), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('사진을 처리하지 못했습니다'))), 'image/jpeg', q));
  };
  const out = { blob: await make(1000, 750, 0.82), thumb: await make(240, 180, 0.7) };
  bmp.close?.();
  return out;
}
