// Each role supplies the same model with a different inspection task and source context.
const tasks={
  review:'Review behavior changes and edge cases. Identify a concrete concern or explain why evidence is insufficient.',
  testing:'Design focused unit tests with inputs and expected outcomes. Flag assumptions. Never claim execution.',
  documentation:'Write a concise API guide covering parameters, outputs, assumptions and one usage example.',
  refactoring:'Propose a minimal behavior-preserving refactor with verification steps.',
  architecture:'Explain boundaries, imports and responsibilities. Identify coupling and likely integration points.',
  performance:'Identify potentially expensive operations. Give a measurement plan and avoid invented timings.',
  debugging:'Trace potential failure paths and suggest observations that would distinguish their causes.'
};
function taskContext(data,file,role){
  const graph=workspace.simulate(data,[file]);
  const entries=[file,...data.imports[file],...graph.tests,...graph.affected];
  const sources=[...new Set(entries)].slice(0,5).map(path=>{
    const symbols=data.symbols.filter(s=>s.file===path).slice(0,10);
    const snippet=data.code?.get(path)?.slice(0,1500);
    return {location:path,imports:data.imports[path].slice(0,12),symbols,snippet};
  });
  const prompt=tasks[role]+' Focus on '+file+'. Use the supplied file order for [1], [2] references.';
  return {prompt,sources};
}

// Review one module against its own reverse paths, even in a multi-file scenario.
function inspectModule(data,file){
  const {paths,tests}=workspace.simulate(data,[file]);
  const findings=[],deps=data.imports[file];
  const cycle=deps.filter(d=>paths.has(d)).sort((a,b)=>paths.get(a).length-paths.get(b).length)[0];
  if(cycle){
    const route=[file,...paths.get(cycle).slice().reverse()];
    findings.push({title:'Import cycle',reason:route.join(' → '),
      plan:'Check whether '+file+' can receive the behavior it needs from '+cycle+' as an argument. Alternatively move shared contracts into a third module.',
      verify:'Load each module first in a fresh process and compare initialization behavior.'});
  }
  const symbols=data.symbols.filter(s=>s.file===file);
  const localNames=new Set(symbols.map(s=>s.name));
  const lines=data.code?.get(file)?.split('\n');
  for(const s of symbols.filter(s=>s.end-s.line+1>=40).sort((a,b)=>(b.end-b.line)-(a.end-a.line))){
    const calls=[...new Set(s.calls||[])].filter(c=>localNames.has(c)&&c!==s.name).slice(0,3);
    findings.push({title:'Large definition · '+s.name,location:file+':'+s.line+'–'+s.end,
      reason:(s.end-s.line+1)+' lines'+(calls.length?' · Local call names include '+calls.join(', '):''),
      snippet:lines?lines.slice(s.line-1,s.end).join('\n').slice(0,1800):s.context?.slice(0,1800),
      plan:'Look for one independent step in '+s.name+(calls.length?' around '+calls[0]:'')+'. Extract it with explicit inputs and outputs. Keep the public interface and side-effect order intact.',
      verify:'Record a typical result and a boundary case before extraction. Compare results and exceptions after each change.'});
  }
  if(deps.length>=6)findings.push({title:'Many internal dependencies',reason:deps.length+' imports · '+deps.slice(0,6).join(', '),
    plan:'Group imports by responsibility. Move a cohesive group and its callers behind a small helper if they change together.',
    verify:'Compare public outputs and check that no new import cycle appears.'});
  if(!tests.length)findings.push({title:'No test path found',reason:'No indexed test imports this module directly or transitively. Dynamic imports may be missing.',
    plan:'Check existing test discovery before changing behavior. Add a characterization test for '+(symbols[0]?.name||file)+' if needed.',
    verify:'Confirm the test runs in the full suite and asserts an observable result.'});
  return {file,tests,findings};
}

function reviewText({file,tests,findings}){
  return ['Static review · '+file,...findings.map(f=>[f.title,f.location||file,f.reason,f.plan,'Verify · '+f.verify].join('\n')),
    'Suggested tests',tests.join('\n')||'Run the full suite.',
    'Heuristic checks only. No code was changed or executed.'].join('\n\n');
}

async function suggestRefactor(model,file,finding){
  const {title,reason,location,snippet}=finding;
  if(!model||!snippet)throw Error('Source and local model required');
  const prompt='Review the excerpt for one behavior-preserving refactor. Give a small before/after example, a risk and a concrete regression test. Cite [1]. State if the excerpt is insufficient. Never claim execution.';
  return (await workspace.generate(model,prompt,{sources:[{file,title,reason,location,snippet}]})).answer;
}
