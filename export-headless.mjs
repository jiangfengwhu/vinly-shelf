import puppeteer from 'puppeteer-core';
const url = process.argv[2] || 'http://127.0.0.1:4173/';
const browser = await puppeteer.launch({
  executablePath: '/home/hatch/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome',
  headless: 'new',
  args: ['--no-sandbox','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required',
    '--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader',
    '--window-size=1920,1080','--hide-scrollbars','--mute-audio=false'],
});
const page = await browser.newPage();
await page.setViewport({width:1920,height:1080});
const client = await page.target().createCDPSession();
await client.send('Page.setDownloadBehavior',{behavior:'allow',downloadPath:'/tmp/vinly-out'});
page.on('console',m=>console.log('[page]',m.type(),m.text().slice(0,200)));
page.on('pageerror',e=>console.log('[pageerror]',String(e).slice(0,300)));
await page.goto(url,{waitUntil:'networkidle2',timeout:60000});
await new Promise(r=>setTimeout(r,3000));
await page.screenshot({path:'/tmp/vinly-out/before-export.png'});
const btn = await page.$('button[aria-label="导出 1080p 完整视频"]');
if(!btn){ console.log('EXPORT BUTTON NOT FOUND'); process.exit(2); }
console.log('clicking export', new Date().toISOString());
await btn.click();
const t0=Date.now();
while(Date.now()-t0 < 25000){
  await new Promise(r=>setTimeout(r,10000));
  const st = await page.evaluate(()=>({
    exporting: document.querySelector('[data-exporting]')?.getAttribute('data-exporting'),
    stage: document.querySelector('[data-stage]')?.getAttribute('data-stage'),
    cue: document.querySelector('[data-active-cue]')?.getAttribute('data-active-cue'),
  })).catch(()=>null);
  console.log(((Date.now()-t0)/1000).toFixed(0)+'s', JSON.stringify(st));
  if(st && st.exporting==='false' && Date.now()-t0>30000) break;
}
const stop=await page.$('button[aria-label="停止并下载 1080p 视频"]'); if(stop){await stop.click(); console.log('clicked stop');} await new Promise(r=>setTimeout(r,5000));
await page.screenshot({path:'/tmp/vinly-out/after-export.png'});
await browser.close();
console.log('done');
