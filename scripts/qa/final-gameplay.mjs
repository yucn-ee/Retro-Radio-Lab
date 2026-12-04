import {browser,assert,wait,outputPath,previewUrl} from './cdp-browser.mjs';
import {writeFile,mkdir} from 'node:fs/promises';
const b=await browser();
const width=Number(process.argv[2]||1920),height=Number(process.argv[3]||1080);
const mobile=width<1200,touch=width<500;
const variant=process.env.RRL_EDGE||'';
const run={width,height,variant,events:[],screens:[],tasks:{},errors:[]};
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
 const fn=`${width}-${variant?variant+"-":""}${name}`;
 await b.shot(fn,mobile);run.screens.push(fn+'.png');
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
 await shot(name);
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
try{
 await b.send('Page.enable');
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
 assert.equal(await b.el('#host-workshop-notebook','.disabled'),true);
 await click('#inspect-radio');await click('#receiver-power');
 await until(async()=> (await read()).beat==='static','static');await shot('02-static');
 await tune(1090);await until(async()=> (await read()).tasks.current?.B?.reasonKey==='taskB.offStation','wrong station');await shot('03-wrong-station');
 await tune(1085);await until(async()=> (await read()).tasks.current?.B?.reasonKey==='taskB.offStation','guard');assert.equal((await read()).beat,'static');
 await tune(1080);await action('Continue');await until(async()=> (await read()).beat==='listener','B Continue');
 run.tasks.B=(await read()).tasks.latched.B;assert.equal(run.tasks.B.status,'PASS');
 await shot('04-listener');await click('#bobo-closeup');
 await note();await click('#flip-note');
 await scene('The First Encounter','05-memory-1');
 await scene('The Listener','06-memory-2',true);
 await closeNotes();
 await click('#chapter-action');
 await until(async()=> (await read()).beat==='storm','storm');
 await analyzer();
 await filter('medium');
 await until(async()=> !!(await read()).tasks.latched.C,'C confirmed');
 run.tasks.C=(await read()).tasks.latched.C;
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
 await until(async()=> (await read()).beat==='wait'&&(await read()).wait==='D','D intro');
 assert.equal(await b.el('#knob-detectorTauUs','.disabled'),true);
 assert.equal(await b.el('#knob-audioLpfCutoffHz','.disabled'),true);
 await shot('D-intro');await action('Begin calibration');
 assert.equal(await b.el('#knob-detectorTauUs','.disabled'),false);
 assert.equal(await b.el('#knob-audioLpfCutoffHz','.disabled'),true);
 await analyzer();
 await until(async()=> (await read()).tasks.current?.D?.reasonKey==='taskD.tooLargeClipping','bad default tau');await shot('10-detector-before');
 await keyboardRange('#knob-detectorTauUs',200);
 await until(async()=> !!(await read()).tasks.latched.D,'D confirmed');
 if(variant){
  await keyboardRange('#knob-detectorTauUs',1000);assert.equal(await b.el('#chapter-action','.disabled'),true);
  await until(async()=> (await read()).tasks.current?.D?.reasonKey==='taskD.tooLargeClipping','changed D fails');
  await keyboardRange('#knob-detectorTauUs',200);
 }
 await action('Continue');await shot('E-intro');await action('Begin calibration');
 run.tasks.D=(await read()).tasks.latched.D;assert.equal(run.tasks.D.status,'PASS');await shot('11-detector-pass');
 await keyboardRange('#knob-audioLpfCutoffHz',2000);
 await until(async()=> !!(await read()).tasks.latched.E,'E confirmed');
 assert.equal(await b.el('#crt-mode','.textContent'),'Audio Output','E opens Audio Output automatically');
 await b.read(`(()=>{const s=document.querySelector('#mode-select');s.value='audio-spectrum';s.dispatchEvent(new Event('change'));return true})()`);
 await shot('audio-spectrum');assert.ok(await b.el('#crt-legend',`.textContent.includes('analytic')`));
 assert.ok(await b.el('#crt-legend',`.textContent.includes('LPF response')`));
 if(variant){
  await keyboardRange('#knob-detectorTauUs',1000);assert.equal(await b.el('#chapter-action','.disabled'),true);
  await until(async()=> (await read()).tasks.current?.D?.reasonKey==='taskD.tooLargeClipping','E needs D too');
  await keyboardRange('#knob-detectorTauUs',200);
  await until(()=>b.el('#chapter-action','.disabled===false'),'restored calibration',15000);
  await b.send('Network.enable');await b.send('Network.setCacheDisabled',{cacheDisabled:true});
  if(variant==='missing') await b.send('Network.setBlockedURLs',{urls:['*speech-test.wav*']});
  if(variant==='pending')await b.send('Fetch.enable',{patterns:[{urlPattern:'*speech-test.wav*',requestStage:'Request'}]});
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
  await shot('14-farewell');const audio=await b.el('#game-audio-status','.textContent');run.audio=audio;assert.ok(audio.includes('Test speech'),'stand-in label');
  await until(()=>b.el('#action-label','.textContent').then(t=>t==='Stay with Bobo'),'actual playback end',12000);
 }
 await shot('15-broadcast-complete');await click('#chapter-action');
 await until(async()=> (await read()).beat==='ending','ending');await shot('16-ending');
 await click('#receiver-power');await scene('Home','17-home');
 await shot('18-after-home');
 assert.equal((await read()).unlocked.length,11);
 await click('#chapter-action');await until(()=>b.el('#story-prologue','.hidden===false'),'replay');
 assert.equal((await read()).frequency,820);assert.deepEqual((await read()).unlocked,[]);
 run.observed=await b.read('qaUi');run.errors=b.errors;assert.deepEqual(b.errors,[]);
 run.completed=true;
 console.log('COMPLETE',width,JSON.stringify(run.tasks));
}finally{
 await writeFile(`${root}/walk-${width}${variant?"-"+variant:""}.json`,JSON.stringify(run,null,2));await b.close();
}
