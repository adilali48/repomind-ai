const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const {spawnSync}=require('node:child_process');
const code=['analysis','testgen'].map(f=>fs.readFileSync('web/'+f+'.js','utf8')).join('\n');
const gen=vm.runInNewContext(code+'\ntestgen');
const file='examples/shop/pricing.py';
const symbol={name:'subtotal',file,line:1,end:2};
const data={imports:{[file]:[]},tests:[],code:new Map([[file,fs.readFileSync(file,'utf8')]])};
const t=gen.target(data,symbol);
test('run generated cases only against the local shop fixture',()=>{
 const cases=gen.examples(t);
 assert.equal(cases.length,3);
 const draft=gen.render(t,JSON.stringify(cases));
 const run=spawnSync('python',['-'],{input:draft,encoding:'utf8'});
 assert.equal(run.status,0,run.stderr);
 assert.match(run.stderr,/Ran 3 tests/);
});
test('reject invalid shapes, extra keys, overflow and empty suites',()=>{
 for(const bad of ['null','[]','[{}]','[{"args":[],"expected":1e400}]','[{"args":[],"expected":1,"code":"bad"}]'])
   assert.throws(()=>gen.render(t,bad));
});
test('escape quoted strings and embedded newlines in generated literals',()=>{
 const draft=gen.render(t,JSON.stringify([{args:['"\nraise Exception()\n#',true],expected:null}]));
 assert.doesNotMatch(draft,/\nraise/);
 assert.match(draft,/json.loads\("null"\)/);
});
test('metadata, generators, methods and invalid module paths only get plans',()=>{
 for(const s of [{},{context:'def subtotal(x): yield x'},{name:'C.f',context:'def f():'},
    {file:'bad-name.py',context:'def subtotal(x): return x'}]){
   const plan=gen.target({...data,code:null},{...symbol,...s});
   assert.equal(plan.python,false);
   assert.throws(()=>gen.render(plan,'[]'));
 }
});
test('source lines map to branches and unknown behavior has no made-up expected value',()=>{
 const target=gen.target({...data,code:null},{...symbol,line:7,end:10,context:'def subtotal(x):\n    if x < 0:\n        raise ValueError()\n    return x'});
 assert.match(target.plan,/L8 .*x < 0/);
 assert.equal(gen.examples(target).length,0);
});
test('on-device cases require a valid reference and structured data',async()=>{
 const model=reply=>({create:async()=>({prompt:async()=>reply,destroy(){}})});
 const result=await gen.suggest(model('[{"args":[2,4],"expected":8}] [1]'),t);
 assert.equal(result[0].expected,8);
 for(const reply of ['code [1]','[] [1]','[{"args":[],"expected":0}] [2]'])
   await assert.rejects(gen.suggest(model(reply),t));
});
