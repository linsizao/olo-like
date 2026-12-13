const { readFileSync } = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

module.exports = function loadGame(wx) {
  const context = vm.createContext({ location: { href:'file:///wechat/game.js' }, wx });
  context.self = context;
  const load = file => vm.runInContext(readFileSync(path.join(__dirname,'../wechat',file),'utf8'),context);
  load('src/system.bundle.js');
  load('src/chunks/bundle.js');
  const system = context.System;
  system.getRegister()[1](() => {},{}).execute();
  load('assets/main/index.js');
  system.register('cc',[],publish => ({execute() { publish('cclegacy',{_RF:{push(){},pop(){}}}); }}));
  return name => system.import(`chunks:///_virtual/${name}.ts`);
};
