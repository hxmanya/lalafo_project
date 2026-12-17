// Статус заявки: ждёт (таймер) → подтверждено / отклонено / истекло / отменено.
// Страница сама опрашивает сервер каждые 3 секунды — гостю не нужно обновлять.
renderHeader('mine');
const code = getParams().code;
let data = null, poll = null, tick = null, similarShown = false;

async function load() {
  try {
    data = await api('/api/bookings/' + encodeURIComponent(code));
    draw();
    if (data.status !== 'PENDING') { clearInterval(poll); clearInterval(tick); }
    if ((data.status === 'DECLINED' || data.status === 'EXPIRED' || data.status === 'CANCELLED') && !similarShown) showSimilar();
  } catch (e) {
    $('card').innerHTML = `<div class="msg err">${esc(e.message)}</div><p><a class="btn" href="${route('index')}">К поиску</a></p>`;
    clearInterval(poll); clearInterval(tick);
  }
}

function summary() {
  const b = data.booking, l = data.listing.listing;
  return `<div class="summary">
    <div class="row-gap" style="margin:0 0 8px"><div class="card-photo" style="width:64px;min-height:64px;border-radius:10px;background-image:url('${esc(l.photos[0])}')"></div>
      <div><b>${esc(l.title)}</b><div class="muted small">Хозяин: ${esc(l.hostName)}</div><b>${money(b.totalPrice)}</b></div></div>
    <div class="line"><span>Заявка</span><b>№ ${esc(b.id)}</b></div>
    <div class="line"><span>Даты</span><b>${fmtDate(b.checkIn)} → ${fmtDate(b.checkOut)}</b></div>
    <div class="line"><span>Ночей</span><b>${b.nights}</b></div>
    <div class="line"><span>Гости</span><b>${b.guests}</b></div>
    <div class="line"><span>Оплата</span><b>${l.imported?'не требуется (демо)':'при заселении'}</b></div>
    ${b.needDocs ? '<span class="pill blue">📄 Документы для бухгалтерии</span>' : ''}
    ${data.address ? `<div class="line" style="margin-top:8px"><span>📍 Адрес</span><b>${esc(data.address)}<br><a target="_blank" rel="noopener noreferrer" href="https://2gis.kg/bishkek/search/${encodeURIComponent(data.house)}">Открыть в 2ГИС ↗</a></b></div>
      <div class="line"><span>📞 Хозяин</span><b>${esc(data.hostPhone)}</b></div>` : ''}
  </div>`;
}

function draw() {
  const s = data.status, b = data.booking;
  const back = `<a class="btn ghost" href="${route('listing',{id:b.listingId})}">К объявлению</a>`;
  const views = {
    PENDING: () => `
      <div class="status-icon st-pending">⏱</div><h1>Запрос отправлен</h1>
      <p class="muted">Хозяин получил заявку. Мы пришлём уведомление, как только он ответит.</p>
      <div class="banner pending"><div><b>Хозяин ответит в течение часа</b><div class="muted small">Если не ответит — даты освободятся, покажем похожие</div></div>
        <div class="timer" id="timer">${fmtTimer(data.secondsLeft)}</div></div>
      ${summary()}
      <div class="actions"><button class="ghost-pink" id="cancel">Отменить запрос</button></div>`,
    CONFIRMED: () => `
      <div class="status-icon st-ok">✓</div><h1>Бронь подтверждена!</h1>
      <p class="muted">${esc(data.listing.listing.hostName)} ждёт вас ${fmtDate(b.checkIn)} после 14:00</p>
      <div class="banner ok"><b>✓ Даты закрыты за вами</b></div>
      ${summary()}
      <div class="actions"><a class="btn pink" href="tel:${esc((data.hostPhone || '').replace(/\s/g, ''))}">Позвонить</a>${back}</div>`,
    DECLINED: () => `
      <div class="status-icon st-bad">✕</div><h1>Хозяин отклонил запрос</h1>
      <p class="muted">Даты освобождены. Ниже — похожие квартиры, свободные на ваши даты.</p>${summary()}`,
    EXPIRED: () => `
      <div class="status-icon st-bad">!</div><h1>Хозяин не ответил</h1>
      <p class="muted">Прошёл час без ответа — даты освобождены. Ниже — похожие квартиры, свободные на ваши даты.</p>${summary()}`,
    CANCELLED: () => `
      <div class="status-icon st-bad">✕</div><h1>Вы отменили запрос</h1>${summary()}
      <div class="actions">${back}</div>`,
  };
  $('card').innerHTML = views[s]();
  if(data.listing.listing.imported){
    $('card').querySelector('a[href^="tel:"]')?.remove();
    $('card').querySelector('h1').prepend('Демо · ');
    if(s==='CONFIRMED')$('card').querySelector('h1 + p').textContent='Бронь действует только в проекте. Реального заселения нет.';
  }
  const actions=$('card').querySelector('.actions');
  if(actions) actions.insertAdjacentHTML('beforeend',chatLink(code,false,data.ownListing));
  else $('card').insertAdjacentHTML('beforeend','<div class="actions">'+chatLink(code,false,data.ownListing)+'</div>');
  if(data.ownListing){
    $('card').querySelector('a[href^="tel:"]')?.remove();
    const subtitle=$('card').querySelector('h1 + p');
    if(subtitle && s==='CONFIRMED')subtitle.textContent='Бронь оформлена до передачи квартиры в ваш кабинет.';
  }else if(s==='CONFIRMED') reviewForm();
  if(s==='CONFIRMED'&&!data.ownListing){
    const limit=addDays(parseIso(b.checkIn),-2);
    const open=limit>=today();
    actions.insertAdjacentHTML('beforeend',open?'<button class="ghost-pink" id="cancel">Отменить бронь</button>':'');
    actions.insertAdjacentHTML('afterend','<p class="small muted">'+(open?'Отмена доступна до конца дня ':'Срок отмены истёк. Последний день отмены — ')+fmtDate(limit)+' по Бишкеку.</p>');
  }
  if($('cancel'))$('cancel').onclick=cancel;
}

async function cancel() {
  if(data.status==='CONFIRMED'&&!confirm('Отменить подтверждённую бронь? Даты сразу станут доступны другим гостям.'))return;
  try { await api(`/api/bookings/${code}/cancel`, { method: 'POST' }); window.dispatchEvent(new Event('booking-changed')); load(); }
  catch (e) { alert(e.message); }
}

async function showSimilar() {
  similarShown = true;
  const b = data.booking;
  const cards = await api(`/api/bookings/${code}/similar`);
  $('similarTitle').textContent = `Свободны на ${fmtDate(b.checkIn)} – ${fmtDate(b.checkOut)} — похожие рядом`;
  $('similar').innerHTML = cards.length
    ? cards.map(c => cardHtml(c, { checkIn: b.checkIn, checkOut: b.checkOut, guests: b.guests })).join('')
    : '<p class="muted">Похожих свободных пока нет — попробуйте другие даты.</p>';
  $('similarBox').style.display = 'block';
}

if (!code) location.href = route('index');
load();
poll = setInterval(load, 3000);
tick = setInterval(() => {   // плавный таймер между запросами
  if (data && data.status === 'PENDING' && data.secondsLeft > 0) {
    data.secondsLeft--; const t = $('timer'); if (t) t.textContent = fmtTimer(data.secondsLeft);
  }
}, 1000);

async function reviewForm(){
  const url='/api/bookings/'+encodeURIComponent(code)+'/review';
  const b=data.booking,l=data.listing.listing;
  const link=route('listing',{id:l.id})+'#reviews';
  const done=()=>{ $('reviewEntry').innerHTML=`<a class="reviewJump" href="${link}">✓ Отзыв опубликован · Посмотреть отзывы</a>` };
  if($('reviewEntry'))return;
  $('card').insertAdjacentHTML('beforeend','<div id="reviewEntry"></div>');
  try{if(await api(url)){done();return}}catch{$('reviewEntry').textContent='Не удалось проверить отзыв';return}
  const labels=['Выберите оценку','Очень плохо','Плохо','Нормально','Хорошо','Отлично!'];
  const tags={clean:'Чистота',photo:'Как на фото',wifi:'Wi-Fi',desk:'Рабочее место',docs:'Документы',fast:'Быстрый ответ',quiet:'Тихо'};
  $('reviewEntry').innerHTML='<button class="full ghost" id="openReview">Оставить отзыв</button>';
  document.body.insertAdjacentHTML('beforeend',`<dialog id="reviewDialog" aria-labelledby="reviewTitle"><form id="feedback">
    <div class="reviewTop"><button type="button" id="closeReview" aria-label="Закрыть">←</button><h2 id="reviewTitle">Ваш отзыв</h2></div>
    <div class="reviewStay"><img alt="" src="${esc(l.photos[0])}"><div><b>${esc(l.title)}</b><small>${fmtDate(b.checkIn)} – ${fmtDate(b.checkOut)} · бронь подтверждена ✓</small></div></div>
    <fieldset><legend>Оцените проживание</legend><div class="pickStars">${[1,2,3,4,5].map(n=>`<label><input type="radio" name="stars" value="${n}" required aria-label="${n} из 5"><span aria-hidden="true">★</span></label>`).join('')}</div>
    <output id="grade">${labels[0]}</output></fieldset>
    <h3>Что понравилось</h3><div class="reviewTags">${Object.entries(tags).map(([key,title])=>`<label><input type="checkbox" name="tags" value="${key}"><span>${title}</span></label>`).join('')}</div>
    <label for="review">Комментарий</label><div class="reviewText"><textarea id="review" name="text" required maxlength="500" placeholder="Расскажите о проживании"></textarea><output id="length">0/500</output></div>
    <p id="reviewError" role="alert"></p><button class="full" id="publishReview">Опубликовать отзыв</button>
  </form></dialog>`);
  const modal=$('reviewDialog'),form=$('feedback');
  $('openReview').onclick=()=>modal.showModal();
  $('closeReview').onclick=()=>modal.close();
  form.oninput=()=>{
    const score=Number(form.elements.stars.value);
    $('grade').textContent=labels[score];
    $('length').textContent=$('review').value.length+'/500';
    $('review').setCustomValidity($('review').value.trim()?'':'Напишите комментарий');
  };
  form.onsubmit=async e=>{
    e.preventDefault();
    const values=new FormData(form);
    $('publishReview').disabled=true;
    try{
      await sendJson(url,{stars:Number(values.get('stars')),tags:values.getAll('tags'),text:values.get('text').trim()});
      modal.close();modal.remove();done();
    }catch(err){$('reviewError').textContent=err.message;$('publishReview').disabled=false}
  };
}
