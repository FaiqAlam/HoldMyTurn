chrome.runtime.onMessage.addListener((message,sender,reply)=>{
  if(sender.id!==chrome.runtime.id) return
  const channel=new MessageChannel()
  channel.port1.onmessage=({data})=>{
    channel.port1.close()
    if(!data.error){
      try{meetingTurns.receive(message,data)}catch(e){console.warn('HoldMyTurn preview',e.message)}
    }
    reply(data)
  }
  window.postMessage({holdMyTurn:message},location.origin,[channel.port2])
  return true
})
