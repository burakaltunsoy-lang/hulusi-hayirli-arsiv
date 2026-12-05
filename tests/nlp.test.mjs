import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import {Worker} from 'node:worker_threads';
import {createRequire} from 'node:module';

const require=createRequire(import.meta.url);
const {ask}=require('../src/core/assistant.cjs');
const dist=new URL('../dist/',import.meta.url);
const readJSON=name=>JSON.parse(zlib.gunzipSync(fs.readFileSync(new URL(name,dist))));

function workerArchive(archive){
 const worker=new Worker(new URL('./worker-harness.mjs',import.meta.url),{workerData:{archive}});
 const pending=new Map(),events=[];let sequence=0;
 worker.on('message',message=>{
  if(message.event){events.push(message);return;}
  const item=pending.get(message.id);if(!item)return;
  pending.delete(message.id);clearTimeout(item.timer);
  if(message.error)item.reject(Error(message.error));else item.resolve(message.result);
 });
 worker.on('error',error=>{for(const item of pending.values()){clearTimeout(item.timer);item.reject(error);}pending.clear();});
 return {worker,events,call:(op,...args)=>new Promise((resolve,reject)=>{
  const id=++sequence,timer=setTimeout(()=>{pending.delete(id);reject(Error('Timed out: '+op));},30000);
  pending.set(id,{resolve,reject,timer});worker.postMessage({id,op,args});
 })};
}

function synthetic(chunks){
 return chunks.map((body,index)=>({id:index+1,docId:'doc-'+(index+1),title:'Kaynak '+(index+1),body,start:0,end:1}));
}

test('NLP keeps the archive concept ben and recognizes Turkish inflection without an LLM',async()=>{
 const {NLPIndex}=await import('../src/nlp.mjs');
 const chunks=synthetic(['Bu arayüz kendisini ben diye ifade eder.','Zamansızlık kavramı üzerine açıklama.']);
 const index=new NLPIndex(chunks,chunks.map(c=>({id:c.docId,title:c.title})));
 const personal=await index.search('ben',8);
 assert.ok(personal.some(h=>h.id===1),'The standalone concept ben must survive stop-word handling.');
 assert.ok(personal.find(h=>h.id===1).matchedTerms.length);
 const {stem}=await import('../src/nlp.mjs');assert.equal(stem('bedenle'),'beden');assert.equal(stem('arayüzünden'),'arayuz');assert.equal(stem('bedenselliğin'),'bedensellik');assert.equal(stem('benliğim'),'benlik');assert.notEqual(stem('zamansız'),'zaman');
 const timeless=await index.search('zamansızlığın',8);
 assert.ok(timeless.some(h=>h.id===2),'Inflected zamansızlığın must find zamansızlık.');
});

test('a quoted negative statement is not satisfied by its positive opposite',async()=>{
 const {NLPIndex}=await import('../src/nlp.mjs');
 const positive=synthetic(['Sünnetullah içinde zaman var. Olaylar ölçümlenebilir süreçlerdir.']);
 const onlyPositive=new NLPIndex(positive,positive.map(c=>({id:c.docId,title:c.title})));
 assert.deepEqual(await onlyPositive.search('zaman yok',8),[]);
 const mixed=synthetic(['Sünnetullah içinde zaman var.','Bu boyutta zaman yok. Mekân kavramı yok.']);
 const index=new NLPIndex(mixed,mixed.map(c=>({id:c.docId,title:c.title})));
 const result=await index.search('zaman yok',8);
 assert.ok(result.length);assert.equal(result[0].id,2);
});

test('real no-model searches find Turkish variants and transcript aliases with complete original paragraph context',async()=>{
 const archive=workerArchive('hayirli');
 try{
  const init=await archive.call('init');assert.equal(init.stats.documents,225);assert.equal(init.stats.modelReady,false);
  for(const query of ['zamansızlığın','ben','kübit','qubit']){
   const hits=await archive.call('nlp-search',query,6);
   assert.ok(hits.length,'No results for '+query);
   assert.ok(hits.length<=6);
   if(query==='kübit'||query==='qubit')assert.ok(hits.some(h=>/KaosKozmozFoton|Hayal.*Tasvir/i.test(h.title)),query+' must find the verified passages.');
   for(const hit of hits){
    assert.equal(hit.archive,'hayirli');
    assert.ok(Array.isArray(hit.matchedTerms)&&hit.matchedTerms.length);
    assert.ok(typeof hit.matchKind==='string'&&hit.matchKind.length);
    const doc=await archive.call('doc',hit.docId);
    assert.ok(doc);assert.equal(hit.title,doc.title);assert.equal(hit.url,doc.url);
    assert.ok(Number.isInteger(hit.matchedParagraph));
    assert.ok(hit.start<=hit.matchedParagraph&&hit.matchedParagraph<hit.end);
    assert.ok(hit.contextStart<=hit.start&&hit.contextEnd>=hit.end);
    assert.equal(hit.context,doc.paragraphs.slice(hit.contextStart,hit.contextEnd).join('\n\n'));
    assert.equal(hit.body,doc.paragraphs.slice(hit.start,hit.end).join('\n\n'));
    assert.ok(!hit.speaker||doc.paragraphs.slice(0,hit.contextEnd).some(p=>p.includes(hit.speaker)), 'A displayed speaker must originate in the document.');
   }
  }
  const stats=await archive.call('stats');assert.equal(stats.modelReady,false);
  assert.ok(!archive.events.some(e=>e.event==='model-progress'),'NLP searches must not download a model.');
 }finally{await archive.worker.terminate();}
});

test('NLP search results stay in the selected archive even though numeric source IDs overlap',async()=>{
 const hulusi=workerArchive('hulusi'),hayirli=workerArchive('hayirli');
 try{
  await Promise.all([hulusi.call('init'),hayirli.call('init')]);
  const [left,right]=await Promise.all([hulusi.call('nlp-search','benlik',4),hayirli.call('nlp-search','benlik',4)]);
  assert.ok(left.length&&right.length);
  assert.ok(left.every(h=>h.archive==='hulusi'));assert.ok(right.every(h=>h.archive==='hayirli'));
  assert.equal(await hulusi.call('doc',right[0].docId),null);
  assert.equal(await hayirli.call('doc',left[0].docId),null);
 }finally{await Promise.all([hulusi.worker.terminate(),hayirli.worker.terminate()]);}
});

test('default and explicit quote answers bypass all AI calls and retain long full paragraphs',async()=>{
 const docs=readJSON('data/hayirli/documents.json.gz');
 const metadata=docs.find(d=>d.title.includes('KaosKozmozFoton'));
 assert.ok(metadata);
 const doc=readJSON(metadata.file),paragraph=doc.paragraphs.findIndex(p=>p.length>1600);
 assert.ok(paragraph>=0);
 const contextStart=Math.max(0,paragraph-1),contextEnd=Math.min(doc.paragraphs.length,paragraph+2);
 const hit={id:1,docId:doc.id,title:doc.title,url:doc.url,archive:'hayirli',archiveName:'Hayrettin Zor / Hayırlı',start:paragraph,end:paragraph+1,contextStart,contextEnd,matchedParagraph:paragraph,matchedTerms:['kuantum'],matchKind:'doğrudan',body:doc.paragraphs[paragraph],context:doc.paragraphs.slice(contextStart,contextEnd).join('\n\n')};
 for(const style of [undefined,'quotes']){
  const called=[],saved=[];
  const archive={ready:Promise.resolve(),call:async(op,...args)=>{called.push({op,args});assert.equal(op,'nlp-search');return [hit];}};
  const store={settings:{enabled:true},context:()=>[],add:turn=>saved.push(turn)};
  const ai=Object.fromEntries(['plan','select','answer'].map(method=>[method,()=>{assert.fail('Unexpected AI call: '+method);} ]));
  const result=await ask({archive,store,ai},'Kuantum bilgisayar hakkında alıntı bul','test-thread',style);
  assert.equal(called.length,1);
  assert.ok(result.answer.includes(doc.paragraphs[paragraph]),'The full paragraph must not be cut at 1,600 characters.');
  assert.ok(result.answer.includes(hit.context),'Adjacent original context must remain in the quote.');
  assert.ok(result.answer.includes(doc.title),'The answer must name the full source.');
  assert.equal(result.hits[0].docId,doc.id);assert.equal(saved.length,2);
 }
});
