// Android UI regression check with a mocked OpenAI session and native microphone.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
const root=path.resolve(import.meta.dirname,'../build/assets/web');
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
const context=await browser.newContext({viewport:{width:360,height:800},isMobile:true,hasTouch:true,ignoreHTTPSErrors:true});
const errors=[],unexpected=[];
await context.route('**/*',async route=>{
 const url=new URL(route.request().url());
 if(url.origin==='https://api.openai.com'&&url.pathname==='/v1/realtime/client_secrets')return route.fulfill({contentType:'application/json',body:JSON.stringify({value:'test-ephemeral-session'})});
 if(url.hostname!=='appassets.androidplatform.net'){unexpected.push(url.origin);return route.abort();}
 const file=path.resolve(root,'.'+(url.pathname==='/'?'/index.html':url.pathname));
 if(!file.startsWith(root+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:'Not Found'});
 const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.gz':'application/gzip','.png':'image/png','.mjs':'application/javascript','.wasm':'application/wasm'}[path.extname(file)]||'application/octet-stream';
 return route.fulfill({contentType:mime,body:fs.readFileSync(file)});
});
await context.addInitScript(()=>{
 window.nativeCalls=[];window.socketPackets=[];window.microphoneBehavior='success';window.webMicRequested=0;
 const event=value=>queueMicrotask(()=>window.__archiveNativeEvent(value));
 window.NativeArchive={
  getSpeechInfo:()=>JSON.stringify({ready:true,available:true,voices:[{name:'Test',lang:'tr-TR',localService:true}]}),
  ttsSpeak:(...args)=>window.nativeCalls.push(['speak',...args]),ttsCancel:()=>window.nativeCalls.push(['cancel']),
  micStart:id=>{window.nativeCalls.push(['mic-start',id]);setTimeout(()=>event({type:'microphone',event:window.microphoneBehavior==='error'?'error':'started',id,error:'Mikrofon başka bir uygulama tarafından kullanılıyor.'}),5);},
  micStop:()=>window.nativeCalls.push(['mic-stop']),copyText(){},openExternal(){},saveText(){},loadText(){}
 };
 class TestSocket extends EventTarget{
  constructor(){super();this.readyState=0;this.bufferedAmount=0;queueMicrotask(()=>{this.readyState=1;this.dispatchEvent(new Event('open'));});}
  send(raw){const packet=JSON.parse(raw);window.socketPackets.push(packet);if(packet.type==='session.update'&&!this.configured){this.configured=true;queueMicrotask(()=>this.dispatchEvent(new MessageEvent('message',{data:JSON.stringify({type:'session.updated'})})));}}
  close(){this.readyState=3;this.dispatchEvent(new Event('close'));}
 }
 window.WebSocket=TestSocket;
 if(navigator.mediaDevices)navigator.mediaDevices.getUserMedia=()=>{window.webMicRequested++;return Promise.reject(Error('Could not start audio source'));};
});
const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
try{
 await page.goto('https://appassets.androidplatform.net/index.html');
 await page.waitForFunction(()=>document.querySelector('[data-archive="hayirli"]')?.disabled===false,null,{timeout:60000});
 await page.click('.nav[data-view="voice"]');
 for(const size of [{width:360,height:640},{width:390,height:844},{width:360,height:800}]){
  await page.setViewportSize(size);
  await page.evaluate(()=>notice('Mikrofon açılamadı: Could not start audio source'));
  assert.equal(await page.locator('#readingBar').isVisible(),false);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.locator('#interruptLive').scrollIntoViewIfNeeded();
  const boxes=await page.evaluate(()=>{
   const ids=['startLive','muteLive','interruptLive','liveStatus'];
   const rect=id=>{const r=document.getElementById(id).getBoundingClientRect();return {x:r.x,y:r.y,right:r.right,bottom:r.bottom,width:r.width,height:r.height};};
   return {items:ids.map(rect),view:rect('view-voice'),viewport:{width:innerWidth,height:innerHeight}};
  });
  for(const item of boxes.items){assert.ok(item.x>=-1&&item.right<=size.width+1);assert.ok(item.height>0);}
  for(let i=0;i<boxes.items.length;i++)for(let j=i+1;j<boxes.items.length;j++){
   const a=boxes.items[i],b=boxes.items[j];assert.ok(Math.min(a.right,b.right)-Math.max(a.x,b.x)<=1||Math.min(a.bottom,b.bottom)-Math.max(a.y,b.y)<=1,'live controls overlap');
  }
  assert.ok(boxes.items[2].bottom<=boxes.view.bottom+1,'interrupt control cannot be reached by scrolling');
 }
 await page.evaluate(()=>{
  for(const node of document.querySelectorAll('button span,button,p,small,h1,h2,strong,a,label')){const n=parseFloat(getComputedStyle(node).fontSize);if(n>0)node.style.fontSize=(n*1.3)+'px';}
 });
 await page.locator('#interruptLive').scrollIntoViewIfNeeded();
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 const statusBox=await page.locator('#liveStatus').boundingBox(),interruptBox=await page.locator('#interruptLive').boundingBox();
 assert.ok(statusBox.y>=interruptBox.y+interruptBox.height-1,'large text overlaps control');
 await page.screenshot({path:path.resolve(import.meta.dirname,'../build/live-layout-large-text.png')});
 await page.evaluate(()=>window.archive.call('save-settings',{key:'test-only-live-key',realtimeModel:'test-model'}));
 await page.click('#startLive');
 await page.waitForFunction(()=>!document.getElementById('muteLive').disabled);
 assert.equal(await page.evaluate(()=>window.webMicRequested),0);
 const first=await page.evaluate(()=>window.nativeCalls.filter(c=>c[0]==='mic-start').at(-1)[1]);
 await page.evaluate(id=>window.__archiveNativeEvent({type:'microphone',event:'audio',id,pcm:'AQIDBA=='}),first);
 assert.equal(await page.evaluate(()=>window.socketPackets.filter(p=>p.type==='input_audio_buffer.append').at(-1).audio),'AQIDBA==');
 await page.click('#muteLive');
 assert.ok((await page.locator('#muteLive').textContent()).includes('aç'));
 await page.click('#muteLive');
 await page.waitForFunction(()=>window.nativeCalls.filter(c=>c[0]==='mic-start').length===2);
 const second=await page.evaluate(()=>window.nativeCalls.filter(c=>c[0]==='mic-start').at(-1)[1]);assert.notEqual(first,second);
 await page.click('#startLive');
 await page.waitForFunction(()=>document.getElementById('startLive').textContent==='Sohbeti başlat');
 await page.evaluate(()=>window.microphoneBehavior='error');await page.click('#startLive');
 await page.waitForFunction(()=>document.getElementById('notice').textContent.includes('başka bir uygulama'));
 await page.waitForFunction(()=>document.getElementById('startLive').textContent==='Sohbeti başlat');
 assert.equal(await page.locator('#muteLive').isDisabled(),true);
 await page.evaluate(()=>window.microphoneBehavior='success');await page.click('#startLive');
 await page.waitForFunction(()=>!document.getElementById('muteLive').disabled);
 assert.equal(await page.locator('#notice').textContent(),'');
 await page.screenshot({path:path.resolve(import.meta.dirname,'../build/live-layout-ready.png')});
 await page.evaluate(()=>window.__archiveNativeEvent({type:'background'}));
 await page.waitForFunction(()=>document.getElementById('startLive').textContent==='Sohbeti başlat');
 await page.click('.nav[data-view="chat"]');assert.equal(await page.locator('#readingBar').isVisible(),true);
 assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
 const report={viewports:['360x640','390x844','360x800'],large_text:true,no_overlap:true,reader_hidden_only_in_live_view:true,native_microphone_flow_mocked:true,broken_web_microphone_unused:true,mute_restart:true,start_failure_recoverable:true,background_stops_capture:true,paid_api_called:false,physical_android_tested:false,errors};
 fs.writeFileSync(path.resolve(import.meta.dirname,'../build/live-layout.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
}catch(error){await page.screenshot({path:path.resolve(import.meta.dirname,'../build/live-layout-failure.png')}).catch(()=>{});throw error;}finally{await browser.close();}
