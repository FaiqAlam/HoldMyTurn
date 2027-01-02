const $=id=>document.getElementById(id)
const welcome=new URLSearchParams(location.search).has('welcome')
const go=()=>chrome.tabs.create({url:'https://meet.google.com/'})
$('done').onclick=$('continue').onclick=go
$('skip').onclick=()=>window.close()
if(welcome){
  $('title').textContent='Welcome to HoldMyTurn'
  $('section').textContent='GET STARTED'
  $('intro').textContent='Set up your voice for Google Meet. You can change these choices from the sidebar anytime.'
  $('welcome').hidden=false
  $('done').hidden=true
}
const ctx=$('wave').getContext('2d')
ctx.canvas.width=900
ctx.canvas.height=520
for(let i=0;i<80;i++){
  ctx.beginPath()
  ctx.strokeStyle=i<43?'rgba(137,250,193,.58)':'rgba(255,204,121,.64)'
  ctx.lineWidth=1.7
  const t=i/80
  for(let x=0;x<=900;x+=3){
    const y=245+145*t+Math.sin(x/133+t*3.6)*110+Math.sin(x/91-t*2)*62
    ctx.lineTo(x,y)
  }
  ctx.stroke()
}
let connected=false
function showKeyForm(editing){
  $('secret').value=''
  $('secret').type='password'
  $('reveal').textContent='Show'
  $('secret').hidden=false
  $('secret').parentElement.hidden=!editing
  $('secret').required=editing
  $('secret').labels[0].hidden=!editing
  $('save').hidden=!editing
  $('change').hidden=!connected||editing
  $('remove').hidden=!connected
  $('cancel').hidden=!connected||!editing
  $('save').textContent=connected?'Save new key':'Connect'
  $('badge').textContent=connected?'✓ Connected':'Optional'
  $('badge').classList.toggle('on',connected)
  $('description').textContent=connected?'Live signing is available in the Meet sidebar.':'Connect for live ASL translation. You can type and speak without a key.'
}
async function status(){
  connected=!!(await chrome.storage.local.get('connected')).connected
  showKeyForm(!connected)
}
status()
$('change').onclick=()=>{showKeyForm(true);$('secret').focus()}
$('cancel').onclick=()=>showKeyForm(false)
$('reveal').onclick=()=>{
  const hidden=$('secret').type==='password'
  $('secret').type=hidden?'text':'password'
  $('reveal').textContent=hidden?'Hide':'Show'
}
async function updateKey(task){
  const message=$('message')
  message.className=''
  message.textContent=task==='save'?'Checking your key…':'Removing key…'
  for(const b of $('connection').querySelectorAll('button,input'))b.disabled=true
  try{
    await account(task,task==='save'?{key:$('secret').value.trim()}:{})
    await status()
    message.textContent=connected?'Key verified and saved.':'Key removed from this Chrome profile.'
  }catch(e){
    message.className='error'
    message.textContent=e.message
  }finally{for(const b of $('connection').querySelectorAll('button,input'))b.disabled=false}
}
$('connection').onsubmit=e=>{e.preventDefault();updateKey('save')}
$('remove').onclick=()=>updateKey('remove')
let source,playingId
function stop(){
  source?.pause()
  source=null
  if(playingId)$('play-'+playingId).textContent='▶'
  playingId=null
  $('sample').textContent=''
}
function choose(){
  for(const box of $('choices').children){
    const selected=box.dataset.id===currentVoice()
    box.classList.toggle('selected',selected)
    box.firstChild.setAttribute('aria-pressed',String(selected))
  }
}
function listen(id){
  const cancel=playingId===id
  stop()
  if(cancel)return
  playingId=id
  $('play-'+id).textContent='■'
  const sample=source=new Audio(id+'.wav')
  sample.playbackRate=Number($('speed').value)
  sample.onended=()=>{if(source===sample)stop()}
  $('sample').textContent='Playing '+voices[id].name+' · Private preview'
  sample.play().catch(()=>{
    if(source!==sample)return
    stop()
    $('sample').textContent='Preview unavailable. Try another voice.'
  })
}
for(const [id,v] of Object.entries(voices)){
  const box=document.createElement('div')
  box.className='choice'
  box.dataset.id=id
  const select=document.createElement('button')
  select.innerHTML=v.name+'<small>'+v.tone+' · '+(v.model?'Phonon '+(v.model==='45'?'4.5M':'6.8M'):'Piper')+'</small>'
  select.onclick=()=>{
    if(id!==playingId)stop()
    localStorage.setItem('voice',id)
    choose()
  }
  const play=document.createElement('button')
  play.id='play-'+id
  play.textContent='▶'
  play.ariaLabel='Preview '+v.name
  play.onclick=()=>listen(id)
  box.append(select,play)
  $('choices').append(box)
}
choose()
$('speed').value=localStorage.getItem('speed')||'1'
$('speed').onchange=()=>{
  localStorage.setItem('speed',$('speed').value)
  if(source)source.playbackRate=Number($('speed').value)
}
window.onstorage=()=>{choose();$('speed').value=localStorage.getItem('speed')||'1'}
window.onpagehide=stop

const cameraButton=$('allowCamera')
cameraButton.onclick=async()=>{
  cameraButton.disabled=true
  const result=$('cameraStatus')
  try{
    const camera=await navigator.mediaDevices.getUserMedia({video:true,audio:false})
    camera.getTracks().forEach(track=>track.stop())
    result.textContent='Camera ready. Return to Meet and click Start live detection.'
  }catch(error){
    result.textContent=error.name==='NotAllowedError'
      ?'Allow camera access for HoldMyTurn in Chrome camera settings, then retry.'
      :error.message
  }finally{cameraButton.disabled=false}
}
if(location.search.includes('camera=1'))cameraButton.focus()
