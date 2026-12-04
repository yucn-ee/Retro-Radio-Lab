import {mediaObserver} from './media-observer.mjs';
import {browser,assert,wait,outputPath,previewUrl} from './cdp-browser.mjs';
import {writeFile,mkdir} from 'node:fs/promises';
const b=await browser();
const width=Number(process.argv[2]||1920),height=Number(process.argv[3]||1080);
const mobile=width<1200,touch=width<500;
const variant=process.env.RRL_EDGE||'';
const missingUrls=['*vo-nightly-signoff*','*vo-nov3-signoff*','*vo-nov4-signoff-master*','*music-storybook*','*amb-rain-loop*','*sfx-*'];
const run={width,height,variant,events:[],screens:[],layouts:[],tasks:{},errors:[]};
const paused=[];let resumed=false;
b.on('Fetch.requestPaused',p=>{if(resumed)void b.send('Fetch.continueRequest',{requestId:p.requestId});else paused.push(p.requestId)});
const root=outputPath;
let observe;
const read=()=>b.read(`({view:document.querySelector('#workshop').dataset.view,beat:document.querySelector('#workshop').dataset.chapter,wait:document.querySelector('#workshop').dataset.waitPhase,farewell:document.querySelector('#workshop').dataset.farewellPhase,frequency:Number(document.querySelector('#frequency').value),tau:Number(document.querySelector('#knob-detectorTauUs').value),lpf:Number(document.querySelector('#knob-audioLpfCutoffHz').value),bandwidth:document.querySelector('input[name=bandwidth]:checked')?.value,power:document.querySelector('#receiver-power').getAttribute('aria-pressed'),tasks:JSON.parse(document.querySelector('#engineering-status').title||'null'),unlocked:[...document.querySelector('#notebook-topic').options].filter(o=>!o.disabled).map(o=>o.value),line:document.querySelector('#dialogue').textContent})`);
async function until(fn,label,max=12000){return b.until(fn,label,max)}
async function click(s){
 await until(()=>b.read(`(()=>{const e=document.querySelector(${JSON.stringify(s)});e.scrollIntoView({block:'center',behavior:'instant'});const r=e.getBoundingClientRect();return !!r.width&&!!r.height&&document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest(${JSON.stringify(s)})===e})()`),'hit '+s);
 await b.click(s,touch);
}
async function shot(name){
 if(await b.read(`!!document.querySelector('.storybook-player[open] img[src]')`)) {
  await b.until(()=>b.read(`(()=>{const i=document.querySelector('.storybook-player[open] img');return i?.complete&&!i.hidden&&i.naturalWidth===1536})()`),'painted formal illustration',10000);
  await b.read(`(async()=>{await document.querySelector('.storybook-player[open] img').decode();await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));})()`);
 }
 const layout=await b.read(`(()=>{const d=document.querySelector('.storybook-player[open]'),a=d?.querySelector('.storybook-art'),p=d?.querySelector('.storybook-panel'),f=d?.querySelector('.storybook-actions');return {width:innerWidth,scrollWidth:document.documentElement.scrollWidth,dialog:d?.getBoundingClientRect().toJSON(),art:a?.getBoundingClientRect().toJSON(),panel:p?.getBoundingClientRect().toJSON(),actions:f?.getBoundingClientRect().toJSON(),fit:d?.querySelector('img')&&getComputedStyle(d.querySelector('img')).objectFit}})()`);
 run.layouts.push({name,...layout});
 assert.ok(layout.scrollWidth<=layout.width+1,'no horizontal overflow: '+name);
 if(layout.dialog){assert.equal(layout.fit,'contain');assert.ok(layout.art.bottom<=layout.panel.top+1,'caption outside full painting');assert.ok(layout.actions.bottom<=height+1,'story controls within viewport');}
 const fn=`${width}-${variant?variant+"-":""}${name}`;
 await b.shot(fn);run.screens.push(fn+'.png');
 run.events.push({name,at:Date.now(),...await read()});
 console.log(width,name,(await read()).beat);
}
async function tune(target){
 await b.read(`document.querySelector('#tune-scale').scrollIntoView({block:'nearest'})`);
 await b.click('#tune-scale',touch,(target-600)/1000,.5);
 let n=(await read()).frequency;
 await b.read(`document.querySelector('#frequency').focus()`);
 for(;n<target;n++)await b.key('ArrowRight',39);
 for(;n>target;n--)await b.key('ArrowLeft',37);
 assert.equal((await read()).frequency,target);
}
async function note(){
 if(mobile){
  const inBench=await b.el('#service-bench','.hidden===false');
  if(!inBench) await click('#open-service-bench');
  await click('#tab-notebook');await click('#case-note-open');
 }else{
  const inBench=await b.el('#service-bench','.hidden===false');
  if(inBench)await click('#recall-note');
  else {
   if((await read()).view==='radio')await click('#return-workshop');
   await click('#host-workshop-notebook');
  }
 }
}
async function closeNotes(){
 for(let i=0;i<3&&await b.el('#note-reader','.open');i++)await b.key('Escape',27);
}
async function scene(title,name,skip=false){
 await until(()=>b.read(`document.querySelector('.storybook-player[open] h2')?.textContent===${JSON.stringify(title)}`),'scene '+title);
 await until(()=>b.el('.storybook-player[open] img','.naturalWidth===1536'),'formal illustration loaded');
 await shot(name);
 if(title==='The Listener'&&!variant){await until(()=>b.el('.storybook-player[open] [data-continue]','.textContent').then(t=>t==='Listen'),'Listen offered');await click('.storybook-player[open] [data-continue]');await until(()=>b.read('qaMedia.buffers.some(b=>b.duration>17&&b.duration<19&&b.endedAt&&!b.stoppedAt)'),'complete nightly DSP voice',24000);await shot('06-memory-2-last-caption');}
 if(skip)await click('.storybook-player[open] [data-skip]');
 else{
  while(await b.read(`document.querySelector('.storybook-player[open] h2')?.textContent===${JSON.stringify(title)}`)){
   await click('.storybook-player[open] [data-continue]');await wait(50);
  }
 }
}
async function action(label){
 await until(()=>b.el('#action-label','.textContent').then(t=>t===label),'action '+label);
 await until(()=>b.el('#chapter-action','.disabled===false'),'available '+label,16000);
 await click('#chapter-action');
}
async function analyzer(){
 if(await b.el('#service-bench','.hidden'))await click('#open-service-bench');
 if(mobile)await click('#tab-analyzer');
}
async function filter(value){
 if(mobile){
  await b.read(`document.querySelector('#shortcut-bandwidth').focus()`);await b.key('Home',36);
  for(let i=0;i<['wide','medium','narrow'].indexOf(value);i++)await b.key('ArrowDown',40);
  await b.key('Enter',13);
 }else await click('#filter-key-'+value);
}
async function keyboardRange(selector,target){
 await b.read(`document.querySelector('${selector}').scrollIntoView({block:'nearest'});document.querySelector('${selector}').focus()`);
 await b.key('Home',36);
 const [min,max,step]=await b.el(selector,`&&[Number(document.querySelector('${selector}').min),Number(document.querySelector('${selector}').max),Number(document.querySelector('${selector}').step)]`);
 let v=await b.el(selector,'.valueAsNumber');
 while(v+(max-min)/10<target){await b.key('PageUp',33);const next=await b.el(selector,'.valueAsNumber');if(next<=v)break;v=next;}
 while(v<target){await b.key('ArrowRight',39);v+=step}
 while(v>target){await b.key('ArrowLeft',37);v-=step}
 assert.equal(await b.el(selector,'.valueAsNumber'),target);
}
async function listenBefore(task) {
 const started = await b.read('performance.now()');
 await click('#listen-before');
 await until(()=>b.el('#audition-status',`.textContent.startsWith('Before')`),'before playback '+task,20000);
 await until(()=>b.read(`qaMedia.buffers.some(b=>b.at>${started}&&b.duration===6&&!b.loop&&b.endedAt&&!b.stoppedAt)`),'complete before playback '+task,14000);
 await shot(task+'-before-audition');
}
try{
 await b.send('Page.enable');
 await b.send('Page.addScriptToEvaluateOnNewDocument',{source:mediaObserver + `document.addEventListener("rrl:audition-render", ({detail}) => { (qaMedia.auditions ??= []).push({...detail, at: performance.now()}); });`});
 if(variant==='missing') {
  await b.send('Network.enable');await b.send('Network.setCacheDisabled',{cacheDisabled:true});
  await b.send('Network.setBlockedURLs',{urls:missingUrls});
 }
 await b.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:touch});
 await b.send('Emulation.setTouchEmulationEnabled',{enabled:touch});
 await b.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
 await b.send('Page.navigate',{url:`${previewUrl}/game.html`});
 await until(()=>b.read(`document.readyState==='complete'&&document.querySelector('#story-prologue')?.hidden===false`),'start');
 // Observe published UI only; no port injection, clocks, synthetic PASS or Debug selection.
 await b.read(`window.qaUi=[];new MutationObserver(()=>{const w=document.querySelector('#workshop'),t=document.querySelector('#engineering-status');if(t?.title)qaUi.push({at:performance.now(),beat:w.dataset.chapter,wait:w.dataset.waitPhase,title:t.title})}).observe(document.querySelector('#engineering-status'),{attributes:true,attributeFilter:['title']})`);
 await shot('00-prologue');await click('#prologue-start');await shot('01-workshop');
 assert.equal(await b.el('#bench-debug','.hidden'),true);
 assert.deepEqual((await read()).unlocked,['receiver-architecture']);
 assert.equal(await b.el('#host-workshop-notebook','.disabled'),false);
 await click('#host-workshop-notebook');
 assert.equal(await b.el('#flip-note','.hidden'),true,'private photo remains locked');
 assert.ok(await b.el('#note-reader',`.textContent.includes('1080')`));
 await shot('intro-repair-note');
 await b.tapAt({x:5,y:5},touch);assert.equal(await b.el('#note-reader','.open'),false,'notebook backdrop closes');
 await click('#inspect-radio');await click('#receiver-power');
 await until(async()=> (await read()).beat==='static','static');await shot('02-static');
 await tune(1090);await until(async()=> (await read()).tasks.current?.B?.reasonKey==='taskB.offStation','wrong station');await shot('03-wrong-station');
 await tune(1085);await until(async()=> (await read()).tasks.current?.B?.reasonKey==='taskB.offStation','guard');assert.equal((await read()).beat,'static');
 await tune(1080);
 if(!variant)await until(()=>b.read('qaMedia.buffers.some(b=>b.duration>8&&b.duration<9&&b.endedAt&&!b.stoppedAt)'),'complete station ID DSP voice',13000);
 await action('Continue');await until(async()=> (await read()).beat==='listener','B Continue');
 run.tasks.B=(await read()).tasks.latched.B;assert.equal(run.tasks.B.status,'PASS');
 await shot('04-listener');await click('#bobo-closeup');await click('#bobo-closeup');
 await note();await click('#flip-note');
 await scene('The First Encounter','05-memory-1');
 await scene('The Listener','06-memory-2',variant==='pending');
 await closeNotes();
 await analyzer();
 if(mobile)await click('#tab-notebook');
 else {await click('#recall-note');await click('#notebook-open');}
 const bookPage = await b.el('#notebook-reader','.dataset.page');
 const bookHeight = (await b.rect('#notebook-reader')).height;
 await click('#notebook-next');
 await until(()=>b.el('#notebook-reader','.dataset.page').then(p=>p!==bookPage),'next lesson committed');
 assert.ok(Math.abs((await b.rect('#notebook-reader')).height-bookHeight)<1,'stable book after next');
 await click('#notebook-previous');
 await until(()=>b.el('#notebook-reader','.dataset.page').then(p=>p===bookPage),'previous lesson committed');
 assert.ok(Math.abs((await b.rect('#notebook-reader')).height-bookHeight)<1,'stable book after previous');
 if(mobile)await click('#tab-analyzer');else await b.key('Escape',27);
 await click('#chapter-action');
 await until(async()=> (await read()).beat==='storm','storm');
 await analyzer();
 assert.ok(!(await read()).tasks.latched.C,'historical tape before calibration');
 if(process.env.RRL_STORM_POWER==='1') {
  await click('#receiver-power');await wait(300);
  await until(()=>b.read('qaAudioElements.every(m=>m.paused||!m.currentSrc||m.currentSrc.includes("music-storybook"))'),'storm power off clears weather; short click/page SFX finish',1800);
  await click('#receiver-power');
  await until(()=>b.read('qaAudioElements.some(m=>!m.paused&&m.currentSrc.includes("amb-rain-loop"))'),'rain restored after power on');
  run.stormPowerRecovery=true;
 }
 await action('Play the recording');
 await until(()=>b.el('.storybook-player[open] h2','.textContent').then(s=>s==='The Storm'),'Storm');await shot('07-storm');
 await click('.storybook-player[open] [data-return-bench]');
 assert.equal(await b.el('.storybook-player','.open'),false);
 await click('#storm-illustration');await click('.storybook-player[open] [data-skip]');
 await shot('08-filtered');
 await until(()=>b.read(`document.querySelector('#note-reader button')&&[...document.querySelectorAll('#note-reader button')].some(e=>e.textContent==='Read cassette case'&&!e.hidden)`),'fallback cut',26000);
 assert.equal(await b.read(`document.querySelector('.storybook-player').open`),false,'late cut does not reopen skipped storm');
 await note();
 await click('#note-reader button:not([id])');
 await click('dialog[aria-label="Cassette case"] [data-flip]');
 await scene('The Morning After','09-memory-4');
 await action('Continue');
 await until(()=>b.el('#calibration-feedback','.hidden===false'),'C feedback');
 if(!variant){
  for (const band of ['wide','narrow','medium']) {
   const unchanged = (await read()).bandwidth === band;
   await filter(band);
   if (unchanged) await click('#listen-after');
   await until(()=>b.read(`qaMedia.auditions?.some(a=>a.task==='C'&&a.settings.rfBandwidthSetting==='${band}')`),'real '+band+' audition',20000);
   await until(()=>b.read(`qaMedia.buffers.some(b=>b.duration===6&&!b.loop&&b.endedAt&&!b.stoppedAt&&b.at>qaMedia.auditions.filter(a=>a.task==='C'&&a.settings.rfBandwidthSetting==='${band}').at(-1).at)`),'audition played to end',14000);
  }
 }else await filter('medium');
 await until(async()=>!!(await read()).tasks.latched.C,'C confirmed');run.tasks.C=(await read()).tasks.latched.C;
 await shot('C-calibrated');
 if(width===1366&&!variant) await listenBefore('C');
 await action('Continue');
 await until(async()=> (await read()).beat==='wait' &&(await read()).wait==='D','D intro');
 assert.equal(await b.el('#knob-detectorTauUs','.disabled'),true);
 assert.equal(await b.el('#knob-audioLpfCutoffHz','.disabled'),true);
 await shot('D-intro');await action('Begin calibration');
 assert.equal(await b.el('#knob-detectorTauUs','.disabled'),false);
 assert.equal(await b.el('#knob-audioLpfCutoffHz','.disabled'),true);
 await analyzer();
 await until(async()=> (await read()).tasks.current?.D?.reasonKey==='taskD.tooLargeClipping','bad default tau');await shot('10-detector-before');
 if(width===1366&&!variant) await listenBefore('D');
 await keyboardRange('#knob-detectorTauUs',200);
 await until(async()=> !!(await read()).tasks.latched.D,'D confirmed');
 if(variant){
  await keyboardRange('#knob-detectorTauUs',1000);assert.equal(await b.el('#chapter-action','.disabled'),true);
  await until(async()=> (await read()).tasks.current?.D?.reasonKey==='taskD.tooLargeClipping','changed D fails');
  await keyboardRange('#knob-detectorTauUs',200);
 }
 await action('Continue');await shot('E-intro');await action('Begin calibration');
 run.tasks.D=(await read()).tasks.latched.D;assert.equal(run.tasks.D.status,'PASS');await shot('11-detector-pass');
 if(width===1366&&!variant) await listenBefore('E');
 await keyboardRange('#knob-audioLpfCutoffHz',2000);
 await until(async()=> !!(await read()).tasks.latched.E,'E confirmed');
 assert.equal(await b.el('#crt-mode','.textContent'),'Audio Output','E opens Audio Output automatically');
 await b.read(`(()=>{const s=document.querySelector('#mode-select');s.value='audio-spectrum';s.dispatchEvent(new Event('change'));return true})()`);
 await shot('audio-spectrum');assert.ok(!await b.el('#crt-legend',`.textContent.includes('LPF response')`),'response is optional');
 assert.ok(await b.el('#crt-legend',`.textContent.includes('LPF in')`),'measured before visible');
 await click('#compare');
 assert.ok(await b.el('#crt-legend',`.textContent.includes('analytic')`));
 if(variant){
  await keyboardRange('#knob-detectorTauUs',1000);assert.equal(await b.el('#chapter-action','.disabled'),true);
  await until(async()=> (await read()).tasks.current?.D?.reasonKey==='taskD.tooLargeClipping','E needs D too');
  await keyboardRange('#knob-detectorTauUs',200);
  await until(()=>b.el('#chapter-action','.disabled===false'),'restored calibration',15000);
  await b.send('Network.enable');await b.send('Network.setCacheDisabled',{cacheDisabled:true});
  if(variant==='missing') await b.send('Network.setBlockedURLs',{urls:missingUrls});
  if(variant==='pending')await b.send('Fetch.enable',{patterns:[{urlPattern:'*vo-nov4-signoff-master*',requestStage:'Request'}]});
 }
 await action('Continue');
 await until(async()=> (await read()).wait==='companionship','E Continue');
 run.tasks.E=(await read()).tasks.latched.E;assert.equal(run.tasks.E.status,'PASS');
 await shot('12-companionship');
 assert.ok(!/\d+\s*(seconds?|remaining|s remaining)/i.test(await b.el('#objective-text','.textContent')));
 if(variant){
  // Actual page visibility, no virtual clock or direct game-state write.
  const other=await browser();await other.send('Page.bringToFront');
  assert.equal(await b.read('document.hidden'),true);await wait(14000);
  await b.send('Page.bringToFront');await other.close();
  assert.equal((await read()).beat,'wait');assert.equal(await b.el('.storybook-player','.open'),false);
  await shot('hidden-time-excluded');
 }
 await scene('Grandpa’s Recording','13-memory-5');
 await until(async()=> (await read()).beat==='farewell','farewell',16000);
 if(variant){
  await until(async()=> (await read()).farewell===(variant==='pending'?'preparing':'unavailable'),'fallback phase',20000);
  await shot('14-farewell');
  await click('#transcript-open');await shot('transcript-fallback');await click('#transcript-copy .text-action');
  await until(async()=> (await read()).farewell==='complete','transcript complete');
  if(variant==='pending'){
   assert.ok(paused.length>0,'real pending speech fetch');
   resumed=true;run.cancelledFetchCount=paused.length;for(const requestId of paused)await b.send('Fetch.continueRequest',{requestId});
   await wait(6500);assert.equal((await read()).farewell,'complete');
  }
 }else{
  await until(async()=> ['playing','unavailable','complete'].includes((await read()).farewell),'broadcast ready',20000);
  await shot('14-farewell');const audio=await b.el('#game-audio-status','.textContent');run.audio=audio;assert.ok(!audio.includes('Test speech'),'formal recording is not labelled stand-in');
  assert.equal((await read()).farewell,'playing','actual formal DSP playback');
  if(process.env.RRL_AUDIO_POWER==='1') {
   await click('#receiver-power');await wait(300);await shot('power-off-during-broadcast');
   await until(()=>b.read('qaAudioElements.every(m=>m.paused||!m.currentSrc||m.currentSrc.includes("music-storybook"))'),'power off clears weather; short instrument click finishes',1800);
   assert.ok(await b.read('qaMedia.buffers.every(b=>b.endedAt)'),'power off clears live buffer sources');
   await click('#receiver-power');await until(async()=> (await read()).farewell==='playing','new power-cycle broadcast',20000);
   const before=await b.read('qaMedia.buffers.filter(b=>!b.loop&&b.duration>22).length');
   await tune(1085);await wait(200);
   assert.ok(await b.read('qaMedia.gains.some(g=>g.ramps.some(r=>Math.abs(r.level-Math.min(.94,2*.5)*10**(-18/20))<.00001))'),'real output detuning gain'); // programLevel(volume .5, −18 dB duck)
   await tune(1080);await wait(200);
   assert.equal(await b.read('qaMedia.buffers.filter(b=>!b.loop&&b.duration>22).length'),before,'detuning does not rerender the broadcast');
   await shot('broadcast-retuned');
  }
  await until(()=>b.el('#action-label','.textContent').then(t=>t==='Continue'),'actual playback end',35000);
 }
 await shot('15-broadcast-complete');await action('Continue');await shot('goodnight-line');await action('Continue');
 await until(async()=> (await read()).beat==='ending','ending');await shot('16-ending');
 await click('#receiver-power');await scene('Home','17-home');
 await shot('18-after-home');
 assert.equal((await read()).unlocked.length,11);
 await click('#chapter-action');await until(()=>b.el('#story-prologue','.hidden===false'),'replay');
 assert.equal((await read()).frequency,820);assert.deepEqual((await read()).unlocked,[]);
 run.observed=await b.read('qaUi');run.errors=b.errors;assert.deepEqual(b.errors,[]);
 await wait(250);
 run.media=await b.read('qaMedia');
 assert.ok(run.media.renders.some(r=>r.messageSource?.includes('supplied recording')&&r.durationS>22&&r.durationS<23)||variant,'formal master rendered through calibrated chain');
 assert.equal(run.media.contexts,1,'one shared live AudioContext');
 if(!variant) {
  const assets=run.media.assets;
  for(const stem of ['amb-rain-loop','sfx-thunder','sfx-page-turn','sfx-bobo-appear','sfx-bobo-meow','sfx-button'])
   assert.ok(assets.some(a=>a.url.includes(stem)&&a.events.some(e=>e.type==='playing')),stem+' actually played');
  assert.ok(assets.every(a=>a.events.every(e=>e.type!=='error')),'all local audio assets decoded');
  for(const stem of ['sfx-bobo-appear','sfx-bobo-meow','sfx-thunder'])
   assert.equal(assets.filter(a=>a.url.includes(stem)).length,1,stem+' once/cooldown');
  assert.equal(assets.filter(a=>a.url.includes('sfx-page-turn')).length,2,'one effect per actual page turn');
  assert.equal(assets.filter(a=>a.url.includes('music-storybook')).length,1,'one continuous session BGM owner');
  assert.ok(!assets.some(a=>a.url.endsWith('.mp3')),'no clean MP3 master in HTMLAudio playback');
 }
 assert.equal(await b.read('qaAudioElements.filter(m=>!m.paused&&m.currentSrc).length'),0,'no asset audio after replay');
 assert.ok(variant || run.media.auditions?.every(a=>a.normalizedPerOutput===false&&Number.isFinite(a.sharedGain)&&a.sharedGain>=1.5&&a.sharedGain<=7),'one common gain per pair: 7, or lower only by the shared −1 dBFS ceiling');
 run.completed=true;
 console.log('COMPLETE',width,JSON.stringify(run.tasks));
}finally{
 await writeFile(`${root}/walk-${width}${variant?"-"+variant:""}.json`,JSON.stringify(run,null,2));await b.close();
}
