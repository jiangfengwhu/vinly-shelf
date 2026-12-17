import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';
// env: START_SEC, FRAMES, OUT, INTRO=1 for first segment
const FPS=30, START=Number(process.env.START_SEC||0), FRAMES=Number(process.env.FRAMES||1380);
const OUT=process.env.OUT||'out/seg0.mp4', INTRO=process.env.INTRO==='1';
const ff=spawn('ffmpeg',['-y','-v','error','-f','image2pipe','-framerate',String(FPS),'-i','-',
 '-an','-c:v','libx264','-preset','medium','-crf','17','-pix_fmt','yuv420p',OUT],{cwd:process.env.CWD||'/data/workspace/vinly-shelf'});
ff.stderr.on('data',d=>process.stderr.write(d));
const browser=await puppeteer.launch({executablePath:process.env.CHROME||'/usr/bin/chromium',headless:'new',
 args:['--no-sandbox','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--window-size=1920,1080','--hide-scrollbars']});
const page=await browser.newPage();
await page.setViewport({width:1920,height:1080});
await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}]);
await page.evaluateOnNewDocument((start)=>{window.__vt=start*1000;performance.now=()=>window.__vt;},START);
page.on('pageerror',e=>console.log('[pageerror]',String(e).slice(0,200)));
await page.goto('http://127.0.0.1:4173/'+(INTRO?'':'?autostart=1'),{waitUntil:'domcontentloaded',timeout:60000});
await new Promise(r=>setTimeout(r,8000));
await page.evaluate((start)=>{const a=document.querySelector('audio');if(a){a.muted=true;a.playbackRate=0;a.currentTime=start;a.play().catch(()=>{});}},START);
if(!INTRO){ await page.keyboard.press('Space'); await new Promise(r=>setTimeout(r,500)); }
await page.addStyleTag({content:"button[aria-label^=\"导出\"],button[aria-label^=\"停止\"]{display:none !important}"});
const t0=Date.now();
for(let i=0;i<FRAMES;i++){
  const t=START+i/FPS;
  await page.evaluate((t)=>{window.__vt=t*1000;const a=document.querySelector('audio');if(a&&Math.abs(a.currentTime-t)>0.001)a.currentTime=t;},t);
  await new Promise(r=>setTimeout(r,30));
  const buf=await page.screenshot({type:'png'});
  if(!ff.stdin.write(buf)) await new Promise(r=>ff.stdin.once('drain',r));
  if(i%150===0) console.log(OUT,i,((Date.now()-t0)/1000).toFixed(0)+'s');
}
ff.stdin.end(); await new Promise(r=>ff.on('close',r));
console.log(OUT,'done',((Date.now()-t0)/1000).toFixed(0)+'s');
await browser.close();
