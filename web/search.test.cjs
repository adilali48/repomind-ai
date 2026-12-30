const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const engine=vm.runInNewContext(fs.readFileSync('web/search.js','utf8')+';hybridSearch');
function sample(){
  const imports={'core.py':[],'run.py':['core.py'],'other.py':[],'test_run.py':['run.py']};
  const symbols=['get_items','order','spare','test_order'].map((name,i)=>({
    name,file:Object.keys(imports)[i],line:1,end:2,calls:i===1||i===2?['get_items']:[]
  }));
  const code=new Map([['core.py','def get_items():\n    """Load inventory for checkout."""']]);
  return {imports,symbols,tests:['test_run.py'],code};
}
test('context identifies a function by its purpose',()=>{
  const r=engine.answer(sample(),'Where do we load inventory?');
  assert.equal(r.sources[0].symbol,'get_items');
  assert.match(r.sources[0].snippet,/checkout/);
  assert.match(r.answer,/inventory/);
});
test('caller evidence requires an import relationship',()=>{
  const r=engine.answer(sample(),'Who calls get_items?');
  assert.equal(r.sources[1].symbol,'order');
  assert.doesNotMatch(r.answer,/spare/);
});
test('new repository never reuses the previous index',()=>{
  const a=sample(),b=sample();
  b.code.clear();
  assert.equal(engine.search(a,'inventory').length,1);
  assert.equal(engine.search(b,'inventory').length,0);
});
test('no evidence for unrelated vocabulary',()=>{
  assert.equal(engine.answer(sample(),'lunar orbit').sources,undefined);
});
test('latent projections are finite, deterministic and absent in lexical mode',()=>{
  const data=sample();
  const results=engine.search(data,'get_items order');
  assert.ok(results.length>2);
  assert.ok(results.some(r=>r.semantic>0));
  assert.ok(results.every(r=>Number.isFinite(r.score)));
  assert.deepEqual(results,engine.search(data,'get_items order'));
  assert.equal(engine.search(data,'get_items order','lexical')[0].semantic,undefined);
});
test('a ref must use the source line for an imported symbol',()=>{
  const d=sample();
  d.symbols[0].line=2;
  const answer=engine.answer(d,'get_items');
  assert.equal(answer.sources[0].location,'core.py:2–2');
  assert.match(answer.sources[0].snippet,/^L2/);
});
