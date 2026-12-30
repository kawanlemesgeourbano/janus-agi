import {mkdirSync,copyFileSync} from 'node:fs'
mkdirSync('public/vision',{recursive:true})
for(const [name,source] of Object.entries({
 'worker.min.js':'tesseract.js/dist/worker.min.js',
 'core.wasm.js':'tesseract.js-core/tesseract-core-lstm.wasm.js',
 'eng.traineddata.gz':'@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'
})) copyFileSync('node_modules/'+source,'public/vision/'+name)
