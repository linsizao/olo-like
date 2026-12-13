const assert = require('node:assert/strict');
const test = require('node:test');
const loadGame = require('./load-game.cjs');

function labels(table) {
  const positions = new Map();
  table.draw({rect(){}, dot(){}, polygon(){}, text(x,y,value){ positions.set(value,{x,y}); }});
  return positions;
}

function tap(table, label) {
  const point = labels(table).get(label);
  assert.ok(point, `missing button: ${label}`);
  table.down(point);
  table.up(point);
  for (let frame=0; frame<8; frame++) table.tick(.1);
}

function finish(table, lower, upper) {
  assert.equal(table.page,'play');
  table.match.score = () => [lower,upper];
  table.match.phase = 'over';
  for (let frame=0; frame<9; frame++) table.tick(.1);
  assert.equal(table.page,'result');
}

async function game() {
  const messages = [], words = [], zones = [], menus = [];
  const context = {
    fillRect(){ zones.push(this.fillStyle); }, beginPath(){}, arc(){}, fill(){},
    fillText(value){ words.push(value); }
  };
  const canvas = {
    getContext(type){ assert.equal(type,'2d'); return context; },
    toTempFilePathSync(){ return 'wxfile://share.png'; }
  };
  const host = {
    createCanvas: () => canvas,
    shareAppMessage(message){ messages.push(message); },
    showShareMenu(options){ menus.push(...options.menus); },
    onShareAppMessage(listener){ this.listener = listener; },
    offShareAppMessage(listener){ assert.equal(listener,this.listener); delete this.listener; }
  };
  const load = loadGame(host);
  const { Table } = await load('Table');
  const { WeChatShare } = await load('WeChatShare');
  const sharing = new WeChatShare();
  const table = new Table(undefined,undefined,sharing.send);
  sharing.start(() => table.shareCard());
  return { table, sharing, host, messages, canvas, words, zones, menus };
}

test('only WeChat offers sharing; menu and system share advertise local play without a room', async () => {
  const load = loadGame();
  const { Table } = await load('Table');
  const { WeChatShare } = await load('WeChatShare');
  const offline = new WeChatShare();
  assert.equal(offline.send,undefined);
  assert.ok(!labels(new Table()).has('分享'));

  const { table, sharing, host, messages, canvas, words, menus } = await game();
  assert.deepEqual(menus,['shareAppMessage']);
  assert.equal(messages.length,0);
  assert.equal(canvas.width,undefined);
  tap(table,'分享');
  assert.equal(table.page,'menu');
  assert.equal(messages[0].title,'双人同屏｜一部手机，两个人，来一局？');
  assert.equal(messages[0].imageUrl,'wxfile://share.png');
  assert.equal(messages[0].query,undefined);
  assert.equal(canvas.width/canvas.height,5/4);
  assert.ok(words.includes('一部手机 · 双人同屏'));
  assert.deepEqual(host.listener(),messages[0]);
  sharing.dispose();
  assert.equal(host.listener,undefined);
});

test('winner first, real colors and score; a streak adds a second choice and becomes the system default', async () => {
  const { table, host, messages, words, zones } = await game();
  tap(table,'双人同屏');
  finish(table,0,6);
  assert.equal(messages.length,0);
  tap(table,'分享比分');
  assert.equal(messages[0].title,'双人同屏｜刚刚打出了 6:0，你能赢我吗？');
  assert.deepEqual(zones,[table.arena.colors[1].zone,table.arena.colors[0].zone]);
  assert.deepEqual(words.slice(0,2),['6','0']);
  assert.deepEqual(host.listener(),messages[0]);
  assert.ok(!labels(table).has('分享 1 连胜'));
  for (let round=2; round<=5; round++) {
    tap(table,'继续');
    assert.match(host.listener().title,/一部手机/);
    finish(table,1,round);
  }
  tap(table,'分享 5 连胜');
  assert.equal(messages[1].title,'双人同屏｜已经连赢 5 局，谁来终结我？');
  assert.deepEqual(host.listener(),messages[1]);
  tap(table,'分享比分');
  assert.match(messages[2].title,/5:1/);
  assert.equal(table.profile.ledger.games,5);
});

test('draws, changes of winner and leaving a series break the streak without erasing device records', async () => {
  const { table, host } = await game();
  tap(table,'双人同屏');
  finish(table,3,2);
  tap(table,'继续');
  finish(table,4,2);
  assert.match(host.listener().title,/连赢 2/);
  tap(table,'继续');
  finish(table,1,2);
  assert.match(host.listener().title,/2:1/);
  tap(table,'继续');
  finish(table,2,2);
  assert.ok(!labels(table).has('分享比分'));
  assert.match(host.listener().title,/一部手机/);
  tap(table,'继续');
  finish(table,0,3);
  assert.equal(table.shareCard().streak,1);
  tap(table,'菜单');
  assert.match(host.listener().title,/一部手机/);
  tap(table,'双人同屏');
  finish(table,0,3);
  assert.equal(table.shareCard().streak,1);
  assert.equal(table.profile.ledger.games,6);
  assert.equal(table.profile.ledger.best,2);
});

test('failed canvas export still shares a local-play title in the selected language', async () => {
  const { table, messages, canvas } = await game();
  canvas.toTempFilePathSync = () => { throw Error('unavailable'); };
  table.profile.options.english = true;
  tap(table,'Local 2P');
  finish(table,10,1);
  tap(table,'Share score');
  assert.match(messages[0].title,/Local play.*10:1/);
  assert.equal(messages[0].imageUrl,undefined);
  assert.equal(table.page,'result');
});
