// Deterministic archive retrieval. No network, model weights, or generated prose.
const STOP=new Set('acaba ama ancak bana bazi bir bize bu buna bunu bunun da daha de diye en gibi hangi hem her icin ile ise kadar ki kim mi mu nasil ne neden nedir nerede olarak olabilir oluyor onu onun o su ve veya ya yani yapar yapariz yapilan yapan soyle anlat cevap ver bilgi alakali ilgili hakkinda bul bulalim goster getir misin musun lutfen'.split(' '));
const NEGATIVE=new Set(['yok','degil','degildir','olmadigi','olmadigini','olmamasi']);
export function normalize(value){return String(value).replace(/[ıİ]/g,'i').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();}
// Conservative inflection handling, with explicit lexical families below for derivation.
const ROOTS=['zamansizlik','mekansizlik','bedensellik','arayuz','benlik','kimlik','bilinc','kuantum','kuantsal','zaman','mekan','beden','zikir','kubit','qubit','suur','ruh','ben'];
const INFLECTION=/^(?:(?:i|u|a|e|n|m|in|un|im|um|dan|den|da|de|la|le|yla|yle|lar|ler|imiz|umuz|iniz|unuz|nin|nun|nden|ndan|sinin|sunun|dir|dur|tir|tur|na|ne)){1,4}$/;
const ROOT_BUCKETS=new Map();for(const root of ROOTS)for(const form of new Set([root,root.endsWith('k')?root.slice(0,-1)+'g':root])){const prefix=form.slice(0,2);if(!ROOT_BUCKETS.has(prefix))ROOT_BUCKETS.set(prefix,[]);ROOT_BUCKETS.get(prefix).push({root,form});}
export function stem(value){let w=normalize(value);for(const {root,form} of ROOT_BUCKETS.get(w.slice(0,2))||[])if(w===form||w.startsWith(form)&&INFLECTION.test(w.slice(form.length)))return root;if(w.length<5)return w;for(let pass=0;pass<2;pass++){const m=w.match(/(larinizdan|lerinizden|larindan|lerinden|larinin|lerinin|lardan|lerden|larina|lerine|larini|lerini|nizdan|nizden|inizin|inizim|iniz|unuz|unuz|imiz|umuz|sinin|sunun|sini|sunu|ndan|nden|daki|deki|dan|den|nin|nun|lar|ler|dir|dur|tir|tur|yla|yle|la|le|yi|yu|in|un|im|um)$/);if(!m||w.length-m[0].length<3)break;w=w.slice(0,-m[0].length);if(w.endsWith('g'))w=w.slice(0,-1)+'k';}return w;}
const FAMILIES=[
 {id:'timeless',aliases:['zamansız','zamansızlık','zamansızca','zamanüstü','zaman üstü'],related:['ezel','dehr','zaman yok','zamanın olmadığı','zaman ve mekan kavramı yoktur']},
 {id:'spaceless',aliases:['mekansız','mekansızlık','mekân üstü'],related:['non locality','nonlocality','mekan yok']},
 {id:'qubit',aliases:['kübit','qubit','kubit','qbit'],variants:['küp bit'],related:['kuantum bilgisayar','0 1 arasındaki','olasılık']},
 {id:'interface',aliases:['arayüz','ara yüz'],related:['kişilik','benlik','beşduyu','beş duyu','beden kabul']},
 {id:'self',aliases:['benlik'],related:['ben','kişilik','arayüz','biyolojik ben']},
 {id:'body',aliases:['beden','bedensel','bedensellik'],related:[]},
 {id:'awareness',aliases:['bilinç','bilinçli'],related:['şuur','şuursal','farkındalık']},
 {id:'quantum',aliases:['kuantum','kuantsal','kuantumsal'],related:[]},
 {id:'remembrance',aliases:['zikir','zikr','zikretmek'],related:[]},
 {id:'knowing',aliases:['kendini tanımak','kendini bilmek'],related:['men arefe','marifet']},
];
const words=value=>normalize(value).split(/\s+/).filter(Boolean);
const hasPhrase=(text,phrase)=>(' '+text+' ').includes(' '+normalize(phrase)+' ');
function nearTypo(a,b){if(Math.abs(a.length-b.length)>1)return false;if(a===b)return true;if(a.length===b.length){const mismatch=[];for(let i=0;i<a.length;i++)if(a[i]!==b[i])mismatch.push(i);return mismatch.length===1||mismatch.length===2&&mismatch[1]===mismatch[0]+1&&a[mismatch[0]]===b[mismatch[1]]&&a[mismatch[1]]===b[mismatch[0]];}let i=0,j=0,miss=0;while(i<a.length&&j<b.length){if(a[i]===b[j]){i++;j++;}else{if(++miss>1)return false;a.length>b.length?i++:j++;}}return true;}
export function makeQuery(question){const terms=[];for(const label of String(question).match(/[\p{L}\p{N}]+/gu)||[]){const value=normalize(label);if(value.length<2||STOP.has(value)||terms.some(t=>t.value===value))continue;terms.push({value,root:stem(value),label});}
 const roots=new Set(terms.map(t=>t.root)),phrases=[];for(const f of FAMILIES){const trigger=f.aliases.some(a=>words(a).length===1?roots.has(stem(a)):hasPhrase(normalize(question),a))||(f.id==='self'&&roots.has('ben'))||(f.id==='timeless'&&/\bzaman[a-z]*(?: [a-z]+){0,3} (?:yok[a-z]*|olma[a-z]*)\b/.test(normalize(question)));
 if(trigger){for(const [kind,weight,values]of [['doğrudan',1,f.aliases],['yazım varyantı',.75,f.variants||[]],['ilişkili kavram',.4,f.related]])for(const text of values)phrases.push({text,norm:normalize(text),roots:words(text).map(stem),kind,weight,group:f.id});}}
 return {question:String(question),terms,phrases,negative:terms.some(t=>NEGATIVE.has(t.value)),content:terms.filter(t=>!NEGATIVE.has(t.value))};}
export class NLPIndex{
 constructor(chunks,documents=[]){this.chunks=chunks;this.docs=new Map(documents.map(d=>[d.id,d]));this.postings=new Map();this.vocabulary=new Map();this.texts=[];this.titleTexts=[];let length=0;
  chunks.forEach((h,index)=>{const text=normalize(h.body),title=normalize([h.title,this.docs.get(h.docId)?.title,h.subtitle].filter(Boolean).join(' '));this.texts.push(text);this.titleTexts.push(title);const tokens=words(text),tf=new Map();length+=tokens.length;for(const word of tokens){const root=stem(word);tf.set(root,(tf.get(root)||0)+1);if(root.length>=5){const key=root.slice(0,3);if(!this.vocabulary.has(key))this.vocabulary.set(key,new Set());this.vocabulary.get(key).add(root);}}for(const root of new Set([...tf.keys(),...words(title).map(stem)])){if(!this.postings.has(root))this.postings.set(root,new Map());this.postings.get(root).set(index,tf.get(root)||.5);}});this.average=length/Math.max(1,chunks.length);
 }
 plan(question){const plan=makeQuery(question);for(const term of plan.terms){term.typos=[];if(!this.postings.has(term.root)&&term.root.length>=6)for(const candidate of this.vocabulary.get(term.root.slice(0,3))||[]){if(nearTypo(term.root,candidate))term.typos.push(candidate);if(term.typos.length>=10)break;}}return plan;}
 negativeMatch(text,plan){if(!plan.negative)return true;const tokens=words(text);if(plan.phrases.some(p=>p.group==='timeless'&&hasPhrase(text,p.norm)))return true;for(let i=0;i<tokens.length;i++){if(!/^(?:yok|degil|olma)/.test(tokens[i]))continue;const nearby=tokens.slice(Math.max(0,i-6),i+3).map(stem);if(plan.content.some(t=>nearby.includes(t.root)))return true;}return false;}
 evaluate(value,plan,title=''){const text=normalize(value),titleText=normalize(title),tokens=words(text),tf=new Map();for(const word of tokens){const root=stem(word);tf.set(root,(tf.get(root)||0)+1);}let score=0;const matched=new Set(),kinds=new Set();let coverage=0;
  if(!this.negativeMatch(text,plan))return {score:0,matchedTerms:[],matchKind:'doğrudan'};
  for(const t of plan.content){let count=tf.get(t.root)||0,typo=false;if(!count)for(const v of t.typos||[])if(tf.has(v)){count=tf.get(v);typo=true;break;}if(count){const df=this.postings.get(t.root)?.size||1,idf=Math.log(1+(this.chunks.length-df+.5)/(df+.5));score+=(typo?.55:1)*(2+idf)*count*2.2/(count+1.2*(.25+.75*tokens.length/this.average));matched.add(t.label);kinds.add(typo?'yazım varyantı':'doğrudan');coverage++;}if(words(titleText).map(stem).includes(t.root))score+=2;}
  const bestGroup=new Map(),groupCounts=new Map();for(const p of plan.phrases){const present=hasPhrase(text,p.norm)||p.roots.length===1&&tf.has(p.roots[0]);if(!present)continue;groupCounts.set(p.group,(groupCounts.get(p.group)||0)+1);const old=bestGroup.get(p.group);if(!old||p.weight>old.weight)bestGroup.set(p.group,p);}
  for(const p of bestGroup.values()){score+=14*p.weight+.75*Math.min(2,(groupCounts.get(p.group)||1)-1);matched.add(p.text);kinds.add(p.kind);}
  if(plan.content.length>1&&hasPhrase(text,plan.content.map(t=>t.value).join(' ')))score+=12;
  if(plan.content.length>1&&coverage>1)score*=1+.25*(coverage-1);
  const meaningful=coverage>0||bestGroup.size>0;if(!meaningful)return {score:0,matchedTerms:[],matchKind:'doğrudan'};
  return {score,matchedTerms:[...matched],matchKind:coverage>0&&kinds.has('doğrudan')?'doğrudan':kinds.has('yazım varyantı')?'yazım varyantı':'ilişkili kavram',coverage};
 }
 search(question,limit=24){const plan=this.plan(question);if(!plan.content.length)return [];const candidates=new Set();for(const root of new Set([...plan.content.flatMap(t=>[t.root,...t.typos]),...plan.phrases.flatMap(p=>p.roots)]))for(const i of this.postings.get(root)?.keys()||[])candidates.add(i);
  return [...candidates].map(i=>({...this.chunks[i],...this.evaluate(this.chunks[i].body,plan,this.titleTexts[i])})).filter(h=>h.score>0).sort((a,b)=>b.score-a.score||a.id-b.id).slice(0,Math.max(1,Math.min(100,limit)));
 }
}
