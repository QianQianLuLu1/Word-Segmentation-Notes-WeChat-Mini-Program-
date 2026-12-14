const puppeteer=require('puppeteer-core');
(async()=>{
const b=await puppeteer.launch({executablePath:'/opt/google/chrome/chrome',headless:'new',args:['--no-sandbox']});
const p=await b.newPage();
await p.setViewport({width:1200,height:1000,deviceScaleFactor:1});
await p.goto('file:///workspace/visual-prototype/report.html',{waitUntil:'load'});
await new Promise(r=>setTimeout(r,800));
await p.screenshot({path:'/workspace/work/shots/report_top.png'});
const bad=await p.evaluate(()=>Array.from(document.images).filter(i=>!i.complete||i.naturalWidth===0).map(i=>i.getAttribute('src')));
console.log('broken images:',bad);
console.log('height', await p.evaluate(()=>document.body.scrollHeight));
await p.screenshot({path:'/workspace/work/shots/report_full.png',fullPage:true});
await b.close();})();
