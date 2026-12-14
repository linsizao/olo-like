// 用同一批开局、中局和残局，比较调参前后每手能改善多少分差。
const assert = require('node:assert/strict');
const loadGame = require('../tests/load-game.cjs');

// 第二组种子同时更换局面和操作误差，检查降幅在不同对局中是否接近。
const [boardSeed,shotSeed] = process.argv.includes('--alternate') ? [1978383,772197] : [732871,380373];

// 保留首次发布时的三档参数，避免当前配置变化后连对照组也跟着变。
const baseline = {
  easy:   { samples:16,  refine:0, replies:0,  pool:5, degrees:7, power:.13, seconds:.18 },
  normal: { samples:56,  refine:3, replies:0,  pool:3, degrees:3, power:.06, seconds:.30 },
  hard:   { samples:112, refine:5, replies:12, pool:1, degrees:1, power:.02, seconds:.80 }
};

function randomFrom(seed) {
  return () => {
    seed = (Math.imul(seed,1664525)+1013904223)>>>0;
    return seed/2**32;
  };
}

async function main() {
  const load = loadGame();
  const { Match } = await load('Match');
  const { fitBoard } = await load('BoardLayout');
  const { ShotSearch } = await load('ShotSearch');
  const { simulateShot } = await load('ShotSimulator');
  const { settings, difficulties } = await load('AIConfig');
  const width = 1024*390/844;
  const layout = fitBoard(1024,50*width/768,{windowHeight:844,inset:84});
  new Match().resize(width,layout.strip);

  // 跑完搜索再出手，避免机器快慢影响复测结果。
  function play(game,level,random) {
    const search = new ShotSearch(game,layout,level,random);
    for (let i=0;i<300 && !search.result;i++) search.tick(0);
    assert(search.result,'搜索没有返回出手');
    const next = simulateShot(game,layout,search.result);
    assert(next,'出手未正常结算');
    return next;
  }

  // 只在测试进程内切换参数。用旧版对局按双方总库存分组，各抽取 200 个局面。
  const current = {...settings};
  Object.assign(settings,baseline);
  const groups = [[],[],[]];
  for (let i=0;i<300 && groups.some(group=>group.length<200);i++) {
    const random = randomFrom(boardSeed+Math.imul(i,374761393));
    const stages = [[],[],[]];
    let game = new Match();
    game.player=game.starter=i%2;
    while (game.phase==='ready' && game.shots<65) {
      const stock=game.stock[0].length+game.stock[1].length;
      stages[stock>=9 ? 0 : stock>=5 ? 1 : 2].push(game);
      game=play(game,(game.player+i)%2 ? 'normal' : 'easy',random);
    }
    stages.forEach((stage,index)=>{
      if (stage.length && groups[index].length<200) groups[index].push(stage[Math.floor(random()*stage.length)]);
    });
  }
  const boards=groups.flat();
  assert.equal(boards.length,600);

  // 每个局面固定随机种子。自己得分和对手失分都会扩大分差。
  function average(level) {
    let total=0;
    boards.forEach((game,index)=>{
      const player=game.player, other=1-player;
      const next=play(game,level,randomFrom(shotSeed+Math.imul(index,2654435761)));
      total+=next.score()[player]-game.score()[player]+game.score()[other]-next.score()[other];
    });
    return total/boards.length;
  }
  const before=difficulties.map(average);
  Object.assign(settings,current);
  const after=difficulties.map(average);
  console.table(difficulties.map((level,i)=>({
    难度:level, 原版平均分差增量:before[i].toFixed(3), 当前平均分差增量:after[i].toFixed(3),
    降幅:((1-after[i]/before[i])*100).toFixed(1)+'%'
  })));
  assert(after[0]<after[1] && after[1]<after[2],'三档强度应逐级递增');
}

main().catch(error=>{ console.error(error); process.exitCode=1; });
