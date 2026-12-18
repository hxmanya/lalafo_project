// Страница объявления: календарь с ценой под каждой датой, выбор дат, итог, переход к заявке.
renderHeader('guest');

const p = getParams();
const st = {
  listing: null,
  checkIn: p.checkIn || null, checkOut: p.checkOut || null,
  view: p.checkIn ? parseIso(p.checkIn) : today(), // первый показанный месяц
  days: new Map(), quote: null,
};
st.view = new Date(st.view.getFullYear(), st.view.getMonth(), 1);

function msg(text, ok) { $('calError').textContent=text; $('msg').innerHTML = text ? `<div class="msg ${ok ? 'ok' : 'err'}">${esc(text)}</div>` : ''; }

async function init() {
  if (!p.id) { location.href = route('index'); return; }
  const l = st.listing = await api('/api/listings/' + p.id);
  document.title = l.title + ' | Lalafo';
  $('back').href = route('index',{ checkIn: st.checkIn, checkOut: st.checkOut, guests: p.guests });
  $('photos').classList.toggle('single',l.photos.length===1);
  $('photos').innerHTML = l.photos.map(u => `<div style="background-image:url('${esc(u)}')"></div>`).join('');
  $('price').innerHTML = `${l.weekdayPrice.toLocaleString('ru-RU')} сом <span class="muted small">/ сутки · выходные ${l.weekendPrice.toLocaleString('ru-RU')}</span>`;
  $('title').textContent = l.title;
  $('savePlace').innerHTML=favoriteButton(l.id,true);
  $('tags').innerHTML = `<span class="pill ok">⚡ Бронь онлайн</span>`
    + (l.docsForAccounting ? '<span class="pill blue">📄 Документы для бухгалтерии</span>' : '')
    + (l.workspace ? '<span class="pill">💻 Рабочее место</span>' : '')
    + `<span class="pill">до ${l.maxGuests} гостей</span>`;
  $('host').innerHTML = `<span class="avatar">${esc(l.hostName.slice(0,1))}</span><div><b>${esc(l.hostName)} · арендодатель</b><div class="small" style="color:var(--green-dark)">✓ Отвечает в течение 1 часа</div></div><span class="muted small">Телефон и адрес — после подтверждения</span>`;
  $('near').innerHTML = `<div>📍 <b>${String(l.distanceKm).replace('.', ',')} км до центра</b><div class="muted small">${l.walkMinutes} мин пешком · ${esc(l.district)}</div></div>`;
  if(l.imported){
    const src=l.imported;
    $('host').textContent='Демо-арендодатель · заявки обрабатываются на этом сайте';
    $('locationHint').textContent=src.area==='city'?'Общая точка Бишкека. Адрес не указан.':
      src.area==='district'?'Примерное расположение в районе':'Примерное расположение';
    const notes=['Демо-бронирование. Реального заселения и оплаты нет.'];
    if(src.archived)notes.push('Исходное объявление снято с публикации.');
    if(src.estimatedPrice)notes.push('Установлен демонстрационный тариф.');
    if(src.estimatedGuests)notes.push('Вместимость указана для демонстрации.');
    document.querySelector('aside .note').textContent=notes.join(' ');
  }
  showProfile(l);
  $('sidePrice').textContent = l.weekdayPrice.toLocaleString('ru-RU') + ' сом';
  $('sideSub').textContent = '/ сутки, выходные ' + l.weekendPrice.toLocaleString('ru-RU');
  $('guests').innerHTML = Array.from({ length: l.maxGuests }, (_, i) =>
    `<option value="${i + 1}">${i + 1} ${i === 0 ? 'гость' : (i < 4 ? 'гостя' : 'гостей')}</option>`).join('');
  $('guests').value = Math.min(Number(p.guests || 1), l.maxGuests);
  loadReviews(l.id);
  await loadCalendar();
  if (st.checkIn && st.checkOut) await loadQuote();
}

async function loadCalendar() {
  const from = st.view, to = new Date(from.getFullYear(), from.getMonth() + 2, 1);
  const days = await api(`/api/listings/${p.id}/calendar?from=${iso(from)}&to=${iso(to)}`);
  if(from!==st.view)return;
  st.days = new Map(days.map(d => [d.date, d]));
  draw();
}

function draw() {
  const a = st.view, b = new Date(a.getFullYear(), a.getMonth() + 1, 1);
  const opts = { days: st.days, start: st.checkIn, end: st.checkOut, onPick: pick };
  renderMonth($('m1'), { ...opts, year: a.getFullYear(), month: a.getMonth() });
  renderMonth($('m2'), { ...opts, year: b.getFullYear(), month: b.getMonth() });
  $('step').textContent=st.checkIn&&!st.checkOut?'Выберите выезд':'Выберите заезд';
  $('prev').disabled=a<=new Date(today().getFullYear(),today().getMonth(),1);
  placeCalendar();
  $('inLbl').textContent = st.checkIn ? fmtDate(st.checkIn) : 'Выберите даты';
  $('outLbl').textContent = st.checkOut ? ' — '+fmtDate(st.checkOut) : '';
  drawQuote();
}

async function pick(date) {
  msg('');
  const info = st.days.get(date);
  if(!info)return;
  if (!st.checkIn || st.checkOut || date <= st.checkIn) {
    // первый клик — заезд (ночь должна быть свободна)
    if (info && info.busy) return msg('Эта ночь занята — выберите другую дату заезда');
    st.checkIn = date; st.checkOut = null; st.quote = null;
    draw();
  } else {
    st.checkOut = date; // выезд может быть в занятый день: эта ночь не входит в бронь
    await loadQuote();
    if(st.quote?.available)$('calendar').hidePopover();
  }
  history.replaceState(null, '', '?' + qs({ ui:UI, id: p.id, checkIn: st.checkIn, checkOut: st.checkOut, guests: $('guests').value }));
}

async function loadQuote() {
  const {checkIn,checkOut}=st;
  try {
    const result = await api(`/api/listings/${p.id}/quote?checkIn=${st.checkIn}&checkOut=${st.checkOut}`);
    if(checkIn!==st.checkIn||checkOut!==st.checkOut)return;
    st.quote=result;
    if (!st.quote.available) msg('Часть ночей в этом периоде занята — выберите другие даты');
  } catch (e) { if(checkIn!==st.checkIn||checkOut!==st.checkOut)return; msg(e.message); st.checkOut = null; st.quote = null; }
  draw();
}

function drawQuote() {
  const q = st.quote, btn = $('go');
  if (!q) {
    $('breakdown').innerHTML = st.checkIn ? '<p class="muted small">Теперь выберите дату выезда</p>' : '';
    btn.disabled = true; btn.textContent = 'Выберите даты';
    $('mTotal').textContent = st.checkIn ? 'Заезд ' + fmtDate(st.checkIn) : 'Выберите даты';
    $('mSub').textContent = st.checkIn ? 'теперь дату выезда' : 'Заезд и выезд';
    $('mGo').disabled = true;
    return;
  }
  // группируем: «2 500 × 2 ночи (будни)», «3 000 × 1 ночь (выходные)»
  const groups = {};
  q.breakdown.forEach(n => {
    const k = n.price + '|' + n.weekend;
    groups[k] = groups[k] || { price: n.price, weekend: n.weekend, count: 0 };
    groups[k].count++;
  });
  $('breakdown').innerHTML = Object.values(groups).map(g =>
    `<div><span>${g.price.toLocaleString('ru-RU')} × ${g.count} ${nightsWord(g.count)} (${g.weekend ? 'пт–сб' : 'будни'})</span><span>${money(g.price * g.count)}</span></div>`
  ).join('') + `<div class="total"><span>Итого за ${q.nights} ${nightsWord(q.nights)}</span><span>${money(q.total)}</span></div>`;
  $('breakdown').insertAdjacentHTML('beforeend',quoteTerms(q));
  btn.disabled = !q.available;
  btn.textContent = q.available ? 'Запросить бронь' : 'Даты заняты';
  $('mTotal').textContent = money(q.total);
  $('mSub').textContent = `${q.nights} ${nightsWord(q.nights)} · ${fmtDate(st.checkIn)} – ${fmtDate(st.checkOut)}`;
  $('mGo').disabled = !q.available;
}

$('go').onclick = () => {
  location.href = route('book',{ id: p.id, checkIn: st.checkIn, checkOut: st.checkOut, guests: $('guests').value });
};
$('mGo').onclick = () => $('go').click();
$('guests').onchange = () => history.replaceState(null, '', '?' + qs({ ui:UI, id: p.id, checkIn: st.checkIn, checkOut: st.checkOut, guests: $('guests').value }));
$('prev').onclick = () => {
  const t = today(), min = new Date(t.getFullYear(), t.getMonth(), 1);
  const prev = new Date(st.view.getFullYear(), st.view.getMonth() - 1, 1);
  if (prev >= min) { st.view = prev; loadCalendar(); }
};
$('next').onclick = () => { st.view = new Date(st.view.getFullYear(), st.view.getMonth() + 1, 1); loadCalendar(); };

init().catch(e => msg(e.message));

function reviewStars(score){
  const filled=Math.round(score);
  return `<span class="ratingStars" role="img" aria-label="${score.toFixed(1)} из 5">${'★'.repeat(filled)}<span>${'★'.repeat(5-filled)}</span></span>`;
}
async function loadReviews(id){
  const panel=$('reviews');
  panel.innerHTML='<h2 id="reviewsHeading">Отзывы гостей</h2>';
  try{
    const items=await api('/api/listings/'+id+'/reviews');
    const n=items.length;
    const word=new Intl.PluralRules('ru').select(n);
    const count=n+' '+({one:'отзыв',few:'отзыва',many:'отзывов'}[word]||'отзывов');
    const mean=rows=>rows.reduce((sum,r)=>sum+r.stars,0)/rows.length;
    const avg=n?mean(items):0;
    $('reviewJump').textContent=n?'★ '+avg.toFixed(1)+' · '+count:'Отзывы гостей';
    const topics=[['Чистота','clean'],['Соответствие фото','photo'],['Wi-Fi и рабочее место','wifi','desk'],['Документы для бухгалтерии','docs']];
    const bars=topics.map(([label,...keys])=>{
      const rows=items.filter(r=>keys.some(k=>r.tags.includes(k)));
      const score=rows.length?mean(rows):0;
      return `<div class="reviewMetric" title="Средняя оценка отзывов, в которых гости отметили этот пункт"><span>${label}</span><i><i style="width:${score*20}%"></i></i><b>${score?score.toFixed(1).replace('.',','):'—'}</b></div>`;
    }).join('');
    const cards=items.map(r=>{
      const month=new Intl.DateTimeFormat('ru',{month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(r.month+'-01T00:00:00Z')).replace(/\s*г\.$/,'');
      return `<article class="guestReview"><div class="reviewBy"><span class="avatar">${esc(Array.from(r.name)[0].toUpperCase())}</span>
      <div><b>${esc(r.name)}</b><small>${month} · ${r.nights} ${nightsWord(r.nights)}</small></div>${reviewStars(r.stars)}</div>
      <span class="verifiedStay">✓ Бронь подтверждена через Lalafo</span><p>${esc(r.text)}</p></article>`;
    }).join('');
    panel.insertAdjacentHTML('beforeend',`<div class="reviewGrid"><div><div class="reviewScore"><strong>${n?avg.toFixed(1):'—'}</strong>
      <div>${reviewStars(avg)}<small>${count} · только после брони</small></div></div>${bars}</div>
      <div class="reviewInfo"><span aria-hidden="true">ⓘ</span><div>Отзывы оставляют только гости с подтверждённой бронью на Lalafo.<br>Одна бронь — один отзыв.</div></div></div>
      ${cards||'<p class="reviewEmpty">У этой квартиры пока нет отзывов.</p>'}`);
    if(!n){panel.querySelector('.reviewGrid').remove();$('reviewsHeading').textContent='Отзывы'}
    panel.querySelector('.reviewEmpty')?.remove();
    panel.insertAdjacentHTML('beforeend',sampleReviews(id));
    if(!n)$('reviewJump').textContent='Отзывы · 3 примера';
    if(location.hash==='#reviews')panel.scrollIntoView();
  }catch{panel.insertAdjacentHTML('beforeend','<p>Не удалось загрузить отзывы. Обновите страницу.</p>')}
}

function showProfile(l){
  const profile=l.profile||{};
  const chips=[...l.amenities];
  if(profile.children)chips.push('Можно с детьми');
  $('amen').innerHTML=chips.map(a=>'<span>✓ '+esc(a)+'</span>').join('');
  $('profile').innerHTML=Object.entries(profileGroups).map(([title,rows])=>{
    const facts=title==='О квартире'?[['Количество комнат',l.rooms||null]]:
      [['Максимум гостей',l.maxGuests],['Отчётные документы',l.docsForAccounting]];
    for(const [key,label] of rows)facts.push([label,profile[key]]);
    return '<h2>'+title+'</h2><dl>'+facts.filter(([,v])=>v!=null&&v!=='').map(([label,v])=>{
      const value=typeof v==='boolean'?(v?'Да':'Нет'):String(v);
      return '<div><dt>'+label+'</dt><dd>'+esc(value)+'</dd></div>';
    }).join('')+'</dl>';
  }).join('');
  showMap(l.id);
}

async function showMap(id){
  try{
    const point=(await api('/api/points'))[id];
    if(!point)throw Error();
    const map=L.map('homeMap',{scrollWheelZoom:false,maxZoom:17}).setView(point,15);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{
      attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
    }).addTo(map);
    L.circle(point,{radius:350,color:'#009d62',fillOpacity:.17,weight:2}).addTo(map);
  }catch{
    $('homeMap').hidden=true;
    $('locationHint').textContent='Карта недоступна.';
  }
}

function placeCalendar(){
  const panel=$('calendar');
  if(!panel.matches(':popover-open'))return;
  const rect=$('dates').getBoundingClientRect();
  const top=Math.max(10,Math.min(rect.bottom+6,innerHeight-panel.offsetHeight-10));
  panel.style.top=top+'px';
  panel.style.left=Math.max(10,Math.min(rect.right,innerWidth-10)-panel.offsetWidth)+'px';
}
$('calendar').ontoggle=placeCalendar;
window.addEventListener('resize',placeCalendar);
window.addEventListener('scroll',placeCalendar,{passive:true});
$('resetDates').onclick=()=>{
  st.checkIn=st.checkOut=st.quote=null;
  msg('');
  draw();
  $('guests').onchange();
};
$('mTotal').parentElement.onclick=()=>{
  $('dates').scrollIntoView({block:'center'});
  $('calendar').showPopover();
};

function sampleReviews(id){
  const examples=[
    ['Айдана',5,'Приехали вечером. Хозяин заранее написал, где забрать ключи, и мы быстро заселились.'],
    ['Тимур',4,'В комнате чисто, постель свежая. С открытым окном утром слышно улицу.'],
    ['Алина',5,'Провели здесь выходные. До остановки дошли за несколько минут, рядом нашли хорошее кафе.'],
    ['Нурбек',5,'Сразу узнал дом по фотографии. В квартире всё было готово к нашему приезду.'],
    ['Дарья',4,'Удобно остановиться на пару ночей. На кухне хватило посуды для завтрака, только штопор не нашли.'],
    ['Арсен',5,'Задержались в дороге почти на час. Написал хозяину в чат и без проблем договорился о позднем заезде.'],
    ['София',4,'Спать было удобно. Для чтения вечером хотелось бы светильник у кровати.'],
    ['Бакыт',5,'Остановился на время командировки. Вечером спокойно поработал, а утром быстро добрался до встречи.'],
    ['Элина',5,'Ездили вдвоём на три дня. Понравилось, что в прихожей много места для чемоданов.'],
    ['Максим',4,'Всё аккуратно, в ванной были полотенца. В первый раз не сразу нашли нужный подъезд.'],
    ['Асел',5,'Заселились вовремя. Хозяин подсказал, где рядом купить продукты, и быстро отвечал на вопросы.'],
    ['Илья',5,'Уезжали рано утром. Заранее уточнили порядок выезда и успели на автобус без спешки.']
  ];
  const cards=[0,1,2].map(i=>{
    const [name,stars,text]=examples[(id+i*(id%2?5:7))%examples.length];
    return `<article class="guestReview"><div class="reviewBy"><span class="avatar">${name[0]}</span>
      <div><b>${name}</b><small>Демо-отзыв</small></div>${reviewStars(stars)}</div><p>${text}</p></article>`;
  });
  return '<section class="demoReviews"><h3>Примеры отзывов</h3><div class="muted small">Вымышленные примеры для демонстрации. В рейтинг не входят.</div>'+cards.join('')+'</section>';
}
