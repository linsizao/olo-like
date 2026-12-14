const { readFileSync } = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

module.exports = function loadGame(wx) {
  // 在独立的原生全局对象上加载微信包，避免每个物理步都经过跨上下文代理。
  const context = vm.createContext(vm.constants.DONT_CONTEXTIFY);
  context.location = { href:'file:///wechat/game.js' };
  context.wx = wx;
  context.performance = performance;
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
