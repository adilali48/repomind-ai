// Local hybrid retrieval. The sparse index is scoped to one repository snapshot.
const hybridSearch=(()=>{
  const cache=new WeakMap();
  const stop=new Set(('a an and are as at be by can code do does for from function functions get how i if in is it me method my of on or our please show that the this to us we what when where which who why with would you defined used uses work find file files ka ke ki hai mein karta kya kahan kaise hota se ko def self return const let var true false none').split(' '));
  function tokens(value){
    return (value.replace(/([a-z])([A-Z])/g,'$1 $2').toLowerCase().match(/[a-z0-9]+/g)||[])
      .filter(t=>t.length>1&&!stop.has(t))
      .map(t=>t.length>4&&!t.endsWith('ss')?t.replace(/ies$/,'y').replace(/s$/,'').replace(/^([a-z]{4,}[^ge])ed$/,'$1'):t);
  }
  function index(data){
    const df=new Map(),files=new Map(),testSet=new Set(data.tests);
    const docs=data.symbols.map(s=>{
      if(data.code?.has(s.file)&&!files.has(s.file))files.set(s.file,data.code.get(s.file).split('\n'));
      const body=(s.context||files.get(s.file)?.slice(s.line-1,Math.min(s.end,s.line+50)).join('\n')||'').slice(0,3000);
      const counts=new Map();
      function add(value,weight){
        for(const t of tokens(value))counts.set(t,(counts.get(t)||0)+weight);
      }
      add(s.name,6);add(s.file,1);add(s.calls.join(' '),2);add(body,1);
      for(const t of counts.keys())df.set(t,(df.get(t)||0)+1);
      return {s,body,counts,test:testSet.has(s.file)};
    });
    const mean=docs.reduce((sum,d)=>sum+d.counts.size,0)/docs.length||1;
    const idf=t=>Math.log(1+(docs.length-(df.get(t)||0)+0.5)/((df.get(t)||0)+0.5));
    for(const d of docs){
      d.weights=new Map();let norm=0;
      for(const [t,count] of d.counts){
        const v=Math.log1p(count)*idf(t);
        norm+=v*v;d.weights.set(t,v);
      }
      for(const [t,v] of d.weights)d.weights.set(t,v/Math.sqrt(norm));
    }
    const result={docs,mean,idf,df};cache.set(data,result);return result;
  }

  // Approximate the leading left singular vectors of a normalized document-term
  // matrix using sparse power iteration, reorthogonalizing against previous axes.
  function latent(docs,query){
    const n=docs.length,axes=[],scores=new Float64Array(n);
    if(n<3)return scores;
    const dot=(x,y)=>x.reduce((sum,v,i)=>sum+v*y[i],0);
    const lexical=docs.map(d=>query.reduce((sum,t)=>sum+(d.weights.get(t)||0),0));
    for(let k=0;k<Math.min(12,Math.ceil(n/3));k++){
      let u=Float64Array.from(docs,(_,i)=>Math.sin((i+1)*(k+1.17)));
      for(let step=0;step<6;step++){
        const tmp=new Map();
        for(let i=0;i<n;i++)for(const [t,v] of docs[i].weights)tmp.set(t,(tmp.get(t)||0)+v*u[i]);
        for(let i=0;i<n;i++){
          u[i]=0;
          for(const [t,v] of docs[i].weights)u[i]+=v*tmp.get(t);
        }
        for(const axis of axes){
          const amount=dot(u,axis);
          for(let i=0;i<n;i++)u[i]-=axis[i]*amount;
        }
        const length=Math.sqrt(dot(u,u));
        if(length<1e-9)return scores;
        for(let i=0;i<n;i++)u[i]/=length;
      }
      axes.push(u);
      const weight=dot(u,lexical);
      for(let i=0;i<n;i++)scores[i]+=weight*u[i];
    }
    return scores;
  }

  function search(data,question,mode='hybrid'){
    const {docs,mean,idf,df}=cache.get(data)||index(data);
    const query=[...new Set(tokens(question).filter(t=>df.has(t)))];
    const ids=new Set(question.toLowerCase().match(/[\w$]+(?:\.[\w$]+)*/g)||[]);
    const ranked=[];
    for(const d of docs){
      const name=d.s.name.toLowerCase(),leaf=name.split('.').pop();
      const exact=(ids.has(name)||ids.has(leaf))&&
        (query.length<=1||leaf.includes('_')||question.includes(leaf+'(')||question.includes('`'+leaf+'`')||
         (name.includes('.')&&ids.has(name))||/\b(who calls|definition of|where is [\w.]+ defined)\b/i.test(question));
      const hits=query.filter(t=>d.counts.has(t));
      if(!hits.length&&!exact)continue;
      let score=0;
      for(const term of hits){
        const tf=d.counts.get(term);
        score+=idf(term)*tf*2.2/(tf+1.2*(0.35+0.65*d.counts.size/mean));
      }
      score*=1+0.25*hits.filter(t=>tokens(d.s.name).includes(t)).length;
      if(d.test&&!/\b(test|tests|testing)\b/i.test(question))score*=.45;
      ranked.push({d,hits,score,exact});
    }
    const order=(a,b)=>Number(b.exact)-Number(a.exact)||b.score-a.score;
    ranked.sort(order);
    const top=ranked.slice(0,80);
    if(!top.length)return [];
    if(mode==='hybrid'){
      const first=top[0].d.s;
      const nearby=new Set([first.file,...data.imports[first.file]]);
      for(const [path,deps] of Object.entries(data.imports))if(deps.includes(first.file))nearby.add(path);
      const projection=latent(top.map(r=>r.d),query);
      const peak=Math.max(.00001,...projection);
      const scale=top[0].score;
      top.forEach((r,i)=>{
        r.semantic=Math.max(0,projection[i])/peak;
        r.neighbor=nearby.has(r.d.s.file)&&r.d.s.file!==first.file;
        r.score+=scale*(r.semantic*.18+(r.neighbor ? .06 : 0));
      });
      top.sort(order);
    }
    return top;
  }

  function answer(data,q,mode){
    const result=search(data,q,mode);
    if(!result.length)return {answer:'No indexed match. Try a symbol name or a question about an import.'};
    const best=result[0].d.s,id=best.name.split('.').pop();
    const callers=(cache.get(data).docs).filter(({s})=>s!==best&&s.calls.includes(id)&&
      (s.file===best.file||data.imports[s.file].includes(best.file)));
    const refs=[...new Set([result[0].d,...callers.slice(0,2),...result.map(r=>r.d)])].slice(0,5);
    const doc=result[0].d.body.match(/^\s*(?:"""|''')([^\n]+?)(?:"""|'''|$)/m)?.[1];
    const summary=[best.name+' · '+best.file+':'+best.line+'–'+best.end+' [1]'];
    if(doc)summary.push(doc);
    if(best.calls.length)summary.push('Calls in this block: '+best.calls.slice(0,8).join(', '));
    if(callers.length)summary.push('Possible callers: '+callers.slice(0,6).map(d=>d.s.name).join(', '));
    return {answer:summary.join('\n'),sources:refs.map(d=>{
      const r=result.find(item=>item.d===d);
      const why=callers.includes(d)?'Possible caller':r?.exact?'Identifier match':
        [r?.hits.join(', '),r?.neighbor?'import neighbor':'',r?.semantic>.2?'latent similarity':''].filter(Boolean).join(' · ');
      const lines=d.body.split('\n');
      const hit=lines.findIndex(line=>tokens(line).some(t=>r?.hits.includes(t)));
      const offset=hit<0?0:Math.max(0,hit-2);
      const excerpt=lines.slice(offset,offset+14).join('\n').slice(0,1100);
      return {symbol:d.s.name,location:d.s.file+':'+d.s.line+'–'+d.s.end,
        file:d.s.file,line:d.s.line,end:d.s.end,why,snippet:excerpt?'L'+(d.s.line+offset)+' · '+excerpt:''};
    })};
  }
  return {answer,search,latent};
})();
