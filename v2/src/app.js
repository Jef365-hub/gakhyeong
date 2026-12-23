import { autoDecimal, markings, calculate, parseSigned, parseNum, estimates, prevCell, ZW, stripZw, visibleValues, nextCell } from './calc.js';
import { KINDS, POSITIONS, STATIC_ITEMS, MOTOR_ITEMS, PHOTO_SLOTS, photoFileName, ductsOf, posLabel } from './model.js';
import { createStore } from './store.js';
import { buildXlsx } from './xlsx.js';
import { renderSheetPng } from './capture.js';
import { photoDb, processImage } from './photos.js';
import { buildZip } from './zip.js';

const store = createStore(localStorage);
const app = document.getElementById('app');
const $ = (s) => app.querySelector(s);
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const num = (n) => (n === null || n === undefined ? '' : String(n));
const f2 = (n) => (n === null ? '-' : n.toFixed(2));
const f0 = (n) => (n === null ? '-' : Math.round(n).toLocaleString('ko-KR'));
const f1 = (n) => (n === null ? '-' : n.toFixed(1));
const state = (c) => (c.pct === null ? 'na' : c.out ? 'bad' : 'ok');
const siteName = (id) => store.sites().find((s) => s.id === id)?.name ?? '';
const safe = (s) => String(s).replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 30);
let filter = 'all'; // 현장 화면의 대상 필터

let toastTimer;
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('on'), 2600);
}
const attempt = (fn) => { try { return fn(); } catch (e) { toast(e.message); return undefined; } };

// 엑셀 파일 이름: 작성자_현장명_측정일(가장 최근 측정 기록의 날짜)
const fnSafe = (x) => String(x ?? '').trim().replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 30);
function excelBase(records) {
  const day = records.map((r) => String(r.date || '')).filter(Boolean).sort().pop() || '';
  return [fnSafe(store.getAuthor()) || '작성자', fnSafe(siteName(records[0].siteId)) || '현장', day.replace(/-/g, '') || 'YYYYMMDD'].join('_');
}
const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const xlsxBytes = (records) => buildXlsx(records, store.getAuthor(), { siteName, staticOf: (r) => store.getStatic(r.id) });

async function exportFile(records) {
  if (!records.length) return toast('내보낼 기록이 없습니다');
  const name = excelBase(records) + '.xlsx';
  const file = new File([await xlsxBytes(records)], name, { type: XLSX_TYPE });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  toast('다운로드 폴더에 저장했습니다. 카톡에서 파일로 보내세요');
}

// 현장 저장: 엑셀 + 명판 사진을 zip 한 개로 묶어 핸드폰(다운로드 폴더)에 저장한다.
async function shareSite(site, records) {
  if (!records.length) return toast('저장할 측정이 없습니다');
  toast('묶는 중…');
  const sf = (x) => String(x ?? '').trim().replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 30);
  let photos = [];
  try { photos = await photoDb.byRecs(records.map((r) => r.id)); } catch { /* 사진 없이 진행 */ }
  const base = excelBase(records);
  const entries = [{ name: base + '.xlsx', data: new Blob([await xlsxBytes(records)], { type: XLSX_TYPE }) }];
  const extraN = {};
  photos.forEach((p) => {
    const rec = store.get(p.recId);
    if (!rec) return;
    const n = p.slot === 'extra' ? (extraN[p.recId] = (extraN[p.recId] || 0) + 1) : 0;
    entries.push({ name: `사진/${sf(rec.equipNo) || '장비번호없음'}/${photoName(rec, p, n)}`, data: p.blob });
  });
  const d = new Date(), q = (n) => String(n).padStart(2, '0');
  const name = `${base}_${q(d.getHours())}${q(d.getMinutes())}.zip`;
  const blob = await buildZip(entries);
  downloadBlob(new File([blob], name, { type: 'application/zip' }), name);
  toast(`다운로드 폴더에 저장했습니다 (측정 ${records.length}건·사진 ${photos.length}장)`);
}

// 시트 전체를 이미지(PNG) 한 장으로 만들어 공유/저장
function captureData(r) {
  const c = calculate(r), mw = markings(r.w), mh = markings(r.h), v = store.getStatic(r.id), vals = visibleValues(r);
  const dif = (a, b) => (v[a] === null || v[b] === null ? null : v[a] - v[b]);
  const ab = (x) => (x === null ? null : Math.abs(x));
  const now = new Date(), p2 = (n) => String(n).padStart(2, '0');
  const mk = (t, m, len) => (m.count ? `${t} (${len} · ${m.count}칸) 첫 ${m.first} · 간격 ${m.step}` : `${t}: 길이 미입력`);
  return {
    title: '각형 풍량 측정', site: siteName(r.siteId), author: store.getAuthor(),
    printedAt: `${now.getFullYear()}-${p2(now.getMonth() + 1)}-${p2(now.getDate())} ${p2(now.getHours())}:${p2(now.getMinutes())}`,
    kindLabel: KINDS[r.kind], equipNo: r.equipNo, posLabel: posLabel(r.kind, r.pos), location: r.location, zone: r.zone, date: r.date, w: r.w, h: r.h,
    mk: { duct: mk('덕트 표기', mw, r.w), pitot: mk('피토관 표기', mh, r.h) },
    cols: mw.positions.map((pos, i) => ({ n: i + 1, pos })),
    rows: mw.count && mh.count ? vals.map((row, ri) => ({ label: 'ABCDEFGH'[ri], pos: mh.positions[ri], cells: row })) : [],
    result: { designVel: c.designVel, avgVel: c.avgVel, designCmh: r.designCmh, flowCmh: c.flowCmh, pct: c.pct, state: state(c), filled: c.filled, total: c.total,
      text: c.pct === null ? '값을 입력하세요' : c.out ? '기준(±10%) 벗어남' : '정상 범위' },
    statics: {
      title: '정압측정(Pa)',
      items: r.kind === 'fan'
        ? [{ label: '설계', value: v.fanD }, { label: '실측', value: dif('fanOut', 'fanIn') }, { label: '흡입', value: v.fanIn }, { label: '토출', value: v.fanOut }]
        : STATIC_ITEMS[r.kind].map(([k, label]) => ({ label, value: v[k] })),
      sums: r.kind === 'ahu'
        ? [{ label: 'RF 합산', value: dif('rfOut', 'rfIn') }, { label: '필터 차압', value: ab(dif('filtBefore', 'filtAfter')) }, { label: 'SF 합산', value: dif('sfOut', 'sfIn') }]
        : [],
    },
    duct: v.duct,
    motor: [['전류 (A)', 'ampD', 'ampM'], ['전압 (V)', 'voltD', 'voltM'], ['회전수 (rpm)', 'rpmD', 'rpmM']].map(([label, d, m]) => ({ label, design: v[d], measure: v[m] })),
    note: r.note,
    adjLabel: { inv: '인버터', damper: '댐퍼', pulley: '풀리' }[r.adjust] || '인버터',
  };
}
// 공유 창 없이 바로 다운로드로 저장한다(갤러리의 「다운로드」 앨범에 들어간다)
function saveImages(items) { // items: [{blob, name}]
  items.forEach((x, i) => setTimeout(() => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(x.blob);
    a.download = x.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }, i * 500));
  toast(`캡쳐 ${items.length}장을 저장했습니다 (사진첩의 「다운로드」 앨범)`);
}
// 저장할 구역 고르기: 1장(위쪽) / 2장(아래쪽) / 둘 다
function pickCapture() {
  return new Promise((resolve) => {
    const ov = document.createElement('div');
    ov.className = 'overlay';
    ov.innerHTML = `<div class="sheet"><b>데이터 캡쳐할 구역</b>
      <button class="btn" data-p="both">둘 다 (2장)</button>
      <button class="btn g" data-p="1">1장만 · 공조기 구역 ~ 설계 대비 %<br><small>대상·장비번호, 풍속 표, 풍량 결과</small></button>
      <button class="btn g" data-p="2">2장만 · 정압 측정결과 ~ 비고<br><small>정압, 덕트정압·전류·전압·회전수, 비고</small></button>
      <button class="btn d" data-p="">취소</button></div>`;
    ov.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b && e.target !== ov) return;
      ov.remove(); resolve(b ? b.dataset.p || null : null);
    });
    document.body.appendChild(ov);
  });
}

// ---------- 명판 사진 ----------
const eq = (r) => String(r.equipNo ?? '').trim();
// 같은 현장·대상·장비번호인 시트들은 사진을 같이 쓴다(장비번호가 없으면 그 시트만)
const photoGroup = (rec) => (eq(rec) ? store.list(rec.siteId).filter((r) => r.kind === rec.kind && eq(r) === eq(rec)) : [rec]);
// 기록을 지울 때: 같은 장비의 다른 시트가 있으면 사진을 넘기고, 없으면 사진도 지운다
async function photoCleanup(rec) {
  try {
    const sib = eq(rec) ? store.list(rec.siteId).find((r) => r.id !== rec.id && r.kind === rec.kind && eq(r) === eq(rec)) : null;
    if (sib) await photoDb.reassign(rec.id, sib.id); else await photoDb.removeByRec(rec.id);
  } catch { /* 사진 정리 실패가 기록 삭제를 막지 않게 한다 */ }
}
const mb = (b) => (b / 1048576).toFixed(b < 1048576 * 10 ? 1 : 0);
function downloadBlob(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
const photoName = (rec, p, n) => {
  const slotLabel = (PHOTO_SLOTS[rec.kind].find(([k]) => k === p.slot) || [])[1];
  return slotLabel ? photoFileName(siteName(rec.siteId), rec.equipNo, slotLabel) : photoFileName(siteName(rec.siteId), rec.equipNo, '추가_' + p.label, n);
};
function viewPhoto(rec, p, n, done) {
  const url = URL.createObjectURL(p.blob);
  const ov = document.createElement('div');
  ov.className = 'overlay';
  ov.innerHTML = `<div class="sheet"><img class="pbig" src="${url}" alt=""><small>${esc(p.label)}${p.saved ? ' · 사진첩에 저장함' : ''}</small>
    <button class="btn" data-a="save">사진첩에 저장</button><button class="btn d" data-a="del">이 사진 삭제</button><button class="btn g" data-a="x">닫기</button></div>`;
  ov.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b && e.target !== ov) return;
    const a = b ? b.dataset.a : 'x';
    if (a === 'save') { downloadBlob(p.blob, photoName(rec, p, n)); await photoDb.markSaved([p.id]); toast('사진첩에 저장했습니다'); }
    else if (a === 'del') {
      if (!confirm(`'${p.label}' 사진을 삭제할까요?\n삭제하면 되돌릴 수 없습니다.`)) return;
      await photoDb.remove(p.id); toast('사진을 삭제했습니다');
    }
    URL.revokeObjectURL(url); ov.remove(); done();
  });
  document.body.appendChild(ov);
}

// 현장 고르기 (이동용)
function pickSite(excludeId) {
  return new Promise((resolve) => {
    const others = store.sites().filter((s) => s.id !== excludeId);
    if (!others.length) { toast('이동할 다른 현장이 없습니다'); return resolve(null); }
    const ov = document.createElement('div');
    ov.className = 'overlay';
    ov.innerHTML = `<div class="sheet"><b>이동할 현장을 고르세요</b>${others.map((s) =>
      `<button class="btn g" data-id="${esc(s.id)}">${esc(s.name)}</button>`).join('')}<button class="btn d" data-id="">취소</button></div>`;
    ov.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b && e.target !== ov) return;
      ov.remove(); resolve(b ? b.dataset.id || null : null);
    });
    document.body.appendChild(ov);
  });
}

// 자동 저장 + 되돌리기/다시하기: 입력은 바로 저장된다. 시트를 연 뒤의 변경을 단계별로 기억해 ↶ ↷ 로 오간다.
// 입력을 잠깐 멈추면 한 단계로 묶는다(글자 하나씩이 아니라 칸 단위로 되돌려진다). 시트를 나가면 단계 기록은 비운다.
const hist = { id: null, stack: [], idx: -1, timer: 0 };
const HIST_MAX = 60;
function histStart(id) {
  if (hist.id === id) return;
  clearTimeout(hist.timer);
  hist.id = id; hist.stack = [store.snapshotRecord(id)]; hist.idx = 0;
}
function histEnd() { clearTimeout(hist.timer); hist.id = null; hist.stack = []; hist.idx = -1; }
function histBtns() {
  const u = document.getElementById('undo'), rd = document.getElementById('redo');
  if (u) u.disabled = hist.idx <= 0;
  if (rd) rd.disabled = hist.idx >= hist.stack.length - 1;
}
function histPush() {
  clearTimeout(hist.timer);
  if (!hist.id || !store.get(hist.id)) return;
  const s = store.snapshotRecord(hist.id);
  if (s === hist.stack[hist.idx]) { histBtns(); return; }
  hist.stack.length = hist.idx + 1;
  hist.stack.push(s);
  if (hist.stack.length > HIST_MAX) hist.stack.shift();
  hist.idx = hist.stack.length - 1;
  histBtns();
}
const histSched = () => { if (!hist.id) return; clearTimeout(hist.timer); hist.timer = setTimeout(histPush, 600); };
function histGo(d) {
  histPush(); // 아직 묶지 못한 입력이 있으면 먼저 한 단계로 만든다
  const n = hist.idx + d;
  if (n < 0 || n >= hist.stack.length) return;
  hist.idx = n;
  store.restoreRecord(hist.id, hist.stack[n]);
  renderEdit(store.get(hist.id));
  toast(d < 0 ? '되돌렸습니다' : '다시 적용했습니다');
}

// 저장 지점: 직접 저장 + 삭제 직전 자동 저장
const tstr = (t) => { const d = new Date(t); const p = (n) => String(n).padStart(2, '0'); return `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`; };
function openRestore() {
  const list = store.backups();
  const ov = document.createElement('div');
  ov.className = 'overlay';
  ov.innerHTML = `<div class="sheet"><b>되돌릴 시점을 고르세요</b><small>되돌리기 직전 상태도 자동으로 보관되어, 잘못 눌러도 다시 돌아올 수 있습니다.</small>
    ${list.length ? list.map((b) => `<button class="btn g" data-id="${esc(b.id)}">${tstr(b.t)} · ${b.auto ? '자동' : '직접'}<br><small>${esc(b.label)} (현장 ${b.sites}곳·측정 ${b.records}건)</small></button>`).join('') : '<div class="empty">저장된 지점이 없습니다.</div>'}
    <button class="btn d" data-id="">닫기</button></div>`;
  ov.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b && e.target !== ov) return;
    ov.remove();
    if (!b || !b.dataset.id) return;
    const m = list.find((x) => x.id === b.dataset.id);
    if (!confirm(`${tstr(m.t)} 시점(현장 ${m.sites}곳·측정 ${m.records}건)으로 되돌릴까요?\n지금 상태는 자동으로 보관됩니다.`)) return;
    attempt(() => store.restoreBackup(b.dataset.id));
    toast('되돌렸습니다');
    location.hash = '#/';
    route();
  });
  document.body.appendChild(ov);
}
const backupRow = `<div class="btns"><button class="btn g" id="bkSave">💾 지금 저장</button><button class="btn g" id="bkRestore">↩ 되돌리기</button></div>`;
function wireBackup() {
  $('#bkSave').onclick = () => toast(store.saveBackup() ? '지금 상태를 저장했습니다' : '저장할 데이터가 없습니다');
  $('#bkRestore').onclick = openRestore;
}

// ---------- 홈 (현장 목록) ----------
function renderHome() {
  const sites = store.sites();
  app.innerHTML = `
    <div class="top">각형 풍량 측정 <small>사명이엔지</small></div>
    <div class="sec"><div class="row"><div class="f"><label>작성자 (내보내기에 들어갑니다)</label>
      <input id="author" value="${esc(store.getAuthor())}" autocomplete="off"></div></div></div>
    ${sites.length ? sites.map((s) => `<a class="card" href="#/s/${esc(s.id)}"><div><b>${esc(s.name)}</b>
      <small>측정 ${store.countIn(s.id)}건</small></div><span class="arrow">›</span></a>`).join('')
      : '<div class="empty">현장을 먼저 등록하세요.<br>아래 「+ 현장명 추가」를 누르세요.</div>'}
    <div class="btns"><button class="btn" id="addSiteBtn">+ 현장명 추가</button></div>
    <div class="sec" id="addRow" hidden><div class="row"><div class="f"><label>현장명 (40자까지)</label>
      <input id="siteInput" maxlength="40" autocomplete="off"></div>
      <button class="btn" id="addSiteOk" style="flex:0 0 80px;align-self:flex-end">추가</button></div></div>`;
  $('#author').addEventListener('input', (e) => store.setAuthor(e.target.value));
  const add = () => {
    const s = attempt(() => store.addSite($('#siteInput').value));
    if (s) location.hash = '#/s/' + s.id;
  };
  $('#addSiteBtn').onclick = () => { $('#addRow').hidden = false; $('#siteInput').focus(); };
  $('#addSiteOk').onclick = add;
  $('#siteInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
}

// ---------- 현장 (장비별 묶음) ----------
function renderSite(site) {
  const all = store.list(site.id);
  const recs = filter === 'all' ? all : all.filter((r) => r.kind === filter);
  const groups = [];
  for (const r of recs) {
    const key = String(r.equipNo ?? '').trim();
    let g = groups.find((x) => x.key === key);
    if (!g) groups.push((g = { key, items: [] }));
    g.items.push(r);
  }
  const chips = [['all', '전체'], ['ahu', '공조기'], ['fan', '송풍기']];
  app.innerHTML = `
    <div class="top"><a href="#/">◂ 홈</a><span>${esc(site.name)}</span><span style="width:40px"></span></div>
    <div class="sec"><div class="seg">${chips.map(([k, l]) =>
      `<button type="button" class="opt ${filter === k ? 'on' : ''}" data-f="${k}">${l}</button>`).join('')}</div></div>
    <div class="btns"><button class="btn" id="newRec">+ 새 측정</button></div>
    ${groups.length ? groups.map((g) => `<div class="grp">${g.key ? esc(g.key) : '장비번호 없음'} <span>${g.items.length}건</span></div>${g.items.map(cardHtml).join('')}`).join('')
      : '<div class="empty">측정이 없습니다.<br>「+ 새 측정」을 눌러 시작하세요.</div>'}
    <div class="btns"><button class="btn" id="shareSite" style="text-align:center">📁 핸드폰에 저장하기</button></div>
    ${backupRow}
    <div class="btns"><button class="btn g" id="renSite">현장명 변경</button><button class="btn d" id="delSite">현장 삭제</button></div>`;
  app.querySelectorAll('[data-f]').forEach((b) => { b.onclick = () => { filter = b.dataset.f; renderSite(site); }; });
  app.querySelectorAll('[data-del]').forEach((b) => b.onclick = (e) => {
    e.preventDefault(); e.stopPropagation();
    const r = store.get(b.dataset.del);
    if (!r) return;
    const name = `${r.equipNo || '장비번호 없음'} ${posLabel(r.kind, r.pos) || ''} (${r.date})`.replace(/\s+/g, ' ');
    if (!confirm(`'${name}' 측정 기록을 삭제할까요?\n삭제 직전 상태가 자동 저장되어 홈의 「되돌리기」로 복구할 수 있습니다.`)) return;
    photoCleanup(r);
    store.remove(r.id);
    renderSite(site);
    toast('삭제했습니다');
  });
  $('#newRec').onclick = () => { const n = store.create(site.id, filter === 'fan' ? 'fan' : 'ahu', filter !== 'all'); location.hash = '#/r/' + n.id; };
  wireBackup();
  $('#shareSite').onclick = () => shareSite(site, all);
  $('#renSite').onclick = () => {
    const n = prompt('새 현장명', site.name);
    if (n === null) return;
    if (attempt(() => store.renameSite(site.id, n))) renderSite(store.sites().find((s) => s.id === site.id));
  };
  $('#delSite').onclick = () => {
    const n = store.countIn(site.id);
    if (!confirm(`'${site.name}' 현장과 안의 측정 ${n}건이 함께 삭제됩니다.\n삭제할까요? (직전 상태는 「되돌리기」로 복구할 수 있습니다)`)) return;
    all.forEach((x) => photoCleanup(x));
    store.removeSite(site.id);
    location.replace('#/');
  };
}

function cardHtml(r) {
  const ds = ductsOf(r);
  const size = r.w && r.h ? `${r.w}×${r.h}` : '크기 미입력';
  const chips = ds.map((d) => {
    const c = calculate(d);
    return `<div class="chip ${state(c)}"><small>${r.kind === 'fan' ? '' : d.pos}</small>${c.pct === null ? '-' : f1(c.pct) + '%'}</div>`;
  }).join('');
  return `<a class="card" href="#/r/${esc(r.id)}"><div><b>${ds.map((d) => esc(posLabel(r.kind, d.pos))).join(' · ') || (r.kind === 'fan' ? '송풍기' : '위치 미선택')}</b>
    <small>${KINDS[r.kind]} · ${esc(r.date)} · ${esc(r.location) || (r.kind === 'fan' ? '측정위치 없음' : '세부위치 없음')} · ${size}</small></div>
    <div class="chips">${chips}</div>
    <button type="button" class="cdel" data-del="${esc(r.id)}" aria-label="삭제">🗑</button></a>`;
}

// ---------- 시트 ----------
function renderEdit(rec) {
  const id = rec.id;
  const cur = () => store.get(id);
  app.innerHTML = `
    <div class="top"><a href="#/s/${esc(rec.siteId)}">◂ ${esc(siteName(rec.siteId))}</a><span>각형 풍량 측정</span><span class="hbtn"><button type="button" id="undo" title="되돌리기">↶</button><button type="button" id="redo" title="다시하기">↷</button></span></div>
    <div class="sec">
      <div class="seg" id="kind">${Object.entries(KINDS).filter(([k]) => !rec.kindLocked || k === rec.kind).map(([k, l]) =>
        `<button type="button" class="opt ${rec.kind === k ? 'on' : ''}" data-kind="${k}">${l}</button>`).join('')}</div>
      <div class="row" style="margin-top:8px">
        <div class="f"><label>장비번호</label><input data-k="equipNo" autocomplete="off" value="${esc(rec.equipNo)}"></div>
        <div class="f"><label>작성일자</label><input type="date" data-k="date" value="${esc(rec.date)}"></div></div>
      <div class="f" style="margin-bottom:8px" id="posRow"><label>측정위치</label><div class="seg" id="pos"></div></div>
      <div class="row"><div class="f"><label>${rec.kind === 'fan' ? '측정위치' : '세부위치'}</label><input data-k="location" value="${esc(rec.location)}"></div>
        <div class="f"><label>공조지역</label><input data-k="zone" value="${esc(rec.zone)}"></div></div>
      <div class="row">
        <div class="f"><label>가로(mm)</label><input data-n="w" inputmode="numeric" value="${num(rec.w)}"></div>
        <div class="f"><label>세로(mm)</label><input data-n="h" inputmode="numeric" value="${num(rec.h)}"></div></div>
      <div class="mk" id="mk"></div>
      <div id="grid"></div>
    </div>
    <div class="res" id="res">
      <div class="in"><label>설계풍량 (CMH) <button type="button" class="lnk" id="cmm">CMM→CMH</button></label><input data-n="designCmh" inputmode="decimal" autocomplete="off" value="${num(rec.designCmh)}"></div>
      <div>실측풍량<b id="q">-</b></div>
      <div>설계풍속<b id="dv">-</b></div><div>실측풍속<b id="av">-</b></div>
      <div class="pct" id="pct">설계 대비<b id="pv">-</b><span id="pt"></span></div>
    </div>
    <div class="hz" id="hz" hidden></div>
    <div class="pts" id="pts"></div>
    <div class="sec"><h3 id="stTitle"></h3><div class="sgrid" id="st"></div><div class="sums" id="sums"></div>
      <div class="mt" id="dt"></div>
      <h3>전류 · 전압 · 회전수</h3><div class="mt" id="mt"></div>
    <div class="adj in-sec"><label>풍량 조절 방식</label><div class="seg" id="adj">${[['inv', '인버터'], ['damper', '댐퍼'], ['pulley', '풀리']].map(([k, l]) =>
      `<button type="button" class="opt ${rec.adjust === k ? 'on' : ''}" data-adj="${k}">${l}</button>`).join('')}</div></div>
      <div class="share" id="share"></div></div>
    <div class="sec"><div class="row" style="margin-top:12px"><div class="f"><label>비고</label>
      <textarea data-k="note" rows="2">${esc(rec.note)}</textarea></div></div></div>
    <div class="sec photos" id="photos"></div>
    <input type="file" id="photoIn" accept="image/*" capture="environment" hidden>
    <div class="btns"><button class="btn g" id="savePhotos" disabled>사진첩에 사진 저장</button><button class="btn g" id="shot">데이터 캡쳐</button></div>
    <div class="btns"><button class="btn g" id="dup">복제</button><button class="btn g" id="mv">이동</button><button class="btn" id="exp">엑셀 내보내기</button></div>
    <div class="btns"><button class="btn d" id="del">이 기록 삭제</button></div>`;

  app.querySelectorAll('[data-kind]').forEach((b) => b.onclick = () => {
    if (cur().kind === b.dataset.kind) return;
    store.update(id, { kind: b.dataset.kind }); // 장비번호는 대상(공조기/송풍기)별로 따로 기억된다
    renderEdit(cur());
  });
  $('[data-k=equipNo]').addEventListener('change', () => buildPhotos());
  app.querySelectorAll('[data-k]').forEach((el) => el.addEventListener('input', () => {
    store.update(id, { [el.dataset.k]: el.value });
    if (el.dataset.k === 'equipNo') buildStatic();
  }));
  app.querySelectorAll('[data-n]').forEach((el) => el.addEventListener('input', () => {
    store.update(id, { [el.dataset.n]: parseNum(el.value) });
    if (el.dataset.n !== 'designCmh') buildSize();
    buildResult();
  }));
  $('#cmm').onclick = () => { // 설계가 CMM으로 적혀 있을 때: 값을 받아 ×60 하여 CMH로 넣는다
    const t = prompt('설계풍량이 CMM이면 그 값을 적으세요.\n×60 하여 CMH로 입력합니다.');
    if (t === null) return;
    const n = parseNum(t);
    if (n === null || n <= 0) return toast('숫자를 적어 주세요');
    const cmh = Math.round(n * 60 * 10) / 10;
    store.update(id, { designCmh: cmh });
    app.querySelector('[data-n=designCmh]').value = String(cmh);
    buildResult(); histSched();
    toast(`${n} CMM = ${cmh} CMH`);
  };
  $('#dup').onclick = () => { const n = store.duplicate(id); location.hash = '#/r/' + n.id; toast('복제했습니다'); };
  $('#undo').onclick = () => histGo(-1);
  $('#redo').onclick = () => histGo(1);
  $('#mv').onclick = async () => {
    const to = await pickSite(cur().siteId);
    if (!to) return;
    attempt(() => store.moveRecord(id, to));
    toast(`'${siteName(to)}' 현장으로 이동했습니다`);
    location.hash = '#/s/' + to;
  };
  $('#del').onclick = () => {
    if (!confirm('이 기록을 삭제할까요?')) return;
    const sid = cur().siteId;
    photoCleanup(cur());
    store.remove(id);
    location.replace('#/s/' + sid);
  };
  app.querySelectorAll('[data-adj]').forEach((b) => b.onclick = () => {
    store.update(id, { adjust: b.dataset.adj });
    app.querySelectorAll('[data-adj]').forEach((x) => x.classList.toggle('on', x === b));
    buildResult();
  });
  $('#shot').onclick = async () => {
    const pick = await pickCapture();
    if (!pick) return;
    try {
      const r = cur();
      const base = `각형_${safe([r.equipNo, posLabel(r.kind, r.pos)].filter(Boolean).join('_') || '시트')}_${r.date}`;
      const d = captureData(r);
      const parts = pick === 'both' ? [1, 2] : [Number(pick)];
      const items = [];
      for (const n of parts) items.push({ blob: await renderSheetPng(d, n), name: `${base}_${n}.png` });
      saveImages(items);
    } catch (e) { toast(e.message || '이미지를 만들지 못했습니다'); }
  };
  $('#exp').onclick = () => exportFile([cur()]);

  let photoUrls = [];
  let pending = null; // 촬영 중인 칸 {slot, label, tmp?, replace?}
  let newExtras = []; // 아직 사진을 등록하지 않은 추가 사진 줄 [{id, name}]
  async function buildPhotos() {
    const box = $('#photos');
    if (!box) return;
    const r = cur();
    photoUrls.forEach((u) => URL.revokeObjectURL(u)); photoUrls = [];
    let list = [], st = { count: 0, bytes: 0, saved: 0 };
    try { list = await photoDb.byRecs(photoGroup(r).map((x) => x.id)); st = await photoDb.stats(); }
    catch { box.innerHTML = '<h3>명판사진</h3><div class="share">이 브라우저에서는 사진 저장소를 쓸 수 없습니다.</div>'; return; }
    const slots = PHOTO_SLOTS[r.kind];
    const bySlot = (k) => list.filter((p) => p.slot === k).pop();
    const extras = list.filter((p) => !slots.some(([k]) => k === p.slot));
    const done = slots.filter(([k]) => bySlot(k)).length;
    const thumb = (p) => { const u = URL.createObjectURL(p.thumb); photoUrls.push(u); return `<img class="pth" src="${u}" data-view="${p.id}" alt="">`; };
    box.innerHTML = `<h3>명판사진 <small class="pcnt ${done === slots.length ? 'ok' : 'warn'}">필수 ${done}/${slots.length}</small></h3>
      ${slots.map(([k, label]) => { const p = bySlot(k); const note = p ? (p.saved ? '사진첩 저장함' : '') : '아직 등록하지 않았습니다'; return `<div class="prow ${p ? '' : 'empty'}">
        ${p ? thumb(p) : '<div class="pth none">미등록</div>'}
        <div class="pinfo"><b>${esc(label)}</b>${note ? `<small>${note}</small>` : ''}</div>
        <button type="button" class="btn ${p ? 'g' : ''} pbtn" data-shoot="${k}" data-label="${esc(label)}">${p ? '재촬영' : '등록'}</button></div>`; }).join('')}
      <div class="grp2">추가 사진</div>
      ${extras.map((p) => `<div class="prow">${thumb(p)}<div class="pinfo"><input class="pname" data-pn="${p.id}" maxlength="30" placeholder="사진명" value="${esc(p.label)}">${p.saved ? '<small>사진첩 저장함</small>' : ''}</div>
        <button type="button" class="btn g pbtn" data-reshoot="${p.id}">재촬영</button></div>`).join('')}
      ${newExtras.map((t) => `<div class="prow empty"><div class="pth none">미등록</div><div class="pinfo"><input class="pname" data-tn="${t.id}" maxlength="30" placeholder="사진명을 적으세요" value="${esc(t.name)}"></div>
        <button type="button" class="btn pbtn" data-regx="${t.id}">등록</button></div>`).join('')}
      <button type="button" class="btn g" id="addPhoto">＋ 추가사진 등록</button>
      <div class="share">앱 안 사진 전체 ${st.count}장 · 약 ${mb(st.bytes)}MB ${st.saved ? `<button type="button" class="lnk" id="clearSaved">사진첩에 저장한 ${st.saved}장 정리</button>` : ''}</div>`;
    $('#savePhotos').disabled = !list.length;
    const idx = new Map(list.map((p) => [p.id, p]));
    box.querySelectorAll('[data-view]').forEach((el) => el.addEventListener('click', () => {
      const p = idx.get(el.dataset.view);
      if (p) viewPhoto(cur(), p, extras.indexOf(p) + 1, buildPhotos);
    }));
    box.querySelectorAll('[data-shoot]').forEach((b) => b.onclick = () => {
      if (bySlot(b.dataset.shoot) && !confirm(`'${b.dataset.label}' 사진을 재촬영하면 기존 사진이 바뀝니다. 계속할까요?`)) return;
      pending = { slot: b.dataset.shoot, label: b.dataset.label }; $('#photoIn').click();
    });
    // 추가 사진: 「＋ 추가사진 등록」으로 빈 줄을 만들고 → 사진명을 적고 → 「등록」으로 촬영한다. 등록된 줄은 「재촬영」.
    $('#addPhoto').onclick = () => { newExtras.push({ id: 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), name: '' }); buildPhotos(); };
    box.querySelectorAll('[data-tn]').forEach((el) => el.addEventListener('input', () => { const t = newExtras.find((x) => x.id === el.dataset.tn); if (t) t.name = el.value; }));
    box.querySelectorAll('[data-regx]').forEach((b) => b.onclick = () => {
      const t = newExtras.find((x) => x.id === b.dataset.regx);
      const name = (t?.name || '').trim().slice(0, 30);
      if (!t || !name) return toast('사진명을 먼저 적어 주세요');
      pending = { slot: 'extra', label: name, tmp: t.id }; $('#photoIn').click();
    });
    box.querySelectorAll('[data-reshoot]').forEach((b) => b.onclick = () => {
      const nm = box.querySelector(`[data-pn="${b.dataset.reshoot}"]`)?.value.trim().slice(0, 30) ?? '';
      if (!confirm('재촬영하면 기존 사진이 바뀝니다. 계속할까요?')) return;
      pending = { slot: 'extra', label: nm, replace: b.dataset.reshoot }; $('#photoIn').click();
    });
    box.querySelectorAll('[data-pn]').forEach((el) => el.addEventListener('change', async () => {
      try { await photoDb.setLabel(el.dataset.pn, el.value.trim().slice(0, 30)); toast('이름을 저장했습니다'); } catch (err) { toast(err.message || '이름을 저장하지 못했습니다'); }
    }));
    $('#savePhotos').onclick = async () => {
      let n = 0;
      for (const p of list) { const ex = p.slot === 'extra' || !slots.some(([k]) => k === p.slot); setTimeout(() => downloadBlob(p.blob, photoName(r, p, ex ? ++n : 0)), 0); await new Promise((x) => setTimeout(x, 450)); }
      await photoDb.markSaved(list.map((p) => p.id));
      toast(`사진 ${list.length}장을 저장했습니다 (사진첩의 「다운로드」 앨범)`); buildPhotos();
    };
    $('#clearSaved')?.addEventListener('click', async () => {
      if (!confirm(`사진첩에 저장한 사진 ${st.saved}장을 앱에서 지울까요?\n사진첩(다운로드 폴더)의 사본은 그대로 남습니다.`)) return;
      toast(`${await photoDb.clearSaved()}장을 정리했습니다`); buildPhotos();
    });
  }
  $('#photoIn').addEventListener('change', async (e) => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f || !pending) return;
    const slot = pending; pending = null;
    try {
      const img = await processImage(f);
      const r = cur();
      const old = slot.slot === 'extra' ? [] : (await photoDb.byRecs(photoGroup(r).map((x) => x.id))).filter((p) => p.slot === slot.slot);
      await photoDb.add({ recId: id, slot: slot.slot, label: slot.label, ...img });
      for (const o of old) await photoDb.remove(o.id);
      if (slot.replace) await photoDb.remove(slot.replace);
      if (slot.tmp) newExtras = newExtras.filter((x) => x.id !== slot.tmp);
      toast('사진을 등록했습니다');
    } catch (err) { toast(err.message || '사진을 저장하지 못했습니다'); }
    buildPhotos();
  });

  function buildPos() {
    const r = cur();
    $('#posRow').hidden = r.kind === 'fan'; // 송풍기는 측정위치 선택이 없다
    $('#pos').innerHTML = POSITIONS[r.kind].map(([k, l]) =>
      `<button type="button" class="opt ${r.pos === k ? 'on' : ''}" data-pos="${k}">${l}</button>`).join('');
    $('#pos').querySelectorAll('[data-pos]').forEach((b) => b.onclick = () => {
      if (cur().pos === b.dataset.pos) return;
      store.update(id, { pos: b.dataset.pos });
      renderEdit(cur()); // 위치마다 각형 크기·설계풍량·풍속값이 달라진다
    });
  }

  function buildSize() {
    const r = cur();
    const mw = markings(r.w), mh = markings(r.h);
    const box = (title, m, len) => m.count
      ? `${title} (${len} · ${m.count}칸)<br>첫 <b>${m.first}</b> · 간격 <b>${m.step}</b>`
      : `${title}<br>길이를 입력하세요`;
    $('#mk').innerHTML = `<div>${box('덕트 표기', mw, r.w)}</div><div>${box('피토관 표기', mh, r.h)}</div>`;
    if (!mw.count || !mh.count) { $('#grid').innerHTML = ''; return; }
    const auto = localStorage.getItem('gak-auto-dec') !== '0';
    let t = '<table class="g"><tr><th></th>' + mw.positions.map((p, i) => `<th>${i + 1}<br>${p}</th>`).join('') + '</tr>';
    visibleValues(r).forEach((row, ri) => {
      t += `<tr><td class="h">${'ABCDEFGH'[ri]}<br>${mh.positions[ri]}</td>` +
        row.map((v, ci) => `<td><input data-r="${ri}" data-c="${ci}" inputmode="decimal" enterkeyhint="next" autocomplete="off" class="${v < 0 ? 'neg' : ''}" value="${ZW}${v === null || v === undefined ? '' : (auto ? Number(v).toFixed(2) : num(v))}"></td>`).join('') + '</tr>';
    });
    $('#grid').innerHTML = '<div class="gtool"><button type="button" id="gneg">± 선택한 칸 부호 바꾸기 (와류 시 −)</button>' +
      `<label class="gauto"><input type="checkbox" id="gauto" ${auto ? 'checked' : ''}> 소수점 자동 (123 → 1.23)</label></div>` + t + '</table>';
    $('#gauto').onchange = (e) => { localStorage.setItem('gak-auto-dec', e.target.checked ? '1' : '0'); buildSize(); };
    let last = null;
    $('#gneg').addEventListener('mousedown', (e) => e.preventDefault());
    $('#gneg').onclick = () => {
      if (!last) return toast('먼저 풍속 칸을 누르세요');
      const x = stripZw(last.value).trim();
      last.value = ZW + (x.startsWith('-') ? x.slice(1) : '-' + x);
      last.dispatchEvent(new Event('input', { bubbles: true }));
      last.focus();
    };
    const cellAt = (r, c) => $('#grid').querySelector(`input[data-r="${r}"][data-c="${c}"]`);
    // 위 칸으로 올라가고 커서를 맨 끝에 둔다(백스페이스로 한 글자씩 고칠 수 있게)
    const goUp = (el) => {
      const vv = visibleValues(cur());
      const pv = prevCell(+el.dataset.r, +el.dataset.c, vv.length);
      const t = pv && cellAt(pv[0], pv[1]);
      if (!t) return;
      t.focus();
      const n = t.value.length;
      t.setSelectionRange(n, n);
    };
    $('#grid').querySelectorAll('input').forEach((el) => {
      let was = stripZw(el.value), pendingUp = false;
      // 백스페이스: 평소에는 한 글자씩 지우고, 칸이 비어 있을 때만 위 칸으로 올라간다
      el.addEventListener('beforeinput', (e) => {
        was = stripZw(el.value);
        if (e.inputType === 'deleteContentBackward' && was === '') {
          if (e.cancelable) { e.preventDefault(); goUp(el); } else pendingUp = true;
        }
      });
      el.addEventListener('input', (e) => {
        let txt = stripZw(el.value), val;
        let fix = !el.value.startsWith(ZW); // 안 보이는 글자가 지워졌거나 덮어써졌다 → 되돌려 놓는다
        if (fix && pendingUp && txt === '') goUp(el);
        if (auto) {
          const a = autoDecimal(txt, !!(e.inputType && e.inputType.startsWith('delete')));
          if (a.text !== txt) fix = true;
          txt = a.text; val = a.value;
        } else val = parseSigned(txt);
        if (fix) {
          el.value = ZW + txt;
          const n = el.value.length;
          el.setSelectionRange(n, n);
        }
        pendingUp = false; was = txt;
        const v = cur().values.map((row) => row.slice());
        v[+el.dataset.r][+el.dataset.c] = val;
        el.classList.toggle('neg', v[+el.dataset.r][+el.dataset.c] < 0);
        store.update(id, { values: v });
        buildResult();
      });
      el.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.keyCode !== 13) return;
        e.preventDefault();
        // 같은 열 아래 칸, 열 끝이면 다음 열 맨 위, 마지막이면 키보드 닫기
        const vv = visibleValues(cur());
        const nx = nextCell(+el.dataset.r, +el.dataset.c, vv.length, vv.length ? vv[0].length : 0);
        if (nx) $('#grid').querySelector(`input[data-r="${nx[0]}"][data-c="${nx[1]}"]`)?.focus();
        else el.blur();
      });
      el.addEventListener('focus', () => { last = el; el.select(); });
    });
  }

  function buildResult() {
    const c = calculate(cur());
    $('#dv').textContent = c.designVel === null ? '-' : f2(c.designVel) + ' m/s';
    $('#av').textContent = c.avgVel === null ? '-' : f2(c.avgVel) + ' m/s';
    $('#q').textContent = c.flowCmh === null ? '-' : f0(c.flowCmh) + ' CMH';
    $('#pct').className = 'pct ' + state(c);
    $('#pv').textContent = c.pct === null ? '-' : f1(c.pct) + ' %';
    $('#pt').textContent = c.pct === null ? '값을 입력하세요' : c.out ? '기준(±10%) 벗어남' : '정상 범위';
    const es = estimates(c.flowCmh, cur().designCmh, store.getStatic(id));
    $('#hz').hidden = es === null;
    if (es !== null) {
      const sg = (x) => (x < 0 ? '−' : '') + Math.abs(x).toLocaleString('ko-KR');
      const line = (name, now, est, unit, note = '') => (est === null ? '' :
        `<div class="hl"><span>${name}</span><span>${sg(now)} → <b>약 ${sg(est)}</b> ${unit}${note}</span></div>`);
      const v = store.getStatic(id);
      const adj = cur().adjust;
      const warn = `${es.hz < 30 ? ' 30Hz 미만은 모터 냉각·효율을 점검하세요.' : ''}`;
      if (adj === 'damper') {
        $('#hz').innerHTML = `<div class="hh">풍량 과다 → <b>댐퍼를 닫아</b> 설계풍량에 맞추세요</div>` +
          (es.duct === null ? `<div class="hl"><span>목표 덕트정압</span><span>덕트정압을 입력하면 나옵니다</span></div>`
            : line('목표 덕트정압', v.duct, es.duct, 'Pa', ' <small>(댐퍼 뒤쪽에서 잰 값일 때만)</small>')) +
          `<small>댐퍼를 조금씩 닫으며 그 지점 덕트정압이 목표값에 올 때까지 다시 재세요. 몇 % 닫아야 하는지는 팬 곡선이 있어야 계산됩니다. 전류·전압·회전수는 변하지 않거나 조금만 변해 예상하지 않습니다.</small>`;
      } else if (adj === 'pulley') {
        $('#hz').innerHTML = `<div class="hh">풍량 과다 → 팬 회전수를 현재의 <b>×${es.ratio}</b>로 낮추세요 (풀리 변경)</div>` +
          (es.rpm === null ? `<div class="hl"><span>목표 회전수</span><span>회전수(측정)를 입력하면 나옵니다</span></div>` : line('목표 회전수', v.rpmM, es.rpm, 'rpm')) +
          `<small>모터 풀리를 작게 하거나 팬 풀리를 크게 해서 회전수를 맞춥니다. 상사법칙 예상치이며, 바꾼 뒤 다시 측정해 확인하세요.</small>`;
      } else {
        $('#hz').innerHTML = `<div class="hh">풍량 과다 → 60Hz에서 <b>약 ${es.hz} Hz</b>로 낮추면 설계풍량 근처</div>` +
          line('회전수', v.rpmM, es.rpm, 'rpm') + line('전압', v.voltM, es.volt, 'V', ' <small>(인버터 출력 측정값일 때만)</small>') +
          line('전류', v.ampM, es.amp, 'A', ' <small>(참고용)</small>') + line('덕트정압', v.duct, es.duct, 'Pa') +
          `<small>팬 상사법칙 예상치입니다(60Hz 풀부하 측정 기준, 덕트 저항 일정 가정). 낮춘 뒤 다시 측정해 확인하세요.${warn}</small>`;
      }
    }
    $('#pts').textContent = `측정점수 ${c.filled} / ${c.total} 점`;
  }

  // 부호 버튼: 칸에는 숫자만 적고 부호는 버튼으로 정한다. 처음엔 원래 나와야 할 부호(흡입 −, 토출 +)가 들어 있다.
  const signedCell = (k, label, expect, v) =>
    `<div class="si"><label>${esc(label)}</label><button type="button" class="pm" data-pm="${k}" data-neg="${v !== null ? (v < 0 ? 1 : 0) : (expect === '-' ? 1 : 0)}"></button>
      <input data-s="${k}" inputmode="decimal" autocomplete="off" value="${v === null ? '' : num(Math.abs(v))}"></div>`;
  const paint = (b) => { const n = b.dataset.neg === '1'; b.textContent = n ? '−' : '+'; b.classList.toggle('minus', n); };
  const save = (k, el, b) => {
    const n = parseSigned(el.value.replace(/[-−]/g, ''));
    store.setStatic(id, k, n === null ? null : b.dataset.neg === '1' ? -n : n);
    buildSums(); buildResult();
  };
  function wireSigned(root) {
    root.querySelectorAll('[data-pm]').forEach((b) => {
      paint(b);
      const el = root.querySelector(`[data-s="${b.dataset.pm}"]`);
      el.addEventListener('input', () => { if (/[-−]/.test(el.value)) el.value = el.value.replace(/[-−]/g, ''); save(b.dataset.pm, el, b); });
      b.onclick = () => { b.dataset.neg = b.dataset.neg === '1' ? '0' : '1'; paint(b); save(b.dataset.pm, el, b); };
    });
  }

  function buildSums() {
    const v = store.getStatic(id);
    const box = (name, x) => `<div><span>${name}</span><b>${x === null ? '-' : x.toFixed(1)} Pa</b></div>`;
    const dif = (a, b2) => (v[a] === null || v[b2] === null ? null : v[a] - v[b2]);
    const ab = (x) => (x === null ? null : Math.abs(x));
    if (cur().kind === 'fan') { // 송풍기: 실측(흡입·토출 합산)을 정압 칸 안에 보여 준다
      const x = dif('fanOut', 'fanIn'), el = $('#fanAct');
      if (el) el.textContent = x === null ? '-' : x.toFixed(1);
      $('#sums').innerHTML = '';
      return;
    }
    $('#sums').innerHTML = box('RF 합산', dif('rfOut', 'rfIn')) + box('필터 차압', ab(dif('filtBefore', 'filtAfter'))) + box('SF 합산', dif('sfOut', 'sfIn'));
  }

  function buildStatic() {
    const r = cur();
    const vals = store.getStatic(id);
    $('#stTitle').textContent = '정압측정(Pa)';
    const items = STATIC_ITEMS[r.kind];
    if (r.kind === 'fan') { // 설계 · 실측(자동: 흡입·토출 합산) · 흡입 · 토출
      $('#st').style.gridTemplateColumns = 'repeat(4,1fr)';
      $('#st').innerHTML = `<div class="si"><label>설계</label><input data-m="fanD" inputmode="decimal" autocomplete="off" value="${num(vals.fanD)}"></div>` +
        '<div class="si"><label>실측</label><b id="fanAct" class="fact">-</b></div>' +
        signedCell('fanIn', '흡입', '-', vals.fanIn) + signedCell('fanOut', '토출', '+', vals.fanOut);
      $('#st').querySelectorAll('[data-m]').forEach((el) => el.addEventListener('input', () => { store.setStatic(id, el.dataset.m, parseNum(el.value)); }));
    } else {
      $('#st').style.gridTemplateColumns = `repeat(${items.length},1fr)`;
      $('#st').innerHTML = items.map(([k, label, sign]) => signedCell(k, label, sign, vals[k])).join('');
    }
    wireSigned($('#st'));
    // 덕트정압(부호 있음) + 전류·전압·회전수(설계/측정)
    const m = Object.fromEntries(MOTOR_ITEMS.map(([k, l, u]) => [k, [l, u]]));
    // 전류·전압·회전수: 정압 표처럼 한 줄에 세 칸, 각 칸 아래에 설계/측정
    const pair = (name, unit, d, e) => `<div class="mc"><b>${name} <small>${unit}</small></b>
      <div class="mp"><label>설계</label><label>측정</label>
      <input data-m="${d}" inputmode="decimal" autocomplete="off" value="${num(vals[d])}">
      <input data-m="${e}" inputmode="decimal" autocomplete="off" value="${num(vals[e])}"></div></div>`;
    $('#dt').innerHTML = `<div class="mr"><span>덕트정압(Pa)</span><div class="duct" id="ductc">${signedCell('duct', '', '+', vals.duct)}</div></div>`;
    $('#mt').innerHTML = `<div class="mm">${pair('전류', 'A', 'ampD', 'ampM')}${pair('전압', 'V', 'voltD', 'voltM')}${pair('회전수', 'rpm', 'rpmD', 'rpmM')}</div>`;
    wireSigned($('#ductc'));
    $('#mt').querySelectorAll('[data-m]').forEach((el) => el.addEventListener('input', () => { store.setStatic(id, el.dataset.m, parseNum(el.value)); buildResult(); }));
    buildSums();
    $('#share').textContent = String(r.equipNo ?? '').trim()
      ? `같은 현장의 '${String(r.equipNo).trim()}' ${KINDS[r.kind]} 시트와 이 값들이 공유됩니다`
      : '장비번호를 적으면 같은 장비의 다른 시트와 이 값들이 공유됩니다';
  }

  buildPos(); buildSize(); buildResult(); buildStatic(); histBtns(); buildPhotos();
}

// ---------- 라우팅 ----------
function route() {
  const h = location.hash;
  let m = h.match(/^#\/r\/(.+)$/);
  if (m) {
    const rec = store.get(m[1]);
    if (!rec) { histEnd(); location.replace('#/'); return; }
    histStart(rec.id);
    renderEdit(rec);
  } else if ((m = h.match(/^#\/s\/(.+)$/))) {
    histEnd();
    const s = store.sites().find((x) => x.id === m[1]);
    if (!s) { location.replace('#/'); return; }
    renderSite(s);
  } else { histEnd(); renderHome(); }
  window.scrollTo(0, 0);
}
app.addEventListener('input', histSched);
app.addEventListener('click', () => setTimeout(histSched, 0));
addEventListener('hashchange', route);
route();
navigator.storage?.persist?.(); // 저장 공간이 부족해도 현장 데이터를 지우지 않도록 요청
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
