// Observe real browser audio transport and rendering; never change a task, buffer or game state.
export const mediaObserver = `(() => {
  window.qaMedia = { assets: [], buffers: [], gains: [], offline: [], decodes: [], renders: [], contexts: 0 };
  window.qaAudioElements = [];
  const NativeAudio = window.Audio;
  window.Audio = function(...args) {
    const media = new NativeAudio(...args);
    const record = { url: String(args[0] ?? ''), events: [], levels: [], loopWraps: 0 };
    qaMedia.assets.push(record); qaAudioElements.push(media);
    const pause = media.pause.bind(media);
    media.pause = () => { record.stoppedAt = performance.now(); return pause(); };
    let previous = 0;
    for (const type of ['playing', 'pause', 'ended', 'error']) media.addEventListener(type, () => record.events.push({type, at: performance.now(), volume: media.volume, time: media.currentTime, duration: media.duration}));
    media.addEventListener('volumechange', () => { const level = Math.round(media.volume*1000)/1000; if (!record.levels.length || Math.abs(record.levels.at(-1).level-level) > .01) record.levels.push({at: performance.now(), level}); });
    media.addEventListener('timeupdate', () => { if (media.loop && !media.paused && media.currentSrc && previous > media.duration-1.5 && media.currentTime < 1.5) record.loopWraps++; previous = media.currentTime; });
    return media;
  };
  window.Audio.prototype = NativeAudio.prototype;
  const NativeContext = window.AudioContext;
  window.AudioContext = class extends NativeContext {
    constructor(...args) { super(...args); qaMedia.contexts++; }
    createGain() {
      const gain = super.createGain(), ramp = gain.gain.linearRampToValueAtTime.bind(gain.gain);
      gain.qaGainId = qaMedia.gains.length;
      const record = {ramps: []}; qaMedia.gains.push(record);
      gain.gain.linearRampToValueAtTime = (level, when) => { record.ramps.push({at: performance.now(), level, when}); return ramp(level, when); };
      return gain;
    }
    createBufferSource() {
      const source = super.createBufferSource();
      const start = source.start.bind(source), stop = source.stop.bind(source), connect = source.connect.bind(source);
      const record = {};
      source.start = (...args) => { Object.assign(record, {at: performance.now(), duration: source.buffer?.duration, loop: source.loop, args}); qaMedia.buffers.push(record); return start(...args); };
      source.connect = (...args) => { if (args[0]?.qaGainId !== undefined) record.gainId = args[0].qaGainId; return connect(...args); };
      source.stop = (...args) => { record.stoppedAt = performance.now(); return stop(...args); };
      source.addEventListener('ended', () => { record.endedAt = performance.now(); });
      return source;
    }
  };
  const NativeOffline = window.OfflineAudioContext;
  window.OfflineAudioContext = class extends NativeOffline {
    async decodeAudioData(...args) { const buffer = await super.decodeAudioData(...args); qaMedia.decodes.push({duration: buffer.duration, sampleRate: buffer.sampleRate}); return buffer; }
    async startRendering() { const at = performance.now(); const buffer = await super.startRendering(); qaMedia.offline.push({at, elapsed: performance.now()-at, duration: buffer.duration}); return buffer; }
  };
  document.addEventListener('rrl:media-render', ({detail}) => qaMedia.renders.push({...detail, at: performance.now(), heap: performance.memory?.usedJSHeapSize}));
})();`;
