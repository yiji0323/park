const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const db = new Map();
function tab() {
  const window = {};
  const source=fs.readFileSync(__dirname + '/../static/demo.js','utf8');
  vm.runInNewContext(source.replace("let workerPromise;", "window.glyphs=glyphs;let workerPromise;"), {
    window, URL, location:{href:'https://example.org/park/'}, navigator:{},
    localStorage:{getItem:k=>db.get(k)??null,setItem:(k,v)=>db.set(k,v)}
  });
  const pixels=new Uint8ClampedArray(360*120*4).fill(255);
  const mark=(x,y,w,h)=>{for(let i=y;i<y+h;i++) pixels.fill(0,(i*360+x)*4,(i*360+x+w)*4);};
  assert.equal(window.glyphs(pixels,360,120).length,0);
  mark(5,0,7,120);
  mark(136,53,19,6);
  for(let i=0;i<7;i++) mark(20+i*42+(i>=3?20:0),18+i,24,74);
  assert.equal(window.glyphs(pixels,360,120).length,7);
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
