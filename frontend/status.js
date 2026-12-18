// Статус заявки: ждёт (таймер) → подтверждено / отклонено / истекло / отменено.
// Страница сама опрашивает сервер каждые 3 секунды — гостю не нужно обновлять.
renderHeader('mine');
const code = getParams().code;
let data = null, poll = null, tick = null, similarShown = false;

async function load() {
  try {
    data = await api('/api/bookings/' + encodeURIComponent(code));
    if(document.querySelector('.labDialog[open]') && data.status==='AWAITING_PAYMENT')return;
    if(data.status==='AWAITING_PAYMENT' && $('pay')){
      $('timer').textContent=fmtTimer(data.secondsLeft);
      return;
    }
    draw();
    if (!['PENDING','AWAITING_PAYMENT'].includes(data.status)) { clearInterval(poll); clearInterval(tick); }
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
    ${paymentSummary(b,data.settlement)}
    ${b.needDocs ? '<span class="pill blue">📄 Документы для бухгалтерии</span>' : ''}
    ${data.address ? `<div class="line" style="margin-top:8px"><span>📍 Адрес</span><b>${esc(data.address)}<br><a target="_blank" rel="noopener noreferrer" href="https://2gis.kg/bishkek/search/${encodeURIComponent(data.house)}">Открыть в 2ГИС ↗</a></b></div>
      <div class="line"><span>📞 Хозяин</span><b>${esc(data.hostPhone)}</b></div>` : ''}
  </div>`;
}

function draw() {
  document.getElementById('reviewDialog')?.remove();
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
    AWAITING_PAYMENT: () => `<h1>Заявка одобрена</h1><p>Внесите предоплату за <b id="timer">${fmtTimer(data.secondsLeft)}</b></p>${summary()}<div class="actions"><button id="cancel" class="grey">Отменить запрос</button></div>`,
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
      <div class="status-icon st-bad">!</div><h1>Срок заявки истёк</h1>
      <p class="muted">Даты освобождены. Ниже — похожие квартиры, свободные на ваши даты.</p>${summary()}`,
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
  $('card').insertAdjacentHTML('beforeend',paymentPanel());
  if($('pay'))$('pay').onclick=()=>bankDialog(false);
  if($('arrive'))$('arrive').onclick=()=>{if(confirm('Смоделировать заселение? После этого отмена невозможна.'))operate('arrive')};
  if($('problem'))$('problem').onclick=()=>bankDialog(true);
  if($('resolve'))$('resolve').onclick=()=>operate('dispute',{resolve:true});
  if($('cancel'))$('cancel').onclick=cancel;
}

async function cancel() {
  if(data.status==='CONFIRMED'&&!confirm('Отменить бронь? '+(data.settlement.amount?money(data.settlement.amount)+(addDays(parseIso(data.booking.checkIn),-2)<today()?' получит хозяин.':' вернётся вам.'):'Даты освободятся.')))return;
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
  if (data && ['PENDING','AWAITING_PAYMENT'].includes(data.status) && data.secondsLeft > 0) {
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
function paymentSummary(b,p){
  const limit=fmtDate(addDays(parseIso(b.checkIn),-2));
  if(!p.amount)return '<div class="line"><span>При заселении</span><b>'+money(b.totalPrice)+'</b></div>';
  return `<div class="line"><span>Предоплата · ${p.percent}%</span><b>${money(p.amount)}</b></div>
    <div class="line"><span>Остаток при заселении</span><b>${money(b.totalPrice-p.amount)}</b></div>
    <p class="small muted">Бесплатная отмена по ${limit} включительно (Бишкек). Позднее внесённая предоплата достанется хозяину.</p>`;
}

function paymentPanel(){
  const {settlement:p,status,booking:b}=data;
  const late=addDays(parseIso(b.checkIn),-2)<today();
  if(status==='AWAITING_PAYMENT'){
    return `<section class="safe"><b>✓ Безопасная оплата · демо</b><p>Банк-партнёр удержит ${money(p.amount)} до заселения. Реальных списаний нет.</p></section>
      <h3>Способ оплаты</h3>
      ${['ELQR','Банковская карта','Электронный кошелёк'].map((name,i)=>`<label class="method"><input type="radio" name="method" value="${name}" ${i?'':'checked'}>${name}</label>`).join('')}
      <ol class="flow"><li>Вы вносите ${money(p.amount)}</li><li>Банк резервирует предоплату</li><li>Вы подтверждаете заселение</li><li>Хозяин получает резерв</li></ol>
      <button class="full" id="pay">Внести ${money(p.amount)} · демо</button>`;
  }
  const labels={HELD:'Удерживается банком',RELEASED:'Перечислено хозяину',REFUNDED:'Возвращено гостю',FORFEITED:'Хозяину за позднюю отмену',DISPUTED:'Спор открыт · выплата заморожена'};
  let html=p.amount && labels[p.state]?`<section class="safe"><small>Демо · ${labels[p.state]}</small><h2>${money(p.amount)}</h2></section>`:'';
  if(status!=='CONFIRMED'||data.ownListing)return html;
  if(p.arrived)return html+'<p>Заселение подтверждено</p>';
  if(p.state==='DISPUTED')return html+'<button id="resolve">Демо · поддержка одобрила возврат</button>';
  return html+`<div class="actions"><button id="arrive">Демо · я заселился, всё в порядке</button>
    ${p.amount?'<button class="ghost-pink" id="problem">Проблема с квартирой</button>':''}
    ${!late||p.amount?'<button class="grey" id="cancel">Отменить бронь</button>':'Срок бесплатной отмены истёк'}</div>`;
}

function bankDialog(problem){
  const dialog=document.createElement('dialog');
  dialog.className='labDialog';
  const method=document.querySelector('[name=method]:checked')?.value;
  dialog.innerHTML=`<form><h2>${problem?'Проблема с квартирой':esc(method)+' · симулятор банка'}</h2>
    <div class="safe">${money(data.settlement.amount)} · ${problem?'Выплата будет заморожена':'Без реальных переводов'}</div>
    ${problem?`<select name="issue"><option>Не могу попасть в квартиру</option><option>Квартира не как на фото</option><option>Грязно или небезопасно</option><option>Другое</option></select>
    <textarea maxlength="400" name="reason" placeholder="Опишите проблему"></textarea><p>Описание появится в чате брони. Фото можно приложить там же.</p>`:
    method==='ELQR'?'<canvas width="165" height="165"></canvas><p>Макет QR-кода. Сканировать не нужно.</p>':'<p>Реквизиты не требуются. Подтвердите тестовый платёж.</p>'}
    <div class="actions"><button>${problem?'Открыть спор':'Подтвердить в демо-банке'}</button><button type="button" class="grey">Назад</button></div></form>`;
  document.body.append(dialog);
  const ctx=dialog.querySelector('canvas')?.getContext('2d');
  if(ctx){
    ctx.fillStyle='#111933';
    for(let i=0;i<1089;i++)if(Math.sin(i*71)>0)ctx.fillRect(i%33*5,Math.floor(i/33)*5,5,5);
    ctx.fillStyle='white';ctx.fillRect(37,67,91,30);ctx.fillStyle='#29854a';ctx.font='bold 16px sans-serif';ctx.fillText('ДЕМО',57,88);
  }
  dialog.querySelector('[type=button]').onclick=()=>dialog.close();
  dialog.onclose=()=>dialog.remove();
  dialog.querySelector('form').onsubmit=e=>{
    e.preventDefault();
    const form=e.target;
    dialog.close();
    if(problem)operate('dispute',{reason:form.issue.value+' · '+form.reason.value});
    else operate('hold');
  };
  dialog.showModal();
}
async function operate(action,body={}){
  try{
    await sendJson('/api/bookings/'+code+'/'+action,body);
    window.dispatchEvent(new Event('booking-changed'));
  }catch(e){alert(e.message)}
  await load();
}
