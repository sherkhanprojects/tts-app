// Cloudflare bridge: replaces Claude's connectors with the TTS API worker
window.TTS_CF=true;
window.TTS_API='https://tts-api.'+location.hostname.split('.').slice(1).join('.');
window.ttsKey=function(force){let k='';try{k=force?'':(localStorage.getItem('tts-key')||'');}catch(e){}
  if(!k){k=prompt('TTS App password')||'';try{localStorage.setItem('tts-key',k);}catch(e){}}return k;};
window.ttsFetch=async function(path,body){for(let i=0;i<2;i++){
  const r=await fetch(window.TTS_API+path,{method:'POST',headers:{'content-type':'application/json','x-tts-key':window.ttsKey(i>0)},body:JSON.stringify(body)});
  if(r.status===401&&i===0)continue;return r;}};
window.claude={use:async function(k){if(k!=='mcp')return null;return {callTool:async function(server,tool,input){
  const r=await window.ttsFetch('/api/mcp',{server:server,tool:tool,input:input});
  let j={};try{j=await r.json();}catch(e){}
  if(!r.ok||j.error)throw {code:(j.error&&j.error.code)||'tool_error',message:(j.error&&j.error.message)||('HTTP '+r.status)};
  return {payload:j.result};}};}};
