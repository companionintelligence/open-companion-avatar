import { headers, random } from './policy.mjs'

export function page(active) {
  const nonce = random()
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow">
<title>June live · Companion Intelligence</title>
<style nonce="${nonce}">
*{box-sizing:border-box}
body{margin:0;min-height:100svh;color:#fdf5df;background:#0d1c20;font:17px/1.5 system-ui,sans-serif}
main{max-width:660px;margin:auto;padding:clamp(24px,7vh,85px) clamp(22px,6vw,60px)}
header{border-bottom:1px solid #355157;padding-bottom:25px;display:flex;align-items:center;gap:14px;font-weight:650;letter-spacing:-.03em}
svg{width:47px}section{margin:clamp(36px,7vh,72px) 0}
small,code{font:600 13px/1.6 ui-monospace,monospace;text-transform:uppercase;letter-spacing:.09em;color:#85deca}
h1{font:normal clamp(51px,11vw,76px)/1.01 Georgia,serif;letter-spacing:-.055em;margin:.18em 0 .38em}em{color:#ffae88}
p{color:#c4d4d4}footer{border-top:1px solid #355157;padding-top:18px;font-size:15px}
a{color:#96e4d4;text-underline-offset:.25em}
button,.go{display:inline-block;padding:14px 24px;font:inherit;font-weight:650;border:0;border-radius:8px;background:#ffd1b1;color:#172325;text-decoration:none;cursor:pointer}
button:disabled{opacity:.6;cursor:default}button:hover,.go:hover{background:#fff1db}
:focus-visible{outline:3px solid #85deca;outline-offset:5px}
#status{color:#fff2da;font-size:16px;margin-top:16px}
#code{display:block;font-size:32px;margin-bottom:14px}
#leave{background:transparent;color:inherit;text-decoration:underline;text-underline-offset:4px}
[hidden]{display:none!important}
</style></head>
<body><main><header><svg aria-hidden="true" viewBox="0 0 46 28" fill="none" stroke-width="3.3"><path d="M0 3h18C32 3 26 25 40 25h6" stroke="#ffa078"/><path d="M0 10h14c11 0 11 15 20 15" stroke="#efcd88"/><path d="M0 17h12c8 0 8 8 15 8" stroke="#82ddc5"/><path d="M29 3h16M35 10h10M39 17h6" stroke="#82ddc5"/></svg>Companion Intelligence</header>
<section><small>Bay 07 &nbsp; / &nbsp; Live museum</small><h1>Talk with <em>June</em></h1>
<p>Ask June about the tape drives, the first home computers or a project of your own.</p>
<p>June is an AI guide. This session sends chat text and recent turns to Companion’s server for Qwen4 replies and Kokoro speech. June does not read or write your Companion Memory. Avoid sharing sensitive details.</p>
${active ? '<a class="go" href="/?live=june&amp;env=retrofutura">Enter Bay 07 →</a><button id="leave">Sign out of live chat</button>' : '<p>Live chat is for invited accounts. Portal may ask to connect a Memory because this sign-in also serves the headset app. That grants read access. We verify your email and revoke the device grant before starting live chat. If sign-in fails, check Devices in Companion account settings. If you prefer to skip this permission, choose the scripted tour.</p><button id="begin">Sign in with Companion →</button><div id="challenge" hidden><p>Confirm this code in your Companion account, then return here. Only approve a request you started.</p><code id="code"></code><a class="go" id="authorize" target="_blank" rel="noopener noreferrer">Open Companion account ↗</a></div>'}
<div role="status" id="status">${active ? 'Signed in for up to one hour.' : ''}</div>
</section><footer><a href="/">Explore the scripted tour without signing in</a></footer></main>
<script nonce="${nonce}">
const find=id=>document.getElementById(id),statusLine=find('status')
function changed(){
 try{const ch=new BroadcastChannel('june-auth');ch.postMessage('changed');ch.close()}catch{}
}
async function post(action){
 const response=await fetch('/api/june/'+action,{method:'POST',redirect:'error',headers:{'content-type':'application/json'},body:'{}',signal:AbortSignal.timeout(20000)})
 if(!response.ok)throw Error(response.status===403?'This account does not have live access.':response.status===429?'Please wait a few minutes before trying again.':response.status===401?'Approval expired. Start again.':'Could not connect. Please try again.')
 return response.json()
}
find('leave')?.addEventListener('click',async()=>{
 try{await post('logout');changed();location.replace('/live')}catch(e){statusLine.textContent=e.message}
})
find('begin')?.addEventListener('click',async()=>{
 const button=find('begin')
 button.disabled=true
 statusLine.textContent='Getting your code…'
 try{
  const challenge=await post('start')
  find('code').textContent=challenge.userCode
  find('authorize').href=challenge.link
  button.hidden=true;find('challenge').hidden=false
  const until=Date.now()+challenge.ttl*1000
  let delay=challenge.interval
  statusLine.textContent='Waiting for your approval…'
  while(Date.now()<until){
   await new Promise(done=>setTimeout(done,delay*1000+200))
   const info=await post('check')
   if(info.ready){changed();location.replace('/?live=june&env=retrofutura');return}
   delay=info.interval
  }
  statusLine.textContent='That code expired. Please try again.'
 }catch(e){statusLine.textContent=e.message}
 button.disabled=false;button.hidden=false;find('challenge').hidden=true
})
</script></body></html>`
  return new Response(html, {
    headers: {
      ...headers,
      'Referrer-Policy': 'same-origin',
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy':
        "default-src 'none'; script-src 'nonce-" +
        nonce +
        "'; style-src 'nonce-" +
        nonce +
        "'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
    }
  })
}
