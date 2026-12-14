import { field, Match, Player, radii, scoring } from '../Match';

export const winValue = 10000;

// 越靠近计分边界越容易失分。前方有球遮挡、靠近侧边时更安全。
function safety(game: Match, me: Player) {
  let total = 0;
  for (const disc of game.discs) {
    if (!scoring(disc)) continue;
    const depth = Math.abs(disc.y-field.middle);
    const margin = Math.min(depth,field.middle-field.top-depth);
    const shield = game.discs.some(other=>other!==disc && (other.y-disc.y)*(disc.owner ? 1 : -1)>0 &&
      Math.abs(other.x-disc.x)<radii[other.size]+radii[disc.size]*.5);
    const rail = Math.min(disc.x,field.right-disc.x)<radii[disc.size]*2;
    const value = Math.min(1,margin/105)*18-10+(shield ? 8 : 0)+(rail ? 3 : 0);
    total += disc.owner===me ? value : -value;
  }
  return total;
}

// 记录出手前的基准，按比分、库存和安全位置的变化评估每次试打。
export function evaluator(before: Match) {
  const me = before.player, rival = 1-me;
  const lead = before.score()[me]-before.score()[rival];
  const remaining = before.stock[0].length+before.stock[1].length;
  const late = remaining<=4, opening = remaining>=9 && before.discs.length<4;
  const safe = safety(before,me);
  const types = (game: Match) => new Set(game.stock[me].map(piece=>piece.size)).size;

  return (after: Match) => {
    const margin = after.score()[me]-after.score()[rival];
    // 最终胜负优先于单次出手的得失。
    if (after.phase==='over') return Math.sign(margin)*winValue;
    const goals = after.score()[me]-before.score()[me];
    const denied = before.score()[rival]-after.score()[rival];
    const change = (key: 'captures'|'returns'|'deaths') =>
      (after.stats[me][key]-before.stats[me][key])-(after.stats[rival][key]-before.stats[rival][key]);
    const captures = change('captures'), returns = change('returns');
    let value = 100*(goals+denied)+(late && lead<0 ? 18 : opening ? 0 : 8)*denied;
    value += (opening ? 45 : 50)*captures+15*returns-40*change('deaths');
    value += (safety(after,me)-safe)*(late && lead>0 ? 1.6 : late && lead<0 ? .55 : 1);
    if (opening) value += (types(after)-types(before))*6;
    // 单纯回收又没改善局面时，优先把球留在场上，避免反复回收。
    if (returns>0 && goals+denied<=0 && captures<=0 && after.stock[me].length>=before.stock[me].length) {
      value -= 65*returns;
    }
    return value;
  };
}
