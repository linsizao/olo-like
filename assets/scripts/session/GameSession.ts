import { Arena, Sound } from '../Arena';
import type { PlayerColors } from '../PlayerColors';
import type { Difficulty } from '../ai/AIConfig';
import { AIController } from '../ai/AIController';

// 对局负责轮到哪一方操作，菜单与中线暂停手势仍由 Table 处理。
export class GameSession {
  readonly arena: Arena;
  private ai?: AIController;

  constructor(sound: Sound, colors: PlayerColors, readonly difficulty?: Difficulty) {
    this.arena = new Arena(sound,colors,!!difficulty);
    if (difficulty) this.ai = new AIController(this.arena,difficulty);
  }

  get humanTurn() { return !this.ai || this.arena.match.player===0; }

  tick(dt: number) {
    if (this.ai) this.ai.tick(dt);
    else this.arena.tick(dt);
  }
}
