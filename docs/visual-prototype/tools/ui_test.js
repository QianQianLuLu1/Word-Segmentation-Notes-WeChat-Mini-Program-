const puppeteer=require('puppeteer-core');
(async()=>{
const b=await puppeteer.launch({executablePath:'/opt/google/chrome/chrome',headless:'new',args:['--no-sandbox','--hide-scrollbars']});
const p=await b.newPage(); await p.setViewport({width:1440,height:960});
const errs=[]; p.on('pageerror',e=>errs.push(String(e))); p.on('console',m=>{if(m.type()==='error')errs.push(m.text())});
await p.goto('file:///workspace/visual-prototype/index.html',{waitUntil:'load'});
await new Promise(r=>setTimeout(r,900));
const t1=await p.$eval('#time',e=>e.textContent);
await p.keyboard.press('Space'); // pause
const playing1=await p.$eval('#playIcon',e=>e.getAttribute('d'));
await p.keyboard.press('Digit4');
await new Promise(r=>setTimeout(r,220));
const t2=await p.$eval('#time',e=>e.textContent);
await p.keyboard.press('KeyA');
const annot=await p.$eval('#annot',e=>e.checked);
await p.click('#next'); const t3=await p.$eval('#time',e=>e.textContent);
await p.screenshot({path:'/workspace/work/shots/ui_annot_s4.png'});
const fps=await p.$eval('#fps',e=>e.textContent);
console.log({t1,playing1,t2,annot,t3,fps,errs});
await b.close();})();
