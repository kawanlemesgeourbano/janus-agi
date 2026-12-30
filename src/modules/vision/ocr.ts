import {createWorker,OEM,PSM} from 'tesseract.js'
let engine: ReturnType<typeof createWorker> | undefined
async function init(){
 const dir=new URL('./vision/',document.baseURI).href
 const worker=await createWorker('eng',OEM.LSTM_ONLY,{
  workerPath:dir+'worker.min.js',workerBlobURL:false,
  corePath:dir+'core.wasm.js',langPath:dir.slice(0,-1),cacheMethod:'none',
  errorHandler:()=>{}
 })
 await worker.setParameters({tessedit_char_whitelist:'-0123456789,.',tessedit_pageseg_mode:PSM.SINGLE_LINE,user_defined_dpi:'300'})
 return worker
}
export function stopOCR(){
 const worker=engine
 engine=undefined
 void worker?.then(w=>w.terminate()).catch(()=>{})
}
export async function recognize(source:HTMLCanvasElement){
 const w=await (engine??=init())
 // Separate a short leading horizontal stroke before digit recognition.
 const pixels=source.getContext('2d')!.getImageData(0,0,source.width,source.height).data
 let start=-1,end=-1,top=source.height,bottom=-1
 for(let x=0;x<source.width;x++){
  let ink=false
  for(let y=0;y<source.height;y++){
   const i=(y*source.width+x)*4
   if(Math.min(pixels[i],pixels[i+1],pixels[i+2])<175){
    top=Math.min(top,y);bottom=Math.max(bottom,y);ink=true
   }
  }
  if(ink && start<0)start=x
  if(!ink && start>=0){end=x;break}
 }
 const minus=end-start>=2 && end-start>=1.4*(bottom-top+1) && top>0 && bottom<source.height-1
 const results=[]
 for(const threshold of [165,195,135]){
  const canvas=document.createElement('canvas')
  const scale=Math.max(2,Math.min(8,Math.floor(140/source.height)))
  canvas.width=source.width*scale+40;canvas.height=source.height*scale+40
  const ctx=canvas.getContext('2d')!
  ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height)
  ctx.imageSmoothingQuality='high'
  ctx.drawImage(source,20,20,canvas.width-40,canvas.height-40)
  if(minus)ctx.fillRect(0,0,20+end*scale,canvas.height)
  const img=ctx.getImageData(0,0,canvas.width,canvas.height)
  const d=img.data
  for(let i=0;i<d.length;i+=4){
   d[i]=d[i+1]=d[i+2]=Math.min(d[i],d[i+1],d[i+2])<threshold?0:255
  }
  ctx.putImageData(img,0,0)
  const {data}=await w.recognize(canvas)
  results.push([(minus?'-':'')+data.text.trim(),data.confidence] as const)
 }
 return results
}
