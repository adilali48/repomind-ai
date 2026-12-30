const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const code=['languages','risk'].map(n=>fs.readFileSync('web/'+n+'.js','utf8')).join('\n');
const load=fetch=>vm.runInNewContext(code+';risk',{fetch,AbortSignal});
const risk=load();
const files=['a.py','b.py','c.py','d.py','e.py'];
const fixture=()=>Array.from({length:20},(_,i)=>({files:i?[files[i%2]]:files,fix:i%2===1}));

test('replay real RepoMind history and distinguish edits from fixes',()=>{
 const history=require('./history.json').map(c=>({...c,fix:risk.hint(c.title)}));
 const paths=[...new Set(history.flatMap(c=>c.files))];
 const r=risk.rank(history,paths,'change');
 assert.equal(r.rows[0].file,'dashboard.py');
 assert.equal(r.metrics.cut,13);
 assert.equal(r.metrics.total,6);
 assert.equal(r.metrics.selected,24);
 assert.equal(r.metrics.hits,5);
 assert.equal(r.metrics.baseline,6);
 assert.equal(risk.rank(history,paths,'fix').weights,null);
});
test('changing a target never changes its features or earlier observations',()=>{
 const h=fixture(),a=risk.examples(h);
 h[14]={files:['e.py','new.py'],fix:true};
 const b=risk.examples(h);
 assert.deepEqual(a.batches.slice(0,14),b.batches.slice(0,14));
 assert.deepEqual(a.batches[14].map(r=>r.x),b.batches[14].map(r=>r.x));
 assert.ok(!b.batches[14].some(r=>r.file==='new.py'));
 assert.ok(b.batches[15].some(r=>r.file==='new.py'));
});
test('train on repeated synthetic fixes and evaluate later commits',()=>{
 const r=risk.rank(fixture(),files,'fix');
 assert.equal(r.rows[0].file,'b.py');
 assert.equal(r.metrics.total,3);
 assert.equal(r.metrics.hits,3);
 assert.equal(r.weights.length,5);
 assert.ok(r.weights.every(Number.isFinite));
});
test('short, all-positive and unlabeled histories cannot train a classifier',()=>{
 for(const h of [fixture().slice(0,4),fixture().map(c=>({...c,fix:false})),fixture().map(()=>({files,fix:true}))]){
  const r=risk.rank(h,files,'fix');
  assert.equal(r.weights,null);
  assert.equal(r.metrics,null);
 }
});
test('removed, unseen and unindexed files are omitted from final ranks',()=>{
 const h=fixture();
 h.push({files:['b.py'],removed:['b.py'],fix:false});
 const r=risk.rank(h,['a.py','b.py','absent.py'],'change');
 assert.equal(r.missing,2);
 assert.equal(r.rows[0].file,'a.py');
});
test('title labels use word boundaries',()=>{
 assert.ok(risk.hint('fix(parser): quoted values'));
 assert.ok(risk.hint('Bugfix for amounts'));
 assert.equal(risk.hint('prefix updates'),false);
});
test('read pinned first parents oldest first and filter unsupported files',async()=>{
 const head='a'.repeat(40),prev='b'.repeat(40);
 const api=load(async url=>{
  const sha=url.split('/').pop();
  return Response.json({sha,commit:{message:sha===head?'fix: case\nnotes':'start'},
    parents:sha===head?[{sha:prev},{sha:'other'}]:[],
    files:[{filename:'README.md'},{filename:'a.py',previous_filename:'z.py'}]});
 });
 const history=await api.load({name:'owner/repo',sha:head},new AbortController().signal,()=>{});
 assert.equal(history.length,2);
 assert.equal(history[0].sha,prev);
 assert.equal(history[1].title,'fix: case');
 assert.deepEqual([...history[0].files],['a.py']);
 assert.deepEqual([...history[0].removed],['z.py']);
});
test('API errors and truncated commits stop the scan',async()=>{
 const sha='c'.repeat(40);
 for(const res of [new Response(null,{status:403}),Response.json({sha,parents:[],files:Array(300).fill({})})]){
  await assert.rejects(load(async()=>res).load({name:'a/b',sha},new AbortController().signal,()=>{}));
 }
});
