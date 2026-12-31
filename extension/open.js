chrome.tabs.onRemoved.addListener(id=>chrome.storage.session.remove('turns-'+id))
chrome.tabs.onUpdated.addListener((id,changes)=>{
  if(changes.url)chrome.storage.session.remove('turns-'+id)
})
function configure(tab){
  if(!tab.id)return
  const enabled=tab.url?.startsWith('https://meet.google.com/')||false
  return chrome.sidePanel.setOptions({tabId:tab.id,enabled,path:'panel.html?tab='+tab.id})
}
chrome.tabs.onUpdated.addListener((id,changes,tab)=>{
  if(changes.url||changes.status==='complete')configure(tab)
})
async function setup(){
  const tabs=await chrome.tabs.query({url:'https://meet.google.com/*'})
  await Promise.all(tabs.map(configure))
}
chrome.runtime.onInstalled.addListener(({reason})=>{
  setup()
  if(reason==='install')chrome.tabs.create({url:chrome.runtime.getURL('settings.html?welcome=1')})
})
chrome.runtime.onStartup.addListener(setup)
chrome.action.onClicked.addListener(tab=>{
  if(tab.url?.startsWith('https://meet.google.com/'))chrome.sidePanel.open({tabId:tab.id})
  else chrome.runtime.openOptionsPage()
})

const storageReady=chrome.storage.local.setAccessLevel({accessLevel:'TRUSTED_CONTEXTS'})
async function signSpeak(path,key,body,extra={}){
  const headers={Authorization:'Bearer '+key,...extra}
  if(body)headers['Content-Type']='application/json'
  const response=await fetch('https://api.sign-speak.com/v1/'+path,{
    method:body?'POST':'GET',headers,body:JSON.stringify(body),
    redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000)
  })
  if([401,403].includes(response.status))throw Error('Check your secret key and Sign-Speak access ('+response.status+').')
  if(!response.ok)throw Error('Sign-Speak returned '+response.status+'. Check your credits and try again.')
  return response.json()
}
async function connect(msg){
  await storageReady
  if(msg.task==='save'){
    const key=msg.key.trim()
    if(!key.startsWith('s8k_sk_')||/\s/.test(key))throw Error('Paste a Sign-Speak secret key beginning with s8k_sk_.')
    await signSpeak('models',key)
    await chrome.storage.local.set({secret:key,connected:true})
    return {ok:true}
  }
  if(msg.task==='remove'){
    await chrome.storage.local.remove(['secret','connected'])
    return {ok:true}
  }
  const {secret}=await chrome.storage.local.get('secret')
  if(!secret)throw Error('Add your Sign-Speak key in Settings first.')
  if(msg.task==='session'){
    const create=(continuous,eager=true)=>signSpeak('realtime/client_secrets',secret,{
      session:{modalities:['slr'],slr:{model:'iris.5.glance',...(continuous?{continuous:true,...(eager?{eagerness:'eager'}:{})}:{}),sign_activity_detection:{enabled:true,autotrigger:true}}}
    },{'Sign-Speak-Beta':continuous?'sign-activity-detection, slr-continuous':'sign-activity-detection'})
    let data, continuous=true
    try{data=await create(true)}
    catch(e){
      if(!/400|403/.test(e.message))throw e
      try{data=await create(true,false)}
      catch(fallback){
        if(!/400|403/.test(fallback.message))throw fallback
        continuous=false
        data=await create(false)
      }
    }
    if(!data.client_secret?.value)throw Error('Sign-Speak did not return a session. Try again.')
    return {continuous,token:data.client_secret.value,servers:data.ice_servers||[]}
  }
  if(msg.task==='clip')return signSpeak('sign/translations',secret,{
    model:'iris.5.glance',input:{data:msg.clip,mime_type:'video/mp4'}
  },{'Idempotency-Key':crypto.randomUUID()})
  if(msg.task==='poll')return signSpeak('sign/translations/'+encodeURIComponent(msg.id),secret)
  throw Error('Unknown request.')
}
chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
  const page=new URL(sender.url||chrome.runtime.getURL('/'))
  if(sender.id!==chrome.runtime.id||page.protocol!=='chrome-extension:'||page.host!==chrome.runtime.id)return
  const allowed=page.pathname==='/settings.html'?['save','remove']:page.pathname==='/panel.html'?['session','clip','poll']:[]
  if(!allowed.includes(msg.task))return
  connect(msg).then(reply).catch(e=>reply({error:e.message==='Failed to fetch'?'Could not reach Sign-Speak. Check your connection.':e.message}))
  return true
})
