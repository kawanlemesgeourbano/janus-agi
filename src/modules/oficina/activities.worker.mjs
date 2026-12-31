import {check,decode} from './review.mjs'
self.onmessage=async ({data:{mode,files,config}})=>{
 try{
   const [csv,report]=await Promise.all(files.map(async f=>f?decode(await f.arrayBuffer()):''))
   self.postMessage({report:check(mode,csv,report,config)})
 }catch(e){self.postMessage({error:String(e)})}
}
