const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const src=['languages','analysis','docs'].map(f=>fs.readFileSync('web/'+f+'.js','utf8')).join('\n');
const docs=vm.runInNewContext(src+'\ndocumentation');
const file='cost.py';
const symbol={file,name:'total',line:2,end:4,calls:['sum'],context:'def total(values):\n    """Sum prices."""\n    return sum(values)'};
const d={name:'acme/cart',sha:'b'.repeat(40),imports:{'test_cart.py':['cart.py'],'cart.py':[file],[file]:[]},
  symbols:[symbol],tests:['test_cart.py'],warnings:[]};
test('README pins links and includes indirect tests',()=>{
 const draft=docs.build(d,file,'readme');
 assert.equal(draft.name,'README-draft.md');
 assert.ok(draft.text.includes('/blob/'+d.sha+'/cost.py#L2-L4'));
 assert.match(draft.text,/test_cart\.py/);
});
test('definition reference includes docstrings and declarations without copying body',()=>{
 const {text}=docs.build(d,file,'api');
 assert.match(text,/Sum prices/);
 assert.match(text,/def total\(values\)/);
 assert.doesNotMatch(text,/return sum/);
 assert.doesNotMatch(docs.build({...d,symbols:[{...symbol,context:undefined}]},file,'api').text,/Sum prices|Declaration/);
});
test('architecture maps importers to dependencies in the right direction',()=>{
 const {text}=docs.build(d,'cart.py','architecture');
 assert.match(text,/M0\["test_cart.py"\]\n  M1\["cart.py"\]\n  M0 --> M1/);
 assert.match(text,/M1 --> M2/);
 assert.match(text,/## Test paths/);
});
test('disconnected metadata has no invented edges or symbols',()=>{
 const empty={...d,sha:null,imports:{[file]:[]},tests:[],symbols:[]};
 assert.doesNotMatch(docs.build(empty,file,'architecture').text,/mermaid|github.com/);
 assert.match(docs.build(empty,file,'api').text,/No definitions/);
});
test('filenames cannot add diagram statements or break GitHub link targets',()=>{
 const path='x)\nclick M0 "bad".ts';
 const repo={...d,imports:{[path]:[file],[file]:[]},tests:[]};
 const {text}=docs.build(repo,file,'architecture');
 assert.doesNotMatch(text,/\nclick M0/);
 assert.match(text,/%29%0A/);
});
test('TypeScript source produces a declaration without its implementation',()=>{
 const path='cart.ts';
 const repo={...d,imports:{[path]:[]},tests:[],symbols:[{file:path,line:1,end:1,name:'cost'}],
   code:new Map([[path,'export function cost(x:number){return x*2}']])};
 const {text}=docs.build(repo,path,'api');
 assert.match(text,/cost\(x:number\)/);
 assert.doesNotMatch(text,/return x/);
});
test('optional summary validates references and escapes Markdown',async()=>{
 const draft=docs.build(d,file,'api');
 const model=reply=>({create:async()=>({prompt:async()=>reply,destroy(){}})});
 await assert.rejects(docs.enhance(model('wrong [3]'),draft));
 const text=await docs.enhance(model('See [2] <img>'),draft);
 assert.doesNotMatch(text,/<img>/);
 assert.match(text,/On-device summary/);
 assert.match(text,/cost.py:2–4/);
});
