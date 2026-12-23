// 시트 전체를 PNG 한 장으로 그린다(외부 라이브러리·인터넷 없이 canvas로 직접 그림).
// data: { title, site, author, printedAt, kindLabel, equipNo, posLabel, location, zone, date, w, h,
//         mk:{ duct, pitot }, cols:[{n,pos}], rows:[{label,pos,cells:[number|null]}],
//         result:{ designVel, avgVel, designCmh, flowCmh, pct, state, text, filled, total },
//         statics:{ title, items:[{label,value}], sums:[{label,value}] }, motor:[{label,design,measure}], duct, note }
const S = 2;          // 선명하게 보이도록 2배 해상도
const W = 560;        // 논리 폭
const PAD = 16;
const FONT = '"Malgun Gothic","Noto Sans KR","Apple SD Gothic Neo",sans-serif';
const BLUE = '#1d4e89';

const f2 = (n) => (n === null || n === undefined ? '-' : n.toFixed(2));
const f1 = (n) => (n === null || n === undefined ? '-' : n.toFixed(1));
const f0 = (n) => (n === null || n === undefined ? '-' : Math.round(n).toLocaleString('ko-KR'));
const sg = (n) => (n === null || n === undefined ? '' : (n < 0 ? '−' : '') + Math.abs(n).toLocaleString('ko-KR', { maximumFractionDigits: 2 }));

// part 1: 공조기 구역~설계 대비 % / part 2: 정압 측정결과~비고
export function renderSheetPng(data, part = 1) {
  const tall = document.createElement('canvas');
  tall.width = W * S; tall.height = 4000 * S;
  const c = tall.getContext('2d');
  c.scale(S, S);
  c.textBaseline = 'middle';

  const font = (px, bold) => { c.font = `${bold ? '700 ' : ''}${px}px ${FONT}`; };
  const rect = (x, y, w, h, fill, stroke, r = 0) => {
    c.beginPath();
    if (r) { c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); } else c.rect(x, y, w, h);
    if (fill) { c.fillStyle = fill; c.fill(); }
    if (stroke) { c.strokeStyle = stroke; c.lineWidth = 1; c.stroke(); }
  };
  const text = (s, x, y, { px = 13, bold = false, color = '#111', align = 'left' } = {}) => {
    font(px, bold); c.fillStyle = color; c.textAlign = align; c.fillText(String(s), x, y);
  };
  // 긴 글은 폭에 맞춰 줄바꿈
  const wrap = (s, x, y, maxW, lh, opt) => {
    font(opt.px, opt.bold);
    const lines = []; let line = '';
    for (const ch of String(s)) {
      if (ch === '\n') { lines.push(line); line = ''; continue; }
      if (c.measureText(line + ch).width > maxW) { lines.push(line); line = ch; } else line += ch;
    }
    lines.push(line);
    lines.forEach((l, i) => text(l, x, y + i * lh, opt));
    return lines.length * lh;
  };

  rect(0, 0, W, 4000, '#ffffff');
  let y = 0;

  // ---- 머리글 ----
  rect(0, 0, W, 46, BLUE);
  text(data.title, PAD, 23, { px: 18, bold: true, color: '#fff' });
  text(`${data.site}  ${part}/2`, W - PAD, 23, { px: 14, color: '#fff', align: 'right' });
  y = 46 + 14;
  if (part === 2) {
    text([data.kindLabel, data.equipNo, data.posLabel, data.date].filter(Boolean).join(' · '), PAD, y + 8, { px: 14, bold: true, color: BLUE });
    y += 30;
  }

  if (part === 1) {
  // ---- 기본 정보 ----
  const info = [['대상', data.kindLabel], ['장비번호', data.equipNo || '-'], ['측정위치', data.posLabel || '-'], ['작성일자', data.date || '-'],
    ['세부위치', data.location || '-'], ['공조지역', data.zone || '-'], ['가로(mm)', data.w ?? '-'], ['세로(mm)', data.h ?? '-']];
  const cw = (W - PAD * 2) / 2;
  info.forEach(([k, v], i) => {
    const x = PAD + (i % 2) * cw, yy = y + Math.floor(i / 2) * 28;
    text(k, x, yy + 12, { px: 11, color: '#667' });
    text(v, x + 62, yy + 12, { px: 14, bold: true });
    c.strokeStyle = '#e5e7eb'; c.beginPath(); c.moveTo(x, yy + 26); c.lineTo(x + cw - 8, yy + 26); c.stroke();
  });
  y += Math.ceil(info.length / 2) * 28 + 8;

  // ---- 표기 박스 ----
  rect(PAD, y, W - PAD * 2, 40, '#eef4fb', null, 8);
  text(data.mk.duct, PAD + 10, y + 20, { px: 13, color: BLUE, bold: true });
  text(data.mk.pitot, PAD + cw + 4, y + 20, { px: 13, color: BLUE, bold: true });
  y += 40 + 12;

  // ---- 풍속 표 ----
  if (data.cols.length && data.rows.length) {
    const labW = 44, gw = (W - PAD * 2 - labW) / data.cols.length, hh = 34, rh = 28;
    rect(PAD, y, labW, hh, '#f3f4f6', '#c9c9c9');
    data.cols.forEach((col, i) => {
      const x = PAD + labW + i * gw;
      rect(x, y, gw, hh, '#f3f4f6', '#c9c9c9');
      text(col.n, x + gw / 2, y + 11, { px: 11, color: '#334', align: 'center', bold: true });
      text(col.pos, x + gw / 2, y + 25, { px: 10, color: '#667', align: 'center' });
    });
    y += hh;
    data.rows.forEach((row) => {
      rect(PAD, y, labW, rh, '#eef4fb', '#c9c9c9');
      text(row.label, PAD + labW / 2, y + 9, { px: 11, color: '#334', bold: true, align: 'center' });
      text(row.pos, PAD + labW / 2, y + 21, { px: 9, color: '#667', align: 'center' });
      row.cells.forEach((v, i) => {
        const x = PAD + labW + i * gw;
        rect(x, y, gw, rh, v !== null && v < 0 ? '#fff1f2' : '#fff', '#c9c9c9');
        if (v !== null) text(sg(v), x + gw / 2, y + rh / 2, { px: 14, align: 'center', color: v < 0 ? '#c00' : '#111', bold: v < 0 });
      });
      y += rh;
    });
    y += 12;
  }

  // ---- 결과 ----
  const half = (W - PAD * 2 - 8) / 2;
  const box = (x, yy, label, value) => {
    rect(x, yy, half, 50, '#f3f4f6', null, 8);
    text(label, x + 10, yy + 14, { px: 11, color: '#667' });
    text(value, x + 10, yy + 34, { px: 18, bold: true });
  };
  const r = data.result;
  box(PAD, y, '설계풍속', r.designVel === null ? '-' : f2(r.designVel) + ' m/s');
  box(PAD + half + 8, y, '평균풍속', r.avgVel === null ? '-' : f2(r.avgVel) + ' m/s');
  y += 58;
  box(PAD, y, '설계풍량 (CMH)', r.designCmh === null ? '-' : f0(r.designCmh));
  box(PAD + half + 8, y, '실측풍량', r.flowCmh === null ? '-' : f0(r.flowCmh) + ' CMH');
  y += 58;
  const pc = { ok: ['#e3f4e6', '#166534'], bad: ['#ff1030', '#ffffff'], na: ['#e5e7eb', '#667'] }[r.state];
  rect(PAD, y, W - PAD * 2, 78, pc[0], null, 10);
  text('설계 대비', W / 2, y + 16, { px: 12, color: pc[1], align: 'center' });
  text(r.pct === null ? '-' : f1(r.pct) + ' %', W / 2, y + 43, { px: 30, bold: true, color: pc[1], align: 'center' });
  text(r.text, W / 2, y + 66, { px: 12, color: pc[1], align: 'center', bold: true });
  y += 78 + 6;
  text(`측정점수 ${r.filled} / ${r.total} 점`, W / 2, y + 8, { px: 11, color: '#667', align: 'center' });
  y += 24;

  }

  if (part === 2) {
  // ---- 정압 ----
  const st = data.statics;
  text(st.title, PAD, y + 8, { px: 14, bold: true });
  y += 24;
  const n = st.items.length, sw = (W - PAD * 2) / n;
  st.items.forEach((it, i) => {
    const x = PAD + i * sw;
    rect(x, y, sw, 52, '#fff', '#c9c9c9');
    text(it.label, x + sw / 2, y + 13, { px: n > 3 ? 9.5 : 12, color: '#334', align: 'center', bold: true });
    text(it.value === null ? '' : sg(it.value), x + sw / 2, y + 36, { px: 15, bold: true, align: 'center', color: it.value !== null && it.value < 0 ? '#c00' : '#111' });
  });
  y += 52 + 8;
  const sw2 = (W - PAD * 2 - (st.sums.length - 1) * 6) / Math.max(1, st.sums.length);
  st.sums.forEach((it, i) => {
    const x = PAD + i * (sw2 + 6);
    rect(x, y, sw2, 44, '#eef4fb', null, 8);
    text(it.label, x + sw2 / 2, y + 13, { px: 11, color: BLUE, align: 'center' });
    text(it.value === null ? '-' : f1(it.value) + ' Pa', x + sw2 / 2, y + 31, { px: 15, bold: true, align: 'center' });
  });
  y += st.sums.length ? 44 + 14 : 6;

  // ---- 덕트정압·전류·전압·회전수 ----
  text('덕트정압 · 전류 · 전압 · 회전수', PAD, y + 8, { px: 14, bold: true });
  y += 26;
  const x1 = PAD + 130, full = W - PAD - x1, bw = (full - 8) / 2, x2 = x1 + bw + 8;
  // 덕트정압: 한 칸
  text('덕트정압(Pa)', PAD, y + 14, { px: 13, bold: true, color: '#334' });
  rect(x1, y + 2, full, 26, '#fff', '#d1d5db', 6);
  if (data.duct !== null && data.duct !== undefined) text(sg(data.duct), x1 + full / 2, y + 15, { px: 14, bold: true, align: 'center', color: data.duct < 0 ? '#c00' : '#111' });
  y += 38;
  // 설계 / 측정 머리글
  text('설계', x1 + bw / 2, y + 6, { px: 11, color: '#667', align: 'center' });
  text('측정', x2 + bw / 2, y + 6, { px: 11, color: '#667', align: 'center' });
  y += 16;
  data.motor.forEach((m, i) => {
    const yy = y + i * 30;
    text(m.label, PAD, yy + 14, { px: 13, bold: true, color: '#334' });
    rect(x1, yy + 2, bw, 26, '#f9fafb', '#d1d5db', 6);
    text(m.design === null ? '' : sg(m.design), x1 + bw / 2, yy + 15, { px: 14, align: 'center' });
    rect(x2, yy + 2, bw, 26, '#fff', '#d1d5db', 6);
    text(m.measure === null ? '' : sg(m.measure), x2 + bw / 2, yy + 15, { px: 14, align: 'center', bold: true });
  });
  y += data.motor.length * 30 + 10;

  // 풍량 조절 방식
  text('풍량 조절 방식', PAD, y + 8, { px: 12, color: '#667' });
  text(data.adjLabel, PAD + 100, y + 8, { px: 14, bold: true });
  y += 26;
  // ---- 비고 ----
  if (data.note && data.note.trim()) {
    text('비고', PAD, y + 8, { px: 12, color: '#667' });
    y += 22;
    y += wrap(data.note, PAD, y + 8, W - PAD * 2, 20, { px: 14 }) + 8;
  }
  }

  // ---- 꼬리말 ----
  c.strokeStyle = '#e5e7eb'; c.beginPath(); c.moveTo(PAD, y + 4); c.lineTo(W - PAD, y + 4); c.stroke();
  text(`작성자 ${data.author || '-'}`, PAD, y + 20, { px: 11, color: '#889' });
  text(data.printedAt, W - PAD, y + 20, { px: 11, color: '#889', align: 'right' });
  y += 34;

  const out = document.createElement('canvas');
  out.width = W * S; out.height = Math.ceil(y * S);
  out.getContext('2d').drawImage(tall, 0, 0, W * S, out.height, 0, 0, W * S, out.height);
  return new Promise((resolve, reject) => out.toBlob((b) => (b ? resolve(b) : reject(new Error('이미지를 만들지 못했습니다'))), 'image/png'));
}
