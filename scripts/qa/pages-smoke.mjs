// GitHub Pages smoke test under the /retro-radio-lab/ sub-path (existing CDP harness; no new dependency).
//
// Prepare:
//   npm run build -- --mode pages && cp dist/game-preview.html dist/index.html
//   npx vite preview --mode pages --host 127.0.0.1 --port 4184 --strictPort
//   chrome --remote-debugging-port=9235 --autoplay-policy=no-user-gesture-required
// Run:
//   RRL_PREVIEW_URL=http://127.0.0.1:4184 node scripts/qa/pages-smoke.mjs            (fallback build)
//   RRL_PREVIEW_URL=... RRL_RELEASE=1 node scripts/qa/pages-smoke.mjs                 (full formal media)
//
// Checks: mode menu at /retro-radio-lab/, Story Mode and Free Mode entries, fonts, images, every built media file
// served under /retro-radio-lab/assets/, speech-test.wav under /retro-radio-lab/, no same-origin HTTP error, no uncaught JS
// error, and a valid Broadcast Check (RC detector metrics) in Free Mode at 1080 kHz.
import { readdirSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { browser, assert, wait, outputPath, previewUrl } from './cdp-browser.mjs';

const base = `${previewUrl}/retro-radio-lab/`;
const release = process.env.RRL_RELEASE === '1';
const b = await browser();
const checks = [];
const httpErrors = [];
const requested = new Set();
b.on('Network.responseReceived', ({ response }) => {
  if (!response.url.startsWith(previewUrl)) return;
  requested.add(new URL(response.url).pathname);
  if (response.status >= 400) httpErrors.push(`${response.status} ${response.url}`);
});
async function open(path) {
  await b.send('Page.navigate', { url: base + path });
  await b.until(() => b.read(`document.readyState === 'complete'`), 'load ' + path, 15000);
}
async function fontsReady(families) {
  await b.read('document.fonts.ready.then(() => true)');
  for (const family of families) {
    assert.ok(await b.read(`[...document.fonts].some(f => f.family.replace(/"/g,'') === ${JSON.stringify(family)} && f.status === 'loaded')`), `font ${family} loaded`);
  }
}
async function imagesLoaded() {
  // HTML images and SVG <image> sources must decode; a broken URL fails here or as an HTTP error.
  return b.read(`Promise.all([
    ...[...document.images].filter(i => i.src).map(i => i.decode().then(() => true, () => i.src)),
    ...[...document.querySelectorAll('image[href]')].map(i => { const im = new Image(); im.src = i.href.baseVal; return im.decode().then(() => true, () => im.src); }),
  ]).then(r => r.filter(x => x !== true))`);
}

try {
  await b.send('Network.enable');
  await b.send('Page.enable');
  await b.send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });

  // 1. Mode menu at the Pages root.
  await open('');
  assert.ok(await b.el('#story-mode', '!== null') && await b.el('#free-mode', '!== null'), 'mode menu entries');
  await fontsReady(['Nunito', 'Caveat']);
  checks.push('menu at /retro-radio-lab/ with Story and Free entries; Nunito and Caveat loaded');

  // 2. Story Mode entry.
  await b.click('#story-mode');
  await b.until(() => b.read(`location.pathname === '/retro-radio-lab/game.html'`), 'Story Mode URL', 10000);
  await b.until(() => b.read(`document.readyState === 'complete' && !!document.querySelector('#prologue-start')`), 'Story Mode prologue', 15000);
  assert.deepEqual(await imagesLoaded(), [], 'Story Mode images decode');
  checks.push('Story Mode opens /retro-radio-lab/game.html; images decode');

  // 3. Free Mode entry and a valid Broadcast Check.
  await open('');
  await b.click('#free-mode');
  await b.until(() => b.read(`location.pathname === '/retro-radio-lab/service-bench.html' && location.search === '?mode=free'`), 'Free Mode URL', 10000);
  await b.until(() => b.read(`document.readyState === 'complete' && !!document.querySelector('#receiver-power')`), 'Free Mode bench', 15000);
  assert.equal(await b.el('.mode-control', '.hidden'), false, 'Free Mode keeps Mode Select');
  assert.deepEqual(await imagesLoaded(), [], 'Free Mode images decode');
  await b.click('#receiver-power');
  await b.click('#tune-scale', false, .48, .5);
  await b.read(`document.querySelector('#frequency').focus()`);
  let n = await b.el('#frequency', '.valueAsNumber');
  for (; n < 1080; n++) await b.key('ArrowRight', 39);
  for (; n > 1080; n--) await b.key('ArrowLeft', 37);
  assert.equal(await b.el('#frequency', '.valueAsNumber'), 1080);
  await b.read(`(() => { const s = document.querySelector('#mode-select'); s.value = 'detector-output'; s.dispatchEvent(new Event('change')); return true; })()`);
  // RC metrics exist only when the Broadcast Check clip loaded (otherwise "RC measure unavailable").
  await b.until(() => b.el('#crt-metrics', '.textContent').then(t => t.startsWith('TE ')), 'RC detector metrics with Broadcast Check', 30000);
  assert.ok(requested.has('/retro-radio-lab/test-audio/speech-test.wav'), 'speech-test.wav requested under /retro-radio-lab/');
  checks.push(`Free Mode 1080 kHz: ${await b.el('#crt-metrics', '.textContent')}; speech-test.wav served under /retro-radio-lab/`);

  // 4. Every built media file is served under /retro-radio-lab/assets/ (catches base-path and case errors).
  const media = readdirSync('dist/assets').filter(f => /\.(ogg|mp3|wav|jpg|png|webp|woff2)$/i.test(f));
  const status = await b.read(`Promise.all(${JSON.stringify(media)}.map(f => fetch('/retro-radio-lab/assets/' + f, { method: 'HEAD' }).then(r => [f, r.status])))`);
  const bad = status.filter(([, s]) => s !== 200);
  assert.deepEqual(bad, [], 'all built media served');
  const has = (re) => media.some(f => re.test(f));
  if (release) {
    for (const re of [/^music-storybook-/, /^vo-nov3-signoff-/, /^vo-station-id-/, /^vo-nightly-signoff-/, /^vo-nov4-signoff-master-/]) {
      assert.ok(has(re), `release media built: ${re}`);
    }
  }
  checks.push(`${media.length} built media files served under /retro-radio-lab/assets/ (${release ? 'release' : 'fallback'} profile)`);

  await wait(300);
  assert.deepEqual(httpErrors, [], 'no same-origin HTTP errors');
  assert.deepEqual(b.errors, [], 'no uncaught JavaScript errors');
  console.log(checks.join('\n'));
} finally {
  await writeFile(`${outputPath}/pages-smoke.json`, JSON.stringify({ checks, httpErrors, errors: b.errors }, null, 2));
  await b.close();
}
