import { browser, assert, wait, outputPath, previewUrl } from './cdp-browser.mjs';
import { mediaObserver } from './media-observer.mjs';
import { writeFile } from 'node:fs/promises';
const b = await browser();
const report = {};
const contexts=new Map();
b.on('WebAudio.contextCreated',({context})=>contexts.set(context.contextId,context));
b.on('WebAudio.contextChanged',({context})=>contexts.set(context.contextId,context));
b.on('WebAudio.contextWillBeDestroyed',({contextId})=>contexts.delete(contextId));
const click = async selector => {
  await b.read(`document.querySelector('${selector}').scrollIntoView({block:'nearest'})`);
  await b.until(()=>b.read(`(()=>{const e=document.querySelector('${selector}'),r=e.getBoundingClientRect();return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest('${selector}')===e})()`),'hit '+selector,5000);
  await b.click(selector);
};
try {
  await b.send('Page.enable');
  await b.send('WebAudio.enable');
  await b.send('Page.addScriptToEvaluateOnNewDocument', { source: mediaObserver });
  await b.send('Emulation.setDeviceMetricsOverride', { width:1920, height:1080, deviceScaleFactor:1, mobile:false });
  await b.send('Emulation.setEmulatedMedia', { features:[{name:'prefers-reduced-motion',value:'no-preference'}] });
  await b.send('Page.navigate', { url:previewUrl+'/game.html' });
  await b.until(()=>b.read(`document.querySelector('#story-prologue')?.hidden===false`),'prologue',10000);
  await click('#prologue-start'); await click('#inspect-radio'); await click('#receiver-power');
  await b.click('#tune-scale',false,.48,.5);
  await b.read(`document.querySelector('#frequency').focus()`);
  let frequency=await b.el('#frequency','.valueAsNumber');
  while(frequency<1080){await b.key('ArrowRight',39);frequency++;}
  while(frequency>1080){await b.key('ArrowLeft',37);frequency--;}
  await b.until(()=>b.el('#chapter-action',`.disabled===false&&document.querySelector('#action-label').textContent==='Continue'`),'real B Continue',15000);
  await click('#chapter-action'); await click('#open-service-bench');
  // Formal desk-note gate is unlocked in Listener; do not bypass it for notebook QA.
  await click('#recall-note'); await click('#notebook-open');
  const startingPage=await b.el('#notebook-reader','.dataset.page');
  await b.read(`document.querySelector('#notebook-next').scrollIntoView({block:'nearest'})`);
  const turnPoint=await b.point('#notebook-next');
  await b.tapAt(turnPoint);
  assert.ok(await b.read(`!!document.querySelector('.notebook-turn-stage[data-turning]')`),'real CSS page turn');
  await b.until(()=>b.read(`!document.querySelector('.notebook-turn-stage[data-turning]')`),'forward animation settled',6000);
  await click('#notebook-previous');
  await b.until(()=>b.read(`!document.querySelector('.notebook-turn-stage[data-turning]')`),'backward animation settled',6000);
  assert.equal(await b.el('#notebook-reader','.dataset.page'),startingPage);
  await b.key('Escape',27);
  await b.until(()=>b.el('#hold','.disabled===false'),'published measurement');
  for(const id of ['hold','compare','hold','compare']) await click('#'+id);
  assert.equal(await b.el('#hold',`.getAttribute('aria-pressed')`),'false');
  assert.equal(await b.el('#compare',`.getAttribute('aria-pressed')`),'true');
  for(let i=0;i<4;i++)await click('#receiver-power');
  await wait(1200);
  report.audio=await b.read('qaMedia');
  assert.equal(report.audio.contexts,1);
  assert.equal(report.audio.assets.filter(a=>a.url.includes('sfx-page-turn')).length,2,'one cue per effective turn');
  assert.ok(report.audio.assets.filter(a=>a.url.includes('sfx-button')).length>=9,'physical Power/HOLD/COMPARE cues');
  await b.shot('animated-notebook-and-instrument-controls');
  // Persist only QA telemetry across the real document departure, never game progress.
  await b.read(`sessionStorage.removeItem('__rrlMediaQaPagehide');window.addEventListener('pagehide',()=>sessionStorage.setItem('__rrlMediaQaPagehide',JSON.stringify({assetsActive:qaAudioElements.filter(m=>!m.paused&&m.currentSrc).length,unstoppedBuffers:qaMedia.buffers.filter(b=>!b.endedAt&&!b.stoppedAt).length})),{once:true})`);
  report.beforeNavigation=[...contexts.values()];
  report.navigation=await b.send('Page.navigate',{url:'about:blank'});
  await b.until(()=>b.read(`location.href==='about:blank'`),'actual page departure');
  report.afterNavigation=[...contexts.values()];
  await b.send('Page.navigate',{url:previewUrl+'/storybook-preview.html'});
  await b.until(()=>b.read(`location.pathname==='/storybook-preview.html'&&document.readyState==='complete'`),'read departure telemetry');
  report.pagehide=await b.read(`JSON.parse(sessionStorage.getItem('__rrlMediaQaPagehide')||'null')`);
  assert.deepEqual(report.pagehide,{assetsActive:0,unstoppedBuffers:0},'host clears owners before document departure');
  await b.read(`sessionStorage.removeItem('__rrlMediaQaPagehide')`);
  report.navigationAudioInspection='pagehide telemetry verifies all assets paused and all sources stopped; inspector context metadata alone is not a reliable disposal test.';
  report.errors=b.errors;assert.deepEqual(b.errors,[]);
  report.completed=true;
  console.log('Normal-motion page turn, physical HOLD/COMPARE/Power, rapid power cycles and actual pagehide owner cleanup passed. This is not a human listening result.');
} finally { await writeFile(outputPath+'/media-controls.json',JSON.stringify(report,null,2));await b.close(); }
