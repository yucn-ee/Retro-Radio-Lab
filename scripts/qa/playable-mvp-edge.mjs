import {browser,assert,wait,outputPath,previewUrl} from './cdp-browser.mjs';
import {writeFile,mkdir} from 'node:fs/promises';
const b=await browser();
const width=Number(process.argv[2]||1920),height=Number(process.argv[3]||1080);
const mobile=width<1200,touch=width<500;
const run={width,height,events:[],screens:[],tasks:{},errors:[]};
const root=outputPath;
let observe;
const read=()=>b.read(`({view:document.querySelector('#workshop').dataset.view,beat:document.querySelector('#workshop').dataset.chapter,wait:document.querySelector('#workshop').dataset.waitPhase,farewell:document.querySelector('#workshop').dataset.farewellPhase,frequency:Number(document.querySelector('#frequency').value),tau:Number(document.querySelector('#knob-detectorTauUs').value),lpf:Number(document.querySelector('#knob-audioLpfCutoffHz').value),bandwidth:document.querySelector('input[name=bandwidth]:checked')?.value,power:document.querySelector('#receiver-power').getAttribute('aria-pressed'),tasks:JSON.parse(document.querySelector('#engineering-status').title||'null'),unlocked:[...document.querySelector('#notebook-topic').options].filter(o=>!o.disabled).map(o=>o.value),line:document.querySelector('#dialogue').textContent})`);
async function until(fn,label,max=12000){return b.until(fn,label,max)}
async function click(s){
 await until(()=>b.read(`(()=>{const e=document.querySelector(${JSON.stringify(s)});e.scrollIntoView({block:'center',behavior:'instant'});const r=e.getBoundingClientRect();return !!r.width&&!!r.height&&document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest(${JSON.stringify(s)})===e})()`),'hit '+s);
 await b.click(s,touch);
}
async function shot(name){
 const fn=`edge-${width}-${name}`;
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
 const [min,step]=await b.el(selector,'&&[Number(document.querySelector("'+selector+'").min),Number(document.querySelector("'+selector+'").step)]');
 for(let v=min;v<target;v+=step)await b.key('ArrowRight',39);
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
 await click('#inspect-radio');await click('#receiver-power');
 await until(async()=> (await read()).beat==='static','static');await shot('02-static');
 await click('#receiver-power');await wait(250);
 assert.equal((await read()).tasks.current,null);assert.deepEqual((await read()).tasks.latched,{});
 await click('#receiver-power');await tune(1080);
 await until(async()=> (await read()).tasks.current?.B?.reasonKey==='taskB.confirming','first confirming');
 await click('#receiver-power');await wait(300);
 assert.deepEqual((await read()).tasks.latched,{});assert.equal((await read()).beat,'static');
 await click('#receiver-power');
 await tune(1090);await until(async()=> (await read()).tasks.current?.B?.reasonKey==='taskB.offStation','wrong station');await shot('03-wrong-station');
 await tune(1085);await until(async()=> (await read()).tasks.current?.B?.reasonKey==='taskB.offStation','guard');assert.equal((await read()).beat,'static');
 await tune(1080);await until(async()=> (await read()).beat==='listener','B confirmed + actual held time');
 run.tasks.B=(await read()).tasks.latched.B;assert.equal(run.tasks.B.status,'PASS');
 await shot('04-listener');await click('#bobo-closeup');
 await note();await click('#flip-note');
 await scene('The First Encounter','05-memory-1');
 await scene('The Listener','06-memory-2',true);
 await closeNotes();
 await click('#chapter-action');
 await until(async()=> (await read()).beat==='storm','storm');
 await until(()=>b.el('.storybook-player[open] h2','.textContent').then(s=>s==='The Storm'),'storm reader');await shot('07-storm');
 await click('.storybook-player[open] [data-skip]');
 await analyzer();
 await until(async()=> (await read()).tasks.current?.C?.reasonKey==='taskC.interference','wide rejects C');
 await filter('narrow');await until(async()=> (await read()).tasks.current?.C?.reasonKey==='taskC.fidelityLoss','narrow loses voice');await shot('08a-narrow-fails');
 await filter('medium');
 await until(async()=> !!(await read()).tasks.latched.C,'C confirmed');
 run.tasks.C=(await read()).tasks.latched.C;assert.equal(run.tasks.C.status,'PASS');
 await shot('08-filtered');
 await until(()=>b.read(`document.querySelector('#note-reader button')&&[...document.querySelectorAll('#note-reader button')].some(e=>e.textContent==='Read cassette case'&&!e.hidden)`),'fallback cut',26000);
 assert.equal(await b.read(`document.querySelector('.storybook-player').open`),false,'late cut does not reopen skipped storm');
 await note();
 await click('#note-reader button:not([id])');
 await click('dialog[aria-label="Cassette case"] [data-flip]');
 await scene('The Morning After','09-memory-4');
 await until(async()=> (await read()).beat==='wait'&&(await read()).wait==='D','D context');
 await analyzer();
 await until(async()=> (await read()).tasks.current?.D?.reasonKey==='taskD.tooLargeClipping','bad default tau');await shot('10-detector-before');
 await click('#hold');const held=await b.el('#crt-canvas','.toDataURL()');
 await keyboardRange('#knob-detectorTauUs',20);
 await until(async()=> (await read()).tasks.current?.D?.reasonKey==='taskD.tooSmallWeak','weak detector');
 assert.equal(await b.el('#crt-canvas','.toDataURL()'),held,'HOLD freezes the published trace');await shot('10a-hold-weak');
 await click('#hold');await click('#compare');assert.equal(await b.el('#compare',".getAttribute('aria-pressed')"),'false');await click('#compare');
 await keyboardRange('#knob-detectorTauUs',200);
 await until(async()=> (await read()).wait==='E','D confirmed');
 run.tasks.D=(await read()).tasks.latched.D;assert.equal(run.tasks.D.status,'PASS');await shot('11-detector-pass');
 await until(async()=> (await read()).tasks.current?.E?.reasonKey==='taskE.tooMuchHiss','6000 Hz leaves hiss');
 await keyboardRange('#knob-audioLpfCutoffHz',1200);
 await until(async()=> (await read()).tasks.current?.E?.reasonKey==='taskE.tooDull','1200 Hz loses voice');await shot('11a-lpf-too-dull');
 await keyboardRange('#knob-audioLpfCutoffHz',2000);
 await until(async()=> (await read()).wait==='companionship','E confirmed');
 run.tasks.E=(await read()).tasks.latched.E;assert.equal(run.tasks.E.status,'PASS');
 await shot('12-companionship');
 await click('#receiver-power');await wait(400);assert.equal((await read()).beat,'wait');assert.equal((await read()).wait,'companionship');
 assert.equal((await read()).tasks.current,null);
 await b.send('Network.enable');await b.send('Network.setBlockedURLs',{urls:['*speech-test.wav*']});
 await click('#receiver-power');

 assert.ok(!/\d+\s*(seconds?|remaining|s remaining)/i.test(await b.el('#objective-text','.textContent')));
 await scene('Grandpa’s Recording','13-memory-5');
 await until(async()=> (await read()).beat==='farewell','farewell',16000);
 await until(async()=> ['playing','unavailable','complete'].includes((await read()).farewell),'broadcast ready',20000);
 await shot('14-farewell');
 const audio=await b.el('#game-audio-status','.textContent');run.audio=audio;assert.ok(audio.includes('unavailable'),'missing source label');
 await click('#transcript-open');await shot('14a-transcript-fallback');
 await click('#transcript-copy .text-action');

 await until(()=>b.el('#action-label','.textContent').then(t=>t==='Stay with Bobo'),'actual playback end',12000);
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
 await writeFile(`${root}/edge-${width}.json`,JSON.stringify(run,null,2));await b.close();
}
