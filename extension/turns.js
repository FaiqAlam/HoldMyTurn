const historyKey='turns-'+tab
const historyLimit=180
let turns=[],savingTurns=Promise.resolve()
function meetingSettings(){
  const hand=$('raiseOnSign').checked
  const correct=$('readable').checked
  const captions=$('meetText').checked
  send('preferences',{hand,correct,captions}).catch(e=>$('handState').textContent=e.message)
}
for(const option of ['raiseOnSign','readable','meetText']){
  const control=$(option)
  control.checked=localStorage.getItem(option)==='on'||(option==='readable'&&!localStorage.getItem(option))
  control.onchange=()=>{
    localStorage.setItem(option,control.checked?'on':'off')
    meetingSettings()
  }
}
function drawTurns(){
  $('turnCount').textContent=String(turns.length)
  $('noTurns').hidden=!!turns.length
  $('exportTurns').disabled=$('clearTurns').disabled=!turns.length
  if(!$('conversation').open)return
  const list=$('historyList')
  const nearBottom=list.scrollHeight-list.clientHeight-list.scrollTop<35
  const fragment=document.createDocumentFragment()
  for(const entry of turns){
    const row=document.createElement('li')
    const stamp=document.createElement('small')
    stamp.textContent=entry.name+' · '+new Date(entry.time).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit',second:'2-digit'})
    const line=document.createElement('div')
    line.textContent=entry.text
    row.append(stamp,line)
    fragment.append(row)
  }
  list.replaceChildren(fragment)
  if(nearBottom)list.scrollTop=list.scrollHeight
}
const restoreTurns=chrome.storage.session.get(historyKey).then(data=>{
  turns=data[historyKey]||[]
  drawTurns()
})
function storeTurns(){
  const snapshot=turns.slice()
  savingTurns=savingTurns.then(()=>chrome.storage.session.set({[historyKey]:snapshot})).catch(()=>feedback('History is available until the panel closes.'))
}
async function rememberTurn(name,value,id=crypto.randomUUID()){
  const text=value?.trim()
  if(!text)return
  await restoreTurns
  const old=turns.findIndex(row=>row.id===id)
  const entry={id,name,text,time:old<0?Date.now():turns[old].time}
  if(old<0)turns.push(entry)
  else turns[old]=entry
  if(turns.length>historyLimit)turns.shift()
  storeTurns()
  drawTurns()
}
$('conversation').ontoggle=()=>{
  drawTurns()
  if($('conversation').open)$('historyList').scrollTop=$('historyList').scrollHeight
}
$('exportTurns').onclick=()=>{
  const text=turns.map(row=>new Date(row.time).toLocaleTimeString()+' · '+row.name+'\n'+row.text).join('\n\n')
  const link=document.createElement('a')
  link.download='HoldMyTurn-'+new Date().toISOString().slice(0,10)+'.txt'
  link.href=URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}))
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),3000)
}
$('clearTurns').onclick=()=>{
  turns=[]
  storeTurns()
  drawTurns()
}
window.addEventListener('DOMContentLoaded',meetingSettings)
window.addEventListener('pagehide',()=>send('preferences',{hand:false,correct:true,captions:false}).catch(()=>{}))
