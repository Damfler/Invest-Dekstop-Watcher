const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ctx = {selAcc:'A', streamerMode:false, fmt:n=>n+' ₽',esc:String};
vm.runInNewContext(fs.readFileSync('assets/portfolio.js','utf8'),ctx);
test('same broker, two different accounts',()=>{
  const rows=[{account_id:'A',qty:1,ytm:10,current_price:100},
              {account_id:'B',qty:1,ytm:20,current_price:100}];
  assert.equal(ctx.calcYTM(ctx.selected(rows)),10);
  assert.equal(ctx.calcYTM(rows),15);
  assert.equal(ctx.calcYTM([{qty:1,current_price:7,ytm:null}]),null);
});
test('cash grouped by payout currency',()=>{
  const rows=['RUR','RUB','USD'].map(currency=>({currency,qty:2,amount:10}));
  assert.equal(ctx.eventSum(rows),'40 ₽ + 20 USD');
});
test('dashboard scripts packaged and loaded in order',()=>{
  const html=fs.readFileSync('assets/dashboard.html','utf8');
  assert.match(html,/src="portfolio.js"[\s\S]*src="dashboard.js"/);
  assert.match(html,/id="syncState"/);
  new vm.Script(fs.readFileSync('assets/dashboard.js','utf8'));
});
