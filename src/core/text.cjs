'use strict';
const stop=new Set('acaba ama ancak bana bazı ben beni benim bir bize bu buna bunu bunun da daha de diye en gibi hangi hem her için ile ise kadar ki kim mı mi mu mü nasıl ne neden nedir nerede olan olarak olabilir oluyor onu onun o şu ve veya ya yani yapıyor'.split(' ').map(normalize));
function normalize(s){return String(s).replace(/[ıİ]/g,'i').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();}
function terms(s){return [...new Set(normalize(s).split(/\s+/).filter(t=>t.length>2&&!stop.has(t)))];}
function speechText(s){return String(s).replace(/\[\d+\]/g,'').replace(/[*#_`]/g,'').trim();}
function segments(value,max=1800){const text=speechText(value),out=[];let start=0;while(start<text.length){let end=Math.min(start+max,text.length);if(end<text.length){let cut=Math.max(text.lastIndexOf('.',end),text.lastIndexOf('?',end),text.lastIndexOf('\n',end));if(cut>start+600)end=cut+1;else{cut=text.lastIndexOf(' ',end);if(cut>start)end=cut;}if(/[\uD800-\uDBFF]/.test(text[end-1]))end--;}
const part=text.slice(start,end).trim();if(part)out.push(part);start=end;}return out;}
function paragraphs(text){const out=[];let buffer='';const speaker=/^\.?\s*(Hayre+t+in|Hayreddin|Hayrettiin|Hayrrettin|Hayerttin|Hayreettin|Harettin|Konuşmacı(?:lar)?|Diğer [Kk]onuşmacı|Recep|Selman|Zehra|Hüsnü|Ahmet|Nuray|Haşim|Tamer|Soru|Cevap|Sunucu|Yaşar Nuri|Üstad)\s*:/iu;
for(let line of text.replace(/\r/g,'').replace(/New Section \d+ Page \d+/g,'').split('\n')){line=line.trim();if(!line||speaker.test(line)){if(buffer){out.push(buffer);buffer='';}}if(line)buffer+=(buffer?' ':'')+line;}if(buffer)out.push(buffer);return out;}
function chunks(paras){const out=[];let start=0;while(start<paras.length){let end=start,n=0;while(end<paras.length&&(n<2100||end===start))n+=paras[end++].length+2;out.push({start,end,body:paras.slice(start,end).join('\n\n')});if(end===paras.length)break;start=end-start>1&&paras[end-1].length<600?end-1:end;}return out;}
exports.normalize=normalize;exports.terms=terms;exports.segments=segments;exports.speechText=speechText;exports.paragraphs=paragraphs;exports.chunks=chunks;
