const {code}=getParams();
const url='/api/bookings/'+encodeURIComponent(code)+'/chat';
let room, count=-1, sending=false;
const line=$('line'), thread=$('thread');
const role=host=>host?'Арендодатель':'Гость';
const nameFor=host=>(host?room.hostName:room.guestName)?.trim()||role(host);
function paint(lines){
  if(lines.length<=count)return;
  const follow=count<0 || thread.scrollHeight-thread.clientHeight-thread.scrollTop<60 || sending;
  count=lines.length;
  let last='';
  thread.innerHTML=lines.map(m=>{
    const date=new Date(m.time);
    const day=date.toLocaleDateString('ru-RU',{day:'numeric',month:'long',year:'numeric'});
    const divider=last===day?'':'<div class="divider">'+day+'</div>';
    last=day;
    const own=room.readOnly?!m.host:m.host===room.host;
    const name=room.readOnly&&m.host?'Прежний арендодатель':nameFor(m.host);
    const author=room.readOnly||name===role(m.host)?name:name+' · '+role(m.host);
    return divider+`<div class="bubble ${own?'self':''}">
      <small>${esc(author)}${own?' · Вы':''}</small>
      <div>${esc(m.text)}</div>${m.file?fileMarkup(m.file):''}<time>${date.toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'})}</time></div>`;
  }).join('')||'<p class="empty-state muted">Здесь можно обсудить время заезда и условия проживания.</p>';
  hydrateFiles(lines);
  if(follow)thread.scrollTop=thread.scrollHeight;
}
function canSend(){$('sendLine').disabled=!room||sending||(!line.value.trim()&&!attachment.files.length)}
line.oninput=canSend;
line.onkeydown=e=>{
  if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();$('write').requestSubmit()}
};
$('write').onsubmit=async e=>{
  e.preventDefault();
  const draft=line.value;
  const file=attachment.files[0];
  if(sending||!room||room.readOnly||(!draft.trim()&&!file))return;
  sending=true;$('attach').disabled=true;canSend();
  try{
    if(file){
      const body=new FormData();
      body.append('file',file);
      body.append('text',draft.trim());
      paint(await api(url+'/files',{method:'POST',body}));
      if(file===attachment.files[0])clearAttachment();
    }else paint(await sendJson(url,{text:draft.trim()}));
    if(line.value===draft)line.value='';
    $('error').textContent='';
    line.focus();
  }catch(err){$('error').textContent=err.message}
  finally{sending=false;$('attach').disabled=false;canSend()}
};
async function refresh(){
  try{
    if(!room){
      room=await api(url+'/info');
      renderHeader('chats');
      const peer=room.readOnly?'История переписки':nameFor(!room.host);
      if(room.readOnly){
        $('write').hidden=true;
        $('role').textContent='Теперь вы владелец этой квартиры. Чат доступен только для чтения.';
      }
      $('peer').textContent=peer;
      document.title=peer+' · Чат по заявке · lalafo';
      $('avatar').textContent=Array.from(peer)[0].toUpperCase();
      if(!room.readOnly)$('role').textContent=peer===role(!room.host)?'Участник бронирования':role(!room.host);
      $('subject').textContent=room.title;
      $('stay').textContent=fmtRange(room.checkIn,room.checkOut);
      $('back').textContent='← К заявке № '+code;
      $('back').href=room.host?route('host',{id:room.listingId,booking:code}):route('status',{code});
      canSend();
    }
    if(!sending){
      paint(await api(url));
      if($('error').dataset.network){$('error').textContent='';delete $('error').dataset.network}
    }
  }catch(e){$('error').textContent=e.message;$('error').dataset.network='1'}
  finally{if(!room?.readOnly||count<0)setTimeout(refresh,2500)}
}


const attachment=$('attachment');
$('attach').onclick=()=>attachment.click();
function clearAttachment(){
  attachment.value='';
  $('attachmentBar').hidden=true;
  canSend();
}
$('discard').onclick=clearAttachment;
attachment.onchange=()=>{
  const file=attachment.files[0];
  if(!file)return clearAttachment();
  if(!file.size||file.size>5*1024*1024){
    $('error').textContent='Выберите непустой файл до 5 МБ';
    return clearAttachment();
  }
  $('error').textContent='';
  $('attachmentBar').hidden=false;
  $('attachmentName').textContent=file.name+' · '+Math.ceil(file.size/1024)+' КБ';
  canSend();
};
function fileMarkup(file){
  return `<button type="button" class="download" data-file="${esc(file.id)}">↓ ${esc(file.name)} · ${Math.ceil(file.size/1024)} КБ</button>`;
}
const blobs=new Map();
async function fileUrl(file){
  if(!blobs.has(file.id)){
    const load=async()=>{
      const res=await fetch(window.API_BASE+url+'/files/'+encodeURIComponent(file.id),
        {headers:{Authorization:'Bearer '+account.token}});
      if(!res.ok)throw Error('Не удалось получить файл');
      return URL.createObjectURL(new Blob([await res.arrayBuffer()],{type:file.type}));
    };
    blobs.set(file.id,load().catch(err=>{blobs.delete(file.id);throw err}));
  }
  return blobs.get(file.id);
}
const thumbnails=new IntersectionObserver(entries=>{
  for(const entry of entries)if(entry.isIntersecting){
    const img=entry.target;
    thumbnails.unobserve(img);
    fileUrl(img.attachment).then(src=>img.src=src).catch(()=>img.remove());
  }
},{root:thread,rootMargin:'150px'});
function hydrateFiles(lines){
  thumbnails.disconnect();
  const files=new Map(lines.filter(m=>m.file).map(m=>[m.file.id,m.file]));
  thread.querySelectorAll('[data-file]').forEach(button=>{
    const file=files.get(button.dataset.file);
    if(file.type.startsWith('image/')){
      const img=document.createElement('img');
      img.className='attachmentPreview';
      img.alt=file.name;
      img.attachment=file;
      img.onerror=()=>img.remove();
      img.onclick=()=>button.click();
      button.before(img);
      thumbnails.observe(img);
    }
    button.onclick=async()=>{
      try{
        const a=document.createElement('a');
        a.href=await fileUrl(file);
        a.download=file.name;
        a.click();
      }catch(e){$('error').textContent=e.message}
    };
  });
}
refresh();
