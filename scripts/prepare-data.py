from pathlib import Path
import json,gzip,hashlib,shutil
R=Path(__file__).resolve().parents[1];source=Path('/workspace/arsiv-desktop/assets/hulusi');out=R/'data-input';out.mkdir(exist_ok=True);assets={}
def put(name,data):
 p=out/name;p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes(data);assets['data/'+name]={'bytes':len(data),'sha256':hashlib.sha256(data).hexdigest()}
def gz(name,obj):put(name,gzip.compress(json.dumps(obj,ensure_ascii=False,separators=(',',':')).encode(),mtime=0))
data=json.loads(gzip.decompress((source/'archive.json.gz').read_bytes()));summaries=[]
for d in data['documents']:
 file='docs/'+d['id']+'.json.gz';doc={k:v for k,v in d.items() if k not in ['fullText','paragraphOffsets']};gz(file,doc)
 summary={k:v for k,v in d.items() if k not in ['fullText','paragraphOffsets','paragraphs']};summary.update({'paragraphs':len(d['paragraphs']),'characters':len(d.get('fullText') or '\n\n'.join(d['paragraphs'])),'file':'data/'+file});summaries.append(summary)
gz('documents.json.gz',summaries);gz('chunks.json.gz',data['chunks'])
for name in ['index.bin.gz','dense.bin','vocab.txt','LICENSE-APACHE-2.0.txt','ONNXRUNTIME-LICENSE.txt','MODEL-CARD.md','NOTICE-SOURCE.txt']:put(name,(source/name).read_bytes())
model=Path('/workspace/hulusi-asistan/app/src/main/assets/semantic/encoder.onnx').read_bytes();model_parts=[]
for i,start in enumerate(range(0,len(model),20*1024*1024)):
 name=f'model/encoder-{i:02d}.bin';put(name,model[start:start+20*1024*1024]);model_parts.append('data/'+name)
config=json.loads((source/'brand.json').read_text());config.update({'name':'Hulûsi Arşivi','version':'3.1.0-web','sourceRoot':None})
manifest={'version':'3.1-web-2026-11-25','config':config,'documents':len(summaries),'chunks':len(data['chunks']),'windows':55185,'assets':assets,'modelParts':model_parts}
(out/'manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,separators=(',',':')))
print(json.dumps({'documents':len(summaries),'chunks':len(data['chunks']),'files':len(assets),'bytes':sum(v['bytes'] for v in assets.values())}))
