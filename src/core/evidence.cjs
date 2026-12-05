'use strict';
const {normalize}=require('./text.cjs');

// Keep the user's words in the search even when a planner rewrites the question.
// Planning and reranking are optional: neither may disable answer generation.
async function evidence({archive,ai,question,prior='',enabled=false,active=()=>true}){
 await archive.ready;
 const notices=[],queries=[question];let resolved=question;
 if(enabled)try{
  const plan=await ai.plan(question,prior);
  if(plan.question)resolved=plan.question;
  queries.push(resolved,...(plan.queries||[plan.expansion]).filter(Boolean));
 }catch(e){notices.push('Arama planı: '+e.message);}
 const unique=[...new Map(queries.map(q=>[normalize(q),String(q)])).values()].slice(0,4);
 const merged=new Map();
 for(const query of unique){
  if(!active())return {hits:[],resolved,notices,cancelled:true};
  const hits=await archive.call('search',query,'',24);
  hits.forEach((hit,rank)=>{
   const id=hit.id??[hit.url,hit.start,hit.body].join('|'),old=merged.get(id);
   if(old)old.fusion+=1/(41+rank);
   else merged.set(id,{hit,fusion:1/(41+rank),order:merged.size});
  });
 }
 if(!active())return {hits:[],resolved,notices,cancelled:true};
 const seen=new Set(),docs=new Map(),candidates=[];
 for(const {hit} of [...merged.values()].sort((a,b)=>b.fusion-a.fusion||a.order-b.order)){
  const fingerprint=normalize(hit.body||hit.context||hit.title||String(hit.id));
  const doc=hit.docId||hit.url||hit.id;
  if(seen.has(fingerprint)||(docs.get(doc)||0)>=3)continue;
  seen.add(fingerprint);docs.set(doc,(docs.get(doc)||0)+1);candidates.push(hit);
  if(candidates.length===32)break;
 }
 let hits=candidates.slice(0,8);
 if(enabled&&candidates.length>8)try{hits=await ai.select(resolved,candidates);}catch(e){notices.push('Kaynak sıralama: '+e.message);}
 return {hits,resolved,notices,candidates:candidates.length,cancelled:!active()};
}
exports.evidence=evidence;
