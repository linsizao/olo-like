import type { Arena } from '../Arena';
import { step } from '../Match';
import { followSteps, ShotCommand, ShotPath, shotPath } from '../core/ShotCommand';
import type { Random } from './AIConfig';

// 按时间回放选球、摆位、瞄准和前推，所有操作都经过棋盘输入接口。
export class AIAnimator {
  private path: ShotPath;
  private elapsed = 0;
  private placement = 0;
  private pushed = 0;
  private sliding: number;
  private aiming: number;
  private pushing: number;
  private rolling = 0;
  private remaining = followSteps;

  constructor(private arena: Arena, shot: ShotCommand, random: Random) {
    if (arena.match.chosen!==shot.index) arena.choose(shot.index);
    else this.elapsed = -.15;
    this.path = shotPath(arena.match,arena.layout,shot);
    this.sliding = .28+random()*.12;
    this.aiming = .12+random()*.08;
    this.pushing = .1+random()*.05;
  }

  get following() { return this.pushed===this.path.push.length; }

  // 按完整物理步推进，避免高刷新率下浮点累加导致提前一步松手。
  follow(dt: number) {
    this.rolling += dt;
    while (this.rolling>=step && this.remaining>0) {
      this.arena.tick(step);
      this.rolling -= step;
      this.remaining--;
    }
    if (this.remaining>0) return false;
    this.arena.up(this.path.end);
    if (this.rolling>0) this.arena.tick(this.rolling);
    return true;
  }

  tick(dt: number) {
    if (!this.arena.ready) return;
    this.elapsed += dt;
    if (this.elapsed<=0) return;
    const {origin,placement,push} = this.path;
    if (!this.placement && !this.arena.down(origin)) return;
    // 低帧率时补齐本帧经过的触点，不能直接跳到终点。
    const placeCount = Math.ceil(this.elapsed/this.sliding*placement.length);
    while (this.placement<placement.length && this.placement<placeCount) {
      this.arena.move(placement[this.placement++]);
    }
    const time = this.elapsed-this.sliding-this.aiming;
    const pushCount = Math.floor(time/this.pushing*push.length);
    while (this.pushed<push.length && this.pushed<pushCount) {
      this.arena.move(push[this.pushed++]);
    }
  }
}
