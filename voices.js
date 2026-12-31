const voices={
  p45f:{name:'Harper',tone:'Female',engine:'Phonon',model:'45'},
  p45m:{name:'Sterling',tone:'Male',engine:'Phonon',model:'45'},
  p68f:{name:'Zoey',tone:'Female',engine:'Phonon',model:'68'},
  p68m:{name:'Easton',tone:'Male',engine:'Phonon',model:'68'},
  lessac:{name:'Lessac',tone:'Female',engine:'Piper'},
  ryan:{name:'Ryan',tone:'Male',engine:'Piper'}
}
function currentVoice(){
  const id=localStorage.getItem('voice')
  if(Object.hasOwn(voices,id))return id
  return id==='F1'||id?.startsWith('af_')?'p45f':'p45m'
}
function voiceWorker(id){
  if(voices[id].engine==='Phonon'){
    const worker=new Worker('phonon.js',{type:'module'})
    worker.postMessage(voices[id])
    return worker
  }
  const worker=new Worker('fast.js')
  worker.postMessage({voice:id,speed:Number(localStorage.getItem('speed')||1)})
  return worker
}
async function account(task,options={}){
  const result=await chrome.runtime.sendMessage({task,...options})
  if(!result)throw Error('Reload HoldMyTurn and try again.')
  if(result.error)throw Error(result.error)
  return result
}
