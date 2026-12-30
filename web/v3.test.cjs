const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const src=['parsers','languages','search','analysis','github','tasks'].map(f=>fs.readFileSync('web/'+f+'.js','utf8')).join('\n');
let requested='';
const {languageIndex:lang,workspace:w,githubImport:api,tasks,taskContext}=vm.runInNewContext(src+'\n({languageIndex,workspace,githubImport,tasks,taskContext})',{
  AbortSignal,fetch:async url=>{
    requested=url;
    return Response.json(url.includes('/pulls/')?[{filename:'api.js'}]:{files:[{filename:'foo.ts'}]});
  }
});
const analyze=files=>lang.extend({imports:{},tests:[],warnings:[],symbols:[]},
  Object.entries(files).map(([path,text])=>({path,text})));
const graph=analyze({
 'src/core.ts':'export function price(x:number):number { return x*2; }',
 'src/app.js':'import {price} from "./core"; export const total = () => price(2);',
 'tests/app.test.js':'const api=require("../src/app");'
});
test('TypeScript and JavaScript imports, callers and test reachability',()=>{
 assert.deepEqual([...graph.imports['src/app.js']],['src/core.ts']);
 assert.equal(graph.tests[0],'tests/app.test.js');
 assert.equal(w.profile(graph).score,100);
 assert.match(w.answer(graph,'Who calls price?').answer,/total/);
 assert.equal(graph.warnings.length,0);
});
test('Java packages and explicit imports',()=>{
 const g=analyze({'src/a/Service.java':'package a; class Service {}',
  'src/b/MainTest.java':'package b; import a.Service; class MainTest { void check(){} }'});
 assert.equal(g.imports['src/b/MainTest.java'][0],'src/a/Service.java');
 assert.ok(g.symbols.some(s=>s.name==='MainTest.check'));
 assert.equal(g.tests.length,1);
});
test('C++ quoted local headers',()=>{
 const g=analyze({'src/lib.h':'int read();','src/main.cpp':'#include "lib.h"\nint main(){return read();}'});
 assert.equal(g.imports['src/main.cpp'][0],'src/lib.h');
 assert.ok(g.symbols.some(s=>s.name==='main'));
});
test('scenario merges overlapping paths, handles cycles and changed tests',()=>{
 const data={imports:{a:['b'],b:['a'],test:['b','a']},tests:['test']};
 const result=w.simulate(data,['a','b']);
 assert.equal(result.affected.length,1);
 assert.equal(result.tests.length,1);
 assert.equal(result.paths.get('test').length,2);
 assert.equal(w.simulate(data,['test']).tests[0],'test');
});
test('AI fallback guard rejects invented reference IDs',async()=>{
 let closed=false;
 const model={create:async()=>({prompt:async()=>'Incorrect [12]',destroy:()=>{closed=true}})};
 await assert.rejects(w.generate(model,'price',w.answer(graph,'price')),/Invalid/);
 assert.ok(closed);
});
test('guide, interview evidence and Markdown output identify selected source',()=>{
 assert.match(w.guide(graph),/src\/core.ts/);
 assert.match(w.report(graph,['src/core.ts']),/tests\/app.test.js/);
 assert.match(w.answer(graph,'explain the project').answer,/TypeScript/);
});
test('PR and branch lookup use fixed GitHub paths and reject malformed input',async()=>{
 const sha='a'.repeat(40);
 assert.equal((await api.changes('owner/repo',sha,'#8')).files.length,1);
 assert.match(requested,/pulls\/8\/files/);
 assert.equal((await api.changes('owner/repo',sha,'feature/x')).files[0].filename,'foo.ts');
 assert.match(requested,/feature%2Fx/);
 await assert.rejects(api.changes('owner/repo',sha,'../test'));
});
test('all seven task briefs start with the selected source',()=>{
 assert.equal(Object.keys(tasks).length,7);
 for(const role of Object.keys(tasks)){
   const r=taskContext(graph,'src/core.ts',role);
   assert.ok(r.prompt.includes(tasks[role]));
   assert.equal(r.sources[0].location,'src/core.ts');
   assert.ok(r.sources.some(s=>s.location==='tests/app.test.js'));
 }
});
