export const difficulties = ['easy','normal','hard'] as const;
export type Difficulty = typeof difficulties[number];
export type Random = () => number;
// pool 表示从前几名中随机选一手，degrees 和 power 分别限制角度和相对力度误差。
// 各档以首版同难度为基准，目标是每手平均分差增量降低约两成。
export const settings = {
  // 简单只做初筛，出手方向和力度的误差最大。
  easy:   { samples:12, refine:0, replies:0, pool:6, degrees:11,  power:.36, seconds:.18 },
  // 普通微调一条高分路线，不预测下一手。
  normal: { samples:20, refine:1, replies:0, pool:4, degrees:6.5, power:.18, seconds:.30 },
  // 困难保留两层搜索，从两条高分路线中选择。
  hard:   { samples:40, refine:3, replies:6, pool:2, degrees:2.5, power:.05, seconds:.80 }
};
// 每帧同时限制耗时和试打次数，兼容精度较低的时钟。
export const frameBudgetMs = 3;
export const maxTrialsPerFrame = 20;
