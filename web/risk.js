// One example per previously seen path just before a commit. Names and labels
// from the target commit cannot enter that commit's feature vectors.
const risk=(()=>{
  const hint=title=>/\b(?:fix(?:es|ed|ing)?|bug(?:fix)?(?:es|s)?|regression|hotfix|patches)\b/i.test(title);
  const names=['touch rate','last five commits','recency','prior fix touches','last commit'];
  function features(state,i){
    const recent=state.steps.filter(n=>i-n<=5).length;
    return [state.steps.length/(i-state.steps[0]),recent/5,1/(i-state.steps.at(-1)),
      state.fixes/state.steps.length,Number(state.steps.at(-1)===i-1)];
  }

  function examples(history){
    const seen=new Map(),batches=[];
    const snapshot=i=>Array.from(seen,([file,s])=>({file,x:features(s,i),
      touches:s.steps.length,fixes:s.fixes,last:s.steps.at(-1)}));
    history.forEach((commit,i)=>{
      const paths=new Set(commit.files);
      batches.push(snapshot(i).map(r=>({...r,change:paths.has(r.file),fix:commit.fix&&paths.has(r.file)})));
      for(const file of paths){
        if(!seen.has(file))seen.set(file,{steps:[],fixes:0});
        const s=seen.get(file);
        s.steps.push(i);
        if(commit.fix)s.fixes++;
      }
      for(const file of commit.removed||[])seen.delete(file);
    });
    return {batches,current:snapshot(history.length)};
  }

  // Full-batch, class-balanced logistic regression with L2 regularization.
  function fit(batches,target){
    const rows=batches.flat(),pos=rows.filter(r=>r[target]).length,neg=rows.length-pos;
    if(batches.length<6||batches.filter(b=>b.some(r=>r[target])).length<2||!neg)return null;
    const w=names.map(()=>0);
    let bias=0;
    const score=r=>r.x.reduce((sum,v,j)=>sum+v*w[j],bias);
    for(let step=0;step<90;step++){
      const grad=w.map(v=>.025*v);
      let shift=0;
      for(const row of rows){
        const y=Number(row[target]);
        const err=(1/(1+Math.exp(-score(row)))-y)/(2*(y?pos:neg));
        shift+=err;
        for(let j=0;j<w.length;j++)grad[j]+=err*row.x[j];
      }
      bias-=shift;
      for(let j=0;j<w.length;j++)w[j]-=grad[j];
    }
    return {w,score};
  }
  function order(rows,score){
    return rows.slice().sort((a,b)=>score(b)-score(a)||a.file.localeCompare(b.file));
  }
  function evaluate(batches,target){
    const cut=Math.floor(batches.length*.7),model=fit(batches.slice(0,cut),target);
    if(!model)return null;
    let hits=0,baseline=0,total=0,selected=0;
    for(const batch of batches.slice(cut)){
      const k=Math.ceil(batch.length/5);
      const count=rows=>rows.filter(r=>r[target]).length;
      total+=count(batch);selected+=k;
      hits+=count(order(batch,model.score).slice(0,k));
      baseline+=count(order(batch,r=>r.last).slice(0,k));
    }
    return {cut,hits,baseline,total,selected};
  }
  function rank(history,files,target){
    const {batches,current}=examples(history);
    const model=fit(batches,target);
    const indexed=new Set(files);
    const candidates=current.filter(r=>indexed.has(r.file));
    const rows=order(candidates,model?model.score:r=>r.last);
    return {rows,weights:model?.w||null,metrics:evaluate(batches,target),
      missing:files.length-rows.length,positives:batches.filter(b=>b.some(r=>r[target])).length};
  }

  async function load(repo,signal,progress){
    const history=[];
    let sha=repo.sha;
    for(let i=0;i<24&&sha;i++){
      if(!/^[0-9a-f]{40}$/i.test(sha))throw Error('Unexpected commit ID.');
      progress(i+1);
      const response=await fetch('https://api.github.com/repos/'+repo.name+'/commits/'+sha,
        {signal:AbortSignal.any([signal,AbortSignal.timeout(15000)]),credentials:'omit',referrerPolicy:'no-referrer'});
      if(!response.ok)throw Error('GitHub HTTP '+response.status+'. Try again later.');
      const c=await response.json();
      if(c.sha!==sha||!Array.isArray(c.files)||!Array.isArray(c.parents))throw Error('Incomplete commit response.');
      if(c.files.length>=300)throw Error('Large commit may be truncated. Skipping the ranking.');
      const title=c.commit.message.split('\n')[0].slice(0,250);
      const files=c.files.filter(f=>languageIndex.language(f.filename)).map(f=>f.filename);
      const removed=c.files.flatMap(f=>f.status==='removed'?[f.filename]:f.previous_filename?[f.previous_filename]:[]);
      history.push({sha,title,files,removed,fix:hint(title)});
      sha=c.parents[0]?.sha;
    }
    return history.reverse();
  }
  return {hint,names,examples,rank,load};
})();
