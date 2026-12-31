// Saving is explicit. One snapshot per storage destination, repository and revision.
const cloudApp=(()=>{
  const hosted=document.documentElement.dataset.cloud==='1';
  let account=null;
  function scope(){
    const revision=data.sha||'demo-v4';
    return new URLSearchParams({repo:data.name,revision}).toString();
  }
  async function api(path,method='GET',payload){
    const options={method,headers:{'X-RepoMind':'1'},credentials:'same-origin',signal:AbortSignal.timeout(40000)};
    if(payload){
      options.headers['Content-Type']='application/json';
      options.body=JSON.stringify(payload);
    }
    const response=await fetch(path,options);
    if(!response.ok)throw Error(response.status===401?'Sign in again.':response.status===429?'Daily AI limit reached.':'Request failed ('+response.status+').');
    return response.json();
  }
  function snapshot(){
    return turns.slice(-25).map(t=>({question:t.question.slice(0,500),answer:t.answer.slice(0,4000),
      refs:t.sources.slice(0,5).map(s=>s.location.slice(0,500))}));
  }
  function restore(saved){
    if(!Array.isArray(saved)||!saved.length)throw Error('No saved conversation for this revision.');
    const restored=saved.map(t=>{
      const sources=t.refs.map(location=>{
        const match=location.match(/^(.*):(\d+)[–-](\d+)$/);
        const file=match?match[1]:location;
        if(!Object.hasOwn(data.imports,file))return null;
        const s=match&&data.symbols.find(v=>v.file===file&&v.line===Number(match[2])&&v.end===Number(match[3]));
        if(match&&!s)return null;
        if(!s)return {location,file,symbol:'Module',imports:data.imports[file]};
        const code=data.code?.get(file)?.split('\n').slice(s.line-1,s.end).join('\n')||s.context||'';
        return {symbol:s.name,file,location,line:s.line,end:s.end,snippet:code.slice(0,1100),truncated:code.length>1100};
      });
      if(sources.some(s=>!s))throw Error('Saved sources changed. Reopen the original revision.');
      return {question:t.question,answer:t.answer,sources,anchor:sources[0]};
    });
    newChat();
    for(const t of restored){
      message(t.question,true);renderAnswer(message(''),{...t,mode:'saved'},t);
    }
    turns=restored;$('saveChat').disabled=false;
    $('messages').scrollTop=$('messages').scrollHeight;
  }
  async function history(action){
    const epoch=chatEpoch,remote=$('destination').value==='cloud';
    const key=scope(),path='/api/chat?'+key,local='repomind:v4:'+key;
    const status=$('historyStatus');
    if(action==='save'&&!turns.length){status.textContent='Ask a question before saving.';return}
    if(action==='delete'&&!confirm('Delete the saved copy for this revision? The open chat stays visible.'))return;
    if(action==='load'&&turns.length&&!confirm('Replace the open chat with the saved copy?'))return;
    status.textContent='Working…';
    const controls=[$('destination'),$('storeThread'),$('resumeThread'),$('deleteThread')];
    controls.forEach(b=>b.disabled=true);
    try{
      if(action==='save'){
        const body=snapshot();
        if(remote)await api(path,'POST',body);
        else localStorage.setItem(local,JSON.stringify(body));
      }else if(action==='delete'){
        if(remote)await api(path,'DELETE');
        else localStorage.removeItem(local);
      }else{
        const saved=remote?await api(path):JSON.parse(localStorage.getItem(local)||'[]');
        if(epoch!==chatEpoch)return;
        restore(saved);
      }
      if(epoch===chatEpoch||action==='load')status.textContent=({save:'Saved',load:'Restored',delete:'Deleted'})[action]+
        (remote?' · GitHub account storage':' · this browser');
    }catch(e){if(epoch===chatEpoch)status.textContent=e.message}
    finally{controls.forEach(b=>b.disabled=false)}
  }
  async function generate(plan,result){
    try{
      const body={question:plan.question,context:JSON.stringify({subject:plan.anchor?.location,prior:plan.previous}).slice(0,1200),
        sources:result.sources.slice(0,5).map(s=>JSON.stringify(s).slice(0,1700))};
      const response=await api('/api/answer','POST',body);
      return {...result,mode:'hosted',answer:response.answer};
    }catch(e){return {...result,warnings:[e.message+' Showing indexed evidence.']}}
  }
  async function init(){
    $('storeThread').onclick=()=>history('save');
    $('resumeThread').onclick=()=>history('load');
    $('deleteThread').onclick=()=>history('delete');
    $('destination').onchange=()=>{$('historyStatus').textContent=''};
    $('hostedAI').onchange=()=>{if($('hostedAI').checked)$('ai').checked=false};
    $('ai').onchange=()=>{if($('ai').checked)$('hostedAI').checked=false};
    if(!hosted)return;
    try{
      account=await api('/api/me');
      $('accountName').textContent=account.login?'@'+account.login+' · '+account.id:
        account.configured?'Guest':'Guest · GitHub login pending setup';
      $('loginLink').hidden=!account.configured||!!account.login;
      $('logoutLink').hidden=!account.login;
      if(account.login)$('destination').add(new Option('My account','cloud'));
      if(account.ai){
        $('hostedLabel').hidden=false;
        $('providerName').textContent='Send questions, context and up to 5 excerpts to '+account.provider;
      }
      $('logoutLink').onclick=async()=>{
        try{await api('/api/logout','POST',{});location.replace('/')}
        catch{$('accountName').textContent='Sign out failed. Retry.'}
      };
    }catch{$('accountName').textContent='Account service offline'}
  }
  return {init,generate};
})();
