const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const db = new Map();
function tab() {
  const window = {};
  vm.runInNewContext(fs.readFileSync(__dirname + '/../static/demo.js','utf8'), {
    window, URL, location:{href:'https://example.org/park/'}, navigator:{},
    localStorage:{getItem:k=>db.get(k)??null,setItem:(k,v)=>db.set(k,v)}
  });
  return window.demoApi;
}
(async()=>{
  const api=tab(), sign=tab();
  const post=(route,plate)=>api('/api/'+route,{method:'POST',body:JSON.stringify({plate,minutes_ago:95})});
  assert.equal((await post('entry','abc-1234')).record.slot,1);
  assert.equal((await sign('/api/status')).remaining,7);
  await assert.rejects(post('entry','ABC1234'),{status:409});
  assert.equal((await api('/api/estimate?plate=ABC1234')).estimate.fee,45);
  assert.equal((await post('exit','ABC1234')).receipt.fee,45);
  assert.equal((await sign('/api/status')).remaining,8);
  await post('blacklist','ABC1234');
  await assert.rejects(post('entry','ABC1234'),{status:403});
  await api('/api/blacklist/ABC1234',{method:'DELETE'});
  for(let n=1;n<=8;n++) assert.equal((await post('entry','ABC100'+n)).record.slot,n);
  await assert.rejects(post('entry','ABC1009'),{status:409});
  console.log('Pages tests passed');
})().catch(e=>{console.error(e);process.exitCode=1});
