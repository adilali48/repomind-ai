// Generate data, never execute repository text or splice model code into a test.
const testgen=(()=>{
  function target(data,s){
    const source=data.code?.get(s.file)?.split('\n').slice(s.line-1,s.end).join('\n')||s.context||'';
    const module=s.file.replace(/\.py$/,'').replace(/\/__init__$/,'').replaceAll('/','.');
    const valid=id=>/^[A-Za-z_]\w*$/.test(id)&&!('False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield').split(' ').includes(id);
    const python=s.file.endsWith('.py')&&module.split('.').every(valid)&&valid(s.name)&&
      source.startsWith('def '+s.name+'(')&&!(/\byield\b/.test(source));
    const location=s.file+':'+s.line+'–'+s.end;
    const tests=workspace.simulate(data,[s.file]).tests;
    const calls=[...new Set(s.calls||[])].slice(0,3);
    const branches=source.split('\n').flatMap((line,i)=>{
      const condition=line.trim().match(/^(?:if|elif|while)\s*(.+?):\s*(?:#.*)?$/);
      return condition?['L'+(s.line+i)+' — exercise both outcomes of '+condition[1].slice(0,120)]:[];
    }).slice(0,4);
    const plan=[s.name+' · '+location,
      'Typical case — choose a documented example and assert the exact result or visible effect.',
      /\b(for|while)\b/.test(source)?'Boundary — check empty, single and repeated inputs. Verify ordering and termination.':
      'Boundary — check the smallest supported input and the next value.',
      /\braise\b|\bthrow\b/.test(source)?'Failure — trigger an explicit error branch and verify its exception type.':
      'Failure — confirm the contract for unsupported input before asserting an error.',
      ...branches,
      ...(calls.length?['Check interactions with '+calls.join(', ')+'. Isolate external effects.']:[]),
      'Related tests · '+(tests.join(', ')||'No import path found')].join('\n');
    return {name:s.name,module,python,location,plan,source:source.slice(0,2400)};
  }

  function examples(t){
    if(!t.python||t.source.length>=2400)return [];
    const header=t.source.trim().match(/^def \w+\((\w+)(?:,\s*(\w+))?\):\s+return ([^\n]+)$/);
    if(!header)return [];
    const [,a,b,expr]=header;
    if(!b&&expr==='len('+a+')')return [[],[1],[1,2,3]].map(xs=>({args:[xs],expected:xs.length}));
    const op=expr.match(/^(\w+)\s*([*+\-])\s*(\w+)$/);
    if(!b||!op||op[1]!==a||op[3]!==b)return [];
    return [[150,2],[99,0],[7,1]].map(([x,y])=>({
      args:[x,y],expected:op[2]==='*'?x*y:op[2]==='+'?x+y:x-y
    }));
  }

  function parse(text){
    if(text.length>16000)throw Error('Keep the cases under 16,000 characters.');
    let rows;
    try{rows=JSON.parse(text,(_,v)=>{
      if(typeof v==='number'&&(!Number.isFinite(v)||Math.abs(v)>Number.MAX_SAFE_INTEGER))throw Error();
      return v;
    })}catch{throw Error('Enter valid JSON with finite numbers in the safe range.')}
    if(!Array.isArray(rows)||!rows.length||rows.length>20)throw Error('Provide 1–20 cases.');
    for(const [i,row] of rows.entries()){
      if(!Array.isArray(row?.args)||!Object.hasOwn(row,'expected')||Object.keys(row).length!==2)
        throw Error('Case '+(i+1)+' needs an args array and an expected value only.');
    }
    return rows;
  }

  function render(t,text){
    if(!t.python)throw Error('This target supports a test plan only.');
    const rows=parse(text);
    const lines=['# Draft — verify the import, inputs and expected results in isolation.',
      'import json','import unittest','from '+t.module+' import '+t.name+' as subject','','',
      'class GeneratedTests(unittest.TestCase):'];
    // Double JSON encoding keeps all user input inside Python string literals.
    const literal=value=>'json.loads('+JSON.stringify(JSON.stringify(value))+')';
    rows.forEach(({args,expected},i)=>{
      lines.push('    def test_case_'+(i+1)+'(self):','        args = '+literal(args),
        '        expected = '+literal(expected),'        self.assertEqual(subject(*args), expected)','');
    });
    return lines.concat(['','if __name__ == "__main__":','    unittest.main()','']).join('\n');
  }

  async function suggest(model,t){
    if(!model||!t.source)throw Error('Model or source unavailable.');
    const prompt=t.python?
      'Propose three unit cases for the supplied function using JSON positional arguments. Return only a JSON array like [{"args":[1],"expected":2}] followed by [1]. No code. If unknown return [] followed by [1].':
      'Give three concrete unit test ideas with inputs, expected behavior and assumptions for the selected definition. Cite [1]. Never claim execution.';
    const result=await workspace.generate(model,prompt,{sources:[{location:t.location,symbol:t.name,snippet:t.source}]});
    if(!t.python)return result.answer;
    const raw=result.answer.replace(/^On-device AI · /,'').trim();
    if(!/\[1\]$/.test(raw))throw Error('Missing citation');
    return parse(raw.slice(0,-3).trim());
  }
  return {target,examples,render,suggest};
})();
