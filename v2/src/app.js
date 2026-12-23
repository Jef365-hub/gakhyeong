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

// 현장 공유: 엑셀 + 명판 사진을 zip 한 개로 묶어 공유 창(카톡 등)으로 보낸다.
// 묶는 데 시간이 걸려 공유 요청이 거부될 수 있으므로, 다 만든 뒤 「공유」 버튼을 한 번 더 눌러 보낸다.
async function shareSite(site, records) {
  if (!records.length) return toast('공유할 측정이 없습니다');
  toast('묶는 중…');
  const sf = (x) => String(x ?? '').trim().replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 30);
  let photos = [];
  try { photos = await photoDb.byRecs(records.map((r) => r.id)); } catch { /* 사진 없이 진행 */ }
  const base = excelBase(records);
  const xlsxName = base + '.xlsx';
  const xlsxBlob = new Blob([await xlsxBytes(records)], { type: XLSX_TYPE });
  const entries = [{ name: xlsxName, data: xlsxBlob }];
  const loose = [new File([xlsxBlob], xlsxName, { type: XLSX_TYPE })]; // zip이 막히는 기기용: 엑셀+사진 낱개
  const extraN = {};
  photos.forEach((p) => {
    const rec = store.get(p.recId);
    if (!rec) return;
    const n = p.slot === 'extra' ? (extraN[p.recId] = (extraN[p.recId] || 0) + 1) : 0;
    entries.push({ name: `사진/${sf(rec.equipNo) || '장비번호없음'}/${photoName(rec, p, n)}`, data: p.blob });
    loose.push(new File([p.blob], photoName(rec, p, n), { type: 'image/jpeg' }));
  });
  const d = new Date(), q = (n) => String(n).padStart(2, '0');
  const name = `${base}_${q(d.getHours())}${q(d.getMinutes())}.zip`;
  const blob = await buildZip(entries);
  const file = new File([blob], name, { type: 'application/zip' });
  // 공유 창으로 바로 보내기: 'ok' 보냄 / 'abort' 사용자가 닫음 / 'fail' 이 기기에서 안 됨
  const trySend = async () => {
    if (!navigator.share || !navigator.canShare) return 'fail';
    for (const fs of [[file], loose]) {
      if (!navigator.canShare({ files: fs })) continue;
      try { await navigator.share({ files: fs, title: site.name }); return 'ok'; }
      catch (err) { if (err.name === 'AbortError') return 'abort'; }
    }
    return 'fail';
  };
  // 한 번 누르면 바로 공유 창을 띄워 본다(되는 폰은 여기서 끝). 안 되는 폰만 아래 창으로 넘어간다.
  const first = await trySend();
  if (first === 'ok' || first === 'abort') return;
  const ov = document.createElement('div');
  ov.className = 'overlay';
  ov.innerHTML = `<div class="sheet"><b>${esc(site.name)} 압축 완료</b><small>측정 ${records.length}건 · 사진 ${photos.length}장 · ${mb(blob.size)}MB<br>${esc(name)}</small>
    <small id="shMsg" style="color:#1d4e89;font-weight:600;line-height:1.6"></small>
    <button class="btn" data-a="kakao" style="display:flex;align-items:center;justify-content:center;gap:8px"><img src="icons/kakaotalk.png" alt="" width="24" height="24" style="border-radius:6px">카톡으로 내보내기</button>
    <a class="btn" id="kkOpen" hidden href="intent://launch#Intent;scheme=kakaotalk;package=com.kakao.talk;end" style="display:none;text-align:center;text-decoration:none">카카오톡 열기 (여기를 누르세요)</a><a class="btn" id="myOpen" href="intent://#Intent;action=android.intent.action.MAIN;category=android.intent.category.LAUNCHER;package=com.sec.android.app.myfiles;end" style="display:none;text-align:center;text-decoration:none">📂 내 파일 열기 (여기를 누르세요)</a><button class="btn g" data-a="save" style="text-align:center">📁 핸드폰에 저장하기</button><button class="btn d" data-a="x">닫기</button></div>`;
  ov.addEventListener('click', async (e) => {
    const bt = e.target.closest('button');
    if (!bt && e.target !== ov) return;
    const a = bt ? bt.dataset.a : 'x';
    if (a === 'kakao') {
      const res = await trySend(); // 이 폰이 막혀 있으면 곧바로 저장 방식으로 넘어간다
      if (res === 'ok') { ov.remove(); return; }
      if (res === 'abort') return;
      downloadBlob(file, name);
      ov.querySelector('#shMsg').innerHTML = '저장했습니다. 아래 「카카오톡 열기」를 누른 뒤<br>① 나와의 채팅 → ② + → ③ 파일 → ④ 내 파일 → 다운로드에서<br>방금 저장한 zip을 고르세요.';
      const kk = ov.querySelector('#kkOpen'); kk.hidden = false; kk.style.display = 'block';
      return;
    }
    if (a === 'save') {
      downloadBlob(file, name);
      ov.querySelector('#shMsg').innerHTML = '저장했습니다. 아래 「내 파일 열기」를 누른 뒤<br>방금 받은 zip을 길게 눌러 → 공유 → 카카오톡을 고르세요.<br>(안 열리면 내 파일 앱 → 다운로드 폴더)';
      ov.querySelector('#myOpen').style.display = 'block';
      return;
    }
    ov.remove();
  });
  document.body.appendChild(ov);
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
      title: r.kind === 'ahu' ? '공조기 부속장치별 정압 측정결과 (Pa)' : '송풍기 정압 측정결과 (Pa)',
      items: STATIC_ITEMS[r.kind].map(([k, label]) => ({ label, value: v[k] })),
      sums: r.kind === 'ahu'
        ? [{ label: 'RF 합산', value: dif('rfOut', 'rfIn') }, { label: '필터 차압', value: ab(dif('filtBefore', 'filtAfter')) }, { label: 'SF 합산', value: dif('sfOut', 'sfIn') }]
        : [{ label: '흡입·토출 합산', value: dif('fanOut', 'fanIn') }],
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
  toast(`이미지 ${items.length}장을 저장했습니다 (사진첩의 「다운로드」 앨범)`);
}
// 저장할 구역 고르기: 1장(위쪽) / 2장(아래쪽) / 둘 다
function pickCapture() {
  return new Promise((resolve) => {
    const ov = document.createElement('div');
    ov.className = 'overlay';
    ov.innerHTML = `<div class="sheet"><b>이미지로 저장할 구역</b>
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

// 저장 전 변경 관리: 입력은 자동 보관되지만, 시트를 나갈 때 "저장 / 변경 버리기"를 묻는다.
// 시트를 연 시점(또는 마지막 「저장」 시점)의 상태를 draft.snap에 기억해 둔다(앱이 꺼져도 남도록 localStorage).
const DRAFT_KEY = 'gak-sheet-v2-draft';
let draft = (() => { try { const d = JSON.parse(localStorage.getItem(DRAFT_KEY)); return d && d.id && d.snap ? d : null; } catch { return null; } })();
const setDraft = (d) => { draft = d; try { if (d) localStorage.setItem(DRAFT_KEY, JSON.stringify(d)); else localStorage.removeItem(DRAFT_KEY); } catch { /* 저장 공간 부족이면 무시 */ } };
let pendingNew = null; // 방금 만든(새 측정·복제) 기록 id
const isDirty = () => !!draft && !!store.get(draft.id) && store.snapshotRecord(draft.id) !== draft.snap;
function updateSv() {
  const el = document.getElementById('sv');
  if (!el || !draft) return;
  const d = isDirty();
  el.className = 'sv' + (d ? ' dirty' : '');
  el.textContent = d ? '● 저장 전 변경이 있습니다 (입력은 자동 보관 중, 나갈 때 저장 여부를 묻습니다)' : '✓ 저장됨';
}
function leavePrompt() {
  if (document.getElementById('leaveOv') || !draft) return;
  const d = draft, r = store.get(d.id);
  const name = `${r.equipNo || '장비번호 없음'} ${ductsOf(r).map((x) => posLabel(r.kind, x.pos)).join('·')}`.trim();
  const ov = document.createElement('div');
  ov.className = 'overlay'; ov.id = 'leaveOv';
  ov.innerHTML = `<div class="sheet"><b>저장 안 한 변경이 있습니다</b><small>${esc(name)} — ${d.isNew ? '새로 만든 측정입니다.' : '입력은 자동 보관되어 있습니다.'} 저장하면 그대로 두고, 버리면 ${d.isNew ? '이 새 측정을 지웁니다' : '연 시점의 값으로 돌아갑니다'}.</small>
    <button class="btn" data-a="save">저장하고 나가기</button>
    <button class="btn d" data-a="discard">${d.isNew ? '이 새 측정 삭제' : '변경 버리기'}</button>
    <button class="btn g" data-a="stay">계속 편집</button></div>`;
  ov.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    ov.remove();
    if (b.dataset.a === 'stay') { location.hash = '#/r/' + d.id; return; }
    if (b.dataset.a === 'discard') {
      if (d.isNew) { photoCleanup(r); store.remove(d.id); } else store.restoreRecord(d.id, d.snap);
      toast(d.isNew ? '새 측정을 삭제했습니다' : '변경을 버렸습니다');
    } else toast('저장했습니다');
    setDraft(null);
    route();
  });
  document.body.appendChild(ov);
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
    <div class="btns"><button class="btn" id="shareSite" style="text-align:center">📤 파일 내보내기</button></div>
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
  $('#newRec').onclick = () => { const n = store.create(site.id, filter === 'fan' ? 'fan' : 'ahu', filter !== 'all'); pendingNew = n.id; location.hash = '#/r/' + n.id; };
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
    return `<div class="chip ${state(c)}"><small>${d.pos}</small>${c.pct === null ? '-' : f1(c.pct) + '%'}</div>`;
  }).join('');
  return `<a class="card" href="#/r/${esc(r.id)}"><div><b>${ds.map((d) => esc(posLabel(r.kind, d.pos))).join(' · ') || '위치 미선택'}</b>
    <small>${KINDS[r.kind]} · ${esc(r.date)} · ${esc(r.location) || '세부위치 없음'} · ${size}</small></div>
    <div class="chips">${chips}</div>
    <button type="button" class="cdel" data-del="${esc(r.id)}" aria-label="삭제">🗑</button></a>`;
}

// ---------- 시트 ----------
function renderEdit(rec) {
  const id = rec.id;
  const cur = () => store.get(id);
  app.innerHTML = `
    <div class="top"><a href="#/s/${esc(rec.siteId)}">◂ ${esc(siteName(rec.siteId))}</a><span>각형 풍량 측정</span><span style="width:20px"></span></div>
    <div class="sec">
      <div class="seg" id="kind">${Object.entries(KINDS).filter(([k]) => !rec.kindLocked || k === rec.kind).map(([k, l]) =>
        `<button type="button" class="opt ${rec.kind === k ? 'on' : ''}" data-kind="${k}">${l}</button>`).join('')}</div>
      <div class="row" style="margin-top:8px">
        <div class="f"><label>장비번호</label><input data-k="equipNo" autocomplete="off" value="${esc(rec.equipNo)}"></div>
        <div class="f"><label>작성일자</label><input type="date" data-k="date" value="${esc(rec.date)}"></div></div>
      <div class="f" style="margin-bottom:8px"><label>측정위치</label><div class="seg" id="pos"></div></div>
      <div class="row"><div class="f"><label>세부위치</label><input data-k="location" value="${esc(rec.location)}"></div>
        <div class="f"><label>공조지역</label><input data-k="zone" value="${esc(rec.zone)}"></div></div>
      <div class="row">
        <div class="f"><label>가로(mm)</label><input data-n="w" inputmode="numeric" value="${num(rec.w)}"></div>
        <div class="f"><label>세로(mm)</label><input data-n="h" inputmode="numeric" value="${num(rec.h)}"></div></div>
      <div class="mk" id="mk"></div>
      <div id="grid"></div>
    </div>
    <div class="res" id="res">
      <div>설계풍속<b id="dv">-</b></div><div>평균풍속<b id="av">-</b></div>
      <div class="in"><label>설계풍량 (CMH)</label><input data-n="designCmh" inputmode="decimal" autocomplete="off" value="${num(rec.designCmh)}"></div>
      <div>실측풍량<b id="q">-</b></div>
      <div class="pct" id="pct">설계 대비<b id="pv">-</b><span id="pt"></span></div>
    </div>
    <div class="hz" id="hz" hidden></div>
    <div class="pts" id="pts"></div>
    <div class="sec"><h3 id="stTitle"></h3><div class="sgrid" id="st"></div><div class="sums" id="sums"></div>
      <h3>덕트정압 · 전류 · 전압 · 회전수</h3><div class="mt" id="mt"></div>
    <div class="adj in-sec"><label>풍량 조절 방식</label><div class="seg" id="adj">${[['inv', '인버터'], ['damper', '댐퍼'], ['pulley', '풀리']].map(([k, l]) =>
      `<button type="button" class="opt ${rec.adjust === k ? 'on' : ''}" data-adj="${k}">${l}</button>`).join('')}</div></div>
      <div class="share" id="share"></div></div>
    <div class="sec"><div class="row" style="margin-top:12px"><div class="f"><label>비고</label>
      <textarea data-k="note" rows="2">${esc(rec.note)}</textarea></div></div></div>
    <div class="sec photos" id="photos"></div>
    <input type="file" id="photoIn" accept="image/*" capture="environment" hidden>
    <div class="btns"><button class="btn" id="commit">✓ 저장</button><button class="btn g" id="revert">↩ 변경 취소</button></div>
    <div class="btns"><button class="btn g" id="shot">🖼 이미지로 저장 (사진첩)</button></div>
    <div class="btns"><button class="btn g" id="dup">복제</button><button class="btn g" id="mv">이동</button><button class="btn" id="exp">엑셀 내보내기</button></div>
    <div class="btns"><button class="btn d" id="del">이 기록 삭제</button></div>
    <div class="sv" id="sv"></div>`;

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
  $('#dup').onclick = () => { const n = store.duplicate(id); setDraft(null); pendingNew = n.id; location.hash = '#/r/' + n.id; toast('복제했습니다'); };
  $('#commit').onclick = () => { setDraft({ ...draft, snap: store.snapshotRecord(id), isNew: false }); updateSv(); toast('저장했습니다'); };
  $('#revert').onclick = () => {
    if (!isDirty()) return toast('바뀐 내용이 없습니다');
    if (!confirm('이 시트를 처음 열었을 때(또는 마지막 저장) 상태로 되돌릴까요?')) return;
    store.restoreRecord(id, draft.snap);
    renderEdit(cur());
    toast('변경을 취소했습니다');
  };
  $('#mv').onclick = async () => {
    const to = await pickSite(cur().siteId);
    if (!to) return;
    attempt(() => store.moveRecord(id, to));
    setDraft(null);
    toast(`'${siteName(to)}' 현장으로 이동했습니다`);
    location.hash = '#/s/' + to;
  };
  $('#del').onclick = () => {
    if (!confirm('이 기록을 삭제할까요?')) return;
    const sid = cur().siteId;
    setDraft(null);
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
  let pending = null; // 촬영 중인 칸 {slot, label}
  async function buildPhotos() {
    const box = $('#photos');
    if (!box) return;
    const r = cur();
    photoUrls.forEach((u) => URL.revokeObjectURL(u)); photoUrls = [];
    let list = [], st = { count: 0, bytes: 0, saved: 0 };
    try { list = await photoDb.byRecs(photoGroup(r).map((x) => x.id)); st = await photoDb.stats(); }
    catch { box.innerHTML = '<h3>📷 명판 사진</h3><div class="share">이 브라우저에서는 사진 저장소를 쓸 수 없습니다.</div>'; return; }
    const slots = PHOTO_SLOTS[r.kind];
    const bySlot = (k) => list.filter((p) => p.slot === k).pop();
    const extras = list.filter((p) => !slots.some(([k]) => k === p.slot));
    const done = slots.filter(([k]) => bySlot(k)).length;
    const thumb = (p) => { const u = URL.createObjectURL(p.thumb); photoUrls.push(u); return `<img class="pth" src="${u}" data-view="${p.id}" alt="">`; };
    box.innerHTML = `<h3>📷 명판 사진 <small class="pcnt ${done === slots.length ? 'ok' : 'warn'}">필수 ${done}/${slots.length}</small></h3>
      ${slots.map(([k, label]) => { const p = bySlot(k); return `<div class="prow ${p ? '' : 'empty'}">
        ${p ? thumb(p) : '<div class="pth none">미촬영</div>'}
        <div class="pinfo"><b>${esc(label)}</b><small>${p ? (p.saved ? '촬영됨 · 사진첩 저장함' : '촬영됨') : '아직 찍지 않았습니다'}</small></div>
        <button type="button" class="btn ${p ? 'g' : ''} pbtn" data-shoot="${k}" data-label="${esc(label)}">${p ? '다시 찍기' : '📷 촬영'}</button></div>`; }).join('')}
      <div class="grp2">추가 사진 <span>${extras.length}장</span></div>
      ${extras.map((p, i) => `<div class="prow">${thumb(p)}<div class="pinfo"><b>${esc(p.label)}</b><small>${p.saved ? '사진첩 저장함' : '촬영됨'}</small></div>
        <button type="button" class="btn g pbtn" data-view="${p.id}" data-n="${i + 1}">보기</button></div>`).join('')}
      <button type="button" class="btn g" id="addPhoto">＋ 추가 사진 찍기</button>
      <button type="button" class="btn g" id="savePhotos" ${list.length ? '' : 'disabled'}>이 장비 사진 모두 사진첩에 저장 (${list.length}장)</button>
      <div class="share">앱 안 사진 전체 ${st.count}장 · 약 ${mb(st.bytes)}MB ${st.saved ? `<button type="button" class="lnk" id="clearSaved">사진첩에 저장한 ${st.saved}장 정리</button>` : ''}</div>`;
    const idx = new Map(list.map((p) => [p.id, p]));
    box.querySelectorAll('[data-view]').forEach((el) => el.addEventListener('click', () => {
      const p = idx.get(el.dataset.view);
      if (p) viewPhoto(cur(), p, extras.indexOf(p) + 1, buildPhotos);
    }));
    box.querySelectorAll('[data-shoot]').forEach((b) => b.onclick = () => {
      if (bySlot(b.dataset.shoot) && !confirm(`'${b.dataset.label}' 사진을 다시 찍으면 기존 사진이 바뀝니다. 계속할까요?`)) return;
      pending = { slot: b.dataset.shoot, label: b.dataset.label }; $('#photoIn').click();
    });
    $('#addPhoto').onclick = () => {
      const name = (prompt('추가 사진 이름 (예: 필터 사양, 인버터 명판)') || '').trim();
      if (!name) return;
      pending = { slot: 'extra', label: name.slice(0, 30) }; $('#photoIn').click();
    };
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
      toast('사진을 저장했습니다');
    } catch (err) { toast(err.message || '사진을 저장하지 못했습니다'); }
    buildPhotos();
  });

  function buildPos() {
    const r = cur();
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
    $('#sums').innerHTML = cur().kind === 'ahu'
      ? box('RF 합산', dif('rfOut', 'rfIn')) + box('필터 차압', ab(dif('filtBefore', 'filtAfter'))) + box('SF 합산', dif('sfOut', 'sfIn'))
      : box('흡입·토출 합산', dif('fanOut', 'fanIn'));
  }

  function buildStatic() {
    const r = cur();
    const vals = store.getStatic(id);
    $('#stTitle').textContent = r.kind === 'ahu' ? '공조기 부속장치별 정압 측정결과 (Pa)' : '송풍기 정압 측정결과 (Pa)';
    const items = STATIC_ITEMS[r.kind];
    $('#st').style.gridTemplateColumns = `repeat(${items.length},1fr)`;
    $('#st').innerHTML = items.map(([k, label, sign]) => signedCell(k, label, sign, vals[k])).join('');
    wireSigned($('#st'));
    // 덕트정압(부호 있음) + 전류·전압·회전수(설계/측정)
    const m = Object.fromEntries(MOTOR_ITEMS.map(([k, l, u]) => [k, [l, u]]));
    const pair = (name, unit, d, e) => `<div class="mr"><span>${name} <small>${unit}</small></span>
      <input data-m="${d}" placeholder="설계" inputmode="decimal" autocomplete="off" value="${num(vals[d])}">
      <input data-m="${e}" placeholder="측정" inputmode="decimal" autocomplete="off" value="${num(vals[e])}"></div>`;
    $('#mt').innerHTML = `<div class="mr"><span>덕트정압 <small>Pa</small></span><div class="duct" id="ductc">${signedCell('duct', '', '+', vals.duct)}</div></div>` +
      pair('전류', 'A', 'ampD', 'ampM') + pair('전압', 'V', 'voltD', 'voltM') + pair('회전수', 'rpm', 'rpmD', 'rpmM');
    wireSigned($('#ductc'));
    $('#mt').querySelectorAll('[data-m]').forEach((el) => el.addEventListener('input', () => { store.setStatic(id, el.dataset.m, parseNum(el.value)); buildResult(); }));
    buildSums();
    $('#share').textContent = String(r.equipNo ?? '').trim()
      ? `같은 현장의 '${String(r.equipNo).trim()}' ${KINDS[r.kind]} 시트와 이 값들이 공유됩니다`
      : '장비번호를 적으면 같은 장비의 다른 시트와 이 값들이 공유됩니다';
  }

  buildPos(); buildSize(); buildResult(); buildStatic(); updateSv(); buildPhotos();
}

// ---------- 라우팅 ----------
function route() {
  const h = location.hash;
  let m = h.match(/^#\/r\/(.+)$/);
  // 다른 화면으로 나가는 중이고 저장 전 변경이 있으면 아래 화면을 그린 뒤 묻는다
  let ask = false;
  if (draft && !(m && m[1] === draft.id)) {
    if (!store.get(draft.id) || !isDirty()) setDraft(null); else ask = true;
  }
  if (m) {
    const rec = store.get(m[1]);
    if (!rec) { location.replace('#/'); return; }
    if (!draft) { setDraft({ id: rec.id, snap: store.snapshotRecord(rec.id), isNew: pendingNew === rec.id }); }
    pendingNew = null;
    renderEdit(rec);
  } else if ((m = h.match(/^#\/s\/(.+)$/))) {
    const s = store.sites().find((x) => x.id === m[1]);
    if (!s) { location.replace('#/'); return; }
    renderSite(s);
  } else renderHome();
  window.scrollTo(0, 0);
  if (ask) leavePrompt();
}
app.addEventListener('input', updateSv);
app.addEventListener('click', () => setTimeout(updateSv, 0));
addEventListener('hashchange', route);
route();
navigator.storage?.persist?.(); // 저장 공간이 부족해도 현장 데이터를 지우지 않도록 요청
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
