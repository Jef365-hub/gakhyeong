import { markings, calculate, parseNum, visibleValues, nextCell } from './calc.js';
import { createStore } from './store.js';
import { buildXlsx } from './xlsx.js';

const store = createStore(localStorage);
const app = document.getElementById('app');
const $ = (s) => app.querySelector(s);
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const num = (n) => (n === null || n === undefined ? '' : String(n));
const f2 = (n) => (n === null ? '-' : n.toFixed(2));
const f0 = (n) => (n === null ? '-' : Math.round(n).toLocaleString('ko-KR'));
const f1 = (n) => (n === null ? '-' : n.toFixed(1));
const state = (c) => (c.pct === null ? 'na' : c.out ? 'bad' : 'ok');

let toastTimer;
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('on'), 2200);
}

async function exportFile(records) {
  if (!records.length) return toast('내보낼 기록이 없습니다');
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  const name = `각형측정_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}.xlsx`;
  const file = new File([buildXlsx(records, store.getAuthor())], name,
    { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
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

// ---------- 목록 ----------
function renderList() {
  const recs = store.list();
  app.innerHTML = `
    <div class="top">각형 풍량 측정</div>
    <div class="sec"><div class="row"><div class="f"><label>작성자 (내보내기에 들어갑니다)</label>
      <input id="author" value="${esc(store.getAuthor())}" autocomplete="off"></div></div></div>
    <div class="btns" style="margin-top:0;margin-bottom:12px">
      <button class="btn" id="new">+ 새 측정</button>
      <button class="btn g" id="exp">엑셀 내보내기</button></div>
    ${recs.length ? recs.map(cardHtml).join('') : '<div class="empty">아직 기록이 없습니다.<br>「+ 새 측정」을 눌러 시작하세요.</div>'}`;
  $('#author').addEventListener('input', (e) => store.setAuthor(e.target.value));
  $('#new').onclick = () => { location.hash = '#/r/' + store.create().id; };
  $('#exp').onclick = () => exportFile(store.list());
}

function cardHtml(r) {
  const c = calculate(r);
  const size = r.w && r.h ? `${r.w}×${r.h}` : '크기 미입력';
  return `<a class="card" href="#/r/${esc(r.id)}"><div><b>${esc(r.equipNo) || '(장비번호 없음)'}</b>
    <small>${esc(r.date)} · ${esc(r.location) || '위치 미입력'} · ${size}</small></div>
    <div class="chip ${state(c)}">${c.pct === null ? '-' : f1(c.pct) + '%'}</div></a>`;
}

// ---------- 편집 ----------
function renderEdit(rec) {
  const id = rec.id;
  app.innerHTML = `
    <div class="top"><a href="#/">◂ 목록</a><span>각형 풍량 측정</span><span style="width:40px"></span></div>
    <div class="sec">
      <div class="row"><div class="f"><label>장비번호</label><input data-k="equipNo" value="${esc(rec.equipNo)}"></div>
        <div class="f"><label>측정위치</label><input data-k="location" value="${esc(rec.location)}"></div></div>
      <div class="row"><div class="f"><label>공조지역</label><input data-k="zone" value="${esc(rec.zone)}"></div>
        <div class="f"><label>작성일자</label><input type="date" data-k="date" value="${esc(rec.date)}"></div></div>
      <div class="row">
        <div class="f"><label>가로(mm)</label><input data-n="w" inputmode="numeric" value="${num(rec.w)}"></div>
        <div class="f"><label>세로(mm)</label><input data-n="h" inputmode="numeric" value="${num(rec.h)}"></div>
        <div class="f"><label>설계풍량(CMH)</label><input data-n="designCmh" inputmode="decimal" value="${num(rec.designCmh)}"></div></div>
      <div class="mk" id="mk"></div>
      <div id="grid"></div>
    </div>
    <div class="res" id="res"></div>
    <div class="sec"><div class="row" style="margin-top:12px"><div class="f"><label>비고</label>
      <textarea data-k="note" rows="2">${esc(rec.note)}</textarea></div></div></div>
    <div class="btns"><button class="btn g" id="dup">복제</button><button class="btn" id="exp">엑셀 내보내기</button></div>
    <div class="btns"><button class="btn d" id="del">이 기록 삭제</button></div>
    <div class="sv">✓ 입력하면 자동 저장됩니다</div>`;

  const cur = () => store.get(id);
  buildSize();
  buildResult();

  app.querySelectorAll('[data-k]').forEach((el) =>
    el.addEventListener('input', () => store.update(id, { [el.dataset.k]: el.value })));
  app.querySelectorAll('[data-n]').forEach((el) =>
    el.addEventListener('input', () => {
      store.update(id, { [el.dataset.n]: parseNum(el.value) });
      if (el.dataset.n === 'designCmh') buildResult(); else { buildSize(); buildResult(); }
    }));
  $('#dup').onclick = () => { location.hash = '#/r/' + store.duplicate(id).id; toast('복제했습니다'); };
  $('#del').onclick = () => { if (confirm('이 기록을 삭제할까요?')) { store.remove(id); location.replace('#/'); } };
  $('#exp').onclick = () => exportFile([cur()]);

  function buildSize() {
    const r = cur();
    const mw = markings(r.w), mh = markings(r.h);
    const box = (title, m, len) => m.count
      ? `${title} (${len} · ${m.count}칸)<br>첫 <b>${m.first}</b> · 간격 <b>${m.step}</b>`
      : `${title}<br>길이를 입력하세요`;
    $('#mk').innerHTML = `<div>${box('덕트 표기', mw, r.w)}</div><div>${box('피토관 표기', mh, r.h)}</div>`;
    if (!mw.count || !mh.count) { $('#grid').innerHTML = ''; return; }
    let t = '<table class="g"><tr><th></th>' +
      mw.positions.map((p, i) => `<th>${i + 1}<br>${p}</th>`).join('') + '</tr>';
    visibleValues(r).forEach((row, ri) => {
      t += `<tr><td class="h">${'ABCDEFGH'[ri]}<br>${mh.positions[ri]}</td>` +
        row.map((v, ci) => `<td><input data-r="${ri}" data-c="${ci}" inputmode="decimal" enterkeyhint="next" autocomplete="off" value="${num(v)}"></td>`).join('') + '</tr>';
    });
    $('#grid').innerHTML = t + '</table>';
    $('#grid').querySelectorAll('input').forEach((el) => {
      el.addEventListener('input', () => {
        const v = cur().values.map((row) => row.slice());
        v[+el.dataset.r][+el.dataset.c] = parseNum(el.value);
        store.update(id, { values: v });
        buildResult();
      });
      el.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.keyCode !== 13) return;
        e.preventDefault();
        // 같은 열 아래 칸, 열 끝이면 다음 열 맨 위, 마지막이면 키보드 닫기
        const rows = visibleValues(cur()).length, cols = rows ? visibleValues(cur())[0].length : 0;
        const nx = nextCell(+el.dataset.r, +el.dataset.c, rows, cols);
        if (nx) $('#grid').querySelector(`input[data-r="${nx[0]}"][data-c="${nx[1]}"]`)?.focus();
        else el.blur();
      });
      el.addEventListener('focus', () => el.select());
    });
  }

  function buildResult() {
    const r = cur();
    const c = calculate(r);
    $('#res').innerHTML = `
      <div>평균풍속<b>${f2(c.avgVel)} m/s</b></div>
      <div>설계풍속<b>${f2(c.designVel)} m/s</b></div>
      <div>실측풍량<b>${f0(c.flowCmh)} CMH</b></div>
      <div>측정점수<b>${c.filled} / ${c.total} 점</b></div>
      <div class="pct ${state(c)}">설계 대비<b>${c.pct === null ? '-' : f1(c.pct) + ' %'}</b>${c.pct === null ? '값을 입력하세요' : c.out ? '기준(±10%) 벗어남' : '정상 범위'}</div>`;
  }
}

function route() {
  const m = location.hash.match(/^#\/r\/(.+)$/);
  const rec = m && store.get(m[1]);
  if (rec) renderEdit(rec); else { if (m) { location.replace('#/'); return; } renderList(); }
  window.scrollTo(0, 0);
}
addEventListener('hashchange', route);
route();
navigator.storage?.persist?.(); // 저장 공간이 부족해도 현장 데이터를 지우지 않도록 요청
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
