// Run after preparing/building the APK. Uses only bundled bytes, never the hosted site.
// PLAYWRIGHT_MODULE can point to an existing Playwright installation outside this repo.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const {chromium} = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const root = path.resolve(import.meta.dirname, '../build/assets/web');
const browser = await chromium.launch({executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage']});
const context = await browser.newContext({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true, ignoreHTTPSErrors: true});
const external = [], errors = [], requests = [];
const types = {'.html':'text/html', '.js':'application/javascript', '.mjs':'application/javascript', '.css':'text/css', '.json':'application/json', '.gz':'application/gzip', '.png':'image/png', '.wasm':'application/wasm', '.txt':'text/plain'};
const csp = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self' blob:; connect-src 'self' https://api.openai.com wss://api.openai.com; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'";
await context.route('**/*', async route => {
  const url = new URL(route.request().url());
  if (url.hostname !== 'appassets.androidplatform.net') { external.push(url.origin); return route.abort(); }
  requests.push(url.pathname);
  const file = path.resolve(root, '.' + (url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname)));
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) return route.fulfill({status: 404, body:'Not Found'});
  return route.fulfill({status: 200, contentType: types[path.extname(file)] || 'application/octet-stream', headers: {'Content-Security-Policy':csp, 'X-Content-Type-Options':'nosniff'}, body: fs.readFileSync(file)});
});
await context.addInitScript(() => {
  window.nativeCalls = [];
  window.NativeArchive = {
    getSpeechInfo: () => JSON.stringify({ready:true,available:true,voices:[{name:'Test Türkçe',voiceURI:'tr-local',lang:'tr-TR',localService:true,default:true}]}),
    ttsSpeak: (...args) => window.nativeCalls.push(['speak',...args]),
    ttsCancel: () => window.nativeCalls.push(['cancel']),
    copyText: value => window.nativeCalls.push(['copy',value]),
    openExternal: value => window.nativeCalls.push(['external',value]),
    saveText: (name,text) => { window.nativeCalls.push(['save',name,text]); queueMicrotask(() => window.__archiveNativeEvent({type:'export',success:true})); },
    loadText: () => queueMicrotask(() => window.__archiveNativeEvent({type:'import',success:false})),
  };
});
const page = await context.newPage();
page.on('pageerror', e => errors.push(e.message));
let activeWorkers = 0;
page.on('worker', worker => { activeWorkers++; worker.on('close', () => activeWorkers--); });
try {
  await page.goto('https://appassets.androidplatform.net/index.html');
  await page.waitForFunction(() => document.querySelector('[data-archive="hayirli"]')?.disabled === false, {timeout: 60000});
  const init = await page.evaluate(() => window.archive.call('bootstrap'));
  console.log('Hulusi archive ready');
  assert.equal(init.stats.documents, 2960);
  assert.equal(init.settings.speechEngine, 'local');
  assert.equal(init.settings.keyPresent, false);
  assert.equal(init.stats.modelReady, false);
  await page.fill('#question', 'zikir ve düşünce');
  await page.click('#askButton');
  await page.waitForSelector('.source-card', {timeout:60000});
  assert.ok((await page.locator('.source-card').allTextContents()).some(v => /Zikir|İman/i.test(v)));
  await page.click('[data-archive="hayirli"]');
  await page.waitForFunction(() => document.getElementById('selectedArchive')?.textContent.includes('Hayrettin') && !document.getElementById('askButton').disabled, {timeout:60000});
  const hayirli = await page.evaluate(() => window.archive.call('bootstrap'));
  console.log('Hayirli archive ready');
  assert.equal(hayirli.stats.documents, 225);
  assert.equal(hayirli.stats.modelReady, false);
  await page.click('.nav[data-view="chat"]');
  await page.fill('#question', 'Arap yarımadası');
  await page.click('#askButton');
  await page.waitForSelector('.source-card', {timeout:60000});
  const source = page.locator('.source-card').filter({hasText:'ResullerNedenArap'}).first();
  await source.waitFor({timeout:60000});
  await source.click();
  await page.waitForFunction(() => document.getElementById('readerTitle').textContent.includes('ResullerNedenArap'));
  const fullText = await page.locator('#readerBody').innerText();
  console.log('Full source opened');
  assert.ok(fullText.includes('Viyana'));
  assert.ok(fullText.includes('Freud'));
  assert.ok(fullText.includes('Stalin'));
  assert.ok(fullText.includes('Tito'));
  assert.equal(await page.locator('#readerBody p').count(), 14);
  await page.click('#readDocument');
  await page.waitForFunction(() => window.nativeCalls.some(c => c[0] === 'speak'));
  const firstSpeech = await page.evaluate(() => window.nativeCalls.filter(c => c[0] === 'speak').at(-1));
  await page.evaluate(id => window.__archiveNativeEvent({type:'speech',event:'boundary',id,charIndex:2}), firstSpeech[1]);
  await page.click('#pauseRead');
  await page.click('#pauseRead');
  const resumed = await page.evaluate(() => window.nativeCalls.filter(c => c[0] === 'speak').at(-1));
  assert.notEqual(resumed[1], firstSpeech[1]);
  assert.equal(resumed[2], firstSpeech[2].slice(2));
  await page.click('#backToLibrary');
  assert.equal(await page.locator('#libraryFilters').isVisible(), true);
  await page.click('[data-archive="hulusi"]');
  await page.waitForFunction(() => document.getElementById('selectedArchive')?.textContent.includes('Ahmed') && !document.getElementById('askButton').disabled, {timeout:60000});
  const restored = await page.evaluate(() => window.archive.call('bootstrap'));
  assert.equal(restored.stats.documents, 2960);
  await page.waitForFunction(() => document.getElementById('archiveCount').textContent.includes('2960'));
  assert.equal(activeWorkers, 1);
  const backup = await page.evaluate(() => window.archive.call('personal-export'));
  assert.equal(backup, true);
  const saved = await page.evaluate(() => JSON.parse(window.nativeCalls.find(c => c[0] === 'save')[2]));
  assert.equal(saved.format, 'arsiv-personal-v1');
  assert.ok(!JSON.stringify(saved).includes('apiKey'));
  assert.equal(await page.evaluate(() => window.archive.call('personal-import')), false);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.equal(requests.some(url => /model\/encoder|model.*part/.test(url)), false);
  assert.deepEqual(external, []);
  assert.deepEqual(errors, []);
  const report = {mobile_viewport:'390x844',hulusi:2960,hayirli:225,offline_asset_origin:true,external_requests:external.length,optional_model_loaded:false,native_adapter_simulated:true,physical_android_tested:false,full_sohbet_paragraphs:14,reading_pause_resume:true,single_worker_after_switch:true,json_backup:true,errors};
  fs.writeFileSync(path.resolve(import.meta.dirname, '../build/browser-smoke.json'), JSON.stringify(report,null,2));
  console.log(JSON.stringify(report,null,2));
} catch(error) {
  await page.screenshot({path:path.resolve(import.meta.dirname, '../build/browser-failure.png')}).catch(()=>{});
  console.log(JSON.stringify(await page.evaluate(() => Object.fromEntries(['question','askButton','askForm','chatMessages','readingBar'].map(id => {const r=document.getElementById(id).getBoundingClientRect();return [id,{x:r.x,y:r.y,width:r.width,height:r.height}];}))).catch(()=>({})),null,2));
  throw error;
} finally { await browser.close(); }
