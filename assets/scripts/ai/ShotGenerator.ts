import type { BoardLayout } from '../BoardLayout';
import { field, Match, radii, scoring } from '../Match';
import { outerLimit } from '../core/LaunchGesture';
import type { ShotCommand } from '../core/ShotCommand';
import type { Difficulty, Random } from './AIConfig';

const clamp = (n: number, min: number, max: number) => Math.max(min,Math.min(max,n));
const signed = (random: Random) => random()*2-1;

// 统一从己方外沿向前量距离，便于预测另一方的出手。
export function candidates(game: Match, layout: BoardLayout, level: Difficulty, count: number, random: Random) {
  const me = game.player, width = field.right;
  const depth = (y: number) => me ? y : field.height-y;
  const stock = game.stock[me];
  // 同尺寸圆片只取一个，避免把预算花在完全相同的动作上。
  const indices = stock.map((_,i)=>i).filter(i=>stock.findIndex(p=>p.size===stock[i].size)===i);
  const threats = game.discs.filter(d=>d.owner!==me && scoring(d));
  const loose = game.discs.filter(d=>d.owner!==me && !scoring(d));
  const assists = game.discs.filter(d=>d.owner===me && !scoring(d));
  const shots: ShotCommand[] = [];
  const offset = Math.floor(random()*indices.length);
  const startSide = random()<.5 ? 1 : -1;
  for (let i=0;i<count;i++) {
    const index = indices[(i+offset)%indices.length], size = stock[index].size, r = radii[size];
    const side = (i%2 ? 1 : -1)*startSide;
    const back = Math.max(0,layout.shooterRow-outerLimit(layout,r));
    const row = layout.shooterRow-random()*back;
    const lane = (f: number) => r+(width-2*r)*f;
    let x = lane(random());
    let targetX = lane(random()), targetDepth = field.middle+(.24+random()*.55)*(field.bottom-field.middle);
    let power = 0;
    const kind = i%10;
    const attack = kind===1 || kind===4 || (level!=='easy' && (kind===6 || kind===9));
    const bank = kind===5 || (level==='hard' && kind===8);
    if (attack && (threats.length || loose.length)) {
      // 尝试正撞、擦边和大力反弹，把对方的球撞离得分区或送回己方白区。
      const targets = threats.length && (kind!==9 || !loose.length) ? threats : loose;
      const target = targets[Math.floor(random()*targets.length)];
      targetDepth = depth(target.y);
      const reach = r+radii[target.size];
      targetX = target.x+(kind===1 ? 0 : signed(random)*.82*reach);
      x = clamp(target.x+signed(random)*Math.min(.5*targetDepth,width*.32),r,width-r);
      power = kind===9 ? 1 : .48+random()*.5;
    } else if (kind===3 && assists.length) {
      // 借力把己方未得分的球送进远端。
      const target = assists[Math.floor(random()*assists.length)];
      targetX = target.x; targetDepth = depth(target.y);
      x = clamp(target.x+signed(random)*width*.16,r,width-r);
      power = .45+random()*.34;
    } else if (bank) {
      // 按球心能抵达的侧边镜像目标，给反弹留出半径。
      const rail = side>0 ? width-r : r;
      x = rail-side*(width-2*r)*(.12+.32*random());
      targetX = 2*rail-targetX;
    } else if (kind===0 || kind===2) {
      // 优先试两侧直线，预算不足时也有基本得分路线。
      x = targetX = lane(kind===0 ? .08+random()*.24 : .68+random()*.24);
    }
    const angle = Math.atan2(targetX-x,targetDepth-row);
    const travel = Math.hypot(targetX-x,targetDepth-row)-(field.top-r-row)/Math.cos(angle);
    // 经验推距只用于产生候选，真实落点以物理试打为准。
    if (!power) power = (travel*(bank ? 1.09 : 1)+95)/[1425,1315,1208][size];
    shots.push({index,x,y:depth(row),angle,power:clamp(power,.22,1)});
  }
  return shots;
}

// 围绕高分候选分别微调位置、方向和力度。
export function refine(shot: ShotCommand): ShotCommand[] {
  const nearby: ShotCommand[] = [];
  for (const sign of [-1,1]) {
    nearby.push({...shot,x:shot.x+sign*field.right*.014},
      {...shot,angle:shot.angle+sign*Math.PI/90},
      {...shot,power:clamp(shot.power+sign*.035,.12,1)});
  }
  return nearby;
}

// 正式出手前只采样一次误差，发射后不再修正。
export function perturb(shot: ShotCommand, degrees: number, power: number, random: Random): ShotCommand {
  return {...shot,angle:clamp(shot.angle+degrees*signed(random)*Math.PI/180,-1.45,1.45),
    power:clamp(shot.power*(1+power*signed(random)),.12,1)};
}
