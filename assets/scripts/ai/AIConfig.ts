export const difficulties = ['easy','normal','hard'] as const;
export type Difficulty = typeof difficulties[number];
export type Random = () => number;
// 难度只影响搜索量、操作误差和思考时间，不改变物理参数。
export const settings = {
  easy:   { samples:16,  refine:0, replies:0,  pool:5, degrees:7, power:.13, seconds:.18 },
  normal: { samples:56,  refine:3, replies:0,  pool:3, degrees:3, power:.06, seconds:.30 },
  hard:   { samples:112, refine:5, replies:12, pool:1, degrees:1, power:.02, seconds:.80 }
};
// 每帧同时限制耗时和试打次数，兼容精度较低的时钟。
export const frameBudgetMs = 3;
export const maxTrialsPerFrame = 20;
