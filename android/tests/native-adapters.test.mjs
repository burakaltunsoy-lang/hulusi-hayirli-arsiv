import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../web/android.js', import.meta.url), 'utf8');
function setup(voices = [{name: 'Türkçe', voiceURI: 'tr-local', lang: 'tr-TR', localService: true}]) {
  const calls = [], native = {
    getSpeechInfo: () => JSON.stringify({ready: true, available: !!voices.length, voices}),
    ttsSpeak: (...args) => calls.push(['speak', ...args]),
    ttsCancel: () => calls.push(['cancel']),
    micStart: id => calls.push(['mic-start', id]),
    micStop: () => calls.push(['mic-stop']),
    saveText: (...args) => calls.push(['save', ...args]),
    loadText: () => calls.push(['import']),
    copyText: (...args) => calls.push(['copy', ...args]),
    openExternal: (...args) => calls.push(['external', ...args]),
  };
  const window = {NativeArchive: native};
  vm.runInNewContext(source, {window, document: {addEventListener() {}}, URL, Promise, setTimeout, clearTimeout});
  return {window, calls, synth: window.speechSynthesis, Utterance: window.SpeechSynthesisUtterance,
    event: event => window.__archiveNativeEvent(event)};
}

test('native reading pauses at a word boundary and resumes with a new generation', () => {
  const {calls, synth, Utterance, event} = setup();
  const utterance = new Utterance('Birinci bölüm, ikinci bölüm.');
  const boundaries = []; let ended = 0;
  utterance.onboundary = e => boundaries.push(e.charIndex);
  utterance.onend = () => ended++;
  synth.speak(utterance);
  const first = calls.find(c => c[0] === 'speak');
  event({type: 'speech', event: 'boundary', id: first[1], charIndex: 8});
  synth.pause();
  assert.equal(synth.paused, true);
  assert.equal(synth.speaking, true);
  event({type: 'speech', event: 'end', id: first[1]});
  assert.equal(ended, 0);
  synth.resume();
  const resumed = calls.filter(c => c[0] === 'speak').at(-1);
  assert.notEqual(resumed[1], first[1]);
  assert.equal(resumed[2], utterance.text.slice(8));
  event({type: 'speech', event: 'boundary', id: resumed[1], charIndex: 5});
  assert.deepEqual(boundaries, [8, 13]);
  event({type: 'speech', event: 'end', id: resumed[1]});
  assert.equal(ended, 1);
  assert.equal(synth.speaking, false);
});

test('old native speech callbacks cannot affect a new document', () => {
  const {calls, synth, Utterance, event} = setup();
  let oldEnd = 0, newEnd = 0;
  const old = new Utterance('Eski belge'); old.onend = () => oldEnd++;
  synth.speak(old); const oldId = calls.at(-1)[1];
  synth.cancel();
  const next = new Utterance('Yeni belge'); next.onend = () => newEnd++;
  synth.speak(next); const newId = calls.at(-1)[1];
  event({type: 'speech', event: 'end', id: oldId});
  assert.equal(synth.speaking, true);
  assert.equal(oldEnd, 0);
  assert.equal(newEnd, 0);
  event({type: 'speech', event: 'end', id: newId});
  assert.equal(newEnd, 1);
});

test('unavailable Turkish voices are reported instead of inventing a local voice', () => {
  assert.equal(setup([]).synth.getVoices().length, 0);
});

test('JSON backup waits for Android save result, including cancellation', async () => {
  const {window, calls, event} = setup();
  const pending = window.archiveAndroid.exportPersonal('Yedek.json', {favorites: ['a']});
  assert.equal(calls[0][0], 'save');
  assert.equal(JSON.parse(calls[0][2]).favorites[0], 'a');
  await assert.rejects(window.archiveAndroid.exportPersonal('Again.json', {}), /Önce/);
  event({type: 'export', success: false});
  assert.equal(await pending, false);
  const success = window.archiveAndroid.exportPersonal('Yedek.json', {});
  event({type: 'export', success: true});
  assert.equal(await success, true);
});

test('external navigation only accepts HTTPS, and copy uses Android clipboard', async () => {
  const {window, calls} = setup();
  assert.throws(() => window.archiveAndroid.openExternal('javascript:alert(1)'), /Geçersiz/);
  await window.archiveAndroid.openExternal('https://www.ahmedhulusi.org/tr');
  await window.archiveAndroid.copyText('Kaynaklı alıntı');
  assert.equal(calls[0][0], 'external');
  assert.deepEqual(calls[1], ['copy', 'Kaynaklı alıntı']);
});

test('native import waits for bounded native file read and validates JSON', async () => {
  const {window, calls, event} = setup();
  const pending = window.archiveAndroid.importPersonal();
  assert.equal(calls[0][0], 'import');
  event({type: 'import', success: true, text: '{"favorites":["book"]}'});
  assert.equal((await pending).favorites[0], 'book');
  const invalid = window.archiveAndroid.importPersonal();
  event({type: 'import', success: true, text: 'invalid'});
  await assert.rejects(invalid, /geçerli bir JSON/);
  const canceled = window.archiveAndroid.importPersonal();
  event({type: 'import', success: false});
  assert.equal(await canceled, null);
});

test('native microphone waits for hardware readiness and drops stale or stopped audio', async () => {
  const {window, calls, event} = setup();
  const audio = [], errors = [];
  const started = window.archiveAndroid.startMicrophone(pcm => audio.push(pcm), error => errors.push(error.message));
  const id = calls.find(c => c[0] === 'mic-start')[1];
  event({type: 'microphone', event: 'audio', id, pcm: 'AAAA'});
  assert.equal(audio.length, 0);
  event({type: 'microphone', event: 'started', id});
  assert.equal(await started, true);
  event({type: 'microphone', event: 'audio', id: 'old-session', pcm: 'AAAA'});
  event({type: 'microphone', event: 'audio', id, pcm: 'AQIDBA=='});
  assert.deepEqual(audio, ['AQIDBA==']);
  window.archiveAndroid.stopMicrophone();
  event({type: 'microphone', event: 'audio', id, pcm: 'AAAA'});
  event({type: 'microphone', event: 'error', id, error: 'late error'});
  assert.deepEqual(audio, ['AQIDBA==']);
  assert.deepEqual(errors, []);
});

test('microphone permission failure and cancellation reject pending starts cleanly', async () => {
  const {window, calls, event} = setup();
  const denied = window.archiveAndroid.startMicrophone(() => {});
  const id = calls.find(c => c[0] === 'mic-start')[1];
  event({type: 'microphone', event: 'error', id, error: 'Mikrofon izni verilmedi.'});
  await assert.rejects(denied, /Mikrofon izni/);
  const canceled = window.archiveAndroid.startMicrophone(() => {});
  window.archiveAndroid.stopMicrophone();
  await assert.rejects(canceled, error => error.name === 'AbortError');
});

test('a stopped capture can restart and backgrounding releases the new capture', async () => {
  const {window, calls, event} = setup();
  const errors = [];
  let pending = window.archiveAndroid.startMicrophone(() => {}, error => errors.push(error.message));
  const first = calls.filter(c => c[0] === 'mic-start').at(-1)[1];
  event({type: 'microphone', event: 'started', id: first}); await pending;
  window.archiveAndroid.stopMicrophone();
  pending = window.archiveAndroid.startMicrophone(() => {}, error => errors.push(error.message));
  const second = calls.filter(c => c[0] === 'mic-start').at(-1)[1];
  assert.notEqual(second, first);
  event({type: 'microphone', event: 'started', id: second}); await pending;
  event({type: 'background'});
  event({type: 'microphone', event: 'stopped', id: second});
  assert.deepEqual(errors, []);
  assert.equal(calls.at(-1)[0], 'mic-stop');
});
