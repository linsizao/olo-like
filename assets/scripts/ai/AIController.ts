import type { Arena } from '../Arena';
import type { BoardLayout } from '../BoardLayout';
import { field } from '../Match';
import { AIAnimator } from './AIAnimator';
import type { Difficulty, Random } from './AIConfig';
import { ShotSearch } from './ShotSearch';

// 管理上方 AI 从思考、选球到松手的一个回合。
export class AIController {
  private turn?: { search: ShotSearch; layout: BoardLayout; width: number; wait: number };
  private animation?: AIAnimator;

  constructor(private arena: Arena, private level: Difficulty, private random: Random = Math.random) {}

  tick(dt: number) {
    const {arena} = this;
    // 窗口或安全区变化会改变出手位置，丢弃旧坐标并重新搜索。
    if (this.turn && (this.turn.layout!==arena.layout || this.turn.width!==field.right)) {
      arena.cancel();
      this.turn = this.animation = undefined;
    }
    if (this.animation?.following) {
      if (this.animation.follow(dt)) this.turn = this.animation = undefined;
      return;
    }
    arena.tick(dt);
    if (arena.match.player!==1 || arena.match.phase!=='ready' || arena.busy) return;
    if (this.animation) {
      this.animation.tick(dt);
      return;
    }
    // 利用待发球入场的时间搜索，搜索完成后仍保留短暂停顿。
    if (!this.turn) {
      this.turn = {search:new ShotSearch(arena.match,arena.layout,this.level,this.random),
        layout:arena.layout,width:field.right,wait:.34+this.random()*.2};
    }
    this.turn.wait -= dt;
    const shot = this.turn.search.tick(dt);
    if (shot && this.turn.wait<=0 && arena.ready) this.animation = new AIAnimator(arena,shot,this.random);
  }
}
