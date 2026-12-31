import {PhononTTS} from './phonon-tts/index.js'

let tts
async function load({model,name}){
  const base=new URL('./phonon/'+model+'/',self.location.href).href
  const files={
    weights:{q8:base+'model.q8.gguf'},
    config:base+'config.json',
    tokenizer:base+'tokenizer.json'
  }
  let conditions
  if(model==='45'){
    conditions=await (await fetch(base+name+'.json')).json()
  }else{
    files.voices={[name]:base+name+'.safetensors'}
  }
  tts=await PhononTTS.load({
    lang:'en',model:files,conditions,quant:'q8',threads:1,device:'cpu',cache:false,
    workerUrl:new URL('./phonon-tts/worker.js',self.location.href)
  })
  // Run the first inference silently before the user signs.
  await tts.synth('Hi.')
  postMessage({ready:true})
}


let activeStream
function encode(samples){
  const pcm=Int16Array.from(samples,x=>Math.round(Math.max(-1,Math.min(1,x))*32767))
  const bytes=new Uint8Array(pcm.buffer)
  let binary=''
  for(let i=0;i<bytes.length;i+=8192){
    binary+=String.fromCharCode(...bytes.subarray(i,i+8192))
  }
  return btoa(binary)
}
async function generate({text,id}){
  const reader=activeStream=tts.stream(text)
  const rate=tts.sampleRate
  let count=0
  const chunks=[]

  for await(const frame of reader){
    if(reader!==activeStream)return
    let block=frame
    if(!count){
      const start=frame.findIndex(x=>Math.abs(x)>0.004)
      if(start<0)continue
      block=frame.subarray(Math.max(0,start-Math.round(rate*0.04)))
    }
    chunks.push(block)
    count+=block.length
  }
  if(reader!==activeStream)return
  activeStream=null
  if(!count)throw Error('No speech generated for this phrase.')
  const audio=new Float32Array(count)
  let offset=0
  for(const frame of chunks){
    audio.set(frame,offset)
    offset+=frame.length
  }
  const last=audio.findLastIndex(x=>Math.abs(x)>0.004)
  const speech=audio.subarray(0,last+Math.round(rate*0.1))
  postMessage({id,text,pcm:encode(speech),rate})
}
self.onmessage=async({data})=>{
  try{
    if(data.model)return await load(data)
    if(data.cancel){
      activeStream?.cancel()
      activeStream=null
      return
    }
    await generate(data)
  }catch(error){
    postMessage({id:data.id,error:error.message})
  }
}
