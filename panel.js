const tab=Number(new URLSearchParams(location.search).get('tab'))
let connectionRevision=0
$('settings').onclick=$('connect').onclick=()=>chrome.runtime.openOptionsPage()
function connectionStatus(connected){
  $('setup').hidden=!!connected
  $('connected').hidden=!connected
}
chrome.storage.local.get('connected').then(s=>connectionStatus(s.connected))
chrome.storage.onChanged.addListener((changes,area)=>{
  if(area!=='local'||!changes.secret)return
  connectionRevision++
  connectionStatus(!!changes.secret.newValue)
  if(live)endLive('Key changed · Disconnected')
  if(recording)$('stop').click()
})
const feedback=message=>$('feedback').textContent=message
async function send(action,options={}){
  const result=await chrome.tabs.sendMessage(tab,{action,...options}).catch(()=>null)
  if(!result) throw Error('Open Meet and reload its tab, then click the extension there.')
  if(result.error) throw Error(result.error)
  return result
}
let active=false, ready=false, busy=false, recording=false, generation=0
async function refresh(){
  const turn=generation
  const session=live
  try{
    const s=await send('status',{readTurns:$('meetText').checked})
    if(s.meetLines&&$('meetText').checked){
      for(const row of s.meetLines)rememberTurn(row.name,row.text,row.id)
    }
    if(turn!==generation||session!==live)return
    active=s.active
    $('handState').textContent=s.hand||''
    if(live&&!s.cameraOn) endLive('Meet camera off · Disconnected')
    if(live&&s.playing)live.resumeAt=performance.now()+(s.remainingMs||0)+(live.pauseMs||150)
    // Show confirmed text while the local voice warms up or retries.
    if(active&&live?.queue.length&&!s.playing&&live.captionFor!==live.queue[0]){
      const text=live.queue[0]
      session.captionFor=text
      send('caption',{text,draft:false}).catch(error=>{
        if(live===session&&session.captionFor===text){
          session.captionFor=null
          liveInfo(error.message)
        }
      })
    }
    if(active&&live?.queue.length&&ready&&!busy&&!s.playing){
      if(performance.now()>=Math.max(live.resumeAt||0,live.retryAt||0)){
        $('phrase').value=live.queue[0]
        liveInfo('Live · Speaking translation')
        speakPhrase()
      }
    }
    $('status').textContent=active?
      [s.video?(s.fps?s.fps+' fps · camera':'Camera connected'):'Camera off',s.audioReady?'Audio ready':s.audio?'Unmute and click in Meet':'Audio off',s.playing?'Speaking':s.signing?'Signing':''].filter(Boolean).join(' · '):
      'Ready to enable on this Meet tab'
    const stats=s.outgoing
    $('sendRate').hidden=!stats||!active||!s.cameraOn
    if(stats){
      const limit={cpu:' · CPU limited',bandwidth:' · Network limited',other:' · Limited'}[stats.limit]||''
      $('sendRate').textContent='Meet sending '+stats.rate+' fps · '+stats.encodeMs+' ms to encode'+limit
    }
    $('enable').textContent=active?'Disable and reload Meet':'Enable and reload Meet'
    $('enable').disabled=false
  }catch(e){active=false;$('status').textContent=e.message;$('enable').disabled=true}
  if(!active&&live)endLive('Meet disconnected')
  $('phrase').readOnly=!!live
  $('speak').hidden=!!live
  $('mark').disabled=!active||busy||!!live
  $('speak').disabled=!active||!ready||busy
  if(typeof loadVoice==='function'&&!busy&&($('voice').value!==currentVoice()||loadedSpeed!==(localStorage.getItem('speed')||'1'))){$('voice').value=currentVoice();loadVoice()}
  $('voice').disabled=busy
  $('listen').disabled=busy
  $('record').disabled=!active||!!live||(busy&&!recording)
}
window.addEventListener('DOMContentLoaded',()=>{
  refresh()
  function poll(){
    const delay=live?.queue.length?Math.max(20,Math.min(150,Math.max(live.resumeAt||0,live.retryAt||0)-performance.now())):800
    setTimeout(async()=>{await refresh();poll()},delay)
  }
  poll()
})
$('enable').onclick=()=>send('enable',{value:!active}).catch(e=>feedback(e.message))
$('mark').onclick=async()=>{
  try{
    const status=await send('status')
    if(!status.video) throw Error('Turn on your camera in Meet.')
    await send('sign',{value:!status.signing})
    $('mark').textContent=status.signing?'Highlight signing':'End highlight'
  }catch(e){feedback(e.message)}
}
$('stop').onclick=()=>{
  stopPreview()
  if(live)return endLive('Disconnected · Speech stopped')
  generation++; requested=""
  cancelSpeechJob()
  recording=false
  busy=false
  $('record').textContent='Record signing'
  $('mark').textContent='Highlight signing'
  send('stop').catch(e=>feedback(e.message))
  feedback('Stopped')
}
async function translate(clip,turn){
  let job=await account('clip',{clip})
  for(let i=0;i<60&&generation===turn;i++){
    if(job.status==='completed' && job.text) return job.text
    if(!job.id||['failed','cancelled','canceled','completed'].includes(job.status)) throw Error('No translation returned. Try another clip.')
    await new Promise(resolve=>setTimeout(resolve,1000))
    job=await account('poll',{id:job.id})
  }
  throw Error('Translation timed out.')
}
$('record').onclick=async()=>{
  if(recording){await send('finish').catch(e=>feedback(e.message));return}
  const turn=++generation
  recording=busy=true
  $('record').textContent='Finish & send to IRIS'
  feedback('Signing · up to 12 seconds')
  refresh()
  try{
    const {clip}=await send('record')
    if(turn!==generation) return
    recording=false
    $('record').textContent='Record signing'
    feedback('Translating with IRIS 5…')
    const text=await translate(clip,turn)
    if(turn===generation){
      $('phrase').value=text; prepare()
      feedback('Review the translation, then choose Speak in Meet.')
    }
  }catch(e){if(turn===generation)feedback(e.message)}
  finally{
    if(turn===generation){
      busy=recording=false
      $('record').textContent='Record signing'
      refresh()
    }
  }
}
