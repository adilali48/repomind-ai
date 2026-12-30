// Parse downloaded code as data only. This file runs in the browser and in Node tests.
const githubImport = (() => {
  function repository(value) {
    const match = /^(?:https:\/\/)?github\.com\/([a-z0-9][a-z0-9-]{0,38})\/([a-z0-9_.-]{1,104})\/?(?:[?#].*)?$/i.exec(value.trim());
    if (!match) throw Error("Paste a GitHub repository URL such as https://github.com/owner/repo");
    const name = match[2].replace(/\.git$/i, "");
    if (!name || /^\.+$/.test(name) || name.length > 100) throw Error("Invalid repository name.");
    return match[1] + "/" + name;
  }

  async function request(url, signal) {
    const response = await fetch(url, {signal, credentials:"omit", referrerPolicy:"no-referrer"});
    if (response.ok) return response;
    if (response.status === 403 || response.status === 429)
      throw Error("GitHub denied access or rate-limited this request. Try again later.");
    if (response.status === 404) throw Error("Repository or file unavailable. Check the public repository URL.");
    if (response.status === 409) throw Error("GitHub reports an empty repository.");
    throw Error("GitHub returned HTTP " + response.status + ". Please retry.");
  }

  function moduleName(path) {
    return path.replace(/^src\//,"").replace(/\.py$/,"").replace(/\/__init__$/,"").replaceAll("/",".");
  }

  function parse(path, text) {
    const lines=[0], symbols=[], stack=[], targets=new Set();
    for(let i=0;i<text.length;i++) if(text[i]==="\n") lines.push(i+1);
    function line(pos) {
      let l=0,r=lines.length;
      while(l<r){const mid=(l+r)>>1; if(lines[mid]<=pos) l=mid+1; else r=mid}
      return l;
    }
    const parts=moduleName(path).split(".");
    if(!path.endsWith("/__init__.py")) parts.pop();
    const read=n=>text.slice(n.from,n.to);
    let errors=false;
    LezerPython.parser.parse(text).iterate({
      enter(ref) {
        if(ref.type.isError) errors=true;
        if(ref.name==="ImportStatement") {
          const tokens=[];
          for(let child=ref.node.firstChild;child;child=child.nextSibling)
            if(["VariableName",".","Ellipsis","from","import","as",","].includes(child.name))tokens.push(read(child));
          const sep=tokens.indexOf("import");
          if(sep<0)return;
          let base="";
          if(tokens[0]==="from"){
            const prefix=tokens.slice(1,sep).join("");
            const level=prefix.match(/^\.+/)?.[0].length||0;
            if(level>parts.length)return;
            base=level?[...parts.slice(0,parts.length-level+1),prefix.slice(level)].filter(Boolean).join("."):prefix;
            if(base)targets.add(base);
          }
          for(const clause of tokens.slice(sep+1).join(" ").split(",")){
            const name=clause.split(/\bas\b/)[0].replaceAll(" ","");
            if(name)targets.add(base?base+"."+name:name);
          }
        }
        if(["FunctionDefinition","ClassDefinition"].includes(ref.name)){
          const id=ref.node.getChild("VariableName");
          const symbol={name:[stack.at(-1)?.name,id?read(id):"?"].filter(Boolean).join("."),
                        line:line(ref.from),end:line(ref.to-1),file:path,calls:[]};
          stack.push(symbol);
          if(id)symbols.push(symbol);
        }
        if(ref.name==="CallExpression" && stack.length){
          const calls=stack.at(-1).calls,callee=ref.node.firstChild;
          if(callee && calls.length<20 && /^[\w.]+$/.test(read(callee)))calls.push(read(callee));
        }
      },
      leave(ref){if(["FunctionDefinition","ClassDefinition"].includes(ref.name))stack.pop()}
    });
    return {targets,symbols,errors};
  }

  function analyze(records) {
    const index=new Map(), imports={}, symbols=[], warnings=[], tests=[];
    for(const {path} of records){
      const key=moduleName(path);
      if(index.has(key))warnings.push("Ambiguous module: "+key);
      index.set(key,path);
    }
    const incoming=new Map(records.map(r=>[r.path,0]));
    for(const {path,text} of records){
      const result=parse(path,text);
      if(result.errors)warnings.push("Partial parse: "+path);
      for(const symbol of result.symbols)symbols.push(symbol);
      if(/(^|\/)test_[^/]*\.py$|_test\.py$/.test(path))tests.push(path);
      const deps=new Set();
      for(const target of result.targets){
        const names=target.split(".");
        while(names.length){
          const file=index.get(names.join("."));
          if(file&&file!==path)deps.add(file);
          names.pop();
        }
      }
      imports[path]=[...deps].sort();
      for(const dep of deps)incoming.set(dep,incoming.get(dep)+1);
    }
    const selected=[...incoming.keys()].sort((a,b)=>incoming.get(b)-incoming.get(a)||a.localeCompare(b))[0];
    return {imports,symbols,warnings,tests,selected,live:false};
  }

  async function load(name,signal,progress) {
    const api="https://api.github.com/repos/"+name;
    progress("Reading the default branch…");
    const commits=await (await request(api+"/commits?per_page=1",signal)).json();
    const sha=commits[0]?.sha,tree=commits[0]?.commit?.tree?.sha;
    if(!/^[a-f0-9]{40,64}$/.test(sha)||!/^[a-f0-9]{40,64}$/.test(tree))throw Error("Missing revision.");
    const result=await (await request(api+"/git/trees/"+tree+"?recursive=1",signal)).json();
    if(result.truncated)throw Error("This tree is too large for a complete browser analysis.");
    const files=result.tree.filter(r=>r.type==="blob" && ["100644","100755"].includes(r.mode));
    const counts=new Map();
    for(const {path} of files){
      const ext=path.match(/\.([a-zA-Z0-9]{1,12})$/)?.[1].toLowerCase()||"other";
      counts.set(ext,(counts.get(ext)||0)+1);
    }
    const summary={name,sha,total:files.length,types:[...counts].sort((a,b)=>b[1]-a[1]).slice(0,6),
      folders:[...new Set(files.filter(f=>f.path.includes("/")).map(f=>f.path.split("/")[0]))].slice(0,10)};
    const candidates=files.filter(f=>languageIndex.language(f.path)&&!/(^|\/)(node_modules|vendor|target|coverage)\/|\.min\.js$|^web\/(python|parsers)\.js$/.test(f.path)&&!/(^|\/)(\.[^/]*|venv|__pycache__|node_modules|build|dist)\//.test(f.path));
    const records=candidates.filter(f=>!f.path.endsWith(".py")||/^(?:[\p{L}_][\p{L}\p{N}_]*\/)*[\p{L}_][\p{L}\p{N}_]*\.py$/u.test(f.path));
    if(!records.length)return {summary,reason:"No supported source modules found."};
    if(records.length>350||records.some(r=>r.size>512*1024)||records.reduce((n,r)=>n+r.size,0)>8*1024*1024)
      return {summary,reason:"Browser limit exceeded (350 modules, 512 KiB each, 8 MiB total). Use the local Python analyzer."};
    let next=0,done=0;
    async function worker(){
      while(next<records.length){
        const r=records[next++];
        const url="https://raw.githubusercontent.com/"+name+"/"+sha+"/"+r.path.split("/").map(encodeURIComponent).join("/");
        const bytes=await (await request(url,signal)).arrayBuffer();
        if(bytes.byteLength!==r.size)throw Error("Incomplete source download for "+r.path);
        r.text=new TextDecoder().decode(bytes);
        progress("Reading source files · "+(++done)+" / "+records.length);
      }
    }
    await Promise.all(Array.from({length:Math.min(6,records.length)},worker));
    if(signal.aborted)throw Error("Cancelled");
    const graph=languageIndex.extend(analyze(records.filter(f=>f.path.endsWith(".py"))),
      records.filter(f=>!f.path.endsWith(".py")));
    graph.code=new Map(records.map(r=>[r.path,r.text]));
    if(candidates.length!==records.length)graph.warnings.push((candidates.length-records.length)+" paths skipped due to module naming.");
    return {...graph,name,sha,summary};
  }
  async function changes(name,sha,value){
    const api="https://api.github.com/repos/"+name;
    const pr=/^#([1-9][0-9]*)$/.exec(value);
    if(!pr&&(!/^[\w.-]+(?:\/[\w.-]+)*$/.test(value)||value.includes('..')||value==='.'||value.length>160))
      throw Error('Enter a PR number like #12 or a branch name.');
    const url=pr?api+'/pulls/'+pr[1]+'/files?per_page=100':api+'/compare/'+sha+'...'+encodeURIComponent(value);
    const response=await request(url,AbortSignal.timeout(20000));
    const payload=await response.json();
    const files=pr?payload:payload.files;
    if(!Array.isArray(files))throw Error('Changed files unavailable.');
    return {files,limited:files.length>=(pr?100:300),label:pr?'PR '+value:'Changes from '+sha.slice(0,7)+' to '+value};
  }
  return {repository,load,analyze,changes};
})();
