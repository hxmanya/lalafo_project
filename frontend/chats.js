renderHeader('chats');
let conversations=[];
function showDialogs(){
  const q=$('chatSearch').value.trim().toLowerCase();
  const rows=conversations.filter(({code,room,last})=>
    [code,room.title,room.guestName,room.hostName,last?.text,last?.file?.name].join(' ').toLowerCase().includes(q));
  $('notice').textContent=rows.length?'':q?'Ничего не найдено':'Чаты появятся после первой заявки на бронь.';
  $('items').innerHTML=rows.map(({code,room,status,last,updated})=>{
    const peer=room.readOnly?'История переписки':room.host?room.guestName:room.hostName;
    const preview=last?((room.host===last.host?'Вы: ':'')+(last.file?'📎 '+last.file.name+' ':'')+last.text):'Начать переписку';
    const time=new Date(updated).toLocaleString('ru-RU',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
    return `<a class="dialogRow" href="${route('chat',{code})}">
      <span class="avatar">${esc(Array.from(peer||'Г')[0])}</span>
      <div><time>${esc(time)}</time><b>${esc(peer)}</b>
      <div>${esc(room.title)}</div><div class="muted">${esc(preview)}</div>
      <small>№ ${esc(code)} · ${fmtRange(room.checkIn,room.checkOut)} · ${esc(STATUS_RU[status])}</small></div></a>`;
  }).join('');
}
async function loadDialogs(){
  try{
    if(!document.hidden){
      const rows=await api('/api/chats');
      if(JSON.stringify(rows)!==JSON.stringify(conversations)||!rows.length||$('notice').textContent){
        conversations=rows;
        showDialogs();
      }
    }
  }catch(e){$('notice').textContent=e.message}
  finally{setTimeout(loadDialogs,6000)}
}
$('chatSearch').oninput=showDialogs;
loadDialogs();
