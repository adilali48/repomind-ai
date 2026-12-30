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
