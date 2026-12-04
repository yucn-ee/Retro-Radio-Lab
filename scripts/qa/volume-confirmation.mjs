import {browser,assert,wait,outputPath,previewUrl} from './cdp-browser.mjs';
const b=await browser();
try{
 await b.send('Emulation.setDeviceMetricsOverride',{width:1920,height:1080,deviceScaleFactor:1,mobile:false});
 await b.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});await b.send('Page.navigate',{url:`${previewUrl}/game.html`});
 await b.until(()=>b.read(`document.readyState==='complete'&&document.querySelector('#story-prologue')?.hidden===false`));
 for(const s of ['#prologue-start','#inspect-radio','#receiver-power'])await b.click(s);
 await b.click('#tune-scale',false,.48,.5);
 await b.until(()=>b.read(`JSON.parse(document.querySelector('#engineering-status').title).current?.B?.reasonKey==='taskB.confirming'`),'confirming');
 await b.read(`document.querySelector('#volume').focus()`);await b.key('ArrowDown',40);
 await wait(3000);
 const result=await b.read(`({beat:document.querySelector('#workshop').dataset.chapter,volume:document.querySelector('#volume').value,tasks:JSON.parse(document.querySelector('#engineering-status').title)})`);
 assert.equal(result.beat,'listener');assert.equal(result.tasks.latched.B.status,'PASS');assert.equal(result.volume,'0.49');
 console.log('Volume-only confirming regression passed',result);
}finally{await b.close()}
