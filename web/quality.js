// Local, read-only review metrics. No repository code is executed.
const quality=(()=>{
  const functions=new Set(['FunctionDefinition','FunctionDeclaration','FunctionExpression',
    'ArrowFunction','MethodDeclaration','ConstructorDeclaration']);
  const decisions=new Set(['if','elif','while','for','except','catch','case','and','or']);
  function parser(file){
    const lang=languageIndex.language(file);
    if(lang==='Python')return LezerPython.parser;
    if(lang==='Java')return Languages.java;
    if(lang==='C++')return Languages.cpp;
    return Languages.javascript.configure({dialect:[lang==='TypeScript'?'ts':'',/x$/.test(file)?'jsx':''].join(' ').trim()});
  }

  function scan(file,source,start,rows,blocks){
    const offsets=[0],lines=source.split('\n');
    for(const l of lines)offsets.push(offsets.at(-1)+l.length+1);
    const line=pos=>{
      let a=0,b=offsets.length-1;
      while(a+1<b){const m=(a+b)>>1;if(offsets[m]<=pos)a=m;else b=m}
      return a;
    };
    const stack=[],ignored=new Set();
    parser(file).parse(source).iterate({
      enter(n){
        if(functions.has(n.name)){
          const first=line(n.from),last=line(n.to-1);
          stack.push({file,line:start+first,end:start+last,size:last-first+1,complexity:1,
            label:lines[first].trim().slice(0,100)});
        }
        const row=stack.at(-1);
        if(n.type.isError)for(const item of stack)item.invalid=true;
        if(/Comment|String/.test(n.name)){
          for(let i=line(n.from);i<=line(n.to-1);i++)if(!lines[i].trim()||i!==line(n.from)||!source.slice(offsets[i],n.from).trim())ignored.add(i);
        }
        if(!row)return;
        if(decisions.has(n.name)||n.name==='TernaryExpression'||
          (n.name==='ConditionalExpression'&&!file.endsWith('.py'))||
          (n.name==='LogicOp'&&['&&','||'].includes(source.slice(n.from,n.to))))row.complexity++;
      },
      leave(n){
        if(!functions.has(n.name))return;
        const row=stack.pop();
        if(!row.invalid)rows.push(row);
      }
    });
    blocks.push({file,start,lines,ignored});
  }

  // Intern trimmed lines so a five-line window never copies long source strings.
  function repeats(blocks){
    const ids=new Map(),first=new Map(),groups=[],flagged=new Set();
    let limited=false;
    for(const {file,start,lines,ignored} of blocks){
      const window=[];
      for(let i=0;i<lines.length;i++){
        const text=lines[i].trim();
        if(ignored.has(i)||!text||!/[\w]/.test(text))continue;
        if(!ids.has(text))ids.set(text,ids.size);
        window.push({id:ids.get(text),line:start+i});
        if(window.length<5)continue;
        const key=window.map(v=>v.id).join(',');
        const here={file,line:window.shift().line,end:start+i};
        const prior=first.get(key);
        if(!prior){
          if(first.size<100000)first.set(key,here);
          else limited=true;
          continue;
        }
        if(prior.file===file&&here.line<=prior.end)continue;
        const last=groups.at(-1);
        if(last&&last.a.file===prior.file&&last.b.file===file&&
          last.a.end>=prior.line&&last.b.end>=here.line&&
          last.a.end<prior.end&&last.b.end<here.end&&
          last.a.end-prior.end===last.b.end-here.end){
          last.a.end=prior.end;last.b.end=here.end;
        }else groups.push({a:{...prior},b:here});
        flagged.add(file);flagged.add(prior.file);
      }
    }
    return {groups,flagged,limited};
  }

  function analyze(data,includeTests=false){
    const tests=new Set(data.tests),rows=[],blocks=[];
    const files=Object.keys(data.imports).filter(f=>includeTests||!tests.has(f));
    const selected=new Set(files),covered=new Set();
    let skipped=0;
    if(data.code){
      for(const file of files){
        const text=data.code.get(file);
        if(typeof text==='string'){scan(file,text,1,rows,blocks);covered.add(file)}
      }
    }else{
      const ends=new Map();
      for(const s of data.symbols){
        if(!selected.has(s.file)||!s.context||!/^\s*(?:async\s+)?def\s/.test(s.context))continue;
        if(s.line<=(ends.get(s.file)||0))continue;
        if(s.contextTruncated||s.context.split('\n').length<s.end-s.line+1){skipped++;continue}
        const indent=s.context.match(/^[ \t]*/)[0];
        const source=s.context.split('\n').map(l=>l.startsWith(indent)?l.slice(indent.length):l).join('\n');
        scan(s.file,source,s.line,rows,blocks);
        ends.set(s.file,s.end);covered.add(s.file);
      }
    }
    const {groups,flagged,limited}=repeats(blocks);
    const modules=new Map(files.map(file=>[file,{file,count:0,total:0,peak:0,duplicate:flagged.has(file)}]));
    for(const row of rows){
      const m=modules.get(row.file);
      row.branchCost=Math.min(60,Math.max(0,row.complexity-5)*5);
      row.sizeCost=Math.min(25,Math.ceil(Math.max(0,row.size-30)/5)*5);
      row.loss=row.branchCost+row.sizeCost;
      m.count++;m.total+=row.loss;m.peak=Math.max(m.peak,row.complexity);
    }
    const scored=[...modules.values()].filter(m=>m.count);
    for(const m of scored)m.score=Math.round(100-m.total/m.count-(m.duplicate?15:0));
    scored.sort((a,b)=>a.score-b.score||b.peak-a.peak||a.file.localeCompare(b.file));
    rows.sort((a,b)=>b.loss-a.loss||b.complexity-a.complexity||b.size-a.size);
    const score=scored.length?Math.round(scored.reduce((n,m)=>n+m.score,0)/scored.length):null;
    return {score,scored,rows,groups,limited,files,covered:covered.size,skipped};
  }
  function advice(r){
    const notes=[];
    if(r.branchCost)notes.push('Cover each decision outcome with tests, then simplify nested conditions or extract a decision helper.');
    if(r.sizeCost)notes.push('Extract one cohesive step and check that output and side effects stay the same.');
    return notes.join(' ')||'Within both review thresholds. Check the boundary cases before changing behavior.';
  }
  async function suggest(model,result){
    const sources=result.rows.slice(0,4).map(r=>({location:r.file+':'+r.line+'–'+r.end,
      header:r.label,complexity:r.complexity,lines:r.size}));
    if(!model||!sources.length)throw Error('No evidence');
    return (await workspace.generate(model,'Prioritize two concrete maintainability checks based on the measured complexity and length. Cite source numbers. State uncertainties. Do not infer bugs or claim test results.',{sources})).answer;
  }
  return {analyze,advice,suggest};
})();
