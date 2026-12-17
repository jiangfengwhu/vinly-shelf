import puppeteer from 'puppeteer-core';
const browser = await puppeteer.launch({executablePath:'/usr/bin/chromium',headless:'new',
 args:['--no-sandbox','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--window-size=1920,1080','--hide-scrollbars']});
const page = await browser.newPage();
await page.setViewport({width:1920,height:1080});
await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}]);
await page.evaluateOnNewDocument(()=>{window.__vt=60000;performance.now=()=>window.__vt;});
await page.goto('http://127.0.0.1:4173/?autostart=1',{waitUntil:'domcontentloaded',timeout:60000});
await new Promise(r=>setTimeout(r,8000));
await page.evaluate(()=>{const a=document.querySelector('audio');if(a){a.muted=true;a.playbackRate=0;a.currentTime=60;a.play().catch(()=>{});}});
await page.keyboard.press('Space'); await new Promise(r=>setTimeout(r,500));
await page.addStyleTag({content:"button[aria-label^=\"导出\"],button[aria-label^=\"停止\"]{display:none !important}"});
const t0=Date.now();
for(let i=0;i<20;i++){
  const t=60+i/30;
  await page.evaluate((t)=>{window.__vt=t*1000;const a=document.querySelector('audio');if(a&&Math.abs(a.currentTime-t)>0.001)a.currentTime=t;},t);
  await new Promise(r=>setTimeout(r,30));
  await page.screenshot({path:`/data/workspace/vinly-shelf/out/seek-${i}.png`});
}
console.log('20 png frames sec',((Date.now()-t0)/1000).toFixed(1));
const st=await page.evaluate(()=>({stage:document.querySelector('[data-stage]')?.getAttribute('data-stage'),cue:document.querySelector('[data-active-cue]')?.getAttribute('data-active-cue')}));
console.log(JSON.stringify(st));
await browser.close();
