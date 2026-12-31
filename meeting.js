// Runs in the extension's isolated world. Only the extension panel can request hand controls.
const meetingTurns=(()=>{
  let handEnabled=false,owned=false,attempted=false,releaseTimer,handStatus=''
  let previewIds=[],flipSelf=true,overlayTimer,transcript=false
  const corrected=new Set()
  let observed=new WeakMap()
  function captionLines(){
    const region=document.querySelector('[role="region"][aria-label="Captions" i], [aria-label="Captions" i][aria-live], [role="log"][aria-label*="caption" i]')
    if(!region)return []
    const lines=[]
    for(const node of region.querySelectorAll('[data-caption-id],.nMcdL')){
      const name=(node.querySelector('.NWpY1d,[data-speaker-name]')?.textContent||'').trim()
      const text=(node.querySelector('.ygicle,[data-caption-text]')?.textContent||'').trim()
      if(!text||!name||/^(you|me)$/i.test(name))continue
      let before=observed.get(node)
      if(!before||before.name!==name){
        before={id:crypto.randomUUID(),name}
        observed.set(node,before)
      }
      if(before.text!==text){
        before.text=text
        lines.push({name,text,id:before.id})
      }
    }
    return lines
  }
  const card=document.createElement('div')
  const root=card.attachShadow({mode:'closed'})
  const badge=document.createElement('div')
  const subtitle=document.createElement('div')
  card.style.cssText='position:fixed;left:50%;bottom:108px;transform:translateX(-50%);z-index:2147483645;pointer-events:none;max-width:76vw;text-align:center'
  badge.style.cssText='display:inline-block;font:700 15px system-ui;color:#052723;background:#58f6bb;padding:8px 18px;border-radius:22px;letter-spacing:.4px'
  subtitle.style.cssText='background:#061724f2;font:600 clamp(17px,2vw,27px)/1.3 system-ui;color:white;border-radius:14px;padding:12px 20px;margin-top:8px;overflow-wrap:anywhere;white-space:pre-wrap;max-width:840px'
  root.append(badge,subtitle)
  function show(label,text,ms){
    clearTimeout(overlayTimer)
    if(!document.body)return
    badge.textContent=label
    subtitle.textContent=text
    subtitle.hidden=!text
    if(!card.isConnected)document.body.append(card)
    if(ms)overlayTimer=setTimeout(()=>card.remove(),ms)
  }
  function meetHand(){
    for(const button of document.querySelectorAll('button[aria-label],button[data-tooltip],[role="button"][aria-label]')){
      if(button.disabled||button.getAttribute('aria-disabled')==='true'||!button.getClientRects().length)continue
      const label=(button.getAttribute('aria-label')||button.dataset.tooltip||'').trim()
      const match=label.match(/^(raise|lower) (?:your |my )?hand(?:$|[ (·,])/i)
      if(match)return {button,up:match[1].toLowerCase()==='lower'}
    }
  }
  function raise(){
    if(!handEnabled||attempted)return
    attempted=true
    const action=meetHand()
    if(!action){handStatus='Raise hand unavailable · Use the Meet toolbar';attempted=false;return}
    if(action.up){handStatus=owned?'Hand raised':'Hand already raised';return}
    action.button.click()
    owned=true
    handStatus='Hand raise requested'
  }
  function release(){
    clearTimeout(releaseTimer)
    attempted=false
    const action=owned&&meetHand()
    if(action?.up)action.button.click()
    owned=false
    handStatus=''
  }
  function settle(delay){
    clearTimeout(releaseTimer)
    releaseTimer=setTimeout(release,delay)
  }
  function fixSelfView(){
    const visible=new Set()
    if(flipSelf&&previewIds.length){
      for(const video of document.querySelectorAll('video')){
        const track=video.srcObject?.getVideoTracks?.()[0]
        if(!track||!previewIds.includes(track.id)&&!previewIds.includes(track.label))continue
        let reversed=false
        for(let element=video;element;element=element.parentElement){
          const css=getComputedStyle(element)
          if(css.transform!=='none'&&new DOMMatrixReadOnly(css.transform).a<0)reversed=!reversed
          if(!corrected.has(element)&&parseFloat(css.scale)<0)reversed=!reversed
        }
        if(!reversed)continue
        visible.add(video)
        if(!corrected.has(video)){
          video.style.setProperty('scale','-1 1','important')
          corrected.add(video)
        }
      }
    }
    for(const video of corrected)if(!visible.has(video)){
      video.style.removeProperty('scale')
      corrected.delete(video)
    }
  }
  function receive(action,s){
    if(action.action==='status'){
      previewIds=s.localVideoIds||[]
      fixSelfView()
      if(transcript&&action.readTurns)s.meetLines=captionLines()
      if(owned&&meetHand()?.up)handStatus='Hand raised'
      if(handStatus)s.hand=handStatus
      return
    }
    if(action.action==='preferences'){
      handEnabled=action.hand
      flipSelf=action.correct
      transcript=action.captions
      if(!transcript)observed=new WeakMap()
      if(!handEnabled)release()
      fixSelfView()
    }
    if(action.action==='sign'){
      if(action.value){
        show('Signing…','',12000)
        if(!action.demo)raise()
        if(owned)settle(30000)
      }else{
        if(!subtitle.textContent)show('Translating…','',3200)
        if(owned||attempted)settle(5500)
      }
    }
    if(action.action==='caption'&&!action.draft)show('Signed',action.text,Math.max(5000,action.text.length*72))
    if(action.action==='speak'){
      const ms=action.pcm.length*.75/2/action.rate*1000
      show('Speaking',action.text,Math.max(ms+700,3400))
      if(owned||attempted)settle(ms+600)
    }
    if(['stop','endDemo','enable'].includes(action.action)){
      release()
      card.remove()
    }
  }
  window.addEventListener('pagehide',()=>{card.remove();clearTimeout(releaseTimer)})
  return {receive}
})()
