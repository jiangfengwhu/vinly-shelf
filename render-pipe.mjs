import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';
const FPS = Number(process.env.FPS || 30), MAXF = Number(process.env.MAXF || 600);
const BGM_VOL = Number(process.env.BGM_VOL || 1.0);
const effectiveBgmGain = (0.62 * BGM_VOL).toFixed(3);
const durSec = (MAXF / FPS).toFixed(2);
const fadeOutStart = Math.max(0.5, MAXF / FPS - 1.5).toFixed(2);
const ff = spawn('ffmpeg', [
  '-y','-v','error','-f','image2pipe','-framerate',String(FPS),'-i','-',
  '-i','public/audio/courage-to-be-disliked-v2.mp3',
  '-stream_loop','-1','-i','public/audio/bgm-smooth-lovin.mp3',
  '-filter_complex',
  `[1:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=1.0[narr];` +
  `[2:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=${effectiveBgmGain},afade=t=in:st=0:d=1.4,afade=t=out:st=${fadeOutStart}:d=1.5[bgm];` +
  `[narr][bgm]amix=inputs=2:duration=first:dropout_transition=2:normalize=0,alimiter=limit=0.95[aout]`,
  '-map','0:v:0','-map','[aout]',
  '-c:v','libx264','-preset','veryfast','-crf','19','-pix_fmt','yuv420p','-r',String(FPS),
  '-c:a','aac','-b:a','192k','-t',durSec,'-movflags','+faststart',process.env.OUT||'exports/courage-ep04-30fps.mp4'],
  {cwd:process.cwd()});
ff.stderr.on('data',d=>process.stderr.write(d));
const browser = await puppeteer.launch({
  executablePath: '/usr/bin/chromium', headless: 'new',
  args: ['--no-sandbox','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required',
    '--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader',
    '--window-size=1920,1080','--hide-scrollbars'],
});
const page = await browser.newPage();
await page.setViewport({width:1920,height:1080});
await page.evaluateOnNewDocument(() => { window.__vt = 0; performance.now = () => window.__vt; });
page.on('pageerror', e => console.log('[pageerror]', String(e).slice(0,200)));
await page.goto('http://127.0.0.1:4173/', {waitUntil:'domcontentloaded', timeout:60000});
await new Promise(r=>setTimeout(r,8000));
await page.evaluate(() => { const a=document.querySelector('audio'); if(a){a.muted=true;a.playbackRate=0;a.currentTime=0;a.play().catch(()=>{});} });
await page.addStyleTag({content:"button[aria-label^=\"导出\"],button[aria-label^=\"停止\"]{display:none !important}"});
const t0=Date.now();
for (let i=0;i<MAXF;i++){
  const t=i/FPS;
  await page.evaluate((t)=>{ window.__vt=t*1000; const a=document.querySelector('audio'); if(a&&Math.abs(a.currentTime-t)>0.001)a.currentTime=t; }, t);
  await new Promise(r=>setTimeout(r,30));
  const buf = await page.screenshot({type:'jpeg', quality:90});
  if(!ff.stdin.write(buf)) await new Promise(r=>ff.stdin.once('drain',r));
  if(i%150===0) console.log(i, ((Date.now()-t0)/1000).toFixed(0)+'s');
}
ff.stdin.end();
await new Promise(r=>ff.on('close',r));
console.log('done', ((Date.now()-t0)/1000).toFixed(0)+'s');
await browser.close();
