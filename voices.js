const voices={
  p45f:{name:'Harper',tone:'Female',engine:'Phonon',model:'45'},
  p45m:{name:'Sterling',tone:'Male',engine:'Phonon',model:'45'},
  p68f:{name:'Zoey',tone:'Female',engine:'Phonon',model:'68'},
  p68m:{name:'Easton',tone:'Male',engine:'Phonon',model:'68'},
}
function currentVoice(){
  const id=localStorage.getItem('voice')
  return Object.hasOwn(voices,id)?id:'p45m'
}
function voiceWorker(id){
  const worker=new Worker('phonon.js',{type:'module'})
  worker.postMessage(voices[id])
  return worker
}
async function account(task,options={}){
  const result=await chrome.runtime.sendMessage({task,...options})
  if(!result)throw Error('Reload HoldMyTurn and try again.')
  if(result.error)throw Error(result.error)
  return result
}
