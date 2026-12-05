export const archives=Object.freeze({hulusi:{name:'Ahmed Hulusi',label:'Ahmed Hulusi Arşivi'},hayirli:{name:'Hayrettin Zor',label:'Hayrettin Zor / Hayırlı Arşivi'}});
const normalize=s=>String(s).replace(/[ıİ]/g,'i').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[’‘ʼ`]/g,"'");
// Route only explicit source instructions, not a person's name quoted in a question.
export function routeQuestion(question,fallback='hulusi',previous=''){
 const raw=String(question).trim(),q=normalize(raw),matches=[];
 const re=/\b(ahme[dt]\s+hulusi|hulusi|hayrettin(?:\s+zor)?|hayirli)(?:\s*'?\s*(?:nin|nun))?\s*(?:arsiv(?:i)?(?:n)?(?:den|e\s+gore)|'?\s*(?:den|dan|ten|tan)|'?\s*[ey]?[ae]\s+gore)/g;
 for(const m of q.matchAll(re))matches.push({brand:/hulusi/.test(m[1])?'hulusi':'hayirli',start:m.index,end:m.index+m[0].length});
 if(new Set(matches.map(m=>m.brand)).size>1)throw Error('Bu turda tek arşiv seç: Ahmed Hulusi veya Hayrettin Zor. İki arşivin cevaplarını ayrı ayrı sorabilirsin.');
 const brand=matches.at(-1)?.brand||fallback;
 let clean=raw;for(const m of [...matches].reverse())clean=clean.slice(0,m.start)+clean.slice(m.end);
 clean=clean.replace(/\b(?:cevapla|yanıtla|yanitla|cevap\s+ver|yanıt\s+ver|yanit\s+ver)\b/giu,'').replace(/^[\s,.:;!\-]+|[\s,.:;!\-]+$/g,'').trim();
 // Removing Turkish accents does not change string length for the names we match.
 const reuse=matches.length&&(!clean||/^(?:bunu|bu soruyu|aynı soruyu|ayni soruyu|peki|bir de|de|da|lütfen|lutfen)[\s?.!]*$/iu.test(clean));
 if(reuse&&!previous)throw Error('Hangi soruyu bu arşivden yanıtlamamı istersin? Sorunu da yazabilir veya söyleyebilirsin.');
 return {brand,question:reuse?previous:(matches.length?clean:raw),explicit:!!matches.length};
}
