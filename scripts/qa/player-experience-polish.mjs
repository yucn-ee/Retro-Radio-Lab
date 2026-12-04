// Native Chromium input acceptance. Does not inject a receiver state or a task result.
import {browser,assert,wait,outputPath,previewUrl} from './cdp-browser.mjs';
import {mkdir,writeFile} from 'node:fs/promises';
const b=await browser();
const width=Number(process.argv[2]||1366),height=Number(process.argv[3]||768),touch=width<500;
const report={width,height,checks:[],errors:[]};
async function click(s){await b.until(()=>b.read(`(()=>{const e=document.querySelector(${JSON.stringify(s)});if(!e)return false;e.scrollIntoView({block:'center',behavior:'instant'});const r=e.getBoundingClientRect();return !!r.width&&!!r.height&&document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest(${JSON.stringify(s)})===e})()`),'hit '+s,10000);await b.click(s,touch)}
const freq=()=>b.el('#frequency','.valueAsNumber');
async function focus(){await b.read(`document.querySelector('#frequency').focus({preventScroll:true})`)}
async function shot(s){await wait(300);await b.shot(`${width}-${s}`)}
async function drag(degrees){
 const r=await b.rect('#dial'),cx=r.x+r.width/2,cy=r.y+r.height/2;
 const p=i=>({x:cx+r.width*.38*Math.cos((160+degrees*i/20)*Math.PI/180),y:cy+r.height*.38*Math.sin((160+degrees*i/20)*Math.PI/180)});
 const before=await freq(),values=[];
 if(touch)await b.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{...p(0),id:1}]});else await b.mouse('mousePressed',p(0),true);
 assert.equal(await freq(),before,'no pointer-down jump');
 for(let i=1;i<=20;i++){
  if(touch)await b.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{...p(i),id:1}]});else await b.mouse('mouseMoved',p(i),true);
  values.push(await freq());await wait(45);
 }
 if(touch)await b.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});else await b.mouse('mouseReleased',p(20),false);
 const ended=await freq();await b.mouse('mouseMoved',{x:5,y:200},false);assert.equal(await freq(),ended);
 assert.ok(values.every((v,i)=>i===0||(degrees>0?v>=values[i-1]:v<=values[i-1])),'monotonic across angle boundary');
 return {before,ended,values};
}
// Fixed-rate native screenshots preserve real browser UI, not reconstructed animation.
async function video(name,action){
 const dir=`${outputPath}/${width}-${name}-frames`;await mkdir(dir,{recursive:true});
 let running=true,index=0;
 const capture=(async()=>{while(running){const start=Date.now();const {data}=await b.send('Page.captureScreenshot',{format:'jpeg',quality:84});await writeFile(`${dir}/${String(index++).padStart(5,'0')}.jpg`,Buffer.from(data,'base64'));await wait(Math.max(0,250-(Date.now()-start)))}})();
 try{await action();await wait(700)}finally{running=false;await capture}
 report.checks.push({video:name,frames:index,fps:4});
}
async function tune(target){
 await b.click('#tune-scale',touch,(target-600)/1000,.5);await focus();
 let n=await freq();for(;n<target;n++)await b.key('ArrowRight',39);for(;n>target;n--)await b.key('ArrowLeft',37);
 assert.equal(await freq(),target);
}
async function scene(title,skip=false){
 await b.until(()=>b.read(`document.querySelector('.storybook-player[open] h2')?.textContent===${JSON.stringify(title)}`),'scene '+title,12000);
 if(skip)await click('.storybook-player[open] [data-skip]');
 else while(await b.read(`document.querySelector('.storybook-player[open] h2')?.textContent===${JSON.stringify(title)}`)){await click('.storybook-player[open] [data-continue]');await wait(100)}
 await wait(150);
}
try{
 await b.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:touch});await b.send('Emulation.setTouchEmulationEnabled',{enabled:touch});
 await b.send('Page.navigate',{url:previewUrl+'/game.html'});await b.until(()=>b.read(`document.readyState==='complete'&&document.querySelector('#prologue-start')&&!document.querySelector('#story-prologue').hidden`),'start',15000);
 await click('#prologue-start');await click('#inspect-radio');await click('#receiver-power');
 await video('tuning',async()=>{
  // The separate Fine / -1 / +1 bar was removed; precision stays on the knob (arrows, wheel, Shift).
  const coarse=await drag(60);assert.equal(await b.read(`!document.querySelector('.tuning-assist')`),true,'no fine bar');
  assert.equal(coarse.ended-coarse.before,60);report.checks.push({coarse});
  await focus();const n=await freq();await b.key('ArrowRight',39);assert.equal(await freq(),n+1);await b.key('PageUp',33);assert.equal(await freq(),n+11);
  await b.key('PageDown',34);assert.equal(await freq(),n+1);
  if(!touch){const point=await b.point('#dial');await b.send('Input.dispatchMouseEvent',{type:'mouseWheel',...point,deltaY:-40,deltaX:0});await wait(300);assert.equal(await freq(),n+2);}
  await focus();await b.key('ArrowLeft',37);await b.key('ArrowRight',39);
  await tune(1079);await focus();await b.key('ArrowRight',39);assert.equal(await freq(),1080);await wait(900);
 });
 await b.until(()=>b.read(`document.querySelector('#workshop').dataset.chapter==='listener'`),'real task B',15000);
 // Receiver artwork transform uses the very same selected value during and after tuning.
 assert.equal(await b.el('#frequency','.getAttribute("aria-valuetext")'),'1080 kHz');
 await click('#open-service-bench');if(touch)await click('#tab-analyzer');
 assert.equal(await b.el('.mode-control','.hidden'),true,'story mode hides the picker');
 await b.read(`(()=>{const s=document.querySelector('#mode-select');s.value='rf-spectrum';s.dispatchEvent(new Event('change'));return true})()`);
 const searchBefore=await b.el('#crt-canvas','.toDataURL()');
 if(touch)await click('#tune-up');else{await focus();await b.key('ArrowRight',39)}assert.equal(await b.el('#crt-metrics','.textContent'),'1081 kHz');assert.notEqual(await b.el('#crt-canvas','.toDataURL()'),searchBefore);
 if(touch)await click('#tune-down');else{await focus();await b.key('ArrowLeft',37)}assert.equal(await b.el('#crt-metrics','.textContent'),'1080 kHz');await shot('station-search');
 assert.ok((await b.el('#crt-canvas',`.getAttribute('aria-label')`)).includes('not FFT'));
 assert.equal(await b.el('#engineering-status','.hidden'),true);await shot('player-mode');
 await click('#back-from-bench');await click('#inspect-radio');await click('#bobo-closeup');await click('#return-workshop');
 if(touch){await click('#open-service-bench');await click('#tab-notebook');await click('#case-note-open')}else await click('#host-workshop-notebook');
 await click('#flip-note');await scene('The First Encounter');await scene('The Listener',true);for(let i=0;i<3&&await b.el('#note-reader','.open');i++)await b.key('Escape',27);
 await click('#chapter-action');await b.until(()=>b.read(`document.querySelector('.storybook-player[open] h2')?.textContent==='The Storm'`),'storm',10000);
 await video('storm',async()=>{
  await shot('storm-reader');await wait(1400);
  const art=await b.rect('.storybook-player[open] .storybook-art');assert.ok(Math.abs(art.width/art.height-16/9)<.01);
  const baseHeight=await b.read('document.documentElement.scrollHeight');
  assert.equal(await b.el('.storybook-player[open]',`.matches(':modal')`),true);
  await click('[data-return-bench]');assert.equal(await b.el('.storybook-player','.open'),false);assert.equal(await b.el('#storm-illustration','.hidden'),false);
  assert.equal(await b.read('document.documentElement.scrollHeight'),baseHeight,'reader does not change bench document height');
  if(touch)await click('#tab-analyzer');
  // A real filter operation can be performed while the unresolved Storm reader is tucked away.
  if(touch){await b.read(`document.querySelector('#shortcut-bandwidth').focus()`);await b.key('Home',36);await b.key('ArrowDown',40);await b.key('Enter',13)}else await click('#filter-key-medium');
  await shot('storm-controls');await wait(1500);
  await click('#storm-illustration');assert.equal(await b.el('.storybook-player','.open'),true);await b.key('Escape',27);assert.equal(await b.el('.storybook-player','.open'),false);
  await click('#storm-illustration');await click('.storybook-player[open] [data-continue]');await shot('storm-second-caption');await wait(1200);
  await click('.storybook-player[open] [data-skip]');assert.equal(await b.el('#storm-illustration','.hidden'),true);
 });
 const dimensions=await b.read(`({w:innerWidth,h:innerHeight,scrollW:document.documentElement.scrollWidth,scrollH:document.documentElement.scrollHeight})`);report.checks.push({dimensions});assert.equal(dimensions.scrollW,width);if(!touch)assert.equal(dimensions.scrollH,height);
 // Separate opt-in diagnostics view; changing URL starts another session, not a fake story PASS.
 await b.send('Page.navigate',{url:previewUrl+'/game.html?dev=1'});await b.until(()=>b.read(`document.readyState==='complete'&&!!document.querySelector('#prologue-start')`),'dev',15000);await click('#prologue-start');await click('#open-service-bench');if(touch)await click('#tab-radio');await click('#receiver-power');await b.until(()=>b.el('#engineering-status','.title').then(t=>t.includes('taskB.offStation')),'developer evidence',15000);if(touch)await click('#tab-analyzer');await click('#bench-debug summary');
 assert.equal(await b.el('#engineering-status','.hidden'),false);await click('.engineering-evidence summary');assert.ok(await b.el('.engineering-evidence pre',`.textContent.includes('taskB.offStation')`));assert.ok(await b.el('#engineering-status',`.textContent.includes('B ·')`));await shot('developer-mode');
 report.errors=b.errors;assert.deepEqual(b.errors,[]);report.completed=true;console.log(JSON.stringify(report));
}catch(error){report.failure=error.message;await b.shot(`${width}-failure`,true);throw error}finally{await writeFile(`${outputPath}/polish-${width}.json`,JSON.stringify(report,null,2));await b.close()}
