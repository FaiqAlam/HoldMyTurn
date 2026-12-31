importScripts('ort.wasm.min.js','piper_phonemize.js')
ort.env.wasm.numThreads=1
ort.env.wasm.wasmPaths=new URL('./',location.href).href
let ids
async function init(voice,speed){
  const [engine,phonemes,config]=await Promise.all([
    ort.InferenceSession.create(voice+'.onnx',{executionProviders:['wasm']}),
    createPiperPhonemize({noInitialRun:true,print:line=>{ids=JSON.parse(line).phoneme_ids}}),
    fetch(voice+'.json').then(r=>r.json())
  ])
  async function generate(text){
    ids=null
    phonemes.callMain(['-l',config.espeak.voice,'--input',JSON.stringify([{text}]),'--espeak_data','/espeak-ng-data'])
    if(!ids?.length) throw Error('Enter words to speak.')
    const {noise_scale,length_scale,noise_w}=config.inference
    const {output}=await engine.run({
      input:new ort.Tensor('int64',BigInt64Array.from(ids,BigInt),[1,ids.length]),
      input_lengths:new ort.Tensor('int64',BigInt64Array.of(BigInt(ids.length)),[1]),
      scales:new ort.Tensor('float32',Float32Array.of(noise_scale,length_scale/speed,noise_w),[3])
    })
    let peak=0.01
    for(const value of output.data) peak=Math.max(peak,Math.abs(value))
    const pcm=Int16Array.from(output.data,v=>Math.round(v*30000/peak))
    const bytes=new Uint8Array(pcm.buffer)
    let binary=''
    for(let i=0;i<bytes.length;i+=8192) binary+=String.fromCharCode(...bytes.subarray(i,i+8192))
    return {pcm:btoa(binary),rate:config.audio.sample_rate}
  }
  await generate('Hi.')
  self.onmessage=async({data})=>{
    try{postMessage({text:data.text,...await generate(data.text)})}
    catch(e){postMessage({error:e.message})}
  }
  postMessage({ready:true})
}
self.onmessage=({data})=>init(data.voice,data.speed||1).catch(e=>postMessage({error:e.message}))
