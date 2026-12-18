import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../dist/_worker.js';
const origin='https://finance.njmurray.com';
const recipes='https://recipes.njmurray.com';
const token='f'.repeat(64);
const cookie='__Host-finance_admin='+token;
let calls=[];
const originalFetch=globalThis.fetch;
test('Finance gates the page and all assets, reuses shared login and session, and revokes logout',async()=>{
 let session=false;
 try{
 globalThis.fetch=async(url,init)=>{
  calls.push({url,method:init.method,headers:init.headers});
  assert.ok(url.startsWith(recipes+'/api/'));
  if(url.endsWith('/login')){
   assert.equal(init.headers.Origin,recipes);
   assert.deepEqual(JSON.parse(init.body),{username:'fixture',password:'test-password'});
   session=true;
   return new Response(JSON.stringify({authenticated:true}),{headers:{'Set-Cookie':'__Host-recipe_admin='+token+'; Path=/; Secure; HttpOnly'}});
  }
  if(url.endsWith('/logout')){session=false;return Response.json({authenticated:false});}
  assert.equal(init.headers.Cookie,'__Host-recipe_admin='+token);
  return Response.json({authenticated:session});
 };
 const env={ASSETS:{fetch:async()=>new Response('protected asset')}};
 const request=(path,init)=>worker.fetch(new Request(origin+path,init),env);
 assert.match(await(await request('/')).text(),/Admin sign in/);
 assert.equal(await(await request('/app.js')).text().then(x=>x.includes('protected asset')),false);
 assert.equal(calls.length,0);
 assert.equal((await worker.fetch(new Request('https://housing-bmt.pages.dev/app.js'),env)).headers.get('Location'),origin+'/app.js');
 const init={method:'POST',headers:{Origin:origin,Accept:'application/json','Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({username:'fixture',password:'test-password'})};
 assert.equal((await request('/_login',{...init,headers:{...init.headers,Origin:'https://other.test'}})).status,403);
 const response=await request('/_login',init);
 assert.equal(response.status,200);
 assert.match(response.headers.get('set-cookie'),/__Host-finance_admin=.*HttpOnly; SameSite=Strict/);
 const asset=await request('/app.js',{headers:{Cookie:cookie}});
 assert.equal(await asset.text(),'protected asset');
 assert.equal(asset.headers.get('Cache-Control'),'private, no-store');
 assert.equal((await request('/_logout',{method:'POST',headers:{Origin:origin,Cookie:cookie}})).status,303);
 assert.match(await(await request('/',{headers:{Cookie:cookie}})).text(),/Admin sign in/);
 }finally{globalThis.fetch=originalFetch;}
});
