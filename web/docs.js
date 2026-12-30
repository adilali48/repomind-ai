// Repository strings are untrusted Markdown. Keep names inside inline code
// and restrict diagram syntax to generated identifiers and plain path labels.
const documentation=(()=>{
  const code=value=>'`'+String(value).replace(/[\r\n\u2028\u2029]+/g,' ').replaceAll('`','ˋ')+'`';
  const prose=value=>String(value).replace(/\s+/g,' ').trim().replace(/[\\`*_{}[\]()#+!<>|~&]/g,'\\$&');
  const list=(values,empty)=>values.length?values.map(v=>'- '+v).join('\n'):empty;
  function reference(d,path,s){
    const label=code(path+(s?':'+s.line+'–'+s.end:''));
    if(!/^[\w-]+\/[\w.-]+$/.test(d.name)||!d.sha||!/^[a-f0-9]{40}$/i.test(d.sha))return label;
    const encoded=path.split('/').map(p=>encodeURIComponent(p).replaceAll('(','%28').replaceAll(')','%29')).join('/');
    return '['+label+'](https://github.com/'+d.name+'/blob/'+d.sha+'/'+encoded+
      (s?'#L'+s.line+'-L'+s.end:'')+')';
  }

  function diagram(edges){
    const ids=new Map(),lines=['```mermaid','flowchart TD'];
    function node(file){
      if(!ids.has(file)){
        const id='M'+ids.size;
        ids.set(file,id);
        lines.push('  '+id+'["'+file.replace(/[^a-zA-Z0-9_./ -]/g,'_')+'"]');
      }
      return ids.get(file);
    }
    for(const [a,b] of edges)lines.push('  '+node(a)+' --> '+node(b));
    return lines.concat('```').join('\n');
  }

  function build(d,file,kind){
    const facts=workspace.profile(d),impact=workspace.simulate(d,[file]);
    const ref=(f,s)=>reference(d,f,s);
    const symbols=d.symbols.filter(s=>s.file===file);
    const lines=d.code?.get(file)?.split('\n');
    const excerpt=s=>lines?lines.slice(s.line-1,s.end).join('\n'):s.context||'';
    const inbound=facts.files.filter(f=>d.imports[f].includes(file));
    const deps=d.imports[file];
    const parts=[],name={readme:'README-draft.md',api:'API.md',architecture:'ARCHITECTURE.md'}[kind];
    const snapshot=d.sha?'Revision '+code(d.sha):'Local snapshot';
    const top=facts.hubs.slice(0,6);
    if(kind==='readme'){
      parts.push('# '+prose(d.name),snapshot,
        facts.files.length+' indexed modules across '+facts.languages.join(', ')+
        ' contain '+d.symbols.length+' definitions and '+d.tests.length+' test files.',
        '## Where to start',
        list(top.map(([f,n])=>ref(f)+' · '+n+' direct importer'+(n===1?'':'s')),
          'No internal imports were resolved. Start with '+ref(file)+'.'),
        '## Inside '+ref(file),
        list(symbols.slice(0,12).map(s=>code(s.name)+' · '+ref(file,s)),'No definitions indexed.'),
        '## Testing',
        'Tests connected to '+ref(file)+' by static imports',
        list(impact.tests.map(f=>ref(f)),'No matching tests found. Check the project test configuration.'));
    }else if(kind==='api'){
      parts.push('# Definition reference · '+ref(file),snapshot);
      if(!symbols.length)parts.push('No definitions indexed for this module.');
      for(const s of symbols){
        const source=excerpt(s);
        const doc=file.endsWith('.py')&&source.match(/^\s*(?:(?:async\s+)?def|class)\s+[^\n]+:\s*\n\s*(?:"""([\s\S]*?)"""|'''([\s\S]*?)''')/);
        parts.push('## '+code(s.name),ref(file,s));
        if(doc)parts.push(prose((doc[1]||doc[2]||'').slice(0,500)));
        const header=source.split('\n')[0].trim();
        if(file.endsWith('.py')&&/^(?:async )?(?:def|class) .+:$/.test(header))
          parts.push('Declaration · '+code(header));
        else if(!file.endsWith('.py')&&header.includes('(')){
          const signature=header.split(/\{|=>/)[0].trim();
          if(signature.endsWith(')'))parts.push('Declaration · '+code(signature));
        }
        const calls=[...new Set(s.calls||[])];
        if(calls.length)parts.push('Indexed calls · '+calls.map(code).join(', '));
      }
    }else if(kind==='architecture'){
      parts.push('# Architecture · '+prose(d.name),snapshot,
        '## Dependencies around '+ref(file),
        'Imports · '+(deps.map(f=>ref(f)).join(', ')||'None resolved'),
        'Imported by · '+(inbound.map(f=>ref(f)).join(', ')||'None resolved'));
      const edges=[...inbound.slice(0,4).map(f=>[f,file]),...deps.slice(0,4).map(f=>[file,f])];
      if(edges.length)parts.push('Arrows point from importer to dependency. Up to four neighbors per direction are shown. Labels are simplified.',diagram(edges));
      parts.push('## Test paths',
        list(impact.tests.filter(t=>t!==file).slice(0,10).map(t=>
          [...impact.paths.get(t)].reverse().map(f=>ref(f)).join(' → ')),'No other indexed tests reach this file.'),
        '## Repository map',
        list(facts.files.map(f=>ref(f)+' → '+(d.imports[f].map(code).join(', ')||'no resolved imports')),'No modules.'));
    }else throw Error('Unknown document');
    parts.push('## Scope','Static analysis can miss dynamic imports and runtime calls. Verify the draft before publishing.');
    if(d.warnings.length)parts.push(list(d.warnings.map(code)));
    const sources=[{location:file,imports:deps.slice(0,12),importers:inbound.slice(0,12),
      definitions:symbols.slice(0,10).map(s=>s.name)}];
    for(const s of symbols.slice(0,3)){
      const snippet=excerpt(s).slice(0,800);
      if(snippet)sources.push({location:file+':'+s.line+'–'+s.end,symbol:s.name,snippet});
    }
    return {name,kind,text:parts.join('\n\n')+'\n',sources};
  }

  async function enhance(model,draft){
    if(!model)throw Error('Model unavailable');
    const result=await workspace.generate(model,
      'Write a short plain-language '+draft.kind+' overview of this module. Cite every observation with [1] or the matching source number. Avoid setup commands and unsupported claims.',draft);
    const notes=prose(result.answer.replace(/^On-device AI · /,''));
    const refs=draft.sources.map((s,i)=>'- '+code('['+(i+1)+']')+' '+code(s.location));
    return draft.text+'\n## On-device summary for review\n\n'+notes+'\n\n'+refs.join('\n')+'\n';
  }
  return {build,enhance};
})();
