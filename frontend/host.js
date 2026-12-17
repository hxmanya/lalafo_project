renderHeader('host');

const st = { listings: [], id: Number(getParams().id || 1), view: null, days: new Map(), first: null, last: null, bookings: [] };
const t0 = today();
st.view = new Date(t0.getFullYear(), t0.getMonth(), 1);

const note = (el, text, ok) => { $(el).innerHTML = text ? `<div class="msg ${ok ? 'ok' : 'err'}">${esc(text)}</div>` : ''; };

let entries = [];
let changing = false;
const selected = () => entries.find(a => a.listing.id===st.id);

function renderControls(){
  const entry=selected();
  if(!entry)return;
  $('edit').href=route('edit',{id:st.id});
  $('visibility').hidden=!entry.home.place;
  $('visibility').textContent=entry.visible?'Скрыть':'Опубликовать';
  $('visibility').disabled=changing || (entry.visible && entry.reserved);
  $('removeListing').disabled=changing || entry.reserved;
  $('listing').disabled=changing;
  $('availability').textContent=entry.reserved
    ? 'Есть заявка в ожидании или действующая бронь. Скрытие и удаление доступны после освобождения дат.'
    : !entry.home.place ? 'Нет точного адреса. Добавьте дом в редакторе для публикации.'
    : entry.visible ? 'Опубликовано. Скрытое объявление можно вернуть в поиск в любой момент.'
    : 'Скрыто вами. Квартира не отображается в поиске и на карте.';
  document.querySelector('.listing-grid aside').hidden=!entry.visible;
}

async function changePublication(remove=false){
  if(changing || !selected())return;
  const id=st.id;
  const publish=!selected().visible;
  changing=true;
  renderControls();
  note('actionError','');
  try{
    const base='/api/host/listings/'+id;
    await api(remove?base:base+'/visibility?visible='+publish,{method:remove?'DELETE':'PUT'});
    sessionStorage.setItem('listingFeedback',remove?'Объявление удалено':publish?'Объявление опубликовано':'Объявление скрыто');
    location.replace(route('host',remove?{}:{id}));
  }catch(e){
    changing=false;
    renderControls();
    note('actionError',e.message);
  }
}
$('visibility').onclick=()=>changePublication();
$('removeListing').onclick=()=>{
  $('deleteTitle').textContent=selected().listing.title;
  $('deleteDialog').showModal();
};
$('keepListing').onclick=()=>$('deleteDialog').close();
$('confirmDelete').onclick=()=>{
  $('deleteDialog').close();
  changePublication(true);
};

async function init() {
  entries=await api('/api/host/listings');
  const feedback=sessionStorage.getItem('listingFeedback');
  sessionStorage.removeItem('listingFeedback');
  if(feedback)note('notices',feedback,true);
  const missing=entries.filter(a=>!a.home.place);
  for(const a of missing){
    $('notices').insertAdjacentHTML('beforeend',`<p class="note">«${esc(a.listing.title)}» скрыто. Укажите точный адрес. <a href="${route('edit',{id:a.listing.id})}"><b>Добавить адрес →</b></a></p>`);
  }
  st.listings=entries.map(a=>a.listing);
  const oldCode=getParams().booking;
  if(oldCode && !selected()){
    const past=(await api('/api/mine?host=true')).find(v=>v.id===oldCode && v.booking.listingId===st.id);
    if(past){
      const b=past.booking;
      $('notices').insertAdjacentHTML('beforeend',`<section class="box"><h2>Заявка № ${esc(b.id)} · Объявление удалено</h2>
        <p>${esc(past.listing.listing.title)} · ${fmtRange(b.checkIn,b.checkOut)} · ${money(b.totalPrice)}</p>
        <p>${esc(STATUS_RU[b.status])}</p>${chatLink(b.id,true,past.ownListing)}</section>`);
    }
  }
  if(!entries.length){
    document.querySelector('.listing-grid').hidden=true;
    $('pending').innerHTML='<div class="box empty-state"><h2>У вас пока нет объявлений</h2><span class="muted">Нажмите «Новое объявление», чтобы добавить квартиру.</span></div>';
    return;
  }
  $('management').hidden=false;
  if(!selected())st.id=entries[0].listing.id;
  $('listing').innerHTML=entries.map(a=>`<option value="${a.listing.id}">${a.visible?'':a.home.place?'Скрыто · ':'Без адреса · '}#${a.listing.id} · ${esc(a.listing.title)}</option>`).join('');
  $('listing').value=st.id;
  if(entries.length>30){
    const search=document.createElement('input');
    search.type='search';
    search.placeholder='Поиск квартиры по номеру, названию или району';
    search.setAttribute('aria-label',search.placeholder);
    const options=Array.from($('listing').options);
    search.oninput=()=>{
      const q=search.value.toLowerCase().trim();
      for(const [i,option] of options.entries()){
        option.hidden=!option.textContent.toLowerCase().includes(q)&&
          !entries[i].listing.district.toLowerCase().includes(q);
      }
    };
    $('listing').before(search);
  }
  await refresh();
  document.querySelector(".focusRequest")?.scrollIntoView({block:"center"});
  setInterval(async()=>{
    try{await loadBookings();await loadCalendar()}
    catch(e){note('actionError',e.message)}
  },5000);
  setInterval(tickTimers, 1000);
}

async function refresh() {
  renderControls();
  const l=st.listings.find(x=>x.id===st.id);
  $('wd').value=l.weekdayPrice; $('we').value=l.weekendPrice;
  await Promise.all([loadBookings(), loadCalendar()]);
}

async function loadBookings() {
  const items=await api('/api/mine?host=true');
  $('pending').innerHTML=items.filter(v=>v.status==='PENDING').map(v=>`<a class="pill blue" href="${route('host',{id:v.booking.listingId})}">Новая заявка · ${esc(v.listing.listing.title)}</a>`).join('');
  st.bookings=items.map(v=>({...v.booking,ownListing:v.ownListing})).filter(b=>b.listingId===st.id);
  const date=iso(today());
  selected().reserved=st.bookings.some(b=>["PENDING","CONFIRMED"].includes(b.status)&&b.checkOut>date);
  renderControls();
  const now = Date.now();
  $('requests').innerHTML = st.bookings.length ? st.bookings.map(b => {
    const left = Math.max(0, Math.round((new Date(b.expiresAt).getTime() - now) / 1000));
    return `<div class="req ${b.id===getParams().booking?"focusRequest":""} ${b.status === 'PENDING' ? 'pending' : ''}">
      <div class="req-head"><b>№ ${esc(b.id)} · ${esc(b.guestName)}</b><span class="st ${b.status}">${STATUS_RU[b.status]}</span></div>
      <div class="small" style="margin:6px 0">${fmtDate(b.checkIn, true)} → ${fmtDate(b.checkOut, true)} · ${b.nights} ${nightsWord(b.nights)} · ${b.guests} гост. · <b>${money(b.totalPrice)}</b></div>
      <div class="small muted">${b.ownListing?"Бронь до передачи квартиры":b.status==="CONFIRMED"?"📞 "+esc(b.guestPhone):"Связь в чате"}${b.needDocs ? ' · 📄 нужны документы' : ''}</div>
      ${chatLink(b.id,true,b.ownListing)}
      ${b.comment ? `<div class="small" style="margin-top:4px">💬 ${esc(b.comment)}</div>` : ''}
      ${b.status === 'PENDING' ? `
        <div class="actions"><button class="small" data-act="confirm" data-id="${esc(b.id)}">✓ Подтвердить</button>
          <button class="small grey" data-act="decline" data-id="${esc(b.id)}">✕ Отклонить</button></div>
        <div class="small muted" style="margin-top:6px">Ответьте за <b class="htimer" data-exp="${esc(b.expiresAt)}">${fmtTimer(left)}</b>, иначе даты освободятся</div>` : ''}
    </div>`;
  }).join('') : '<p class="muted">Заявок пока нет. Здесь появятся запросы гостей.</p>';
  $('requests').querySelectorAll('button[data-act]').forEach(btn => btn.onclick = () => decide(btn.dataset.id, btn.dataset.act));
}

function tickTimers() {
  document.querySelectorAll('.htimer').forEach(el => {
    el.textContent = fmtTimer(Math.max(0, Math.round((new Date(el.dataset.exp).getTime() - Date.now()) / 1000)));
  });
}

async function decide(id, act) {
  try { await api(`/api/host/bookings/${id}/${act}`, { method: 'POST' }); window.dispatchEvent(new Event('booking-changed')); await refresh(); }
  catch (e) { alert(e.message); await refresh(); }
}

async function loadCalendar() {
  if(!selected()?.visible)return;
  const requestedId=st.id;
  const from = st.view, to = new Date(from.getFullYear(), from.getMonth() + 1, 1);
  const days = await api(`/api/listings/${st.id}/calendar?from=${iso(from)}&to=${iso(to)}`);
  if(st.id!==requestedId)return;
  st.days = new Map(days.map(d => [d.date, d]));
  drawCal();
}

function drawCal() {
  // для хозяина выделяем ночи включительно: first..last
  const endExclusive = st.first ? iso(addDays(parseIso(st.last||st.first), 1)) : null;
  renderMonth($('m1'), { year: st.view.getFullYear(), month: st.view.getMonth(), days: st.days,
    start: st.first, end: st.last ? st.last : null, onPick: pick });
  const ready = !!st.first;
  $('block').disabled = $('unblock').disabled = !ready;
  $('range').textContent = ready ? `Ночи ${fmtDate(st.first)} – ${fmtDate(st.last||st.first)} (выезд ${fmtDate(endExclusive)})`
    : st.first ? 'Теперь выберите последнюю ночь' : 'Выберите первую ночь';
}

function pick(date) {
  note('calMsg', '');
  if (!st.first || st.last || date < st.first) { st.first = date; st.last = null; }
  else st.last = date;
  drawCal();
}

async function change(kind) {
  const from = st.first, to = iso(addDays(parseIso(st.last||st.first), 1)); // to не включается
  try {
    if (kind === 'block') await api(`/api/host/listings/${st.id}/block`, { method: 'POST', body: JSON.stringify({ from, to }) });
    else await api(`/api/host/listings/${st.id}/block?from=${from}&to=${to}`, { method: 'DELETE' });
    note('calMsg', kind === 'block' ? 'Даты закрыты — гости их не выберут' : 'Даты открыты (кроме занятых заявками)', true);
    st.first = st.last = null;
    await loadCalendar();
  } catch (e) { note('calMsg', e.message); }
}

async function savePrices() {
  try {
    const l = await api(`/api/host/listings/${st.id}/prices`, { method: 'PUT',
      body: JSON.stringify({ weekdayPrice: Number($('wd').value), weekendPrice: Number($('we').value) }) });
    st.listings = st.listings.map(x => x.id === l.id ? l : x);
    note('priceMsg', 'Цены обновлены — гости уже видят новый итог', true);
    await loadCalendar();
  } catch (e) { note('priceMsg', e.message); }
}

$('listing').onchange = e => { note("actionError",""); st.id = Number(e.target.value); st.first = st.last = null; history.replaceState(null, '', route('host',{id:st.id})); refresh(); };
$('prev').onclick = () => { const p = new Date(st.view.getFullYear(), st.view.getMonth() - 1, 1); if (p >= new Date(t0.getFullYear(), t0.getMonth(), 1)) { st.view = p; loadCalendar(); } };
$('next').onclick = () => { st.view = new Date(st.view.getFullYear(), st.view.getMonth() + 1, 1); loadCalendar(); };
$('block').onclick = () => change('block');
$('unblock').onclick = () => change('unblock');
$('savePrices').onclick = savePrices;
init().catch(e => { $('requests').innerHTML = `<div class="msg err">${esc(e.message)}</div>`; });
