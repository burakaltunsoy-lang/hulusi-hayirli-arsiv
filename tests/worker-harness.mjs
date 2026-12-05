import {workerData,parentPort} from 'node:worker_threads';import fs from 'node:fs/promises';import path from 'node:path';import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../dist/',import.meta.url));
globalThis.onmessage=null;globalThis.postMessage=value=>parentPort.postMessage(value);globalThis.location={origin:'https://archive.test',href:'https://archive.test/archive-worker.js?archive='+(workerData?.archive||'hulusi')};
globalThis.fetch=async url=>{const parsed=new URL(url,'https://archive.test');const file=path.resolve(root,'.'+parsed.pathname);if(!file.startsWith(root))return new Response('',{status:403});try{return new Response(await fs.readFile(file),{headers:{'Content-Type':file.endsWith('.wasm')?'application/wasm':'application/octet-stream'}});}catch{return new Response('',{status:404});}};
await import('../dist/archive-worker.js');parentPort.on('message',data=>globalThis.onmessage({data}));
