import type { BoardLayout } from '../BoardLayout';
import { LaunchDrag, Shot } from '../LaunchDrag';
import { Disc, field, Match, Player, Point, radii, spawn } from '../Match';

export const fullStroke = field.height * .27;
// 遇到紧贴发射线的球时，待发球从不重叠的位置开始。
export function shooterCenter(game: Match, layout: BoardLayout) {
  return game.launchCenter(spawn(game.player,layout.shooterRow),game.selected);
}

// 微信端给系统胶囊和待发球光环留出空间。
export function outerLimit(layout: BoardLayout, radius: number) {
  const safeEdge = layout.clearance - (layout.upperRow-layout.shooterRow);
  return layout.clearance ? Math.max(radius,safeEdge+radius*(1+.53*layout.haloSpread)) : radius;
}

// 圆片前缘到达白区边界时出手。
export function launchLine(player: Player, radius: number) {
  return player === 0 ? field.bottom+radius : field.top-radius;
}

// 真人、AI 和模拟器共用一次触摸的完整轨迹，包括越线后的连续加力。
export class LaunchGesture {
  private stroke: LaunchDrag;
  private follow: { disc: Disc; origin: Point; heading: Point } | null = null;
  private fired = false;
  center: Point;

  constructor(private game: Match, private layout: BoardLayout, touch: Point, origin: Point) {
    this.center = origin;
    this.stroke = new LaunchDrag(touch,origin,fullStroke,launchLine(game.player,radii[game.selected]));
  }

  // 越线前限制摆位和碰撞，越线后只允许沿原方向继续加力。
  move(point: Point) {
    if (this.fired) {
      if (this.follow) {
        const {disc,origin,heading} = this.follow;
        const shot = this.stroke.followThrough(point,heading);
        if (!shot || !this.game.extendLaunch(disc,origin,shot.velocity,shot.power)) this.follow = null;
      }
      return false;
    }
    const shot = this.stroke.move(point);
    const {player, selected} = this.game;
    const radius = radii[selected], outer = outerLimit(this.layout,radius);
    const target = this.stroke.center(radius,field.right-radius,player === 0 ? radius : outer,
      player === 0 ? field.height-outer : field.height-radius);
    this.center = this.game.dragCenter(this.center,target,selected);
    return shot ? this.launch(shot,true) : false;
  }

  // 白区内松手也可以按最后一段前推发射。
  up(point: Point) {
    return this.move(point) || (!this.fired && this.launch(this.stroke.release(),false));
  }

  // 记录真正的接触位置，供后续加力扣除已滑行距离。
  private launch(shot: Shot | null, follow: boolean) {
    if (!shot || !this.game.fire(this.center, shot.velocity, shot.power)) return false;
    this.fired = true;
    if (follow && shot.power < 1) {
      const disc = this.game.discs[this.game.discs.length-1];
      this.follow = {disc,origin:{x:disc.x,y:disc.y},heading:shot.velocity};
    }
    return true;
  }
}
