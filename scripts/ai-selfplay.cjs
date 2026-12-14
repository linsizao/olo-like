// 用交付的微信包做可复现的自动对战，参数为每组局数和随机种子。
const loadGame = require('../tests/load-game.cjs');
const rounds = Number(process.argv[2] ?? 100);
const seed = Number(process.argv[3] ?? 20261214);
if (!Number.isSafeInteger(rounds) || rounds<1 || !Number.isSafeInteger(seed)) {
  throw Error('请传入每组局数（正整数）和随机种子（整数）。');
}

function seededRandom(state) {
  return () => {
    state = (Math.imul(state,1664525)+1013904223)>>>0;
    return state/2**32;
  };
}

// 每手检查库存、场上圆片和碎裂数，重复回收不应凭空增加或丢失圆片。
function valid(game) {
  const pieces = [...game.stock[0],...game.stock[1],...game.discs];
  return new Set(pieces.map(p=>p.id)).size===pieces.length &&
    pieces.length+game.stats[0].deaths+game.stats[1].deaths===12 &&
    game.discs.every(d=>Number.isFinite(d.x+d.y) && !d.vx && !d.vy);
}

async function main() {
  const load = loadGame();
  const { Match } = await load('Match');
  const { fitBoard } = await load('BoardLayout');
  const { ShotSearch } = await load('ShotSearch');
  const { simulateShot } = await load('ShotSimulator');
  const results = [];
  for (const pair of [['easy','easy'],['normal','easy'],['hard','normal']]) {
    const wins=[0,0], points=[0,0], durations=[], frames=[];
    let draws=0, first=0, shots=0, longest=0, abnormal=0;
    for (let round=0;round<rounds;round++) {
      // 同一尺寸交替先手，轮换常规棋盘和带微信安全区的窄屏。
      const random = seededRandom(seed+round);
      let game = new Match();
      const mobile = round%4<2;
      const width = mobile ? 1024*390/844 : 768;
      const layout = fitBoard(1024,50*width/768,mobile ? {windowHeight:844,inset:84} : undefined);
      game.resize(width,layout.strip);
      game.starter=game.player=round%2;
      while (game && game.phase==='ready' && game.shots<100) {
        const start = performance.now();
        const search = new ShotSearch(game,layout,pair[game.player],random);
        // 不累计模拟帧时间，让各机器跑完相同的搜索量，同时测量每个分片。
        for (let n=0;!search.result && n<300;n++) {
          const frame = performance.now();
          search.tick(0);
          frames.push(performance.now()-frame);
        }
        durations.push(performance.now()-start);
        const next = search.result && simulateShot(game,layout,search.result);
        if (!next || next.shots!==game.shots+1 || !valid(next)) break;
        game=next;
      }
      if (game.phase!=='over') {
        abnormal++;
        console.error('异常对局',pair,seed+round,game.shots,game.score());
        process.exitCode=1;
        continue;
      }
      const [a,b]=game.score();
      if (a===b) draws++;
      else {
        const winner=a>b ? 0 : 1;
        wins[winner]++;
        if (winner===game.starter) first++;
      }
      points[0]+=a; points[1]+=b;
      shots+=game.shots;
      longest=Math.max(longest,game.shots);
    }
    const count=rounds-abnormal;
    const mean = value => (value/count).toFixed(2);
    const percent = value => (100*value/count).toFixed(1)+'%';
    const percentile = values => values.sort((a,b)=>a-b)[Math.floor(values.length*.95)].toFixed(2);
    results.push({
      对阵:pair.join(' / '), 胜平负:[wins[0],draws,wins[1]].join('/'), 胜率:percent(wins[0]),
      先手胜率:percent(first), 平均分:points.map(mean).join(' / '), 平均手数:mean(shots), 最长:longest, 异常:abnormal,
      '搜索均值(ms)':(durations.reduce((a,b)=>a+b,0)/durations.length).toFixed(2),
      '搜索P95(ms)':percentile(durations), '分帧P95(ms)':percentile(frames)
    });
  }
  console.table(results);
}
main().catch(error=>{ console.error(error); process.exitCode=1; });
