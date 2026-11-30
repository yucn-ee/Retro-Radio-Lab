import {browser,assert,wait,outputPath,previewUrl} from './cdp-browser.mjs';
import {writeFile} from 'node:fs/promises';
const b=await browser(),checks=[];
async function click(s,...args){await b.until(()=>b.read(`(()=>{const e=document.querySelector(${JSON.stringify(s)});if(!e)return false;const r=e.getBoundingClientRect();return !!r.width&&!!r.height&&document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest(${JSON.stringify(s)})===e})()`),'hit '+s,10000);await b.click(s,...args)}
const frequency=()=>b.el('#frequency','.valueAsNumber');
async function wheel(delta){const point=await b.point('#dial');await b.send('Input.dispatchMouseEvent',{type:'mouseWheel',...point,deltaY:delta,deltaX:0});await wait(240)}
try{
 await b.send('Emulation.setDeviceMetricsOverride',{width:1366,height:768,deviceScaleFactor:1,mobile:false});
 await b.send('Page.navigate',{url:previewUrl+'/game.html'});
 await b.until(()=>b.read(`document.readyState==='complete'&&document.querySelector('#prologue-start')`),'start',15000);
 await click('#prologue-start');await click('#inspect-radio');await click('#receiver-power');await b.read(`document.querySelector('#frequency').focus()`);
 await b.key('Home',36);assert.equal(await frequency(),600);await b.key('ArrowLeft',37);assert.equal(await frequency(),600);
 assert.equal(await b.el('[data-step="-1"]','.disabled'),true);await wheel(80);assert.equal(await frequency(),600);
 await b.read(`document.querySelector('#frequency').focus()`);await b.key('End',35);assert.equal(await frequency(),1600);await b.key('ArrowRight',39);assert.equal(await frequency(),1600);await wheel(-80);assert.equal(await frequency(),1600);checks.push('600/1600 hard stops: arrows, wheel and disabled fine buttons');
 await b.read(`document.querySelector('#frequency').focus()`);await b.key('Home',36);
 await b.send('Input.dispatchKeyEvent',{type:'rawKeyDown',key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39,modifiers:8});await b.send('Input.dispatchKeyEvent',{type:'keyUp',key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39});assert.equal(await frequency(),610);checks.push('Shift + arrow = 10 kHz');
 await click('#open-service-bench');await click('#tune-scale',false,.485,.5);await b.read(`document.querySelector('#frequency').focus()`);let n=await frequency();for(;n<1085;n++)await b.key('ArrowRight',39);for(;n>1085;n--)await b.key('ArrowLeft',37);await b.until(()=>b.el('#crt-state','.textContent').then(t=>t==='Measured'),'real off-station publication',15000);
 assert.equal(await frequency(),1085);assert.equal(await b.el('#crt-metrics','.textContent'),'Noise only');assert.ok(await b.el('#crt-legend',`.textContent.includes('Parked filter')`));
 await b.read(`window.qaLabels=[];new MutationObserver(()=>qaLabels.push(document.querySelector('#crt-state').textContent)).observe(document.querySelector('#crt-state'),{childList:true,subtree:true,characterData:true});true`);
 await click('[data-step="1"]');await b.until(()=>b.read(`qaLabels.some(t=>t.includes('Updating'))`),'Updating visible');
 checks.push('1085 guard: real Noise only + parked-filter; next commit shows Updating');await b.shot('1366-noise-only');
 await click('#receiver-power');const before=await frequency();await wheel(-80);assert.equal(await frequency(),before);checks.push('power-off ignores wheel');
 assert.deepEqual(b.errors,[]);console.log(checks);
}finally{await writeFile(`${outputPath}/boundaries.json`,JSON.stringify({checks,errors:b.errors},null,2));await b.close()}
