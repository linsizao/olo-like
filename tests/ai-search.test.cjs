const assert = require('node:assert/strict');
const test = require('node:test');
const loadGame = require('./load-game.cjs');

// 直接加载交付包，确保 Creator 打包后的搜索和触摸逻辑也能配合。
let Match, field, radii, fitBoard, Arena, AIAnimator, ShotSearch, simulateShot, evaluator, candidates, discColors;
test.before(async () => {
  const load = loadGame();
  ({ Match, field, radii } = await load('Match'));
  ({ fitBoard } = await load('BoardLayout'));
  ({ Arena } = await load('Arena'));
  ({ AIAnimator } = await load('AIAnimator'));
  ({ ShotSearch } = await load('ShotSearch'));
  ({ simulateShot } = await load('ShotSimulator'));
  ({ evaluator } = await load('BoardEvaluator'));
  ({ candidates } = await load('ShotGenerator'));
  ({ discColors } = await load('PlayerColors'));
});

function settle(game) {
  for (let i=0;i<100 && game.phase==='moving';i++) game.advance(.1);
  assert.notEqual(game.phase,'moving');
}

// 只比较决定下一回合的状态，忽略声音队列与最后一帧用剩的时间。
function state(game) {
  return JSON.stringify([game.phase,game.player,game.shots,game.stock,game.discs,game.stats,game.score()]);
}

test('快照可从运动中继续，事件、库存、已确认得分与原棋盘独立', () => {
  const game = new Match();
  game.fire({x:200,y:903},{x:0,y:-685});
  game.advance(.023);
  const copy = game.snapshot();
  assert.equal(copy.carry,game.carry);
  settle(copy); settle(game);
  assert.equal(state(copy),state(game));
  assert.deepEqual(copy.events,game.events);
  assert.equal(game.score()[0],1);
  const before = JSON.stringify(game);
  copy.events[0].point.x=-1;
  copy.stock[1][0].size=0;
  copy.discs[0].x+=10;
  copy.stats[0].goals++;
  copy.score()[0]++;
  assert.equal(JSON.stringify(game),before);

  const shot = {index:1,x:620,y:60,power:.5,angle:0};
  const next = simulateShot(game,fitBoard(1024,50),shot);
  assert.deepEqual([...next.score()],[1,1]);
  assert.equal(next.stats[0].goals,1);
  assert.equal(next.events.length,0);
  assert.equal(JSON.stringify(game),before);
  assert.equal(simulateShot(game,fitBoard(1024,50),{...shot,index:30}),null);
});

// 从两个方向、三种球径和不同帧率回放同一手势，包含贴球碰撞和越线加力。
test('触点回放与试打的落点、碰撞、夺取和比分一致', () => {
  for (const player of [0,1]) for (const fps of [15,60,90,120,144,165]) for (const index of [0,1,2]) for (const contact of [false,true]) {
    const arena = new Arena(()=>{},[discColors.blue,discColors.red],true);
    const game = arena.match;
    game.player=player;

    const command = {index,x:300,y:player ? 60 : 964,power:.51,angle:contact ? 0 : .34};
    if (contact) {
      const target=game.stock[1-player].shift();
      game.discs.push({...target,x:300,y:player ? field.top+1 : field.bottom-1,
        vx:0,vy:0,leftHome:true,collided:false,owner:1-player});
    }
    const expected = simulateShot(game,arena.layout,command);
    assert(expected);
    for (let i=0;i<4;i++) arena.tick(.1);
    const animation = new AIAnimator(arena,command,()=>.5);
    const dt=1/fps;
    for (let i=0;i<fps*3 && !animation.following;i++) {
      arena.tick(dt);
      animation.tick(dt);
    }
    assert(animation.following);
    const power = game.discs.at(-1).launchPower;
    for (let i=0;i<10;i++) if (animation.follow(dt)) break;
    if (contact) {
      assert.equal(game.discs.at(-1).launchPower,power);
      assert(game.stats[player].hits>0);
    } else assert(game.discs.at(-1).launchPower>power);
    settle(game);
    assert.equal(state(game),state(expected),player+' / '+fps+' / '+contact);
  }
});

test('按实际库存取球，考虑直线、反弹和两端微信安全区', () => {
  const game = new Match();
  try {
    const width = 1024*390/844;
    const layout = fitBoard(1024,50*width/768,{windowHeight:844,inset:84});
    game.resize(width,layout.strip);
    for (const player of [0,1]) {
      game.player=player;
      game.stock[player]=game.stock[player].filter(p=>p.size!==1);
      const shots=candidates(game,layout,'hard',20,()=>.5);
      assert.deepEqual([...new Set(shots.map(s=>game.stock[player][s.index].size))].sort(),[0,2]);
      assert(shots.some(s=>s.angle===0));
      assert(shots.some(s=>s.angle>.3) && shots.some(s=>s.angle<-.3));
      for (const shot of shots) {
        assert(shot.x>=radii[game.stock[player][shot.index].size]);
        assert(shot.power>0 && shot.power<=1);
        assert(simulateShot(game,layout,shot));
      }
    }
  } finally { game.resize(768,171); }
});

test('评分按净变化计算，拒绝无收益回收，最终胜负优先', () => {
  const game = new Match(), evaluate = evaluator(game);
  assert.equal(evaluate(game.snapshot()),0);
  const copy = game.snapshot();
  copy.stats[0].returns++;
  assert(evaluate(copy)<0);
  copy.stats[0].captures++;
  assert(evaluate(copy)>0);
  copy.phase='over';
  for (const [score,expected] of [[[0,1],-10000],[[2,2],0],[[1,0],10000]]) {
    copy.score=()=>score;
    assert.equal(evaluate(copy),expected);
  }
});

// 固定随机序列和时间预算，验证分帧中断、精调及两层搜索。
test('难度增加搜索量，超时能返回已试打的合法出手，不改动真实棋盘', () => {
  const game = new Match(), layout=fitBoard(1024,50);
  const initial = JSON.stringify(game);
  // 普通微调一条路线。困难对三条路线分别试 6 次微调、2 次偏差和 6 次反击。
  for (const [level,trials] of [['easy',12],['normal',20+6],['hard',40+3*(6+2+6)]]) {
    const search = new ShotSearch(game,layout,level,()=>.5);
    search.tick(0);
    assert(search.trials>0 && search.trials<=20);
    for (let i=0;i<250 && !search.result;i++) search.tick(0);
    assert.equal(search.trials,trials,level);
    assert.equal(simulateShot(game,layout,search.result).score()[0],1);
    assert.strictEqual(search.tick(1),search.result);
  }
  const slow = new ShotSearch(game,layout,'hard',()=>.5);
  assert(slow.tick(.8));
  assert(slow.trials<=20);
  assert.equal(JSON.stringify(game),initial);
});
