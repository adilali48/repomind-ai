const fs = require("node:fs");
const vm = require("node:vm");
const test = require("node:test");
const assert = require("node:assert/strict");
const code = ["web/python.js","web/parsers.js","web/languages.js", "web/github.js"].map(p => fs.readFileSync(p,"utf8")).join("\n");
function importer(fetch) {
  return vm.runInNewContext(code+"\ngithubImport", {fetch, TextDecoder});
}
const api=importer();
test("accepts GitHub HTTPS and clone URLs only",()=>{
  assert.equal(api.repository(" https://github.com/user/Repo.git "), "user/Repo");
  assert.equal(api.repository("github.com/user/Repo/?tab=readme"), "user/Repo");
  for(const s of ["https://github.com.evil.com/u/r","https://github.com/u/..","https://user@github.com/u/r","github.com/u/r/blob/main","file:///tmp/code"])
    assert.throws(()=>api.repository(s));
});
test("resolves relative and src imports without running code",()=>{
  const result=api.analyze([
    {path:"src/pkg/core.py",text:"raise RuntimeError()\n"},
    {path:"src/pkg/util.py",text:"from . import core as c\n"},
    {path:"tests/test_run.py",text:"from pkg import (util, core as c)\nasync def check(): c.run()\n"}
  ]);
  assert.deepEqual([...result.imports["src/pkg/util.py"]],["src/pkg/core.py"]);
  assert.equal(result.imports["tests/test_run.py"].length,2);
  assert.equal(result.symbols[0].name,"check");
  assert.equal(result.tests[0],"tests/test_run.py");
});
test("real RepoMind sources resolve analysis and test imports",()=>{
  const files=["ask.py","repomind.py","git_impact.py","tests/test_ask.py"];
  const r=api.analyze(files.map(path=>({path,text:fs.readFileSync(path,"utf8")})));
  assert.equal(r.imports["ask.py"][0],"repomind.py");
  assert.equal(r.imports["tests/test_ask.py"][0],"ask.py");
  assert.ok(r.symbols.some(s=>s.name==="Assistant.ask"));
  assert.equal(r.warnings.length,0);
});
const sha="a".repeat(40),tree="b".repeat(40);
function mock(entries,raw){
  const requests=[];
  const client=importer(async(url,options)=>{
    requests.push(url);
    assert.equal(options.credentials,"omit");
    if(url.endsWith("/commits?per_page=1"))return Response.json([{sha,commit:{tree:{sha:tree}}}]);
    if(url.endsWith(tree+"?recursive=1"))return Response.json({tree:entries});
    return new Response(raw);
  });
  return {requests,load:()=>client.load("org/project",new AbortController().signal,()=>{})};
}
const blob={mode:"100644",type:"blob",path:"app.py",size:4};
test("pins the source revision and ignores symlinks",async()=>{
  const m=mock([blob,{...blob,path:"link.py",mode:"120000"}],"pass");
  const r=await m.load();
  assert.equal(m.requests.length,3);
  assert.equal(m.requests[2],"https://raw.githubusercontent.com/org/project/"+sha+"/app.py");
  assert.equal(r.selected,"app.py");
});
test("large and unsupported repositories stop at the summary",async()=>{
  for(const entry of [{...blob,size:600000},{...blob,path:"readme.md"}]){
    const m=mock([entry]);
    assert.ok((await m.load()).reason);
    assert.equal(m.requests.length,2);
  }
});
test("rejects incomplete downloads and unavailable repos",async()=>{
  await assert.rejects(mock([blob],"").load(),/Incomplete/);
  const unavailable=importer(async()=>new Response(null,{status:404}));
  await assert.rejects(unavailable.load("a/b",null,()=>{}),/unavailable/);
});
