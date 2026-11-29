import {browser,assert,wait,outputPath,previewUrl} from './cdp-browser.mjs';
import {writeFile} from 'node:fs/promises';
const b=await browser();
try{
 await b.send('Page.enable');await b.send('Performance.enable');
 await b.send('Emulation.setDeviceMetricsOverride',{width:1920,height:1080,deviceScaleFactor:1,mobile:false});
 await b.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
 await b.send('Page.navigate',{url:`${previewUrl}/game.html`});
 await b.until(()=>b.read(`document.readyState==='complete'&&document.querySelector('#story-prologue')?.hidden===false`));
 await b.click('#prologue-start');
 await b.read(`(async()=>{window.perfQa={};window.coreQa=await import('/src/receiver/index.ts');const pre=await coreQa.loadFinalBroadcastMessage();const length=35*48000;window.messageQa=new Float32Array(length);for(let i=0;i<length;i++)messageQa[i]=pre[i%pre.length];perfQa.input={source:'benchmark only: repeated existing M1 stand-in speech, not Nov. 4 recording',sourceDurationS:pre.length/48000,durationS:35};window.longQa=[];window.obsQa=new PerformanceObserver(list=>longQa.push(...list.getEntries().map(e=>e.duration)));obsQa.observe({type:'longtask',buffered:false});window.lagQa=[];let last=performance.now();window.tickQa=setInterval(()=>{let t=performance.now();lagQa.push(t-last);last=t},10);})()`);
 const before=await b.send('Runtime.getHeapUsage');
 await b.read(`perfQa.started=performance.now();window.renderQa=coreQa.renderFinalBroadcast(coreQa.createReceiverState({power:true,tuningKhz:1080,rfBandwidthSetting:'medium',detectorTauUs:200,audioLpfCutoffHz:2000,detectorMode:'rc'}).get(),messageQa,{messageSource:perfQa.input.source}).then(r=>{window.resultQa=r;perfQa.elapsedMs=performance.now()-perfQa.started;perfQa.renderMs=r.renderMs;perfQa.params=r.params;perfQa.sampleRate=r.sampleRate;perfQa.sampleCount=r.lengthSamples;perfQa.done=true;clearInterval(tickQa);obsQa.disconnect();perfQa.longTasks=longQa;perfQa.intervalGaps=lagQa});true`);
 const clickStarted=Date.now();await b.click('#objective-toggle');
 const clickMs=Date.now()-clickStarted;
 await b.until(()=>b.read('perfQa.done===true'),'35 second render',60000);
 assert.equal(await b.el('#objective-toggle',`.getAttribute('aria-expanded')`),'false');
 const after=await b.send('Runtime.getHeapUsage');
 const result={...await b.read('perfQa'),toggleResponseMs:clickMs,heapBefore:before,heapAfter:after,metrics:(await b.send('Performance.getMetrics')).metrics,errors:b.errors};
 // Public pre-render cancellation and stale checking on actual Chrome renders, outside story progress.
 const lifecycle=await b.read(`(async()=>{let state=coreQa.createReceiverState({power:true,tuningKhz:1080,rfBandwidthSetting:'medium',detectorTauUs:200,audioLpfCutoffHz:2000});let pending=coreQa.createFinalBroadcastPrerender(state.get,{loadMessage:async()=>messageQa,messageSource:'benchmark only'});let first=pending.start();pending.cancel();let cancelled=await first.then(()=>false,e=>e.name==='FinalBroadcastCancelledError');let second=await pending.start();let fresh=!pending.isStale();state.set({detectorTauUs:201});let stale=pending.isStale();state.set({power:false});pending.cancel();return {cancelled,fresh,stale,status:pending.status(),cleared:pending.result()===null,durationS:second.durationS}})()`);
 assert.ok(lifecycle.cancelled&&lifecycle.fresh&&lifecycle.stale&&lifecycle.cleared);
 result.lifecycle=lifecycle;
 await writeFile(`${outputPath}/chrome-render.json`,JSON.stringify(result,null,2));
 console.log(JSON.stringify(result,null,2));
}finally{await b.close()}
