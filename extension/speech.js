let loadedSpeed,worker, previewSource
const cache=new Map()
let pending=null, requested='', timer
const phrase=()=>$('phrase').value.trim()
// Treat a missing terminal period the same as a spoken statement. Preserve questions.
function voiceKey(text){
  return text.replace(/\s+/g,' ').trim().replace(/(?<!\.)\.$/,'')
}
let jobId=0
function usesPhonon(){
  return voices[$('voice').value].engine==='Phonon'
}
function cancelSpeechJob(){
  if(pending&&usesPhonon())worker.postMessage({cancel:true})
  jobId++
  pending=null
}
function prioritize(text){
  if(pending&&usesPhonon()&&voiceKey(pending)!==voiceKey(text))cancelSpeechJob()
}
function synthesize(text){
  pending=text
  worker.postMessage({text,conversation:!!live,id:++jobId})
}
function prepare(){
  clearTimeout(timer)
  const text=live?.queue.length&&!requested?live.queue[0]:phrase()
  if(!ready||!text||pending||cache.has(voiceKey(text))) return
  if(live&&!requested&&!live.queue.length)return
  synthesize(text)
}
$('phrase').oninput=()=>{
  clearTimeout(timer)
  if(!busy) timer=setTimeout(prepare,300)
}
function stopPreview(){
  previewSource?.pause()
  previewSource=null
  $('listen').textContent='Preview'
}
$('listen').onclick=()=>{
  if(previewSource)return stopPreview()
  const audio=previewSource=new Audio($('voice').value+'.wav')
  audio.playbackRate=Number(localStorage.getItem('speed')||1)
  audio.onended=()=>{if(previewSource===audio)stopPreview()}
  $('listen').textContent='Stop'
  audio.play().catch(()=>{if(previewSource===audio){stopPreview();feedback('Preview unavailable')}})
}
function loadVoice(){
  stopPreview()
  if(worker&&usesPhonon()&&ready&&worker.voiceId===$('voice').value){
    loadedSpeed=localStorage.getItem('speed')||'1'
    return
  }
  worker?.terminate()
  cache.clear()
  pending=null
  loadedSpeed=localStorage.getItem("speed")||"1"
  ready=false
  $('listen').disabled=false
  $('speak').disabled=true
  const natural=voices[$('voice').value].engine!=='Piper'
  $('voiceStatus').textContent=natural?'Loading natural voice…':'Loading fast voice…'
  worker=voiceWorker($('voice').value)
  worker.voiceId=$('voice').value
  worker.onerror=()=>onVoiceMessage({data:{error:'Could not load this voice. Try a fast voice.'}})
  worker.onmessage=onVoiceMessage

}
$('voice').onchange=()=>{
  localStorage.setItem('voice',$('voice').value)
  loadVoice()
}
for(const [id,v] of Object.entries(voices)){
  $('voice').add(new Option(v.name+' · '+v.tone+(v.model?' · Phonon '+(v.model==='45'?'4.5M':'6.8M'):''),id))
}
$('voice').value=currentVoice()
window.addEventListener('storage',e=>{
  if(['voice','speed'].includes(e.key)&&!busy){$('voice').value=currentVoice();loadVoice()}
})
loadVoice()
function onVoiceMessage({data}){
  if(data.id!==undefined&&data.id!==jobId)return
  pending=null
  if(data.ready){
    ready=true
    const engine=voices[$('voice').value].engine
    $('voiceStatus').textContent=engine+' | Private preview'
    refresh()
    prepare()
    return
  }
  if(data.error){
    stopPreview()
    if(!ready)$('voiceStatus').textContent='Voice unavailable · Try the other voice'
    feedback(data.error)
    if(live&&requested)live.retryAt=performance.now()+1500
    requested=''
    busy=false
    refresh()
    return
  }
  cache.set(voiceKey(data.text),data)
  if(cache.size>24)cache.delete(cache.keys().next().value)
  if(requested&&voiceKey(requested)===voiceKey(data.text)) play({...data,text:requested})
  else if(requested) {
    synthesize(requested)
  }
  else if(phrase()===data.text&&!live) feedback('Audio ready · Speak in Meet')
  else prepare()
}
async function play(data){
  const turn=generation
  requested=''
  try{
    if(live)live.pauseMs=/[.!?]$/.test(data.text)?105:45
    const speed=voices[$('voice').value].model?Number(loadedSpeed):1
    const playback=await send('speak',{...data,speed,live:!!live})
    if(turn!==generation)return false
    if(!live){
      $('currentTurn').textContent=data.text
      rememberTurn('You · Spoken',data.text)
    }
    if(live&&turn===generation){
      live.resumeAt=performance.now()+(playback.remainingMs||0)+live.pauseMs
      live.queue.shift()
      live.captionFor=null
      const endedAt=live.waitingSince?.shift()
      const delay=endedAt?((performance.now()-endedAt)/1000).toFixed(2):null
      liveInfo(delay?'Speaking · '+delay+' s after translation':'Live · Auto-speak on')
    }
    if(turn===generation)feedback('Sent to the audio track. Keep Meet unmuted.')
    return true
  }catch(e){
    if(turn===generation){
      feedback(e.message)
      if(live){
        live.retryAt=performance.now()+1200
        liveInfo('Speech waiting · '+e.message)
      }
    }
    return false
  }finally{finishSpeech(turn)}
}
function finishSpeech(turn){
  if(turn!==generation)return
  requested=''
  busy=false
  refresh()
  if(live?.queue.length)prepare()
  else if(live?.tail)precomputeLastDraft(live)
}
function speakPhrase(){
  if(!phrase()||!ready||busy) return feedback('Enter a phrase and wait for the voice.')
  busy=true
  stopPreview()
  generation++
  requested=phrase()
  prioritize(requested)
  $('mark').textContent='Highlight signing'
  refresh()
  if(cache.has(voiceKey(requested))) return play({...cache.get(voiceKey(requested)),text:requested})
  feedback('Generating speech locally…')
  prepare()
}
$('speak').onclick=speakPhrase
