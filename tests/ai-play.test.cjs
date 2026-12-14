const assert = require('node:assert/strict');
const test = require('node:test');
const loadGame = require('./load-game.cjs');

let Table, Profile, field, fitBoard, Arena, AIController, discColors;
test.before(async () => {
  const load = loadGame();
  ({ Table } = await load('Table'));
  ({ Profile } = await load('Profile'));
  ({ field } = await load('Match'));
  ({ fitBoard } = await load('BoardLayout'));
  ({ Arena } = await load('Arena'));
  ({ AIController } = await load('AIController'));
  ({ discColors } = await load('PlayerColors'));
});

// 从绘制结果定位按钮，同时检查两端文字朝向。
function labels(table) {
  const text=[];
  table.draw({rect(){},dot(){},polygon(){},text(x,y,value,size,color,inverted=false){
    text.push({x,y,value,inverted});
  }});
  return text;
}

function tick(table,frames=60) {
  for (let i=0;i<frames;i++) table.tick(1/60);
}

function tap(table,name) {
  const point=labels(table).find(label=>label.value===name);
  assert(point,'找不到按钮 '+name);
  table.down(point);
  table.up(point);
}

function start(level,table=new Table()) {
  tap(table,'单人挑战');
  assert.equal(table.page,'difficulty');
  tap(table,level);
  tick(table);
  assert.equal(table.page,'play');
  return table;
}

// 正常触摸走完整个回合，回合切换时不直接设置玩家编号。
for (const level of ['简单','普通','困难']) {
  test(level+'：玩家先手，AI 回合禁用换球与拖动，出手后交还操作权', () => {
    const t=start(level);
    assert.equal(t.match.player,0);
    assert(labels(t).every(l=>!l.inverted));
    t.down({x:384,y:956.5});
    t.up({x:384,y:801});
    assert.equal(t.match.shots,1);
    for (let i=0;i<240 && t.match.player!==1;i++) tick(t,1);
    assert.equal(t.match.player,1);
    const choice=t.match.chosen;
    t.down({x:724,y:77}); t.up({x:724,y:77});
    t.down({x:384,y:67.5}); t.up({x:384,y:290});
    assert.equal(t.match.chosen,choice);
    assert.equal(t.match.shots,1);
    let frames=0;
    while (t.match.shots===1 && frames<150) { tick(t,1); frames++; }
    assert(frames>=48 && frames<=125,level+' 用时 '+frames+' 帧');
    assert.equal(t.match.stats[1].shots,1);
    for (let i=0;i<260 && (t.match.phase!=='ready' || !t.arena.ready);i++) tick(t,1);
    assert.equal(t.match.player,0);
    assert.equal(t.match.shots,2);
    assert(t.arena.ready);
  });
}

test('AI 摆位时能拉开中线和切后台，继续后只发射一次', () => {
  const t=start('普通');
  t.match.player=1;
  let moves=0;
  const move = t.arena.move.bind(t.arena);
  t.arena.move = point=>{ moves++; return move(point); };
  for (let i=0;i<120 && moves<3;i++) tick(t,1);
  assert(moves>=3 && moves<12);
  const pausedMoves=moves;
  // 外部触摸及其取消不能改变 AI 已经按住的手势。
  t.down({x:384,y:68}); t.move({x:400,y:500}); t.cancel();
  t.down({x:384,y:512}); t.up({x:384,y:610});
  tick(t);
  assert.equal(t.page,'pause');
  t.background(); t.foreground(); tick(t);
  assert.equal(moves,pausedMoves);
  assert.equal(t.match.shots,0);
  tap(t,'继续');
  tick(t,100);
  assert.equal(t.match.stats[1].shots,1);
  assert.equal(t.match.stats[0].shots,0);
});

test('搜索中窗口变化会重新规划，退出后旧回合不再运行', () => {
  const t=start('困难');
  t.match.player=1;
  tick(t,3);
  try {
    t.arena.layout=fitBoard(1024,30,{windowHeight:844,inset:84});
    t.match.resize(460,t.arena.layout.strip);
    t.cancel();
    tick(t,140);
    assert.equal(t.match.stats[1].shots,1);
    assert(t.match.discs.every(d=>d.x>=0 && d.x<=field.right));
    t.background(); t.foreground(); tick(t);
    const old=t.match, state=JSON.stringify(old);
    tap(t,'菜单'); tick(t);
    tap(t,'双人'); tick(t);
    assert.equal(t.difficulty,undefined);
    assert(labels(t).some(l=>l.inverted && l.y<512));
    t.match.player=1;
    tick(t,240);
    assert.equal(t.match.shots,0);
    assert.equal(JSON.stringify(old),state);
  } finally { t.match.resize(768,171); }
});

test('对手无库存时，困难 AI 能连打并完成结算', () => {
  const arena=new Arena(()=>{},[discColors.red,discColors.blue],true);
  arena.match.player=1;
  arena.match.stock[0]=[];
  arena.match.stock[1].length=2;
  const ai=new AIController(arena,'hard',()=>.5);
  for (let i=0;i<900 && arena.match.phase!=='over';i++) ai.tick(1/60);
  assert.equal(arena.match.phase,'over');
  assert.equal(arena.match.stats[1].shots,2);
  assert.equal(arena.match.stats[0].shots,0);
  assert(arena.match.score()[1]>0);
});

// 用内存存档模拟旧版升级和重启，检查记录隔离、连胜、结果页和轮换先手。
test('保留旧双人记录，按难度记录玩家胜负，再来一局沿用难度和颜色', () => {
  let saved=JSON.stringify({ledger:{games:8,blue:4,best:2}});
  const storage={getItem:()=>saved,setItem:(_,value)=>{saved=value;}};
  const t=start('困难',new Table(storage,undefined,()=>{}));
  const colors=t.arena.colors;
  t.match.score=()=>[3,1]; t.match.phase='over';
  tick(t,130);
  assert.equal(t.page,'result');
  assert(labels(t).every(l=>!l.inverted && l.value!=='分享比分'));
  assert.equal(t.shareCard().kind,'menu');
  const profile=new Profile(storage);
  assert.equal(profile.ledger.games,8);
  assert.equal(profile.ledger.best,2);
  assert.equal(profile.solo.hard.games,1);
  assert.equal(profile.solo.hard.blue,1);
  assert.equal(profile.solo.normal.games,0);
  for (const score of [[0,1],[1,2],[3,3]]) profile.finish(score,'easy');
  assert.equal(profile.solo.easy.best,0);
  assert.equal(profile.solo.easy.draws,1);
  tap(t,'再来一局');
  assert.equal(t.difficulty,'hard');
  assert.equal(t.match.starter,1);
  assert.equal(t.arena.colors,colors);
  tick(t,165);
  assert.equal(t.match.stats[1].shots,1);
  t.back(); tick(t); tap(t,'菜单'); tick(t);
  tap(t,'记录'); tap(t,'困难');
  assert(labels(t).some(l=>l.value==='胜'));
  assert.equal(t.profile.solo.hard.games,1);
});

test('中英文难度菜单支持返回，不会新建对局记录', () => {
  const t=new Table();
  tap(t,'单人挑战'); tap(t,'返回');
  t.profile.options.english=true;
  tap(t,'Solo challenge');
  for (const value of ['Easy','Normal','Hard','Back']) assert(labels(t).some(l=>l.value===value));
  assert(t.back());
  assert.equal(t.page,'menu');
  assert.equal(t.profile.ledger.games,0);
  assert.equal(t.profile.solo.easy.games,0);
});

// 从菜单一路通过触摸打到真实结算，不手动改变库存、比分或回合。
test('完整单人对局只写入一次当前难度的真实比分', () => {
  const table=start('普通');
  for (let frame=0;frame<6000 && table.page==='play';frame++) {
    if (table.match.player===0 && table.arena.ready) {
      const y=field.height-table.arena.layout.shooterRow;
      const x=[170,590,300,470][table.match.stats[0].shots%4];
      table.down({x:field.right/2,y});
      table.move({x,y});
      table.up({x,y:y-135});
    }
    table.tick(.05);
  }
  assert.equal(table.page,'result');
  tick(table,120);
  const record=table.profile.solo.normal;
  assert.equal(record.games,1);
  assert.equal(record.blue+record.red+record.draws,1);
  assert.deepEqual([record.bluePoints,record.redPoints],[...table.match.score()]);
  assert.equal(table.profile.ledger.games,0);
  assert.equal(table.profile.solo.easy.games+table.profile.solo.hard.games,0);
});
