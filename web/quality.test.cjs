const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const src=['python','parsers','languages','analysis','quality'].map(f=>fs.readFileSync('web/'+f+'.js','utf8')).join('\n');
const q=vm.runInNewContext(src+';quality');
const data=files=>({code:new Map(Object.entries(files)),imports:Object.fromEntries(Object.keys(files).map(f=>[f,[]])),tests:[]});

test('count Python decisions without text, comments or nested branches',()=>{
 const r=q.analyze(data({'main.py':`def outer(x):
    """if for while"""
    def inner(y):
        if y and y > 2: return y
    # if while
    return inner(x) if x else 0
`}));
 assert.equal(r.rows.length,2);
 assert.equal(r.rows.find(row=>row.line===1).complexity,2);
 assert.equal(r.rows.find(row=>row.line===3).complexity,3);
});
test('parse branches in JavaScript, TypeScript, Java and C++',()=>{
 const body='{if(x && y)return 1;return x?y:z;}';
 const r=q.analyze(data({'a.js':'const f=(x)=>'+body,'b.ts':'function f(x:number)'+body,
   'c.java':'class C { int f(int x)'+body+' }','d.cpp':'int f(int x)'+body}));
 assert.equal(r.rows.length,4);
 assert.ok(r.rows.every(row=>row.complexity===4));
});
test('five eligible repeated lines across files cost 15 per file and adjacent matches merge',()=>{
 const body='a=1\nb=2\nc=3\nd=4\ne=5\nreturn e';
 const r=q.analyze(data({'one.py':'def f():\n    '+body.replaceAll('\n','\n    '),
   'two.py':'def g():\n  # skip\n  '+body.replaceAll('\n','\n  ')}));
 assert.equal(r.score,85);
 assert.equal(r.groups.length,1);
 assert.equal(r.groups[0].a.line,2);
 assert.equal(r.groups[0].b.end,8);
});
test('overlap alone cannot create a duplicate',()=>{
 const r=q.analyze(data({'f.py':'def f():\n'+'    a=1\n'.repeat(6)}));
 assert.equal(r.groups.length,0);
});
test('complexity and length penalties are bounded and file scores are averaged',()=>{
 const r=q.analyze(data({'long.py':'def f(x):\n'+'    if x: return 1\n'.repeat(60),'short.py':'def g(): return 1'}));
 assert.equal(r.rows[0].branchCost,60);
 assert.equal(r.rows[0].sizeCost,25);
 assert.equal(r.scored[0].score,0);
 assert.equal(r.score,50);
});
test('test inclusion changes the denominator without mutating data',()=>{
 const d=data({'test_a.py':'def check(): return 2'});
 d.tests=['test_a.py'];
 assert.equal(q.analyze(d).score,null);
 assert.equal(q.analyze(d,true).score,100);
 assert.equal(q.analyze(d).rows.length,0);
});
test('partial exports skip missing and truncated definitions and retain method offsets',()=>{
 const d={imports:{'a.py':[]},tests:[],symbols:[{file:'a.py',line:1,end:2}]};
 assert.equal(q.analyze(d).score,null);
 d.symbols.push({file:'a.py',context:'    def a(self):\n        return 1',line:11,end:12},
   {file:'a.py',context:'def b(): pass',line:14,end:14,contextTruncated:true});
 const r=q.analyze(d);
 assert.equal(r.rows.length,1);
 assert.equal(r.rows[0].line,11);
 assert.equal(r.skipped,1);
});
test('quality model rejects unsupported references',async()=>{
 const r=q.analyze(data({'a.py':'def f(): return 2'}));
 const model=answer=>({create:async()=>({prompt:async()=>answer,destroy(){}})});
 await assert.rejects(q.suggest(model('wrong [2]'),r));
 assert.match(await q.suggest(model('Check output [1]'),r),/Check output/);
});
