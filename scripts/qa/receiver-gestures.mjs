import {browser,assert,wait,outputPath,previewUrl} from './cdp-browser.mjs';
const b=await browser(),w=Number(process.argv[2]||1920),touch=w<500;
const click=async s=>{await b.read(`document.querySelector('${s}').scrollIntoView({block:'nearest'})`);await b.click(s,touch)};
async function drag(s,angle){
 await b.read(`document.querySelector('${s}').scrollIntoView({block:'nearest'})`);
 const r=await b.rect(s),cx=r.x+r.width/2,cy=r.y+r.height/2;
 const point=i=>({x:cx+.38*r.width*Math.cos(i*angle/12*Math.PI/180),y:cy+.38*r.height*Math.sin(i*angle/12*Math.PI/180)});
 if(touch) await b.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{...point(0),id:1}]});
 else await b.mouse('mousePressed',point(0),true);
 const values=[];
 for(let i=1;i<=12;i++){
  if(touch)await b.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{...point(i),id:1}]});
  else await b.mouse('mouseMoved',point(i),true);
  values.push(await b.el(s+' input','.valueAsNumber'));await wait(10);
 }
 assert.ok(await b.el(s,`.hasAttribute('data-turning')`));
 if(touch)await b.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 else await b.mouse('mouseReleased',point(12),false);
 assert.equal(await b.el(s,`.hasAttribute('data-turning')`),false);
 assert.ok(new Set(values).size>5,'live continuous values');
 return values;
}
try{
 await b.send('Emulation.setDeviceMetricsOverride',{width:w,height:touch?844:1080,deviceScaleFactor:1,mobile:touch});
 await b.send('Emulation.setTouchEmulationEnabled',{enabled:touch});await b.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
 await b.send('Page.navigate',{url:`${previewUrl}/game.html`});
 await b.until(()=>b.read(`document.readyState==='complete'&&document.querySelector('#story-prologue')?.hidden===false`));
 await click('#prologue-start');await click('#inspect-radio');await click('#receiver-power');
 const tune=await drag('#dial',45);assert.ok(tune.every((v,i)=>i===0||v>=tune[i-1]));
 const before=await b.el('#frequency','.value');await b.mouse('mouseMoved',{x:5,y:250},false);assert.equal(await b.el('#frequency','.value'),before);
 await drag('#volume-dial',20);
 await click('#open-service-bench');if(touch)await click('#tab-analyzer');
 const rc=await drag('[data-rotary=detectorTauUs] .knob',-45);assert.ok(rc.every((v,i)=>i===0||v<=rc[i-1]));
 await b.shot(`${w}-actual-pointer-drags`,touch);
 assert.deepEqual(b.errors,[]);console.log(w,touch?'touch':'mouse','continuous drag values',JSON.stringify({tune,rc}));
}finally{await b.close()}
