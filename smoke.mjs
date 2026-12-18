// Run against a disposable demo database only.
import assert from 'node:assert/strict';
const base='http://127.0.0.1:18081/api';
async function call(path,token,body,status=200,method=body?'POST':'GET'){
  const res=await fetch(base+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)});
  const data=await res.text();
  assert.equal(res.status,status,path+' '+res.status+' '+(res.ok?'':data));
  console.log(status,path);
  return data?JSON.parse(data):null;
}
await call('/auth/demo/host',null,{},404);
await call('/auth/demo/guest',null,{},404);
await call('/session',null,undefined,401);
const register=async (name,digit)=>(await call('/auth/register',null,{
  email:crypto.randomUUID()+'@example.org',phone:'+99670'+digit+String(Date.now()).slice(-6),name,password:crypto.randomUUID()
})).token;
const host=await register('Владелец',1);
const guest=await register('Путешественник',2);
assert.equal((await call('/session',guest)).name,'Путешественник');
const email='test'+Date.now()+'@example.org', phone='+996700'+String(Date.now()).slice(-6);
const password=crypto.randomUUID();
await call('/auth/register',null,{email,phone,name:'Другой гость',password});
const other=(await call('/auth/login',null,{identifier:email,password})).token;
await call('/host/listings',undefined,undefined,401);
assert.equal((await call('/host/listings',other)).length,0);
await call('/listings/14',undefined,undefined,404);
const place=(await call('/places?buildings=true&q='+encodeURIComponent('Эркиндик 35'))).items[0];
assert.ok(place);
const edit={title:'Тестовая квартира',district:'Центр',weekdayPrice:2500,weekendPrice:3000,maxGuests:3,rooms:1};
await call('/host/listings',host,edit,400);
for(const token of [null,'invalid']){
  await call('/host/listings',token,{...edit,placeId:place.id},401);
}
await call('/host/listings',host,{...edit,placeId:place.id,percent:101},400);
const {readFile}=await import('node:fs/promises');
const cover=await readFile(new URL('./frontend/flats/1.jpg',import.meta.url));
async function withCover(bytes,token,extra={}){
  const data=new FormData();
  data.append('listing',new Blob([JSON.stringify({...edit,placeId:place.id,percent:100,...extra})],{type:'application/json'}));
  data.append('file',new Blob([bytes],{type:'image/jpeg'}),'cover.jpg');
  return fetch(base+'/host/listings/with-photo',{method:'POST',body:data,headers:{Authorization:'Bearer '+token}});
}
assert.equal((await withCover('not a photo',host)).status,400);
const uploaded=await withCover(cover,host);
assert.equal(uploaded.status,200);
const created=await uploaded.json();
const url=new URL(created.photos[0],base);
assert.equal((await fetch(url)).headers.get('content-type'),'image/jpeg');
assert.equal((await withCover(cover,other,{id:created.id})).status,403);
const saved=await call('/host/listings',host,{...edit,id:created.id,placeId:place.id});
assert.equal(saved.photos[0],created.photos[0]);
assert.equal((await call('/host/listings',host)).find(x=>x.listing.id===created.id).percent,100);
await call('/host/listings',host,{...edit,id:created.id,placeId:place.id,photo:'https://example.org/test.jpg'});
assert.equal((await fetch(url)).status,404);
console.log('Cover OK');
const apt=await call('/host/listings',host,{...edit,placeId:place.id});
assert(!JSON.stringify(apt).includes(place.name));
const id=apt.id;
await call('/host/listings',other,{...edit,id,placeId:place.id},403);
await call('/host/listings',host,{...edit,id,placeId:place.id,title:'Обновлённая квартира'});
const date=n=>new Date(Date.now()+n*86400000).toISOString().slice(0,10);
const req={listingId:id,checkIn:date(37),checkOut:date(40),guests:2};
for(const token of [null,'invalid']) await call('/bookings',token,req,401);
const block='/host/listings/'+id+'/block';
await call(block,host,{from:req.checkIn,to:req.checkOut},204);
await call('/bookings',guest,req,409);
await call(block+'?from='+req.checkIn+'&to='+req.checkOut,host,undefined,204,'DELETE');
const b=await call('/bookings',guest,req,201);
const path='/bookings/'+b.id;
await call('/favorites/'+id,guest,undefined,204,'PUT');
assert.equal((await call('/favorites',guest))[0].id,id);
assert.deepEqual(await call('/favorites',other),[]);
await call('/favorites/'+id,guest,undefined,204,'DELETE');
assert.deepEqual(await call('/favorites',guest),[]);
const upload=new FormData();
upload.append('file',new Blob(['welcome']),'welcome.txt');
const files=base+path+'/chat/files';
const sent=await fetch(files,{method:'POST',body:upload,headers:{Authorization:'Bearer '+guest}});
assert.equal(sent.status,200);
const fileId=(await sent.json())[0].file.id;
const download=token=>fetch(files+'/'+fileId,{headers:{Authorization:'Bearer '+token}});
assert.equal((await download(other)).status,403);
assert.equal(await (await download(host)).text(),'welcome');
assert.equal((await call('/chats',host))[0].last.file.id,fileId);
assert.deepEqual(await call('/chats',other),[]);
await call('/bookings',other,req,409);
assert.equal((await call(path,guest)).address,null);
await call(path,other,undefined,403);
await call(path+'/chat',other,undefined,403);
await call(path+'/chat',guest,{text:'Здравствуйте'});
assert.equal((await call(path+'/chat',host,{text:'Добрый день'})).length,3);
await call('/host'+path+'/confirm',other,{},403);
const review={stars:5,text:'Хорошо',tags:['clean','photo']};
await call(path+'/review',guest,review,400);
await call('/host'+path+'/confirm',host,{});
assert.equal((await call(path,guest)).address,place.name);
await call(path+'/review',guest,review);
await call(path+'/review',guest,review,400);
const published=await call('/listings/'+id+'/reviews');
assert.equal(published.length,1);
assert.equal(published[0].nights,3);
assert.equal(published[0].name,'Путешественник');
assert.equal(published[0].tags.length,2);
assert.ok(!JSON.stringify(published).includes(b.id));
const second=await call('/bookings',guest,{...req,checkIn:date(45),checkOut:date(48)},201);
await call('/host/bookings/'+second.id+'/decline',host,{});
assert.ok((await call('/bookings/'+second.id+'/similar',guest)).length);
console.log('OK');
// Every entry point must load the same UI and avoid stale links.
let version;
for(const page of ['index','listing','auth','host','edit','mine','status','chat','book','chats','favorites']){
  const response=await fetch(new URL('/'+page+'.html',base));
  assert.equal(response.status,200,page);
  assert.match(response.headers.get('cache-control')||'',/no-store/,page);
  const html=await response.text();
  const script=html.match(/common\.js\?v=(\d+)/)?.[1];
  assert.ok(script,page);
  version??=script;
  assert.equal(script,version,page);
  assert.ok(html.includes('style.css?v='+version+'"'),page);
  assert.doesNotMatch(html,/href="[^"]*\bui=\d+|Разместить объявление/,page);
  if(!['index','listing','auth'].includes(page))assert.ok(html.includes('data-private="'+page+'"'),page);
}
console.log('UI OK',version);

// Optional staging profile on the disposable local server.
if(process.env.TEST_TRIAL==='1'){
  async function trial(role,path,body,expected=200){
    const response=await fetch(base+'/trial'+path,{method:body?'POST':'GET',
      headers:{'X-Demo-Role':role,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
    assert.equal(response.status,expected,path);
    const text=await response.text();
    return text?JSON.parse(text):null;
  }
  assert.equal((await fetch(base+'/session',{headers:{'X-Demo-Role':'host'}})).status,401);
  await trial('other','/session',null,401);
  const inventory=await trial('host','/host/listings');
  assert.equal(inventory.filter(x=>x.listing.imported).length,1224);
  assert.equal((await trial('guest','/host/listings')).length,0);
  assert.equal((await trial('host','/mine?host=true')).length,0);
  const unit=inventory.find(x=>x.visible&&x.listing.imported);
  const test=await trial('guest','/bookings',{...req,listingId:unit.listing.id,guests:1},201);
  const path='/bookings/'+test.id;
  assert.equal((await trial('host','/mine?host=true'))[0].id,test.id);
  await trial('guest',path+'/chat',{text:'Тестовое сообщение'});
  assert.equal((await trial('host',path+'/chat')).at(-1).text,'Тестовое сообщение');
  await trial('guest','/host'+path+'/confirm',{},403);
  await trial('host','/host'+path+'/confirm',{});
  assert.equal((await trial('guest',path)).status,'CONFIRMED');
  assert.ok(!(await call('/mine?host=true',host)).some(x=>x.id===test.id));
  console.log('TRIAL OK');
}
