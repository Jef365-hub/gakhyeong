// 대상(공조기/송풍기)별 이름표 상수
export const KINDS = { ahu: '공조기', fan: '송풍기' };

export const POSITIONS = {
  ahu: [['SA', '급기(SA)'], ['RA', '환기(RA)'], ['OA', '외기(OA)'], ['EA', '배기(EA)']],
  fan: [['IN', '흡입'], ['OUT', '토출']],
};

// [키, 표시 이름, 부호 힌트]
export const STATIC_ITEMS = {
  ahu: [
    ['rfIn', '① RF흡입', '-'], ['rfOut', '② RF토출', '+'],
    ['filtBefore', '③ 필터전', '-'], ['filtAfter', '④ 필터후', '-'],
    ['sfIn', '⑤ SF흡입', '-'], ['sfOut', '⑥ SF토출', '+'],
  ],
  fan: [['fanIn', '흡입', '-'], ['fanOut', '토출', '+']],
};

// 덕트정압·전류·전압·회전수 (공조기·송풍기 공통, 정압과 같이 장비별로 공유)
export const MOTOR_ITEMS = [
  ['duct', '덕트정압', 'Pa'],
  ['ampD', '전류 설계', 'A'], ['ampM', '전류 측정', 'A'],
  ['voltD', '전압 설계', 'V'], ['voltM', '전압 측정', 'V'],
  ['rpmD', '회전수 설계', 'rpm'], ['rpmM', '회전수 측정', 'rpm'],
];
// 송풍기만 정압 설계값(fanD)을 하나 더 가진다. 실측(흡입·토출 합산)은 저장하지 않고 계산한다.
export const FAN_EXTRA = [['fanD', '정압 설계(Pa)', '']];
export const itemsOf = (kind) => [...(STATIC_ITEMS[kind] || []), ...MOTOR_ITEMS.map(([k, l, u]) => [k, `${l}(${u})`, '']), ...(kind === 'fan' ? FAN_EXTRA : [])];

// 측정위치(SA/RA/OA/EA…)마다 각형 크기·설계풍량·풍속값이 따로 있다.
// 기록의 w/h/designCmh/values 는 현재 위치 것이고, 나머지 위치는 rec.ducts[pos]에 보관한다.
const hasData = (d) => d && (d.w || d.h || d.designCmh || (d.values || []).some((r) => r.some((v) => typeof v === 'number')));
export function ductsOf(rec) {
  const all = { ...(rec.ducts || {}), [rec.pos]: { w: rec.w, h: rec.h, designCmh: rec.designCmh, values: rec.values } };
  if (rec.kind === 'fan') return [{ pos: rec.pos, ...all[rec.pos] }]; // 송풍기는 흡입·토출 구분 없이 한 곳만 쓴다
  return (POSITIONS[rec.kind] || []).filter(([k]) => k === rec.pos || hasData(all[k]))
    .map(([k]) => ({ pos: k, ...all[k] }));
}

export function posLabel(kind, pos) {
  if (kind === 'fan') return ''; // 송풍기는 측정위치 표기 없음
  return (POSITIONS[kind] || []).find(([k]) => k === pos)?.[1] ?? '';
}

// 명판 사진 칸(장비 종류별 필수 칸). 그 밖의 사진은 「추가 사진」으로 이름을 붙여 관리한다.
export const PHOTO_SLOTS = {
  ahu: [['main', '공조기 사양'], ['sf', 'SF모터 사양'], ['rf', 'RF모터 사양']],
  fan: [['main', '송풍기 사양'], ['motor', '모터 사양']],
};
// 사진첩에 저장할 파일 이름: 현장_장비번호_칸이름(.jpg). 파일 이름에 못 쓰는 글자는 _ 로 바꾼다.
export function photoFileName(site, equipNo, label, n = 0) {
  const safe = (x) => String(x ?? '').trim().replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 30);
  return [safe(site) || '현장', safe(equipNo) || '장비번호없음', safe(label) || '사진'].join('_') + (n ? `_${n}` : '') + '.jpg';
}
