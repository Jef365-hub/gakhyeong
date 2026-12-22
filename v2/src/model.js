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
    ['coilBefore', '⑤ 코일전', '-'], ['coilAfter', '⑥ 코일후', '-'],
    ['sfIn', '⑦ SF흡입', '-'], ['sfOut', '⑧ SF토출', '+'],
  ],
  fan: [['fanIn', '흡입', '-'], ['fanOut', '토출', '+'], ['duct', '덕트정압', '']],
};

export function posLabel(kind, pos) {
  return (POSITIONS[kind] || []).find(([k]) => k === pos)?.[1] ?? '';
}
