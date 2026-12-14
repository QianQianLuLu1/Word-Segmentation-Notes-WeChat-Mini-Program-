const puppeteer=require('puppeteer-core');
(async()=>{
const b=await puppeteer.launch({executablePath:'/opt/google/chrome/chrome',headless:'new',args:['--no-sandbox','--hide-scrollbars']});
const p=await b.newPage();
await p.setViewport({width:1440,height:960,deviceScaleFactor:1});
const errs=[]; p.on('pageerror',e=>errs.push(String(e))); p.on('console',m=>{if(m.type()==='error')errs.push(m.text())});
await p.goto('file:///workspace/visual-prototype/index.html?t=3.9',{waitUntil:'load'});
await new Promise(r=>setTimeout(r,1200));
await p.screenshot({path:'/workspace/work/shots/ui.png'});
const fps=await p.$eval('#fps',e=>e.textContent);
const ft=await p.$eval('#ft',e=>e.textContent);
console.log('fps',fps,'ft',ft, 'errors',errs);
await b.close();})();
