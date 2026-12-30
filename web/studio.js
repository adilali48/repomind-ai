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

let qualityResult=null;
const qualityLocation=r=>r.file+':'+r.line+'–'+r.end;
function resetQuality(){
  qualityResult=null;
  $('qTests').checked=false;
  for(const id of ['qStats','qRows','qFiles','qCopies','qScope','qNotes'])$(id).replaceChildren();
  $('qAI').hidden=true;
}
function enableQualityAI(){
  $('qAI').hidden=$('taskLabel').hidden||!qualityResult?.rows.length;
}
function reviewFile(file){
  page('studio');
  $('seed').value=file;
  showReview();
  $('reviewPanel').scrollIntoView({block:'start'});
}
function qualityExcerpt(r){
  const full=data.code?.get(r.file);
  const part=full===undefined?data.symbols.find(s=>s.file===r.file&&s.line<=r.line&&s.end>=r.end&&s.context&&!s.contextTruncated):null;
  const from=r.line-(part?.line||1);
  const text=(full??part?.context??'').split('\n').slice(from,from+Math.min(30,r.end-r.line+1)).join('\n');
  return text.slice(0,1800)+(text.length>1800||r.end-r.line>=30?'…':'');
}
function showQuality(){
  if(qualityResult)return;
  const result=qualityResult=quality.analyze(data,$('qTests').checked);
  const {score,rows,scored,groups,covered,files,limited,skipped}=result;
  const peak=rows.reduce((n,r)=>Math.max(n,r.complexity),0);
  const values=[['Maintainability',score===null?'—':score+' / 100'],['Functions measured',rows.length],
    ['Peak complexity',peak||'—'],['Repeated blocks',covered?groups.length:'—']];
  $('qStats').replaceChildren(...values.map(([label,value],i)=>{
    const box=el('div','','card stat'),info=el('div',label,'muted');
    info.append(el('b',value,['mint','blue','purple','mint'][i]));
    box.append(info);return box;
  }));
  $('qScope').textContent=scored.length+' of '+files.length+' files scored · '+
    (data.code?'Imported source':'Complete Python function excerpts')+' · '+
    ($('qTests').checked?'Tests included.':'Tests excluded.')+
    (skipped?' Skipped '+skipped+' incomplete excerpts.':'')+
    (limited?' Duplicate index capped at 100,000 windows. Results are partial.':'')+
    (covered?' Files without measurable functions are unscored.':' Import source or rebuild with --include-context.');
  $('qNotes').hidden=true;$('qNotes').textContent='';
  $('qAI').disabled=false;enableQualityAI();
  const list=$('qRows');
  list.replaceChildren();
  if(!rows.length)list.textContent='No parsed functions available.';
  for(const [i,r] of rows.slice(0,100).entries()){
    const item=el('details','');
    item.open=i===0;
    item.append(el('summary',qualityLocation(r)+' · complexity '+r.complexity+' · '+r.size+' lines'),
      el('p',r.label,'mono'),el('p','Deductions · '+r.branchCost+' for complexity + '+r.sizeCost+' for length','purple'),
      el('p',quality.advice(r)),button('Review '+r.file,()=>reviewFile(r.file)));
    list.append(item);
  }
  if(rows.length>100)list.append(el('p','Showing 100 functions. Download the report for all measured functions.'));
  $('qFiles').replaceChildren(...scored.map(m=>{
    const div=el('div',''),line=el('div','','row'),track=el('div','','qBar'),bar=el('div','',m.score<80?'low':'');
    line.append(el('span',m.file,'mono'),el('b',m.score));
    bar.style.width=m.score+'%';track.append(bar);
    div.append(line,track,el('small',m.count+' functions · peak '+m.peak+(m.duplicate?' · repeated block −15':'')));
    return div;
  }));
  const copies=$('qCopies');
  copies.textContent=groups.length?'Compare both ranges before extracting shared behavior.':covered?'No matching blocks in the scanned source.':'No source available.';
  for(const {a,b} of groups.slice(0,50)){
    const pair=el('details','');
    pair.append(el('summary',qualityLocation(a)+' ↔ '+qualityLocation(b)));
    pair.ontoggle=()=>{
      if(!pair.open||pair.childElementCount>1)return;
      for(const r of [a,b])pair.append(el('pre',qualityExcerpt(r)),button('Review '+qualityLocation(r),()=>reviewFile(r.file)));
    };
    copies.append(pair);
  }
  if(groups.length>50)copies.append(el('p','Showing 50 matches. See the report for all detected blocks.'));
}
$('qTests').onchange=()=>{qualityResult=null;showQuality()};
$('qSave').onclick=()=>{
  const {scored,rows,groups} = qualityResult;
  saveText('quality-report.txt',[data.name,data.sha||'Local snapshot',$('qScope').textContent,
    'Heuristic maintainability score · '+(qualityResult.score??'Unavailable'),
    ...scored.map(m=>m.file+' · '+m.score+'/100'+(m.duplicate?' · repeated block −15':'')),
    'Functions',...rows.map(r=>qualityLocation(r)+' · complexity '+r.complexity+' · '+r.size+' lines · '+quality.advice(r)),
    'Repeated blocks',...groups.map(({a,b})=>qualityLocation(a)+' ↔ '+qualityLocation(b))].join('\n'));
};
$('qAI').onclick=async()=>{
  const result=qualityResult,notes=$('qNotes');
  $('qAI').disabled=true;notes.hidden=false;notes.textContent='Preparing priorities…';
  try{
    const answer=await quality.suggest(window.LanguageModel,result);
    if(result===qualityResult)notes.textContent=answer+'\n'+result.rows.slice(0,4).map((r,i)=>'['+(i+1)+'] '+qualityLocation(r)).join('\n');
  }catch{if(result===qualityResult)notes.textContent='Local suggestions unavailable. Review the measured functions below.'}
  finally{if(result===qualityResult)$('qAI').disabled=false}
};

let riskHistory=null,riskController=null;
function resetForecast(){
  riskController?.abort();
  riskController=null;riskHistory=null;
  $('riskReport').hidden=$('riskControls').hidden=$('cancelRisk').hidden=true;
  $('loadRisk').hidden=!data.sha;
  $('riskDownload').onclick=null;
  for(const id of ['riskLabels','riskList','riskWeights','riskStatus','riskCoverage','riskEval','riskCompare','riskTitle'])$(id).replaceChildren();
}
function showForecast(){
  if(riskHistory||riskController||$('riskStatus').textContent)return;
  if(data.replay){
    useHistory(data.replay.map(c=>({...c,fix:risk.hint(c.title)})));
  }else $('riskStatus').textContent=data.sha?
    'Load up to 24 first-parent commits from GitHub, one public API request each. The scan starts at '+data.sha.slice(0,7)+'.':
    'Import a public GitHub repository above to load its history.';
}
$('loadRisk').onclick=async()=>{
  const controller=riskController=new AbortController();
  $('loadRisk').hidden=true;$('cancelRisk').hidden=false;
  try{
    const history=await risk.load(data,controller.signal,n=>{
      if(controller===riskController)$('riskStatus').textContent='Reading commit '+n+' of up to 24…';
    });
    if(controller===riskController)useHistory(history);
  }catch(err){
    if(controller===riskController){
      $('riskStatus').textContent=controller.signal.aborted?'History scan cancelled.':'History unavailable. '+err.message;
      $('loadRisk').hidden=false;
    }
  }finally{
    if(controller===riskController){$('cancelRisk').hidden=true;riskController=null}
  }
};
$('cancelRisk').onclick=()=>riskController?.abort();
function useHistory(history){
  riskHistory=history;
  $('riskReport').hidden=$('riskControls').hidden=false;
  $('riskLabels').replaceChildren();
  for(const c of history.slice().reverse()){
    const line=el('div','','flex'),link=el('a',c.sha.slice(0,7)),box=el('input',''),label=el('label','');
    link.href='https://github.com/'+(data.replay?'adilali48/repomind-ai':data.name)+'/commit/'+c.sha;
    link.target='_blank';link.rel='noopener noreferrer';
    box.type='checkbox';box.checked=c.fix;
    box.onchange=()=>{c.fix=box.checked;rankFiles()};
    label.append(box,document.createTextNode(' '+c.title));
    line.append(link,label);$('riskLabels').append(line);
  }
  $('riskTarget').value=risk.rank(history,files,'fix').weights?'fix':'change';
  rankFiles();
}
$('riskTarget').onchange=rankFiles;
function rankFiles(){
  const target=$('riskTarget').value;
  const {rows,weights,metrics,missing,positives}=risk.rank(riskHistory,files,target);
  const count=riskHistory.filter(c=>c.fix).length;
  const scope=data.replay?'RepoMind Python replay':'GitHub history';
  $('riskStatus').textContent=scope+' through '+riskHistory.at(-1).sha.slice(0,7)+' · '+riskHistory.length+
    ' commits · '+count+' labeled fixes. '+(target==='change'?'Forecasting edits only.':'Forecasting touches in fix-labeled commits.');
  $('riskTitle').textContent=weights?(target==='fix'?'Bug-fix review order':'Change review order'):'Recent activity only';
  $('riskCoverage').textContent=(weights?'Logistic regression':'Insufficient evidence for this model. Sorted by recency')+
    ' · '+positives+' commits with eligible positives · '+rows.length+' paths ranked · '+missing+' without history.';
  $('riskWeights').textContent=weights?risk.names.map((name,i)=>name+' · '+weights[i].toFixed(3)).join('\n'):'No fitted weights.';
  $('riskEval').textContent=metrics?.total?'Top 20% · model caught '+metrics.hits+' of '+metrics.total+' eligible file touches.':
    metrics?'No eligible positive touches in the evaluation period.':'Insufficient training history for a time split.';
  $('riskCompare').textContent=metrics?.total?'Recency baseline caught '+metrics.baseline+' of '+metrics.total+
    '. Each method selected '+metrics.selected+' file slots over '+(riskHistory.length-metrics.cut)+' commits.':'';
  const list=$('riskList');
  list.replaceChildren();
  if(!rows.length)list.textContent='No indexed paths matched the loaded history.';
  rows.forEach((r,i)=>{
    const card=el('article',''),line=el('div','','row');
    line.append(el('b',(i+1)+'. '+r.file,'mono'),button('Review in Studio',()=>reviewFile(r.file)));
    card.append(line,el('p',r.touches+' touches · '+r.fixes+' labeled fixes · '+Math.round(5*r.x[1])+
      ' touches in last five · last seen '+riskHistory[r.last].sha.slice(0,7)));
    list.append(card);
  });
  $('riskDownload').onclick=()=>saveText('risk-ranking.json',JSON.stringify({
    repository:data.name,revision:riskHistory.at(-1).sha,scope,target,
    model:weights?'logistic regression':'recency only',features:risk.names,weights,metrics,
    warning:'Commit labels are proxies. Ranks are not bug probabilities.',
    history:riskHistory.map(c=>({sha:c.sha,fix:c.fix})),rows
  },null,2));
}
