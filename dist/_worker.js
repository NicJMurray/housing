// Finance uses the existing recipes admin account and its revocable sessions.
// The finance host keeps its own host-only cookie; the worker validates it
// against the canonical authentication service before serving any asset.
const FINANCE='https://finance.njmurray.com';
const ADMIN='https://recipes.njmurray.com';
const COOKIE='__Host-finance_admin';
const UPSTREAM_COOKIE='__Host-recipe_admin';
const MAX_AGE=7*24*60*60;
const privateHeaders={
  'Cache-Control':'private, no-store',
  'X-Robots-Tag':'noindex, nofollow',
  'X-Content-Type-Options':'nosniff',
  'Referrer-Policy':'no-referrer',
  'Permissions-Policy':'camera=(), microphone=(), geolocation=()',
  'Vary':'Cookie'
};
const loginHeaders={...privateHeaders,'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"};
const makeCookie=(token,age=MAX_AGE)=>COOKIE+'='+token+'; Path=/; Max-Age='+age+'; Secure; HttpOnly; SameSite=Strict';
function tokenOf(request){
 const item=(request.headers.get('Cookie')||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(COOKIE+'='));
 const token=item?.slice(COOKIE.length+1)||'';
 return /^[0-9a-f]{64}$/.test(token)?token:null;
}
function screen(message='',status=200){
 return new Response(`<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Finance | Sign in</title><style>
 *{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:#eef3ed;color:#16251e;font:16px/1.55 system-ui,sans-serif}main{width:min(410px,100%);padding:34px;background:#f9fbf7;border:1px solid #b8c8bb;border-radius:14px;box-shadow:0 18px 44px #172a2314}span.brand{font-size:.8rem;font-weight:750;letter-spacing:.12em;color:#316350;text-transform:uppercase}h1{font-size:2rem;letter-spacing:-.04em;margin:10px 0}p{margin:0 0 22px;color:#4e6257}label{display:block;font-weight:650;margin-bottom:6px}input,button{width:100%;padding:12px;font:inherit;border-radius:8px}input{border:1px solid #a3b7a8;background:white;margin:0 0 16px}button{border:0;background:#174f43;color:white;font-weight:700;cursor:pointer}button:disabled{opacity:.6}.error{color:#9d312b;margin:12px 0 0;min-height:1.5em}input:focus-visible,button:focus-visible{outline:3px solid #316350;outline-offset:2px}
 </style></head><body><main><span class="brand">Home / Portfolio</span><h1>Admin sign in</h1><p>Use your existing njmurray.com admin account to open the simulator.</p><form method="post" action="/_login" id="login"><label for="username">Username</label><input id="username" name="username" autocomplete="username" required maxlength="100" autofocus><label for="password">Password</label><input id="password" name="password" type="password" autocomplete="current-password" required maxlength="256"><button type="submit">Sign in</button><p id="error" class="error" role="alert">${message}</p></form></main><script>
 // Stay on the original URL so a private settings fragment is never sent to the server.
 const form=document.getElementById('login'),error=document.getElementById('error'),button=form.querySelector('button');
 form.addEventListener('submit',async e=>{e.preventDefault();button.disabled=true;error.textContent='';try{const r=await fetch('/_login',{method:'POST',headers:{Accept:'application/json'},body:new URLSearchParams(new FormData(form))});const data=await r.json();if(r.ok&&data.authenticated){location.reload();return;}error.textContent=data.error||'Sign-in failed. Please try again.';}catch{error.textContent='Sign-in is temporarily unavailable.'}finally{button.disabled=false}});
 </script></body></html>`,{status,headers:loginHeaders});
}
function json(data,status=200,extra={}){return new Response(JSON.stringify(data),{status,headers:{...privateHeaders,'Content-Type':'application/json; charset=utf-8',...extra}});}
function redirect(location='/',cookie){return new Response(null,{status:303,headers:{...privateHeaders,Location:location,...(cookie?{'Set-Cookie':cookie}:{})}});}
function loginReply(request,message,status){
 return request.headers.get('Accept')?.includes('application/json')?json({authenticated:false,error:message},status):screen(message,status);
}
// Only the finance origin is accepted by the public proxy. The upstream
// canonical service receives a server-to-server call with its own origin, so
// the standard credential checks, rate limits and session lifecycle are reused.
async function adminRequest(path,{method='GET',token,credentials}={}){
 const headers={'Accept':'application/json'};
 if(method==='POST')headers.Origin=ADMIN;
 if(token)headers.Cookie=UPSTREAM_COOKIE+'='+token;
 if(credentials)headers['Content-Type']='application/json';
 return fetch(ADMIN+'/api'+path,{method,headers,body:credentials?JSON.stringify(credentials):undefined,redirect:'error',cache:'no-store'});
}
async function login(request){
 if(request.headers.get('Origin')!==FINANCE)return loginReply(request,'Open the Finance page and try again.',403);
 if(!/^application\/x-www-form-urlencoded\b/i.test(request.headers.get('Content-Type')||''))return loginReply(request,'Invalid request.',400);
 const raw=await request.text();if(raw.length>2048)return loginReply(request,'Invalid request.',400);
 const form=new URLSearchParams(raw),username=form.get('username'),password=form.get('password');
 if(!username||!password||username.length>100||password.length>256)return loginReply(request,'Enter your username and password.',400);
 try{
  const upstream=await adminRequest('/login',{method:'POST',credentials:{username,password}});
  if(upstream.status===401)return loginReply(request,'The username or password is incorrect.',401);
  if(upstream.status===429)return loginReply(request,'Too many attempts. Please try again later.',429);
  if(!upstream.ok)return loginReply(request,'Sign-in is temporarily unavailable.',503);
  const result=await upstream.json();
  const match=/(?:^|;\s*)__Host-recipe_admin=([a-f0-9]{64})(?:;|$)/.exec(upstream.headers.get('Set-Cookie')||'');
  if(!result.authenticated||!match)return loginReply(request,'Sign-in is temporarily unavailable.',503);
  const cookie=makeCookie(match[1]);
  return request.headers.get('Accept')?.includes('application/json')?json({authenticated:true},200,{'Set-Cookie':cookie}):redirect('/',cookie);
 }catch{return loginReply(request,'Sign-in is temporarily unavailable.',503);}
}
async function authenticated(request){
 const token=tokenOf(request);if(!token)return false;
 try{const r=await adminRequest('/session',{token});return r.ok&&(await r.json()).authenticated===true;}catch{return false;}
}
async function logout(request){
 if(request.headers.get('Origin')!==FINANCE)return new Response('Forbidden',{status:403,headers:privateHeaders});
 const token=tokenOf(request);
 if(token)try{await adminRequest('/logout',{method:'POST',token});}catch{}
 return redirect('/',makeCookie('',0));
}
export default {
 async fetch(request,env){
  const url=new URL(request.url);
  // This also closes the standard Pages production hostname as a back door.
  if(url.origin!==FINANCE)return Response.redirect(FINANCE+url.pathname+url.search,302);
  if(url.pathname==='/_login'&&request.method==='POST')return login(request);
  if(url.pathname==='/_logout'&&request.method==='POST')return logout(request);
  if(!await authenticated(request)){
   if(request.method==='GET'||request.method==='HEAD')return screen();
   return new Response('Sign in required',{status:401,headers:privateHeaders});
  }
  if(!['GET','HEAD'].includes(request.method))return new Response('Method not allowed',{status:405,headers:privateHeaders});
  const response=await env.ASSETS.fetch(request);
  const headers=new Headers(response.headers);
  for(const [name,value] of Object.entries(privateHeaders))headers.set(name,value);
  headers.set('Content-Security-Policy',"default-src 'self'; script-src 'self' https://collect.njmurray.com/tracker.js; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' https://collect.njmurray.com/event; base-uri 'self'; frame-ancestors 'none'; object-src 'none'; form-action 'self'");
  let body=response.body;
  // Only after the existing server-side authentication check. Finance analytics are host-only.
  if(request.method==='GET'&&response.ok&&headers.get('Content-Type')?.includes('text/html')){
   body=(await response.text()).replace('</head>','<script defer src="https://collect.njmurray.com/tracker.js"></script></head>');
   headers.delete('Content-Length');headers.delete('ETag');
  }
  return new Response(body,{status:response.status,statusText:response.statusText,headers});
 }
};
