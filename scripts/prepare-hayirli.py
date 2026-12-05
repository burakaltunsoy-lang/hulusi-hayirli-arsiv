from pathlib import Path
import json,gzip,hashlib
R=Path(__file__).resolve().parents[1];source=Path('/workspace/arsiv-desktop/assets/hayirli');out=R/'data-input'/'hayirli';out.mkdir(exist_ok=True);assets={}
def put(name,data):
 p=out/name;p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes(data);assets['data/hayirli/'+name]={'bytes':len(data),'sha256':hashlib.sha256(data).hexdigest()}
def gz(name,obj):put(name,gzip.compress(json.dumps(obj,ensure_ascii=False,separators=(',',':')).encode(),mtime=0))
data=json.loads(gzip.decompress((source/'archive.json.gz').read_bytes()));summaries=[]
for d in data['documents']:
 d={**d,'archive':'hayirli','archiveName':'Hayrettin Zor / Hayırlı','category':d['year']+' sohbetleri','bookTitle':d.get('month',''),'kind':'pdf' if d.get('mime')=='application/pdf' else 'sohbet'}
 file='docs/'+d['id']+'.json.gz';doc={k:v for k,v in d.items() if k not in ['fullText','paragraphOffsets']};gz(file,doc)
 summary={k:v for k,v in d.items() if k not in ['fullText','paragraphOffsets','paragraphs']};summary.update({'paragraphs':len(d['paragraphs']),'characters':len(d.get('fullText') or '\n\n'.join(d['paragraphs'])),'file':'data/hayirli/'+file});summaries.append(summary)
gz('documents.json.gz',summaries);gz('chunks.json.gz',data['chunks']);put('index.bin.gz',(source/'index.bin.gz').read_bytes())
shared=json.loads((R/'data-input/manifest.json').read_text());shared_names=['data/dense.bin','data/vocab.txt',*shared['modelParts']]
assets.update({k:shared['assets'][k] for k in shared_names})
config=json.loads((source/'brand.json').read_text());config.update({'name':'Hayrettin Zor Arşivi','version':'3.2.0-web','sourceRoot':None,'sourceDate':'2026-07-19','subtitle':'Hayırlı · 2023–2026 sohbet metinleri'})
manifest={'version':'hayirli-web-2026-11-25','config':config,'documents':len(summaries),'chunks':len(data['chunks']),'windows':35462,'assets':assets,'modelParts':shared['modelParts']}
(out/'manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,separators=(',',':')))
print(json.dumps({'documents':len(summaries),'pdfs':sum(d['kind']=='pdf' for d in summaries),'chunks':len(data['chunks']),'sharedEncoder':True}))
