import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
const FPS = Number(process.argv[3] || 30);
const MAXF = Number(process.argv[4] || 60);
const OUT = process.argv[5] || '/data/workspace/vinly-shelf/frames';
fs.mkdirSync(OUT, {recursive:true});
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || '/usr/bin/chromium',
  headless: 'new',
  args: ['--no-sandbox','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required',
    '--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader',
    '--window-size=1920,1080','--hide-scrollbars'],
});
const page = await browser.newPage();
await page.setViewport({width:1920,height:1080});
await page.evaluateOnNewDocument(() => {
  window.__vt = 0;
  const orig = performance.now.bind(performance);
  performance.now = () => window.__vt;
  window.__realNow = orig;
});
page.on('pageerror', e => console.log('[pageerror]', String(e).slice(0,200)));
await page.goto(process.argv[2] || 'http://127.0.0.1:4173/', {waitUntil:'domcontentloaded', timeout:60000});
await new Promise(r=>setTimeout(r,8000)); // assets load, vt frozen
await page.evaluate(() => {
  const a = document.querySelector('audio');
  if (a) { a.muted = true; a.playbackRate = 0; a.currentTime = 0; a.play().catch(()=>{}); }
});
await page.addStyleTag({content:"button[aria-label^=\"导出\"],button[aria-label^=\"停止\"]{display:none !important}"});
const START = Number(process.env.START || 0);
const t0 = Date.now();
for (let i=0;i<MAXF;i++){
  const t = START + i/FPS;
  await page.evaluate((t) => {
    window.__vt = t*1000;
    const a = document.querySelector('audio');
    if (a && Math.abs(a.currentTime - t) > 0.001) a.currentTime = t;
  }, t);
  await new Promise(r=>setTimeout(r,30));
  await page.screenshot({path:`${OUT}/f${String(i).padStart(5,'0')}.png`});
  if (i%10===0) console.log(i, ((Date.now()-t0)/1000).toFixed(1)+'s');
}
console.log('frames', MAXF, 'elapsed', ((Date.now()-t0)/1000).toFixed(1));
await browser.close();
