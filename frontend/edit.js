renderHeader('host');
const id=Number(getParams().id)||null;
const fields=['title','district','rooms','maxGuests','weekdayPrice','weekendPrice','details','photo'];
const extras=['Wi‑Fi','Стиральная машина','Микроволновка','Водонагреватель','Постельное бельё','Средства гигиены','Полотенца','Холодильник','Плита','Телевизор','Кондиционер','Фен','Утюг','Парковка'];
$('extras').innerHTML=extras.map(a=>'<label class="check"><input type="checkbox" value="'+a+'">'+a+'</label>').join('');
const checks=[...$('extras').querySelectorAll('input')];
function control(key,label,type,limit){
  const attr=' id="pf-'+key+'"';
  let input;
  if(type==='choice') input='<select'+attr+'><option value="">Не указано</option><option value="true">Да</option><option value="false">Нет</option></select>';
  else if(type==='textarea') input='<textarea'+attr+' rows="3" maxlength="1000"></textarea>';
  else input='<input'+attr+' type="'+type+'" '+(type==='number'?'min="'+(key==='area'?1:0)+'" max="'+limit+'"':'maxlength="'+limit+'"')+'>';
  return '<label>'+label+input+'</label>';
}
$('profile').innerHTML=Object.entries(profileGroups).map(([title,rows])=>
  '<h2>'+title+'</h2><div class="profileFields">'+rows.map(row=>control(...row)).join('')+'</div>').join('');
const controls=[...$('profile').querySelectorAll('[id]')];
let selection=null,timer;
const coverFile=$('coverFile'), preview=$('coverPreview');
let coverUrl, existingCover;
function showCover(file){
  if(coverUrl)URL.revokeObjectURL(coverUrl);
  coverUrl=file?URL.createObjectURL(file):null;
  preview.hidden=!coverUrl&&!existingCover;
  if(!preview.hidden)preview.src=coverUrl||existingCover;
}
coverFile.onchange=()=>{
  const file=coverFile.files[0];
  $('coverMessage').textContent='';
  if(file && (!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>10*1024*1024)){
    coverFile.value='';
    $('coverMessage').textContent='Выберите JPG, PNG или WebP до 10 МБ.';
  }
  if(coverFile.files.length)$('photo').value='';
  showCover(coverFile.files[0]);
};
$('photo').oninput=()=>{
  coverFile.value='';
  $('coverMessage').textContent='';
  showCover(null);
  if($('photo').value)preview.hidden=true;
};
async function prepareCover(file){
  let image;
  try { image=await createImageBitmap(file,{imageOrientation:'from-image'}); }
  catch {throw Error('Не удалось открыть фото. Выберите другое изображение.')}
  const canvas=document.createElement('canvas');
  const scale=Math.min(1,1920/Math.max(image.width,image.height));
  canvas.width=Math.max(1,Math.round(image.width*scale));
  canvas.height=Math.max(1,Math.round(image.height*scale));
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.drawImage(image,0,0,canvas.width,canvas.height);
  image.close();
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.86));
  if(!blob||blob.size>5*1024*1024)throw Error('Не удалось уменьшить файл. Выберите другое фото.');
  return blob;
}
async function init(){
  if(!id)return;
  $('save').disabled=true;
  const entry=(await api('/api/host/listings')).find(a=>a.listing.id===id);
  if(!entry)throw Error('Объявление недоступно');
  const l=entry.listing;
  $('percent').value=entry.percent ?? 0;
  document.querySelector('h1').textContent='Редактировать объявление';
  for(const key of fields)$(key).value=l[key]??'';
  if(l.photos[0].startsWith('https://'))$('photo').value=l.photos[0];
  for(const key of ['workspace','docsForAccounting'])$(key).checked=l[key];
  for(const el of controls)el.value=l.profile?.[el.id.slice(3)]??'';
  for(const box of checks)box.checked=l.amenities.includes(box.value);
  $('custom').value=l.amenities.filter(a=>!extras.includes(a)&&
    !['Рабочее место','Рабочий стол и стул','Документы для бухгалтерии','Чек и акт для бухгалтерии'].includes(a)).join(', ');
  existingCover=l.photos[0];
  showCover(null);
  selection=entry.home.place;
  $('address').value=selection?.name||'';
  $('details').value=entry.home.details;
  $('save').textContent='Сохранить изменения';
  $('save').disabled=false;
}
$('address').oninput=()=>{
  selection=null;
  clearTimeout(timer);
  $('places').replaceChildren();
  const q=$('address').value.trim();
  $('hint').textContent='Введите улицу и номер дома';
  if(q.length<2)return;
  timer=setTimeout(async()=>{
    try{
      const data=await api('/api/places?buildings=true&q='+encodeURIComponent(q));
      if(q!==$('address').value.trim()||selection)return;
      $('hint').textContent=(data.connected?'2ГИС':'Демоадреса')+' · '+(data.items.length?'Выберите дом':'Дом не найден, уточните запрос');
      for(const p of data.items){
        const b=document.createElement('button');
        b.type='button';b.textContent=p.name;
        b.onclick=()=>{selection=p;$('address').value=p.name;$('places').replaceChildren();$('hint').textContent='✓ Дом выбран'};
        $('places').append(b);
      }
    }catch(e){$('hint').textContent=e.message}
  },400);
};
$('editor').onsubmit=async e=>{
  e.preventDefault();
  if(!selection){$('error').textContent='Выберите точный адрес дома из списка';$('address').focus();return}
  $('save').disabled=true;
  try{
    const body={id,percent:$('percent').valueAsNumber,placeId:selection.id,workspace:$('workspace').checked,docsForAccounting:$('docsForAccounting').checked};
    for(const k of fields)body[k]=$(k).type==='number'?+$(k).value:$(k).value;
    body.amenities=checks.filter(c=>c.checked).map(c=>c.value)
      .concat($('custom').value.split(',').map(a=>a.trim()).filter(Boolean));
    body.profile={};
    for(const el of controls){
      const v=el.value.trim();
      body.profile[el.id.slice(3)]=!v?null:el.type==='number'?Number(v):el.tagName==='SELECT'?v==='true':v;
    }
    let l;
    const file=coverFile.files[0];
    if(file){
      const form=new FormData();
      form.append('listing',new Blob([JSON.stringify(body)],{type:'application/json'}));
      form.append('file',await prepareCover(file),'cover.jpg');
      l=await api('/api/host/listings/with-photo',{method:'POST',body:form});
    }else l=await sendJson('/api/host/listings',body);
    location.href=route('host',{id:l.id});
  }catch(e){$('error').textContent=e.message;$('save').disabled=false}
};
init().catch(e=>$('error').textContent=e.message);
