renderHeader('mine');
async function load(){
  try{
    const items=await api('/api/mine');
    $('mine').innerHTML=items.map(({booking:b,listing,secondsLeft,ownListing})=>`<article class="box">
      <div class="toolbar"><b>№ ${b.id}</b><span class="st ${b.status}">${STATUS_RU[b.status]} ${secondsLeft?fmtTimer(secondsLeft):''}</span></div>
      <h2>${listing.listing.imported?'Демо · ':''}${esc(listing.listing.title)}</h2>${fmtRange(b.checkIn,b.checkOut)} · ${money(b.totalPrice)}
      <div class="actions"><a class="btn" href="${route('status',{code:b.id})}">Подробнее</a>${chatLink(b.id,false,ownListing)}</div></article>`).join('')||
      '<div class="box">Заявок пока нет. <a class="btn" href="'+route("index")+'">Найти квартиру</a></div>';
  }catch(e){$('error').textContent=e.message}
}
load(); setInterval(load,4000);
