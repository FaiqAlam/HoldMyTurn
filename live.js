const $=id=>document.getElementById(id)
let live=null
const liveInfo=text=>$('liveInfo').textContent=text
async function connectStory(state){
  const peer=state.relay=new RTCPeerConnection({iceServers:[]})
  peer.addTrack(state.capture.getVideoTracks()[0],state.capture)
  const gathered=new Promise(resolve=>{
    peer.onicegatheringstatechange=()=>{if(peer.iceGatheringState==='complete')resolve()}
    state.abort.signal.addEventListener('abort',()=>resolve(),{once:true})
  })
  await peer.setLocalDescription(await peer.createOffer())
  await gathered
  if(live!==state)return
  const result=await send('demoTab',{offer:peer.localDescription.sdp})
  if(live!==state)return
  if(!result.answer)throw Error('Refresh the Meet tab to enable the demo.')
  await peer.setRemoteDescription({type:'answer',sdp:result.answer})
  if(peer.connectionState!=='connected'){
    await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('Meet video connection timed out.')),8000)
      function check(){
        if(peer.connectionState==='connected'||state.abort.signal.aborted){
          clearTimeout(timer)
          resolve()
        }
      }
      peer.onconnectionstatechange=check
      state.abort.signal.addEventListener('abort',check,{once:true})
      check()
    })
  }
  peer.onconnectionstatechange=()=>{
    if(live===state&&['failed','disconnected','closed'].includes(peer.connectionState))endLive('Demo disconnected · Camera restored')
  }
}
const demoLabel=$('demo').textContent
async function loadDemo(){
  const player=document.createElement('video')
  player.muted=true
  player.playsInline=true
  player.playbackRate=0.75
  player.src='ASL-Welcome.mp4'
  await new Promise((resolve,reject)=>{
    player.onloadeddata=resolve
    player.onerror=()=>reject(Error('Could not open the bundled ASL video.'))
    player.load()
  })
  // Send a stationary opening frame while the interpreter connects.
  const canvas=document.createElement('canvas')
  canvas.width=640
  canvas.height=360
  const ctx=canvas.getContext('2d',{alpha:false})
  const draw=()=>ctx.drawImage(player,0,0,640,360)
  draw()
  const capture=canvas.captureStream(24)
  const interval=setInterval(draw,1000/24)
  capture.dispose=()=>{
    clearInterval(interval)
    player.pause()
    player.onended=null
    player.removeAttribute('src')
    player.load()
    capture.getTracks().forEach(t=>t.stop())
  }
  capture.player=player
  return capture
}
$('demo').onclick=async()=>{
  if(live?.capture)return endLive('Demo ended · Camera restored')
  if(!active||busy)return liveInfo('Enable Meet and finish your current turn first.')
  $('demo').disabled=true
  $('live').disabled=true
  let capture
  try{
    capture=await loadDemo()
    if(live)endLive('Switching to demo…')
    await beginSession(capture)
  }catch(error){liveInfo(error.message)}
  finally{
    if(capture&&live?.capture!==capture)capture.dispose()
    $('demo').disabled=$('live').disabled=false
  }
}
async function playDemo(state){
  const player=state.capture.player
  player.onended=()=>{
    if(live!==state)return
    liveInfo('Finishing the last translation…')
    const finish=async()=>{
      if(live!==state)return
      const status=await send('status').catch(()=>null)
      if(live!==state)return
      if(state.recognizing||state.queue.length||busy||status?.playing){
        state.cut=setTimeout(finish,350)
      }else endLive('Demo ended · Camera restored')
    }
    state.cut=setTimeout(finish,2500)
  }
  player.playbackRate=0.75
  await player.play()
  if(live!==state)return
  liveInfo('Playing ASL welcome · 0.75×')
}
function endLive(reason){
  if(!live) return
  const current=live
  clearTimeout(current.cut)
  clearTimeout(current.commitTimer)
  clearTimeout(current.draftTimer)
  cancelSpeechJob()
  live=null
  current.capture?.dispose()
  $('demo').hidden=false
  $('demoInfo').hidden=false
  generation++
  requested=''
  busy=false
  current.abort.abort()
  current.relay?.close()
  if(current.capture)send('endDemo').catch(()=>{})
  $('demo').textContent=demoLabel
  current.pc.close()
  current.media?.getTracks().forEach(t=>t.stop())
  $('preview').srcObject=null
  $('preview').hidden=true
  send('stop').catch(()=>{})
  $('live').textContent='Start live detection'
  liveInfo(reason)
  refresh()
}
window.addEventListener('pagehide',()=>endLive('Disconnected'))
function spokenChunks(value){
  const text=value.trim().replace(/\s+/g,' ')
  const parts=[]
  for(const sentence of new Intl.Segmenter('en',{granularity:'sentence'}).segment(text)){
    let chunk=sentence.segment.trim()
    // Start long replies at a clause boundary while the next phrase renders.
    const limit=usesPhonon()?44:64
    while(chunk.length>limit){
      const prefix=chunk.slice(0,limit)
      let cut=Math.max(prefix.lastIndexOf(', '),prefix.lastIndexOf('; '),prefix.lastIndexOf(' and '))
      if(cut<24&&usesPhonon()){
        for(const boundary of prefix.matchAll(/ (?:about|because|before|after|when|with|for|to|on|at|in) /gi)){
          if(boundary.index>=24)cut=boundary.index
        }
      }
      if(cut<24){
        if(chunk.length<=limit+18)break
        cut=prefix.lastIndexOf(' ')
      }
      if(cut<1)break
      if(/[,;]/.test(chunk[cut]))cut++
      parts.push(chunk.slice(0,cut).trim())
      chunk=chunk.slice(cut).trim()
    }
    if(chunk)parts.push(chunk)
  }
  return parts
}
// Drafts are private, speculative audio only. Give committed speech priority.
function precomputeLastDraft(state){
  clearTimeout(state.draftTimer)
  if(live!==state||!state.tail||!ready||busy||state.queue.length)return
  const [candidate]=spokenChunks(state.tail)
  if(!candidate||cache.has(voiceKey(candidate)))return
  prioritize(candidate)
  if(!pending)synthesize(candidate)
}
function unspokenSuffix(text,prior){
  if(!prior)return text
  // IRIS can regroup segments and revise punctuation or casing on completion.
  const words=value=>Array.from(value.matchAll(/[\p{L}\p{N}]+/gu))
  const before=words(prior), after=words(text)
  if(!before.length||!before.every((w,i)=>w[0].toLowerCase()===after[i]?.[0].toLowerCase()))return text
  return text.slice(after[before.length-1].index+before.at(-1)[0].length).replace(/^[\s.,;:!?]+/,'')
}
function publishTranslation(msg,state,done){
  const item=msg.item_id??(done?state.completedTurn:undefined)??state.turnId
  if(done)state.completedTurn=undefined
  if(state.seen.has(item))return
  // Both realtime segment snapshots and IRIS phrase lists are cumulative.
  const segments=(msg.segments||msg.predictions||[]).map(part=>({
    text:(part.text||part.prediction||'').trim(),
    status:part.is_final?'final':part.status
  })).filter(part=>part.text)
  const text=msg.text?.trim()||segments.map(s=>s.text).join(' ').trim()
  if(!text)return
  const stable=[]
  for(const segment of segments){
    if(segment.status!=='final')break
    stable.push(segment.text.trim())
  }
  const confirmed=done||msg.is_final||msg.status==='final'?text:stable.join(' ').trim()
  clearTimeout(state.draftTimer)
  state.tail=done||confirmed===text?'':segments.slice(stable.length).map(s=>s.text).join(' ').trim()||(!stable.length?text:'')
  if(state.tail){
    const locking=segments.some(s=>s.status==='finalizing')
    const delay=usesPhonon()?40:130
    state.draftTimer=setTimeout(()=>precomputeLastDraft(state),locking?0:delay)
  }
  const prior=state.committed.get(item)||''
  if(done){
    state.seen.add(item)
    state.committed.delete(item)
  }else if(confirmed)state.committed.set(item,confirmed)
  if(!confirmed)return
  $('currentTurn').textContent=confirmed
  state.historyId??=crypto.randomUUID()
  rememberTurn('You · ASL',confirmed,state.historyId+':'+item)
  const next=unspokenSuffix(confirmed,prior)
  if(!next)return
  if(!done&&state.recognizing)armCommit(state)
  state.waitingSince??=[]
  for(const sentence of spokenChunks(next)){
    state.queue.push(sentence)
    state.waitingSince.push(performance.now())
  }
  if(!busy&&state.queue.length){
    prioritize(state.queue[0])
    // Start inference concurrently with the Meet audio availability check.
    prepare()
    refresh()
  }
}
// Request a real completion if the service never locks a phrase during a long turn.
// Keep interim text private, including on accounts without continuous mode.
function armCommit(state){
  clearTimeout(state.commitTimer)
  if(state.restartAfterStop||!state.recognizing||state.events?.readyState!=='open')return
  state.commitTimer=setTimeout(()=>{
    if(live!==state||!state.recognizing||state.events.readyState!=='open')return
    state.restartAfterStop=true
    state.events.send(JSON.stringify({event_id:crypto.randomUUID(),type:'slr.stop'}))
  },state.continuous?6000:4500)
}
// Recognition and activity events can arrive in either order.
function setSigning(state,value){
  if(state.signing===value)return
  state.signing=value
  if(value)state.turnId++
  else precomputeLastDraft(state)
  send('sign',{value,demo:!!state.capture}).catch(e=>{if(live===state)endLive(e.message)})
  liveInfo(value?'Signing…':'Live · Waiting for next turn')
}
function handleEvent(msg,state){
  if(live!==state) return
  switch(msg.type){
    case 'slr.started':
      clearTimeout(state.draftTimer)
      state.tail=''
      state.recognizing=true
      armCommit(state)
      setSigning(state,true)
      break
    case 'slr.stopped':
      precomputeLastDraft(state)
      state.completedTurn=state.turnId
      state.recognizing=false
      clearTimeout(state.commitTimer)
      if(state.restartAfterStop){
        state.restartAfterStop=false
        if((state.activity??state.signing)&&state.events.readyState==='open'){
          state.turnId++
          state.events.send(JSON.stringify({event_id:crypto.randomUUID(),type:'slr.start'}))
          break
        }
      }
      setSigning(state,false)
      break
    case 'session.waiting': liveInfo('Waiting for IRIS…');break
    case 'session.admitted':
      $('demo').hidden=$('demoInfo').hidden=false
      if(state.capture){
        playDemo(state).catch(e=>{if(state===live)endLive(e.message)})
        return
      }
      liveInfo('Live · Ready to sign · Auto-speak on')
      break
    case 'sign_activity_detection.activity':
      state.activity=msg.state==='signing'
      setSigning(state,state.activity)
      break
    case 'slr.transcript.delta':
      // Some sessions send a transcript before the recognition-start event.
      if(!state.recognizing&&state.activity&&!state.restartAfterStop){
        state.recognizing=true
        armCommit(state)
      }
      publishTranslation(msg,state,false)
      break
    case 'slr.transcript.done':
      publishTranslation(msg,state,true)
      break
    case 'error': endLive('IRIS error · '+(msg.error?.message||msg.message||msg.error?.code||msg.code||'session failed'));break
    case 'session.ended': endLive('Ended · '+msg.reason);break
  }
}
$('live').onclick=()=>beginSession()
async function beginSession(capture=null){
  if(live)return endLive('Disconnected')
  if(!active||busy)return liveInfo('Enable Meet and finish your current turn first.')
  $('demo').disabled=true
  $('live').disabled=true
  liveInfo('Connecting to Sign-Speak…')
  let session
  const revision=connectionRevision
  try{
    session=await account('session')
    if(revision!==connectionRevision)return liveInfo('Key changed. Start live detection again.')
  }catch(e){return liveInfo(e.message)}
  finally{$('live').disabled=false;$('demo').disabled=false}
  const pc=new RTCPeerConnection({iceServers:session.servers||[]})
  const state=live={continuous:session.continuous,capture,pc,abort:new AbortController(),queue:[],waitingSince:[],seen:new Set(),committed:new Map(),turnId:0}
  $('demo').hidden=true
  refresh()
  $('live').textContent='Disconnect IRIS'
  liveInfo('Connecting camera…')
  try{
    const status=await send('status')
    if(live!==state)return
    if(!status.cameraOn)throw Error('Enable the Meet camera first.')
    const media=capture||await navigator.mediaDevices.getUserMedia({video:{width:{ideal:640},height:{ideal:480},frameRate:{ideal:30}},audio:false})
    if(live!==state){media.getTracks().forEach(t=>t.stop());return}
    state.media=media
    $('preview').srcObject=media
    $('preview').hidden=false
    media.getVideoTracks()[0].onended=()=>{if(live===state)endLive('Camera disconnected')}
    if(capture){
      const track=capture.getVideoTracks()[0]
      track.onended=()=>{if(live===state)endLive('Demo ended · Camera restored')}
      if(track.readyState!=='live')throw Error('Demo closed.')
      $('demo').textContent='End demo & restore camera'
      $('demo').hidden=false
      await connectStory(state)
      if(live!==state)return
    }
    const events=pc.createDataChannel('sign-speak-events')
    state.events=events
    events.onmessage=e=>handleEvent(JSON.parse(e.data),state)
    events.onclose=()=>{if(live===state)endLive('IRIS disconnected')}
    pc.onconnectionstatechange=()=>{if(live===state&&pc.connectionState==='failed')endLive('IRIS connection failed')}
    pc.addTransceiver('audio',{direction:'recvonly'})
    const sender=pc.addTrack(media.getVideoTracks()[0],media)
    const limits=sender.getParameters()
    if(limits.encodings?.length){
      limits.encodings[0].maxFramerate=24
      limits.encodings[0].scaleResolutionDownBy=Math.max(1,(media.getVideoTracks()[0].getSettings().width||640)/640)
      await sender.setParameters(limits).catch(()=>{})
    }
    state.sender=pc.getSenders().find(s=>s.track?.kind==='video')
    const pending=[]
    let url
    const auth={Authorization:'Bearer '+session.token}
    async function trickle(){
      if(!url||!pending.length||live!==state)return
      const lines=[]
      for(const c of pending.splice(0)){
        if(!c?.candidate){lines.push('a=end-of-candidates');continue}
        const kind=pc.getTransceivers().find(t=>t.mid===c.sdpMid)?.receiver.track.kind
        if(!kind)continue
        lines.push('m='+kind+' 9 UDP/TLS/RTP/SAVPF 0','a=mid:'+c.sdpMid,'a='+c.candidate)
      }
      try{
        const r=await fetch(url,{method:'PATCH',headers:{...auth,'Content-Type':'application/trickle-ice-sdpfrag'},body:lines.join('\r\n')+'\r\n',signal:state.abort.signal})
        if(!r.ok)throw Error('ICE negotiation failed · '+r.status)
      }catch(e){if(live===state)endLive(e.message)}
    }
    pc.onicecandidate=e=>{pending.push(e.candidate);trickle()}
    await pc.setLocalDescription(await pc.createOffer())
    const endpoint='https://api.sign-speak.com/v1/realtime/calls'
    const response=await fetch(endpoint,{method:'POST',headers:{...auth,'Content-Type':'application/sdp'},body:pc.localDescription.sdp,signal:state.abort.signal})
    if(response.status!==201)throw Error('IRIS returned '+response.status+'. Create a fresh session.')
    const target=new URL(response.headers.get('Location'),endpoint)
    if(target.origin!==new URL(endpoint).origin)throw Error('Unexpected call URL')
    url=target.href
    await pc.setRemoteDescription({type:'answer',sdp:await response.text()})
    trickle()
  }catch(e){if(live===state)endLive(e.message)}
}

