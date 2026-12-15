import { createCanvas, loadImage } from '@napi-rs/canvas';
import { writeFileSync } from 'node:fs';
const [fa, fb, out] = process.argv.slice(2);
const W=1080,H=1920;
const [ia,ib]=await Promise.all([loadImage(fa),loadImage(fb)]);
const ca=createCanvas(W,H), cb=createCanvas(W,H), co=createCanvas(W,H);
ca.getContext('2d').drawImage(ia,0,0); cb.getContext('2d').drawImage(ib,0,0);
const da=ca.getContext('2d').getImageData(0,0,W,H).data;
const db=cb.getContext('2d').getImageData(0,0,W,H).data;
const img=co.getContext('2d').createImageData(W,H);
let x0=1e9,y0=1e9,x1=-1,y1=-1;
const rowsZ = new Array(24).fill(0);
for(let i=0;i<da.length;i+=4){
  const d=(Math.abs(da[i]-db[i])+Math.abs(da[i+1]-db[i+1])+Math.abs(da[i+2]-db[i+2]))/3;
  const v = d>8?255: d*30;
  img.data[i]=v; img.data[i+1]=0; img.data[i+2]=0; img.data[i+3]=255;
  if(d>8){
    const px=(i/4)%W, py=Math.floor(i/4/W);
    if(px<x0)x0=px; if(px>x1)x1=px; if(py<y0)y0=py; if(py>y1)y1=py;
    rowsZ[Math.min(23,Math.floor(py/80))]++;
  }
}
co.getContext('2d').putImageData(img,0,0);
writeFileSync(out, co.toBuffer('image/png'));
console.log('diff>8 bbox', x0,y0,x1,y1);
console.log('per 80px band', rowsZ.join(','));
