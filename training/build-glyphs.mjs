import sharp from 'sharp'
import fs from 'node:fs'
import {isolateText,descriptor} from '../src/research/inkReader.ts'
import {leads} from '../src/research/digitize.ts'
const out=[]
for(const font of ['Arial','Times New Roman','Calibri','Courier New','Tahoma','Segoe UI'])for(const size of [14,21])for(const weight of ['normal','bold']){
 const svg='<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="48"><rect width="100%" height="100%" fill="white"/>'+leads.map((s,i)=>'<text x="'+(90*i+5)+'" y="31" font-family="'+font+'" font-size="'+size+'" font-weight="'+weight+'">'+s+'</text>').join('')+'</svg>'
 const data=await sharp(Buffer.from(svg)).resize(2160).ensureAlpha().raw().toBuffer()
 const {mask,words}=isolateText(new Uint8ClampedArray(data),2160,96)
 for(let i=0;i<12;i++){
  const found=words.filter(a=>Math.floor(a.l/180)===i)
  if(found.length!==1)continue
  const a=found[0]
  out.push([leads[i],+((a.r-a.l+1)/(a.b-a.t+1)).toFixed(3),descriptor(mask,2160,a)])
 }
}
console.log(out.length)
fs.writeFileSync('src/research/glyphs.json',JSON.stringify(out))
