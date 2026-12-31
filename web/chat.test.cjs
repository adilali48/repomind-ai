const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const code=['languages','search','analysis','chat'].map(n=>fs.readFileSync('web/'+n+'.js','utf8')).join('\n');
const chat=vm.runInNewContext(code+';repoChat');
const data={name:'shop',imports:{'core.py':[],'api.py':['core.py'],'test_api.py':['api.py']},
 tests:['test_api.py'],symbols:[
 {file:'core.py',name:'get_items',line:1,end:2,calls:[],context:'def get_items():\n    return []'},
 {file:'api.py',name:'order',line:4,end:6,calls:['get_items'],context:'def order():\n    return get_items()'}]};
const plan=(q,h=[])=>chat.plan(data,q,h,'api.py');
const answer=p=>chat.retrieve(data,p,'hybrid');
const first=plan('Where is get_items defined?');
const original=chat.turn(first,answer(first));
test('pronoun follows the first definition and cites callers',()=>{
 const p=plan('Who calls it?',[original]);
 assert.equal(p.file,'core.py');
 assert.match(answer(p).answer,/order \[2\]/);
 assert.equal(plan('ye kya karta hai?',[original]).topic,'get_items');
});
test('graph follow-up uses original file and evidence, independent of focus',()=>{
 const r=answer(plan('Which tests cover it?',[original]));
 assert.equal(r.sources[0].file,'core.py');
 assert.equal(r.sources[1].path.join('/'),'test_api.py/api.py/core.py');
 assert.equal(r.anchor.symbol,'get_items');
 assert.equal(answer(plan('Which tests cover get_items?')).sources[0].file,'core.py');
});
test('choose a previous source or reject missing and ambiguous numbers',()=>{
 assert.equal(answer(plan('Explain [2]',[original])).sources[0].symbol,'order');
 for(const q of ['Explain [0]','[1] [2]','[77]'])assert.ok(plan(q,[original]).error);
 assert.ok(plan('Explain [1]').error);
});
test('overview and file questions yield verifiable module evidence',()=>{
 assert.equal(answer(plan('Explain the project')).sources[0].symbol,'Module');
 assert.equal(answer(plan('What depends on core.py?')).sources[0].file,'core.py');
 assert.equal(answer(plan('Explain get_items in core.py')).sources[0].symbol,'get_items');
});
test('only three past questions reach the model and old answers are excluded',async()=>{
 const p=plan('What about its callers?',Array(9).fill({...original,answer:'UNTRUSTED_ANSWER'}));
 let input,closed=false;
 const model={create:async()=>({prompt:async raw=>{input=JSON.parse(raw);return 'See [1]'},destroy(){closed=true}})};
 const r=await chat.respond(model,p,answer(p));
 assert.equal(r.mode,'device');
 assert.equal(input.question.previousQuestions.length,3);
 assert.ok(!JSON.stringify(input).includes('UNTRUSTED_ANSWER'));
 assert.equal(input.evidence[0].id,1);
 assert.ok(closed);
});
test('no evidence bypasses generation and invalid citations fall back',async()=>{
 let n=0;
 const model={create:async()=>{n++;return {prompt:async()=>'Unknown [99]',destroy(){}}}};
 const empty=plan('unrelated lunar orbit');
 await chat.respond(model,empty,answer(empty));
 assert.equal(n,0);
 const result=await chat.respond(model,first,answer(first));
 assert.equal(result.answer,original.answer);
 assert.ok(result.warnings.length);
});
test('normalize Python server references and start new topics without old context',()=>{
 const t=chat.turn(first,{sources:[{symbol:'get_items',location:'core.py:1-2'}]});
 assert.equal(plan('Who calls it?',[t]).file,'core.py');
 assert.equal(plan('Where is order defined?',[t]).previous.length,0);
});
