// Run from the repository root. Optional third argument points at a historical web/analysis.js.
const fs=require('node:fs'), vm=require('node:vm');
const read=p=>fs.readFileSync(p,'utf8');
const questions=JSON.parse(read('evaluation/search.json'));
const data=JSON.parse(read(process.argv[2]).split('id="payload" type="application/json">')[1].split('</script>')[0]);
const code=['web/languages.js','web/search.js','web/analysis.js'].map(read).join('\n');
const current=vm.runInNewContext(code+';workspace');
const runs={};
if(process.argv[3])runs.old=[vm.runInNewContext(read('web/languages.js')+'\n'+read(process.argv[3])+';workspace'),data];
runs.keywords=[current,data,'lexical'];
runs.hybrid=[current,data,'hybrid'];
runs.metadataOnly=[current,{...data,symbols:data.symbols.map(({context,...s})=>s)},'hybrid'];
for(const [key,[engine,snapshot,mode]] of Object.entries(runs)){
  const ranks=questions.map(([q,file,symbol])=>{
    const result=engine.answer(snapshot,q,data.selected,mode);
    const index=(result.sources||[]).findIndex(s=>s.symbol===symbol&&s.location.startsWith(file+':'));
    return index+1;
  });
  console.log(key,JSON.stringify({ranks,first:ranks.filter(r=>r===1).length,topFive:ranks.filter(Boolean).length,total:ranks.length}));
}
