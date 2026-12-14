const puppeteer=require('puppeteer-core');
(async()=>{
const b=await puppeteer.launch({executablePath:'/opt/google/chrome/chrome',headless:'new',args:['--no-sandbox']});
const p=await b.newPage();
await p.setContent('<canvas id=c width=1080 height=300></canvas>');
const r=await p.evaluate(()=>{
 const c=document.getElementById('c'),x=c.getContext('2d');
 x.font='700 62px "Noto Sans SC","Noto Sans CJK SC",sans-serif';
 const parts=['撕开的','一瞬间'];
 const m=parts.map(s=>x.measureText(s).width);
 x.fillStyle='#000'; x.textAlign='left'; x.fillText('撕开的',100,100);
 x.fillStyle='#00f'; x.fillText('一瞬间',100+m[0]+2,100);
 return {m, font:x.font};
});
console.log(r);
await p.screenshot({path:'/workspace/work/shots/measure.png'});
await b.close();})();
