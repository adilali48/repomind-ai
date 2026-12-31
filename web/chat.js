// Only current-turn sources are eligible for citation. Prior questions help
// resolve follow-ups, but prior model answers are never treated as evidence.
const repoChat=(()=>{
  function plan(data,question,turns,root){
    const previous=turns.at(-1);
    const refs=[...question.matchAll(/\[(\d+)\]/g)];
    if(refs.length>1)return {error:'Choose one reference from the previous answer.'};
    const follow=/\b(it|its|that|this|those|these|they|them|above|same|uska|isko|iska|isse|isey|ye|yeh|iski|iss)\b|^(and |why\??$|explain more|what about|aur )/i.test(question);
    const paths=new Set(question.split(/[\s`'"(),]+/).map(w=>w.replace(/[?!.,]+$/,'')));
    const explicit=Object.keys(data.imports).find(f=>paths.has(f));
    const identifiers=new Set(question.match(/[\w$]+(?:\.[\w$]+)*/g)||[]);
    const named=data.symbols.find(s=>(!explicit||explicit===s.file)&&identifiers.has(s.name)&&!['test','run','main','get','it','this'].includes(s.name));
    const anchor=refs.length?previous?.sources[Number(refs[0][1])-1]:
      follow&&!explicit&&!named?previous?.anchor:null;
    if(refs.length&&!anchor)return {error:'That reference is missing. Choose a number from the last answer.'};
    const graph=/\b(impact|affects?|affected|depends|dependents|imports|what if|which tests|test coverage|tests? cover|tests? run|kon se tests)\b/i.test(question);
    const file=anchor?.file||explicit||named?.file||root;
    const query=question.replace(/\[\d+\]/g,'').trim();
    const topic=anchor?.symbol&&anchor.symbol!=='Module'?anchor.symbol:explicit&&named?named.name:null;
    const resolved=graph?file:topic?'`'+topic+'` '+query:anchor?file:query;
    return {question,query,resolved,file,graph,anchor,topic,explicit,
      previous:anchor?turns.slice(-3).map(t=>({question:t.question.slice(0,300),subject:t.anchor?.location})):[]};
  }

  function moduleSource(data,file,why){
    return {symbol:'Module',file,location:file,why,imports:data.imports[file].slice(0,20),
      definitions:data.symbols.filter(s=>s.file===file).slice(0,10).map(s=>s.name)};
  }
  function retrieve(data,p,mode){
    if(p.graph||!p.topic&&(p.explicit||p.anchor)){
      const sim=workspace.simulate(data,[p.file]);
      const related=[...new Set([...sim.tests,...sim.affected,...data.imports[p.file]])].filter(f=>f!==p.file);
      const sources=[moduleSource(data,p.file,'Selected module'),...related.slice(0,4).map(f=>({
        ...moduleSource(data,f,sim.paths.has(f)?'Dependent':'Imported module'),
        path:sim.paths.get(f)?.slice().reverse().slice(0,15)
      }))];
      sources[0].tests=sim.tests.slice(0,20);
      sources[0].dependentCount=sim.affected.length;
      const answer=[p.file+' [1] · '+sim.affected.length+' potential dependents.',
        'Imports: '+(data.imports[p.file].join(', ')||'none indexed'),
        'Suggested tests: '+(sim.tests.join(', ')||'none found'),
        ...sources.slice(1).map((s,i)=>(s.path||[p.file,s.file]).join(' → ')+' ['+(i+2)+']')].join('\n');
      return {answer,sources,anchor:p.anchor||sources[0]};
    }
    const result=p.topic?hybridSearch.answer(data,p.resolved,mode):workspace.answer(data,p.resolved,p.file,mode);
    if(p.explicit&&p.topic){
      const exact=result.sources?.find(s=>s.file===p.file&&s.symbol===p.topic);
      if(exact)p={...p,anchor:exact};
      else return {answer:'No matching definition in this file. Try its full symbol name.'};
    }
    if(!result.sources&&/\b(project|repo|repository|onboarding|architecture|overview)\b/i.test(p.resolved)){
      const facts=workspace.profile(data);
      const files=[...new Set([p.file,...facts.hubs.map(([f])=>f),...data.tests])].slice(0,5);
      result.sources=files.map(f=>moduleSource(data,f,'Repository map'));
      result.sources[0].overview=facts.intro;
    }
    let pinned=false;
    if(p.anchor&&p.topic){
      // Same-named definitions can exist in multiple files. Keep the chosen
      // definition first and suppress a summary belonging to another match.
      const selected=p.anchor;
      if(result.sources?.[0]?.location!==selected.location){
        pinned=true;
        result.sources=[selected,...(result.sources||[]).filter(s=>s.location!==selected.location)].slice(0,5);
        result.answer=selected.symbol+' · '+selected.location+' [1]\n'+(selected.snippet||'Inspect the selected definition.');
      }
    }
    if(!pinned&&result.sources?.length&&/who calls|callers|calls it/i.test(p.query)){
      const callers=result.sources.flatMap((s,i)=>i>0&&s.why==='Possible caller'?[s.symbol+' ['+(i+1)+']']:[]);
      if(callers.length)result.answer='Possible callers of '+result.sources[0].symbol+' [1] · '+callers.join(', ')+'. Check the referenced call sites.';
    }
    return result;
  }
  async function respond(model,plan,result){
    if(!model||!result.sources?.length)return result;
    const prompt={question:plan.question,subject:plan.anchor?.location,previousQuestions:plan.previous,
      instruction:'Use previous questions only for context. Cite only the current evidence. Identify uncertainty. Answer in the language of the question.'};
    try{
      const generated=await workspace.generate(model,prompt,result);
      return {...generated,mode:'device'};
    }catch{
      return {...result,warnings:['Local model unavailable or citations invalid. Showing retrieved evidence.']};
    }
  }
  function turn(p,r){
    const sources=(r.sources||[]).map(s=>({...s,file:s.file||s.location.replace(/:\d+[-–]\d+$/,'')}));
    return {question:p.question,answer:r.answer,sources,anchor:r.anchor||sources[0]};
  }
  return {plan,retrieve,respond,turn};
})();
