import type { BoardLayout } from '../BoardLayout';
import { field, Match, Point, radii } from '../Match';
import { fullStroke, launchLine, outerLimit, shooterCenter } from './LaunchGesture';

// x、y 是最后一推的起点，方向角相对正前方，以弧度计。
export type ShotCommand = Point & { index: number; angle: number; power: number };
export type ShotPath = { origin: Point; placement: Point[]; push: Point[]; end: Point };
export const followSteps = 2;

const clamp = (n: number, min: number, max: number) => Math.max(min,Math.min(max,n));

// 把指令转换为固定触点，试打和屏幕回放使用同一条路径。
export function shotPath(game: Match, layout: BoardLayout, shot: ShotCommand): ShotPath {
  const origin = shooterCenter(game,layout);
  const dir = game.player ? 1 : -1, r = radii[game.selected];
  const distance = fullStroke * clamp(shot.power,.12,1);
  const x = clamp(shot.x,r,field.right-r);
  const outer = outerLimit(layout,r);
  const y = game.player ? clamp(shot.y,outer,origin.y) : clamp(shot.y,origin.y,field.height-outer);
  // 把手指终点限制在屏幕内，保持总推距不变。
  const dx = clamp(Math.sin(clamp(shot.angle,-1.45,1.45))*distance,-x,field.right-x);
  const dy = dir*Math.sqrt(Math.max(0,distance*distance-dx*dx));
  const at = (t: number) => ({x:x+t*dx,y:y+t*dy});
  // 先向侧面或后方摆位，避免提前消耗前推距离。
  const placement: Point[] = [];
  for (let i=1;i<=12;i++) {
    const t=i/12, ease=t*t*(3-2*t);
    placement.push({x:origin.x+(x-origin.x)*ease,y:origin.y+(y-origin.y)*ease});
  }
  const crossing = clamp((launchLine(game.player,r)-y)/dy,0,1);
  const push = [.23,.48,.74,.93].map(t => at(t*crossing));
  // 越线后再过两个物理步松手，只有未中断的前推可以继续加力。
  push.push(at(Math.min(1,Math.max(.62,crossing+.01))));
  return {origin,placement,push,end:at(1)};
}
