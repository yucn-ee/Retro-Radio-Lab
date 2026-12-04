import {browser,assert,wait,outputPath,previewUrl} from './cdp-browser.mjs';
import {writeFile} from 'node:fs/promises';
const b=await browser();
const width=Number(process.argv[2]||1920),mobile=width<1200,touch=width<500;
const click=async s=>{await b.read(`document.querySelector('${s}').scrollIntoView({block:'nearest'})`);await b.until(()=>b.read(`(()=>{const e=document.querySelector('${s}'),r=e.getBoundingClientRect();return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest('${s}')===e})()`),'hit '+s);await b.click(s,touch)};
async function open(){if(mobile)await click('#tab-notebook');else{await click('#recall-note');await click('#notebook-open')}}
try{
 await b.send('Emulation.setDeviceMetricsOverride',{width,height:width===1920?1080:844,deviceScaleFactor:1,mobile:touch});
 await b.send('Emulation.setTouchEmulationEnabled',{enabled:touch});await b.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:process.argv.includes('--motion')?'no-preference':'reduce'}]});
 await b.send('Page.navigate',{url:`${previewUrl}/game.html`});
 await b.until(()=>b.read(`document.readyState==='complete'&&document.querySelector('#story-prologue')?.hidden===false`));
 await click('#prologue-start');await click('#open-service-bench');await open();
 const allowed=()=>b.read(`[...document.querySelector('#notebook-topic').options].filter(o=>!o.disabled).map(o=>o.value)`);
 assert.deepEqual(await allowed(),['receiver-architecture','using-the-service-analyzer']);
 await click('#notebook-next');await b.until(()=>b.el('#notebook-reader','.dataset.page').then(id=>id==='using-the-service-analyzer'));
 assert.equal(await b.el('#notebook-next','.disabled'),true);
 await click('#notebook-sticky-open');await b.until(()=>b.read(`document.querySelectorAll('#notebook-equations math').length===2`));
 await b.shot(`${width}-notebook-unlocked-math`);
 await b.key('Escape',27);assert.equal(await b.read('document.activeElement.id'),'notebook-sticky-open');
 if(mobile)await click('#tab-radio');else await b.key('Escape',27);
 await click('#receiver-power');
 await open();
 assert.equal(await b.el('#notebook-reader','.dataset.page'),'using-the-service-analyzer');
 assert.deepEqual(await allowed(),['receiver-architecture','using-the-service-analyzer','signal-and-noise','frequency-tuning']);
 await click('#notebook-next');await b.until(()=>b.el('#notebook-reader','.dataset.page').then(id=>id==='signal-and-noise'));
 await click('#notebook-next');await b.until(()=>b.el('#notebook-reader','.dataset.page').then(id=>id==='frequency-tuning'));
 assert.equal(await b.el('#notebook-next','.disabled'),true);
 await b.shot(`${width}-notebook-frequency-unlock`,mobile);
 assert.deepEqual(b.errors,[]);
 console.log(width,'initial unlock snapshot, later unlocks, read position, locked navigation, KaTeX, Escape/focus passed');
}finally{await b.close()}
