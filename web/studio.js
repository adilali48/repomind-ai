let seeds=new Set(),currentData=null;
function saveText(name,text){
  const a=el('a','');
  a.href=URL.createObjectURL(new Blob([text],{type:!name.endsWith('.md')?'text/plain;charset=utf-8':'text/markdown;charset=utf-8'}));
  a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1500);
}
function scenario(){
  $('draft').textContent='';
  const selected=[...seeds],calc=workspace.simulate(data,selected);
  $('chosenFiles').replaceChildren();
  for(const file of selected){
    const remove=button(file+' ×',()=>{seeds.delete(file);scenario()});
    remove.disabled=seeds.size===1;
    $('chosenFiles').append(remove);
  }
  $('impactCount').textContent=calc.affected.length+' other files · '+calc.tests.length+' suggested tests';
  $('plan').textContent=calc.tests.join('\n')||'No tests found. Run the full suite.';
  $('chains').textContent=calc.affected.map(f=>calc.paths.get(f).join(' → ')).join('\n')||'No other importers.';
  $('printText').textContent=workspace.report(data,selected);
}
function studio(){
  if(currentData!==data){
    currentData=data;
    $('seed').replaceChildren(...files.map(f=>new Option(f,f)));
    seeds=new Set([root]);$('seed').value=root;
    $('historyResult').replaceChildren();$('history').hidden=!data.sha;
    $('interview').replaceChildren();$('draft').textContent='';
  }
  const facts=workspace.profile(data);
  $('intro').textContent=facts.intro;
  $('reach').textContent=facts.score===null?'No production modules':facts.score+'% · '+facts.reached+' / '+facts.prod.length;
  $('unreached').textContent=facts.unreached.join('\n')||'None identified.';
  $('hubs').replaceChildren();
  for(const [file,count] of facts.hubs.slice(0,7)){
    const b=button(file+' · '+count,()=>{page('overview');setRoot(file)});
    b.className='hub';
    b.style.setProperty('--amount',Math.round(100*count/facts.hubs[0][1])+'%');
    $('hubs').append(b);
  }
  if(!facts.hubs.length)$('hubs').textContent='No internal imports found.';
  scenario();
  showReview();
}
$('addSeed').onclick=()=>{seeds.add($('seed').value);scenario()};
$('useFocus').onclick=()=>{seeds=new Set([root]);$('seed').value=root;scenario();showReview()};
$('markdown').onclick=()=>saveText('change-review.md',workspace.report(data,[...seeds]));
$('guide').onclick=()=>saveText('repository-guide.md',workspace.guide(data));
$('print').onclick=()=>window.print();
$('practice').onclick=()=>{
  const f=$('seed').value,sim=workspace.simulate(data,[f]);
  $('interview').replaceChildren();
  for(const [q,a] of [
    ['What does '+f+' import?',data.imports[f].join(', ')||'No indexed imports. Runtime dependencies may exist.'],
    ['Which test would you run first after changing it?',sim.tests.length?sim.paths.get(sim.tests[0]).join(' → '):'No reachable tests. Explain how you would add an integration test.'],
    ['Which symbols would you inspect?',data.symbols.filter(s=>s.file===f).slice(0,6).map(s=>s.name+' at line '+s.line).join(', ')||'Inspect module-level code and dynamic imports.']
  ]){
    const d=el('details','');d.append(el('summary',q),el('p',a));$('interview').append(d);
  }
};
$('portfolio').onclick=()=>{
  const facts=workspace.profile(data);
  $('draft').textContent=data.name+' · '+facts.languages.join(' / ')+'\n'+facts.intro+
    '\nReview example: '+[...seeds].join(', ')+' → '+$('impactCount').textContent+
    (data.sha?'\nhttps://github.com/'+data.name+'/tree/'+data.sha:'');
};
$('fetchHistory').onclick=async()=>{
  const repo=data,node=$('historyResult'),b=$('fetchHistory');
  if(!repo.sha)return;
  b.disabled=true;node.textContent='Loading recent commits…';
  try{
    const response=await fetch('https://api.github.com/repos/'+repo.name+'/commits?per_page=20&sha='+repo.sha,
      {credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(20000)});
    if(!response.ok)throw Error('GitHub HTTP '+response.status);
    const items=await response.json();
    if(repo!==data)return;
    node.replaceChildren();
    const authors=new Map();
    for(const item of items){
      const person=item.author?.login||item.commit.author.name;
      authors.set(person,(authors.get(person)||0)+1);
      const a=el('a',item.commit.author.date.slice(0,10)+' · '+item.commit.message.split('\n')[0]);
      a.href='https://github.com/'+repo.name+'/commit/'+item.sha;a.target='_blank';a.rel='noopener noreferrer';node.append(a);
    }
    node.prepend(el('p',items.length+' commits · '+authors.size+' authors · largest share '+Math.round(100*Math.max(...authors.values())/items.length)+'%'));
  }catch(err){if(repo===data)node.textContent='History unavailable. '+err.message}
  finally{b.disabled=false}
};
$('compareChanges').onclick=async()=>{
  const repo=data,node=$('diffResult'),btn=$('compareChanges');
  if(!repo.sha)return;
  btn.disabled=true;
  try{
    node.textContent='Reading changed paths…';
    const diff=await githubImport.changes(repo.name,repo.sha,$('revision').value.trim());
    if(repo!==data)return;
    const found=new Set(),missing=[];
    for(const file of diff.files){
      const name=[file.filename,file.previous_filename].find(f=>f&&Object.hasOwn(repo.imports,f));
      if(name)found.add(name);else missing.push(file.filename);
    }
    if(found.size){seeds=found;scenario()}
    node.textContent=diff.label+' · '+found.size+' indexed paths\n'+
      (found.size?'Scenario updated using the loaded graph.':'No matches. Scenario unchanged.')+
      (missing.length?'\nOutside the loaded graph: '+missing.join(', '):'')+
      (diff.limited?'\nThe GitHub response may be incomplete.':'');
  }catch(error){if(repo===data)node.textContent=error.message}
  finally{btn.disabled=false}
};
$('taskRun').onclick=async()=>{
  const repo=data,button=$('taskRun'),output=$('taskResult');
  const file=$('seed').value,{prompt,sources}=taskContext(repo,file,$('role').value);
  const evidence=sources.map(({location,imports,symbols,snippet},i)=>
    '['+(i+1)+'] '+location+'\nImports: '+(imports.join(', ')||'none indexed')+
    '\nSymbols: '+(symbols.map(s=>s.name+' @ '+s.line).join(', ')||'none indexed')+
    (snippet?'\n'+snippet:'')).join('\n\n');
  button.disabled=true;
  const fallback=prompt+'\n\n'+evidence;
  output.textContent=fallback;
  try{
    if($('taskAI').checked){
      output.textContent='Preparing local response…';
      const result=await workspace.generate(window.LanguageModel,prompt,{sources});
      if(repo===data)output.textContent=result.answer+'\n\n'+evidence;
    }
  }catch{
    if(repo===data)output.textContent='No verified model response. Review the task and evidence below.\n\n'+fallback;
  }finally{button.disabled=false}
};

function enableRefactors(){
  for(const b of $('findings').querySelectorAll('button'))b.hidden=$('taskLabel').hidden;
  $('modelHint').hidden=!!$('findings').querySelector('button:not([hidden])');
}

function showReview(){
  showDocument();
  setupCases();
  const file=$('seed').value,review=inspectModule(data,file);
  const list=$('findings');
  list.replaceChildren();
  $('reviewInfo').textContent=file+' · '+(review.findings.length||'No')+(review.findings.length===1?' review item':' review items');
  $('reviewTests').textContent='Suggested tests · '+(review.tests.join(', ')||'Run the full suite.');
  $('saveChecks').onclick=()=>saveText('refactoring-checklist.txt',reviewText(review));
  for(const f of review.findings){
    const card=el('details','');
    card.open=!list.childElementCount;
    card.append(el('summary',f.title+' · '+(f.location||file)),el('p',f.reason,'mono'),
      el('div',f.plan),el('p','Verify · '+f.verify,'mint'));
    if(f.snippet){
      const context=el('details',''),result=el('pre','');
      context.append(el('summary','Inspect excerpt [1]'),el('pre',f.snippet));
      const ai=button('Suggest refactor on device',async()=>{
        ai.disabled=true;
        result.textContent='Reviewing excerpt…';
        try{result.textContent=await suggestRefactor(window.LanguageModel,file,f)}
        catch{result.textContent='Local generation failed or citations were missing. Use the checklist above.'}
        finally{ai.disabled=false}
      });
      card.append(context,ai,result);
    }
    list.append(card);
  }
  enableRefactors();
}
$('seed').onchange=showReview;

let caseTarget=null;
function enableCaseAI(){
  $('caseAI').hidden=$('taskLabel').hidden||!caseTarget?.source;
}
function clearCases(){
  caseTarget=null;
  for(const id of ['casePlan','caseCode','caseStatus','caseExcerpt','caseHelp'])$(id).textContent='';
  $('caseData').value='';
  $('caseEditor').hidden=$('caseSource').hidden=$('caseSave').hidden=true;
  $('caseSource').open=$('casePreview').open=false;
  $('caseAI').disabled=false;
  enableCaseAI();
}
function previewCases(){
  $('caseSave').disabled=true;
  $('caseCode').textContent='';
  try{
    $('caseCode').textContent=testgen.render(caseTarget,$('caseData').value);
    $('caseStatus').textContent='Draft ready · unverified';
    $('caseSave').disabled=false;
  }catch(e){$('caseStatus').textContent=e.message}
}
function selectCase(s){
  clearCases();
  if(!s){
    $('casePlan').textContent='No definitions indexed. Choose another file.';
    return;
  }
  const t=caseTarget=testgen.target(data,s);
  $('casePlan').textContent=t.plan;
  $('caseExcerpt').textContent=t.source;
  $('caseSource').hidden=!t.source;
  $('caseSave').hidden=$('caseSave').disabled=false;
  $('caseSave').textContent=t.python?'Download unittest (.py)':'Download test plan';
  enableCaseAI();
  if(!t.python){
    $('caseStatus').textContent='Test plan only. Python export requires a supported top-level def with source.';
    return;
  }
  $('caseEditor').hidden=false;
  const examples=testgen.examples(t);
  $('caseHelp').textContent=examples.length?'Examples inferred from the return expression. Check the input domain.':
    'Enter cases from the function contract. Format example only — [{"args":[1,2],"expected":3}]';
  $('caseData').value=JSON.stringify(examples);
  previewCases();
}
function setupCases(){
  const symbols=data.symbols.filter(s=>s.file===$('seed').value);
  const picker=$('caseSymbol');
  picker.replaceChildren(...symbols.map((s,i)=>new Option(s.name+' · L'+s.line,i)));
  picker.disabled=!symbols.length;
  picker.onchange=()=>selectCase(symbols[picker.selectedIndex]);
  $('tryCases').hidden=data!==original||!data.symbols.some(s=>s.file==='examples/shop/pricing.py'&&s.name==='subtotal'&&s.context);
  selectCase(symbols[0]);
}
$('tryCases').onclick=()=>{
  $('seed').value='examples/shop/pricing.py';
  showReview();
};
$('caseData').oninput=()=>{$('caseHelp').textContent='Edited cases · check inputs and expected results.';previewCases()};
$('caseSave').onclick=()=>{
  if(caseTarget.python)saveText('test_'+caseTarget.name+'.py',$('caseCode').textContent);
  else saveText('test-plan.txt',$('casePlan').textContent);
};
$('caseAI').onclick=async()=>{
  const t=caseTarget,old=$('caseData').value;
  $('caseAI').disabled=true;
  $('caseStatus').textContent='Preparing suggestions…';
  try{
    const result=await testgen.suggest(window.LanguageModel,t);
    if(t!==caseTarget||old!==$('caseData').value)return;
    if(t.python){
      $('caseData').value=JSON.stringify(result);
      previewCases();
      $('caseHelp').textContent='On-device suggestions [1] · Verify every expected result.';
    }else{
      $('casePlan').textContent=t.plan+'\n\n'+result;
      $('caseStatus').textContent='Suggested plan · unverified';
    }
  }catch{
    if(t===caseTarget&&old===$('caseData').value)$('caseStatus').textContent='No valid model suggestions. Existing draft retained.';
  }finally{if(t===caseTarget)$('caseAI').disabled=false}
};

// Drafts belong to a single loaded snapshot. Switching modules keeps local edits.
const drafts=new Map();
let activeDocument=null;
function enableDocAI(){
  $('docAI').hidden=$('taskLabel').hidden||!activeDocument||activeDocument.enhanced;
  $('docAI').disabled=!!activeDocument?.busy;
}
function resetDocuments(){
  drafts.clear();
  activeDocument=null;
  $('docText').value='';
  $('docOutput').hidden=true;
  $('docStatus').textContent='';
  enableDocAI();
}
function documentKey(){
  return $('docKind').value+'|'+$('seed').value;
}
function showDocument(){
  activeDocument=drafts.get(documentKey());
  $('docOutput').hidden=!activeDocument;
  $('docBuild').disabled=!!activeDocument;
  $('docText').value=activeDocument?.text||'';
  $('docSave').textContent='Download '+(activeDocument?.name||'Markdown');
  $('docStatus').textContent=$('seed').value+' · '+(activeDocument?.status||'Choose a document type to begin.');
  enableDocAI();
}
$('docKind').onchange=showDocument;
$('docBuild').onclick=()=>{
  const draft=documentation.build(data,$('seed').value,$('docKind').value);
  draft.status='Draft ready · edits stay in this tab until the repository changes.';
  drafts.set(documentKey(),draft);
  showDocument();
};
$('docText').oninput=()=>{activeDocument.text=$('docText').value};
$('docSave').onclick=()=>saveText(activeDocument.name,activeDocument.text);
$('docAI').onclick=async()=>{
  const draft=activeDocument,originalText=draft.text;
  draft.busy=true;
  draft.status='Preparing summary…';
  showDocument();
  try{
    const text=await documentation.enhance(window.LanguageModel,draft);
    if(draft.text===originalText){
      draft.text=text;
      draft.status='Summary added. Verify the cited lines.';
      draft.enhanced=true;
    }else draft.status='Draft changed. Request a fresh summary.';
  }catch{draft.status='Summary unavailable or citations invalid. Draft retained.'}
  finally{
    draft.busy=false;
    if(activeDocument===draft)showDocument();
  }
};
