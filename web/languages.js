const languageIndex = (() => {
  const js = ['.ts','.tsx','.js','.jsx','.mjs','.cjs','.mts','.cts'];
  function language(path){
    const ext=path.slice(path.lastIndexOf('.'));
    if(js.includes(ext))return /^\.[mc]?ts/.test(ext)?'TypeScript':'JavaScript';
    if(ext==='.java')return 'Java';
    if(/^\.(cpp|hpp|cc|cxx|h|hh|hxx)$/.test(ext))return 'C++';
    return ext==='.py'?'Python':null;
  }
  function relative(file,name){
    const parts=file.split('/');parts.pop();
    for(const piece of name.split('/')){
      if(piece==='..'){if(!parts.length)return null;parts.pop()}
      else if(piece && piece!=='.')parts.push(piece);
    }
    return parts.join('/');
  }
  function parse({path,text}){
    const lang=language(path);
    const parser=lang==='Java'?Languages.java:lang==='C++'?Languages.cpp:
      Languages.javascript.configure({dialect:[lang==='TypeScript'?'ts':'',/x$/.test(path)?'jsx':''].join(' ').trim()});
    const refs=[],symbols=[],stack=[],starts=new Set(),lines=[0];
    const line=pos=>{
      let a=0,b=lines.length;
      while(a<b){const mid=(a+b)>>1;if(lines[mid]<=pos)a=mid+1;else b=mid}
      return a;
    };
    for(let i=0;i<text.length;i++)if(text[i]==='\n')lines.push(i+1);
    const read=n=>text.slice(n.from,n.to);
    let errors=false,packageName='';
    const definitions=['ClassDeclaration','InterfaceDeclaration','MethodDeclaration','FunctionDeclaration','FunctionDefinition','ConstructorDeclaration'];
    parser.parse(text).iterate({
      enter(n){
        if(n.type.isError)errors=true;
        const type=n.name;
        if(type==='PackageDeclaration')packageName=read(n).replace(/^package\s+|;|\s/g,'');
        if(type==='ImportDeclaration'&&lang==='Java'){
          refs.push(read(n).replace(/^import\s+(static\s+)?|;|\s/g,''));
        }else if(['ImportDeclaration','ExportDeclaration','PreprocDirective'].includes(type)){
          const raw=n.node.getChild('String');
          if(raw&&(type!=='PreprocDirective'||/^#\s*include/.test(read(n))))refs.push(read(raw).slice(1,-1));
        }
        if(type==='CallExpression'||type==='MethodInvocation'){
          const fn=n.node.firstChild;
          if(!fn)return;
          const name=read(fn);
          if(['require','import'].includes(name)){
            const value=n.node.getChild('ArgList')?.getChild('String');
            if(value)refs.push(read(value).slice(1,-1));
          }
          const calls=stack.at(-1)?.calls;
          if(calls&&calls.length<20&&/^[\w.$]+$/.test(name))calls.push(name);
        }
        if(definitions.includes(type)||(type==='VariableDeclaration'&&n.node.getChild('ArrowFunction'))){
          const id=n.node.getChild('VariableDefinition')||n.node.getChild('PropertyDefinition')||
            n.node.getChild('Definition')||n.node.getChild('FunctionDeclarator')?.getChild('Identifier');
          if(!id)return;
          const item={name:[stack.at(-1)?.name,read(id)].filter(Boolean).join('.'),
            line:line(n.from),end:line(n.to-1),file:path,calls:[]};
          symbols.push(item);stack.push(item);starts.add(n.from);
          return;
        }
      },
      leave(n){
        if((definitions.includes(n.name)||n.name==='VariableDeclaration')&&starts.delete(n.from))stack.pop();
      }
    });
    return {lang,path,refs,symbols,errors,packageName};
  }
  function extend(graph,records){
    const parsed=records.map(parse),files=new Set(records.map(f=>f.path)),java=new Map();
    for(const f of parsed)if(f.lang==='Java'){
      const key=[f.packageName,f.path.split('/').pop().slice(0,-5)].filter(Boolean).join('.');
      java.set(key,f.path);
    }
    for(const f of parsed){
      const deps=new Set();
      for(const name of f.refs){
        let dep;
        if(f.lang==='Java'){
          const parts=name.split('.');
          while(parts.length&&!dep){dep=java.get(parts.join('.'));parts.pop()}
        }else{
          if(f.lang!=='C++'&&!name.startsWith('.'))continue;
          const key=relative(f.path,name);if(!key)continue;
          dep=f.lang==='C++'?[key,name].find(p=>files.has(p)):
            [key,...js.map(ext=>key+ext),...js.map(ext=>key+'/index'+ext),
             ...['.ts','.tsx'].map(ext=>key.replace(/\.js$/,ext))].find(p=>files.has(p));
        }
        if(dep&&dep!==f.path)deps.add(dep);
      }
      graph.imports[f.path]=[...deps].sort();
      graph.symbols.push(...f.symbols);
      if(f.errors)graph.warnings.push('Partial parse: '+f.path);
      if(/(^|\/)(__tests__|tests?)\/|[._-](test|spec)\.|Test\.java$|(^|\/)test_/i.test(f.path))graph.tests.push(f.path);
    }
    const incoming=new Map(Object.keys(graph.imports).map(f=>[f,0]));
    for(const deps of Object.values(graph.imports))for(const f of deps)incoming.set(f,incoming.get(f)+1);
    graph.selected=[...incoming.keys()].sort((a,b)=>incoming.get(b)-incoming.get(a)||a.localeCompare(b))[0];
    return graph;
  }
  return {language,extend};
})();
