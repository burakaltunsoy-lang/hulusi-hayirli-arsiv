/* Native Android adapters; loaded before the shared web application. */
(() => {
  'use strict';
  const native = window.NativeArchive;
  if (!native) return;
  class Events {
    constructor() { this.listeners = new Map(); }
    addEventListener(type, fn) { if (!this.listeners.has(type)) this.listeners.set(type, new Set()); this.listeners.get(type).add(fn); }
    removeEventListener(type, fn) { this.listeners.get(type)?.delete(fn); }
    emit(type, values = {}) { const event = {type, ...values}; this['on' + type]?.(event); for (const fn of this.listeners.get(type) || []) fn(event); }
  }
  class Utterance extends Events {
    constructor(text = '') { super(); this.text = String(text); this.lang = 'tr-TR'; this.rate = 1; this.pitch = 1; this.volume = 1; this.voice = null; }
  }
  class Synthesis extends Events {
    constructor() { super(); this.paused = false; this.current = null; this.queue = []; this.sequence = 0; }
    get speaking() { return !!this.current; }
    get pending() { return this.queue.length > 0; }
    getVoices() { try { return JSON.parse(native.getSpeechInfo()).voices || []; } catch { return []; } }
    speak(utterance) { if (!utterance?.text) return; this.queue.push(utterance); this.next(); }
    next() { if (this.current || this.paused || !this.queue.length) return; this.current = {utterance: this.queue.shift(), position: 0, offset: 0}; this.startNative(); }
    startNative() {
      const current = this.current;
      if (!current) return;
      current.id = String(++this.sequence);
      current.offset = current.position;
      native.ttsSpeak(current.id, current.utterance.text.slice(current.offset), Number(current.utterance.rate) || 1);
    }
    pause() {
      if (this.paused) return;
      this.paused = true;
      if (this.current) { this.current.id = ''; native.ttsCancel(); this.current.utterance.emit('pause', {charIndex: this.current.position}); }
    }
    resume() {
      if (!this.paused) return;
      this.paused = false;
      if (this.current) { this.current.utterance.emit('resume', {charIndex: this.current.position}); this.startNative(); } else this.next();
    }
    cancel() { this.sequence++; this.current = null; this.queue = []; this.paused = false; native.ttsCancel(); }
    receive(event) {
      const current = this.current;
      if (!current || event.id !== current.id || this.paused) return;
      if (event.event === 'boundary') {
        current.position = Math.min(current.utterance.text.length, current.offset + Math.max(0, Number(event.charIndex) || 0));
        current.utterance.emit('boundary', {charIndex: current.position, name: 'word'});
      } else if (event.event === 'start') {
        if (current.offset === 0) current.utterance.emit('start', {charIndex: 0});
      } else if (event.event === 'end' || event.event === 'error') {
        this.current = null;
        current.utterance.emit(event.event, {charIndex: current.utterance.text.length, error: event.error || 'synthesis'});
        this.next();
      }
    }
  }
  const synthesis = new Synthesis();
  Object.defineProperty(window, 'speechSynthesis', {value: synthesis, configurable: true});
  Object.defineProperty(window, 'SpeechSynthesisUtterance', {value: Utterance, configurable: true});
  let pendingExport, pendingImport, microphone;
  let microphoneSequence = 0;
  function stopNativeMicrophone() {
    const active = microphone; microphone = null;
    if (active) {
      clearTimeout(active.timer);
      if (!active.started) { const error = Error('Mikrofon başlatma iptal edildi.'); error.name = 'AbortError'; active.reject(error); }
    }
    if (typeof native.micStop === 'function') native.micStop();
  }
  function microphoneEvent(event) {
    const active = microphone;
    if (!active || active.id !== event.id) return;
    if (event.event === 'started') {
      clearTimeout(active.timer); active.started = true; active.resolve(true);
    } else if (event.event === 'audio' && active.started) {
      if (typeof event.pcm !== 'string' || event.pcm.length > 65536) return;
      try { active.onAudio(event.pcm); } catch (error) { failMicrophone(active, error); }
    } else if (event.event === 'error' || event.event === 'stopped') {
      failMicrophone(active, Error(event.error || 'Mikrofon kaydı durdu. Sohbeti yeniden başlatabilirsin.'));
    }
  }
  function failMicrophone(active, error) {
    if (microphone !== active) return;
    microphone = null; clearTimeout(active.timer);
    if (typeof native.micStop === 'function') native.micStop();
    if (active.started) active.onError(error); else active.reject(error);
  }
  window.__archiveNativeEvent = event => {
    if (event.type === 'speech') synthesis.receive(event);
    else if (event.type === 'microphone') microphoneEvent(event);
    else if (event.type === 'speech-ready') synthesis.emit('voiceschanged');
    else if (event.type === 'export' && pendingExport) {
      const pending = pendingExport; pendingExport = null;
      event.error ? pending.reject(Error(event.error)) : pending.resolve(!!event.success);
    } else if (event.type === 'import' && pendingImport) {
      const pending = pendingImport; pendingImport = null;
      if (event.error) pending.reject(Error(event.error));
      else if (!event.success) pending.resolve(null);
      else { try { pending.resolve(JSON.parse(event.text)); } catch { pending.reject(Error('Yedek dosyası geçerli bir JSON değil.')); } }
    } else if (event.type === 'background') {
      stopNativeMicrophone();
      // The shared reader persists its last boundary; never resume the microphone automatically.
      if (typeof pauseReading === 'function') Promise.resolve(pauseReading()).catch(() => {});
      else synthesis.pause();
      if (typeof endLive === 'function') Promise.resolve(endLive()).catch(() => {});
    }
  };
  window.archiveAndroid = {
    startMicrophone(onAudio, onError = () => {}) {
      if (typeof native.micStart !== 'function') return Promise.reject(Error('Mikrofon desteği için güncel APK sürümünü kurun.'));
      stopNativeMicrophone();
      return new Promise((resolve, reject) => {
        const active = {id: 'mic-' + Date.now() + '-' + (++microphoneSequence), started: false, resolve, reject, onAudio, onError};
        active.timer = setTimeout(() => failMicrophone(active, Error('Mikrofon hazırlanamadı. Android mikrofon iznini ve diğer kayıt uygulamalarını kontrol edin.')), 45000);
        microphone = active;
        try { native.micStart(active.id); } catch (error) { failMicrophone(active, error); }
      });
    },
    stopMicrophone: stopNativeMicrophone,
    copyText(text) { native.copyText(String(text)); return Promise.resolve(true); },
    openExternal(url) { const target = new URL(url); if (target.protocol !== 'https:') throw Error('Geçersiz bağlantı.'); native.openExternal(target.href); return Promise.resolve(true); },
    exportPersonal(name, value) {
      if (pendingExport) return Promise.reject(Error('Önce açık olan kaydetme işlemini bitir.'));
      return new Promise((resolve, reject) => { pendingExport = {resolve, reject}; try { native.saveText(name, JSON.stringify(value)); } catch (error) { pendingExport = null; reject(error); } });
    },
    importPersonal() {
      if (pendingImport) return Promise.reject(Error('Önce açık olan dosya seçimini bitir.'));
      return new Promise((resolve, reject) => { pendingImport = {resolve, reject}; try { native.loadText(); } catch (error) { pendingImport = null; reject(error); } });
    }
  };
  document.addEventListener('click', event => {
    const anchor = event.target.closest?.('a[target="_blank"]');
    if (!anchor) return;
    event.preventDefault();
    const url = new URL(anchor.href, location.href);
    if (url.origin === location.origin) location.assign(url.href);
    else if (url.protocol === 'https:') native.openExternal(url.href);
  });
})();
