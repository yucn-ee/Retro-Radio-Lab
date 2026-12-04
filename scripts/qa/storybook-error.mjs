// Fault-test only the replaceable image transport, never a task or story state.
import {browser,assert,wait,outputPath,previewUrl} from './cdp-browser.mjs';
import {writeFile} from 'node:fs/promises';
const b=await browser();
try{
 await b.send('Page.navigate',{url:previewUrl+'/storybook-preview.html'});
 await b.until(()=>b.read(`document.readyState==='complete'&&document.querySelector('#read-storybook')`),'preview',10000);
 await b.click('#read-storybook');await b.until(()=>b.el('.storybook-player','.open'),'reader');
 await b.read(`document.querySelector('.storybook-player img').src='/qa-intentionally-missing-art.png'`);
 await b.until(()=>b.el('.storybook-player','.open===false'),'404 settles reader');await wait(600);
 assert.equal(await b.el('.storybook-player','.open'),false,'skipped result stops automatic scene sequence');
 await b.click('#storybook-scenes li:nth-child(2) button');await b.until(()=>b.el('.storybook-player','.open'),'reuse reader');
 await b.shot('storybook-after-error');await b.click('.storybook-player [data-skip]');
 assert.deepEqual(b.errors,[]);
 await writeFile(`${outputPath}/storybook-error.json`,JSON.stringify({completed:true,fault:'Actual image 404, no receiver or Director state written',errors:b.errors},null,2));
}finally{await b.close()}
