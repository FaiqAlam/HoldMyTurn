(()=>{
  const flag='holdMyTurn.active'
  const active=sessionStorage.getItem(flag)==='yes'
  const cameras=new Map()
  const microphones=new Map()
  let demo=null, demoRelay=null
  window.addEventListener('pagehide',clearDemo)
  async function receiveDemoTab(offer){
    clearDemo()
    const peer=demoRelay=new RTCPeerConnection({iceServers:[]})
    peer.onconnectionstatechange=()=>{
      if(peer===demoRelay&&['disconnected','failed','closed'].includes(peer.connectionState))clearDemo()
    }
    peer.ontrack=({track})=>{
      if(peer!==demoRelay)return
      const player=demo=document.createElement('video')
      player.muted=true
      player.playsInline=true
      player.srcObject=new MediaStream([track])
      track.onended=()=>{if(peer===demoRelay)clearDemo()}
      player.play().catch(()=>{if(peer===demoRelay)clearDemo()})
    }
    try{
      await peer.setRemoteDescription({type:'offer',sdp:offer})
      const gathered=new Promise(resolve=>{
        peer.onicegatheringstatechange=()=>{if(peer.iceGatheringState==='complete')resolve()}
        peer.onsignalingstatechange=()=>{if(peer.signalingState==='closed')resolve()}
      })
      await peer.setLocalDescription(await peer.createAnswer())
      await gathered
      if(peer!==demoRelay)throw Error('Demo closed.')
      return peer.localDescription.sdp
    }catch(error){
      if(peer===demoRelay)clearDemo()
      throw error
    }
  }
  function clearDemo(){
    const peer=demoRelay
    demoRelay=null
    peer?.close()
    if(!demo)return
    demo.pause()
    demo.srcObject=null
    URL.revokeObjectURL(demo.src)
    demo=null
  }
  let caption='', signing=false, playing=null, recorder=null, recordingTimer
  const devices=navigator.mediaDevices
  if(!devices) return
  const original=devices.getUserMedia.bind(devices)

  function manage(input,output,collection,cleanup){
    collection.set(output,input)
    const stop=output.stop.bind(output)
    function release(){
      if(!collection.delete(output)) return
      cleanup()
      input.stop()
      stop()
    }
    output.stop=release
    input.addEventListener('ended',release)
    output.addEventListener('ended',release)
    return output
  }

  let signTimer, captionExpires=0, captionStart=0
  function showCaption(text){
    if(!text?.trim())return
    if(caption!==text)captionStart=performance.now()
    caption=text.trim()
    captionExpires=performance.now()+Math.max(5500,caption.length*80)
  }
  function drawOverlay(ctx,w,h){
    const unit=Math.min(w,h*1.65)
    const color=signing?'#41f7b7':playing?'#73cbff':'#ffdf86'
    ctx.strokeStyle=color
    ctx.lineWidth=unit*.038
    ctx.strokeRect(0,0,w,h)
    const label=signing?'SIGNING':playing?'SPEAKING':'SIGNED'
    ctx.font='bold '+unit*.051+'px sans-serif'
    ctx.fillStyle=color
    ctx.fillRect(w*.035,h*.055,ctx.measureText(label).width+unit*.046,unit*.077)
    ctx.fillStyle='#041d22'
    ctx.fillText(label,w*.035+unit*.021,h*.055+unit*.056)
    if(!caption)return
    ctx.font='bold '+unit*.053+'px sans-serif'
    const lines=['']
    for(const word of caption.split(/\s+/)){
      const line=lines.at(-1)
      if(line&&ctx.measureText(line+' '+word).width>w*.84)lines.push(word)
      else lines[lines.length-1]=(line+' '+word).trim()
    }
    const page=Math.min(Math.floor((lines.length-1)/3),Math.floor((performance.now()-captionStart)/2900))
    const visible=lines.slice(page*3,page*3+3)
    const height=unit*.067
    const bottom=h*.94
    ctx.fillStyle='rgba(2,12,22,.94)'
    ctx.fillRect(w*.04,bottom-height*visible.length-unit*.017,w*.92,height*visible.length+unit*.017)
    ctx.fillStyle='white'
    visible.forEach((line,i)=>ctx.fillText(line,w*.073,bottom-unit*.024-height*(visible.length-i-1),w*.86))
  }
  // Read only video counters. Keep Meet's connection and encoder configuration intact.
  const calls=new Set()
  let outgoing=null, previousStats=new Map(), sampleAt=0
  let limitedSamples=0
  if(active&&window.RTCPeerConnection){
    const originalLocal=RTCPeerConnection.prototype.setLocalDescription
    RTCPeerConnection.prototype.setLocalDescription=function(...args){
      if(!calls.has(this)){
        calls.add(this)
        this.addEventListener('connectionstatechange',()=>{
          if(this.connectionState==='closed')calls.delete(this)
        })
      }
      return originalLocal.apply(this,args)
    }
  }
  async function measureVideo(){
    const now=performance.now()
    if(now-sampleAt<1800)return
    sampleAt=now
    const reports=await Promise.all([...calls].filter(pc=>pc.connectionState==='connected')
      .map(pc=>pc.getStats().catch(()=>null)))
    const samples=new Map()
    let primary=null
    for(const report of reports){
      if(!report)continue
      for(const row of report.values()){
        if(row.type!=='outbound-rtp'||row.kind!=='video'||row.active===false)continue
        const src=report.get(row.mediaSourceId)
        if(src?.trackIdentifier&&![...cameras.keys()].some(t=>t.id===src.trackIdentifier))continue
        const prev=previousStats.get(row.id)
        samples.set(row.id,row)
        if(!prev||row.timestamp<=prev.timestamp)continue
        const frames=row.framesSent-prev.framesSent
        const rate=Math.round(frames*1000/(row.timestamp-prev.timestamp))
        const size=(row.frameHeight||0)*(row.frameWidth||0)
        if(primary&&primary.size>=size)continue
        primary={size,rate,limit:row.qualityLimitationReason||'none',
          encodeMs:frames?Math.round((row.totalEncodeTime-prev.totalEncodeTime)*1000/frames):0}
      }
    }
    previousStats=samples
    outgoing=primary
    // Reduce resolution only after two consecutive samples of encoder or uplink pressure.
    const camera=Array.from(cameras.entries()).reverse().find(([out])=>out.enabled)?.[1]
    const constrained=primary&&(primary.limit==='cpu'||primary.limit==='bandwidth'||primary.encodeMs>32)
    limitedSamples=constrained?limitedSamples+1:0
    if(camera&&limitedSamples>=2&&!camera.reduced&&camera.track.getSettings().width>640){
      camera.reduced=true
      await camera.track.applyConstraints({
        width:{ideal:640,max:640},height:{ideal:360,max:480},frameRate:{ideal:30}
      }).catch(()=>{camera.reduced=false})
      limitedSamples=0
    }
  }
  function camera(track){
    const canvas=document.createElement('canvas')
    const ctx=canvas.getContext('2d',{alpha:false,desynchronized:true})
    const layer=document.createElement('canvas')
    const ink=layer.getContext('2d')
    let lastCaption,lastLabel,lastPage
    function overlay(w,h){
      const label=signing?1:playing?2:4
      const page=Math.floor((performance.now()-captionStart)/2900)
      if(layer.width!==w||layer.height!==h||lastCaption!==caption||label!==lastLabel||page!==lastPage){
        layer.width=w
        layer.height=h
        drawOverlay(ink,w,h)
        lastCaption=caption
        lastLabel=label
        lastPage=page
      }
      ctx.drawImage(layer,0,0)
    }
    let count=0, fps=0, start=performance.now()
    function compose(frame,w,h){
      if(canvas.width!==w)canvas.width=w
      if(canvas.height!==h)canvas.height=h
      if(demo?.videoWidth){
        const ratio=Math.min(w/demo.videoWidth,h/demo.videoHeight)
        const width=demo.videoWidth*ratio,height=demo.videoHeight*ratio
        ctx.fillStyle='#081b22'
        ctx.fillRect(0,0,w,h)
        ctx.drawImage(demo,(w-width)/2,(h-height)/2,width,height)
        ctx.fillStyle='white'
        ctx.font='bold '+w*.023+'px sans-serif'
        ctx.fillText('ASL demo · NPS · 0.75×',w*.52,h*.065,w*.45)
      }else ctx.drawImage(frame,0,0,w,h)
      if(signing||playing||caption)overlay(w,h)
    }
    function needsOverlay(){
      const now=performance.now()
      count++
      if(now-start>=1000){
        fps=Math.round(count*1000/(now-start))
        count=0
        start=now
      }
      if(now>captionExpires&&!playing)caption=''
      return demo||signing||playing||caption
    }
    let out,cleanup
    if(window.MediaStreamTrackProcessor&&window.MediaStreamTrackGenerator){
      const reader=new MediaStreamTrackProcessor({track,maxBufferSize:1}).readable.getReader()
      out=new MediaStreamTrackGenerator({kind:'video'})
      const writer=out.writable.getWriter()
      let closed=false
      cleanup=()=>{
        closed=true
        reader.cancel().catch(()=>{})
        writer.close().catch(()=>{})
      }
      async function pump(){
        try{
          while(!closed){
            const {value:frame,done}=await reader.read()
            if(done)break
            let next=frame
            try{
              if(needsOverlay()){
                compose(frame,frame.displayWidth,frame.displayHeight)
                next=new VideoFrame(canvas,{timestamp:frame.timestamp})
              }
              await writer.write(next)
            }finally{
              if(next!==frame)next.close()
              frame.close()
            }
          }
        }finally{if(!closed)out.stop()}
      }
      pump().catch(e=>console.warn('HoldMyTurn video stopped',e.message))
    }else{
      const video=document.createElement('video')
      video.muted=true
      video.srcObject=new MediaStream([track])
      let callback
      function paint(){
        needsOverlay()
        compose(video,video.videoWidth,video.videoHeight)
        callback=video.requestVideoFrameCallback(paint)
      }
      canvas.width=track.getSettings().width||640
      canvas.height=track.getSettings().height||480
      callback=video.requestVideoFrameCallback(paint)
      video.play().catch(()=>{})
      out=canvas.captureStream().getVideoTracks()[0]
      cleanup=()=>{video.cancelVideoFrameCallback(callback);video.srcObject=null}
    }
    out.contentHint="motion"
    const output=manage(track,out,cameras,()=>{
      cleanup()
      if(!cameras.size&&recorder?.state==='recording')recorder.stop()
    })
    cameras.set(output,{track,get fps(){return fps}})
    return output
  }
  function microphone(track){
    const context=new AudioContext({sampleRate:48000})
    const dest=context.createMediaStreamDestination()
    const out=dest.stream.getAudioTracks()[0]
    // Keep the physical microphone out of the generated speech stream.
    track.enabled=false
    microphones.set(out,{context,dest})
    const stop=out.stop.bind(out)
    out.stop=()=>{
      if(!microphones.delete(out)) return
      track.stop()
      stop()
      context.close()
    }
    track.onended=out.stop
    return out
  }
  if(active) devices.getUserMedia=async constraints=>{
    const video=constraints.video===true?{}:constraints.video
    // A single, stable resolution avoids switching encoder sizes on caption transitions.
    const options=video?{...video}:null
    if(options){
      if(!options.frameRate||typeof options.frameRate==='number'||(!options.frameRate.exact&&!options.frameRate.max))options.frameRate={ideal:30}
      if(!options.width?.exact&&!options.width?.min&&!options.width?.max)options.width={ideal:960,max:960}
      if(!options.height?.exact&&!options.height?.min&&!options.height?.max)options.height={ideal:540,max:540}
    }
    const stream=await original(options?{...constraints,video:options}:constraints)
    try{
      for(const track of stream.getTracks()){
        const replacement=track.kind==='video'?camera(track):microphone(track)
        stream.removeTrack(track)
        stream.addTrack(replacement)
      }
      return stream
    }catch(error){
      stream.getTracks().forEach(t=>t.stop())
      throw error
    }
  }

  function cancel(){
    playing?.forEach(source=>source.stop())
    playing=null
    caption=''
    signing=false
  }
  function speak(msg){
    playing?.forEach(source=>source.stop())
    playing=null
    const speed=[0.9,1.1].includes(msg.speed)?msg.speed:1
    const sources=new Set()
    const bytes=Uint8Array.from(atob(msg.pcm),ch=>ch.charCodeAt(0))
    const samples=Float32Array.from(new Int16Array(bytes.buffer),v=>v/32768)
    let remaining=0
    for(const [track,{context,dest}] of microphones){
      if(!track.enabled||context.state!=='running')continue
      const buffer=context.createBuffer(1,samples.length,msg.rate)
      buffer.copyToChannel(samples,0)
      const source=context.createBufferSource()
      source.buffer=buffer
      source.playbackRate.value=speed
      source.connect(dest)
      remaining=buffer.duration/speed
      sources.add(source)
      source.onended=()=>{
        sources.delete(source)
        if(playing===sources&&!sources.size){
          playing=null
          captionExpires=Math.max(captionExpires,performance.now()+1900)
        }
      }
      source.start()
    }
    if(!remaining)throw Error('Join with audio, unmute and click inside Meet first.')
    playing=sources
    playbackEnd=performance.now()+Math.ceil(remaining*1000)
    showCaption(msg.text)
  }
  let playbackEnd=0
  window.addEventListener('click',()=>{
    for(const {context} of microphones.values()) context.resume()
  },true)
  window.addEventListener('message',async event=>{
    const msg=event.data?.holdMyTurn
    const port=event.ports[0]
    if(event.source!==window||!port||!msg) return
    try{
      switch(msg.action){
        case 'status': measureVideo().catch(()=>{});break
        case 'demoTab': port.postMessage({answer:await receiveDemoTab(msg.offer)});return
        case 'endDemo': clearDemo();break
        case 'enable':
          if(msg.value) sessionStorage.setItem(flag,'yes')
          else sessionStorage.removeItem(flag)
          port.postMessage({ok:true})
          location.reload()
          return
        case 'caption': if(!msg.draft)showCaption(msg.text);break
        case 'sign':
          clearTimeout(signTimer)
          if(msg.value)signing=true
          else signTimer=setTimeout(()=>{signing=false},350)
          break
        case 'stop':
          clearTimeout(signTimer)
          cancel()
          if(recorder?.state==='recording') recorder.stop()
          break
        case 'speak': speak(msg); break
        case 'record': {
          const track=Array.from(cameras).reverse().find(([out])=>out.enabled)?.[1].track
          if(!track) throw Error('Turn on your Meet camera.')
          if(recorder?.state==='recording') throw Error('Already signing.')
          const chunks=[]
          recorder=new MediaRecorder(new MediaStream([track]),{mimeType:'video/mp4',videoBitsPerSecond:1500000})
          recorder.ondataavailable=e=>chunks.push(e.data)
          recorder.onstop=()=>{
            clearTimeout(recordingTimer)
            signing=false
            const reader=new FileReader()
            reader.onload=()=>port.postMessage({clip:reader.result.split(',')[1]})
            reader.readAsDataURL(new Blob(chunks))
          }
          recorder.start()
          signing=true
          recordingTimer=setTimeout(()=>recorder.stop(),12000)
          return
        }
        case 'finish': if(recorder?.state==='recording') recorder.stop(); break
      }
      const cameraOn=Array.from(cameras.keys()).some(out=>out.enabled&&out.readyState==='live')
      const localVideoIds=Array.from(cameras.keys()).flatMap(t=>[t.id,t.label]).filter(Boolean)
      const remainingMs=playing?Math.max(0,playbackEnd-performance.now()):0
      port.postMessage({active,outgoing,localVideoIds,video:cameras.size,fps:Array.from(cameras.values()).at(-1)?.fps,cameraOn,audio:microphones.size,playing:!!playing,remainingMs,signing})
    }catch(error){port.postMessage({error:error.message})}
  })
})()



