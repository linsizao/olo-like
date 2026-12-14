import type { BoardLayout } from '../BoardLayout';
import { field, Match } from '../Match';
import type { ShotCommand } from '../core/ShotCommand';
import { Difficulty, frameBudgetMs, maxTrialsPerFrame, Random, settings } from './AIConfig';
import { evaluator, winValue } from './BoardEvaluator';
import { candidates, perturb, refine } from './ShotGenerator';
import { simulateShot } from './ShotSimulator';

type Trial = { shot: ShotCommand; board: Match; value: number };
const now = () => typeof performance!=='undefined' && performance.now ? performance.now() : Date.now();

// 过滤过于接近的候选，让第二轮能比较不同路线。
function shortlist(ranked: Trial[], count: number) {
  const best: Trial[] = [];
  for (const trial of ranked) {
    const {shot} = trial;
    if (best.some(({shot:b})=>shot.index===b.index && Math.abs(shot.x-b.x)<field.right*.04 &&
      Math.abs(shot.angle-b.angle)<.07 && Math.abs(shot.power-b.power)<.06)) continue;
    best.push(trial);
    if (best.length===count) break;
  }
  return best;
}

// 每试打一手就交还控制权，下一帧从原位置继续。
export class ShotSearch {
  private work: Generator<void>;
  private ranked: Trial[] = [];
  private reviewed: Trial[] = [];
  private elapsed = 0;
  private config: typeof settings[Difficulty];
  result: ShotCommand | null = null;
  trials = 0;

  constructor(game: Match, private layout: BoardLayout, private level: Difficulty, private random: Random = Math.random) {
    this.config = settings[level];
    this.work = this.search(game.snapshot(true));
  }

  private *search(game: Match) {
    const {samples,refine:count,replies,seconds} = this.config;
    const evaluate = evaluator(game);
    const attempt = (shot: ShotCommand) => {
      const board = simulateShot(game,this.layout,shot);
      if (board) this.ranked.push({shot,board,value:evaluate(board)});
    };
    // 先广泛试打，再微调得分最高的几条路线。
    for (const shot of candidates(game,this.layout,this.level,samples,this.random)) {
      attempt(shot);
      yield;
      // 设备较慢时缩短初筛，给微调和困难档的反击预测留时间。
      if (count && this.ranked.length>=6 && this.elapsed>=seconds*(replies ? .52 : .78)) break;
    }
    if (!count) return;
    this.ranked.sort((a,b)=>b.value-a.value);
    for (const trial of shortlist(this.ranked,count)) {
      if (replies && this.elapsed>=seconds*.68) break;
      for (const shot of refine(trial.shot)) {
        attempt(shot);
        yield;
      }
    }
    if (!replies) return;
    this.ranked.sort((a,b)=>b.value-a.value);
    for (const trial of shortlist(this.ranked,count)) {
      const {shot,board} = trial;
      let value = trial.value;
      // 用正反两个小偏差试打，降低对精确碰撞角度的依赖。
      for (const sign of [-1,1]) {
        const test = simulateShot(game,this.layout,{...shot,angle:shot.angle+sign*Math.PI/180,
          power:Math.min(1,shot.power*(1+sign*.02))});
        if (test) value += .16*(evaluate(test)-trial.value);
        yield;
      }
      // 困难档再看一手，从下一位出手者的角度选最有利的回应。
      if (board.phase!=='over') {
        const response = evaluator(board);
        let best = -Infinity, terminal = false;
        for (const reply of candidates(board,this.layout,this.level,replies,this.random)) {
          const next = simulateShot(board,this.layout,reply);
          if (next) {
            const score = response(next);
            if (score>best) { best=score; terminal=next.phase==='over'; }
          }
          yield;
        }
        if (Number.isFinite(best)) {
          // 对手库存用尽时可能连打，按实际下一手决定加分或减分。
          const sign = board.player===game.player ? 1 : -1;
          if (terminal) value = sign*best*.9;
          else value += sign*best*.82;
        }
      }
      this.reviewed.push({...trial,value});
    }
  }

  // 只累计对局活动时间，暂停和切后台不消耗预算。
  tick(seconds: number) {
    if (this.result) return this.result;
    const deadline = now()+frameBudgetMs;
    this.elapsed += seconds;
    let done = false;
    for (let n=0;n<maxTrialsPerFrame;n++) {
      if (this.work.next().done) { done=true; break; }
      this.trials++;
      if (now()>=deadline) break;
    }
    if (!done && this.elapsed<this.config.seconds) return null;
    const {pool,degrees,power} = this.config;
    // 超时时只比较已经完成复核的方案，还没复核完任何一条时退回首轮评分。
    const options = this.reviewed.length ? this.reviewed : this.ranked;
    options.sort((a,b)=>b.value-a.value);
    // 能直接获胜时不再随机选到平局或失败。
    const best = options[0]?.value;
    const top = options.slice(0,pool).filter(item=>item.value===best || (best<winValue && item.value>-winValue));
    const choice = top[Math.floor(this.random()*top.length)];
    if (choice) this.result = perturb(choice.shot,degrees,power,this.random);
    return this.result;
  }
}
