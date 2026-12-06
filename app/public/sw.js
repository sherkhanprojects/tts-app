// Lets the TTS App install to the home screen. It caches nothing: every request goes to the network as normal.
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('fetch',()=>{});
