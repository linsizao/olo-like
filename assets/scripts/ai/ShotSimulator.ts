import type { BoardLayout } from '../BoardLayout';
import { Match, step } from '../Match';
import { LaunchGesture } from '../core/LaunchGesture';
import { followSteps, ShotCommand, shotPath } from '../core/ShotCommand';

// 在静音副本上完整回放手势，不触发真实棋盘的声音、动画或振动。
export function simulateShot(before: Match, layout: BoardLayout, command: ShotCommand): Match | null {
  const game = before.snapshot(true);
  if (!game.choose(command.index)) return null;
  const path = shotPath(game,layout,command);
  const gesture = new LaunchGesture(game,layout,path.origin,path.origin);
  for (const point of path.placement) gesture.move(point);
  for (const point of path.push) gesture.move(point);
  game.advance(followSteps*step);
  gesture.up(path.end);
  // 限制异常试打的步数，只接收已完成结算的局面。
  for (let i=0;i<100 && game.phase==='moving';i++) game.advance(.1);
  return game.phase!=='moving' && game.shots===before.shots+1 ? game : null;
}
