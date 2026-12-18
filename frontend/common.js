// Общие функции для всех страниц: запросы к API, даты, деньги, календарь, карточка.

const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
const MONTHS_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const DOW = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const DOW_SHORT = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];

const $ = id => document.getElementById(id);

/** Запрос к API. При ошибке бросает Error с текстом от сервера ("Эти даты уже заняты"). */
function apiUrl(path){
  return window.API_BASE + (account?.demo ? path.replace(/^\/api\//,'/api/trial/') : path);
}
function authHeaders(){
  if(account?.demo)return {'X-Demo-Role':account.demo};
  return account ? {Authorization:'Bearer '+account.token} : {};
}
async function api(path, options = {}) {
  let res;
  try {
    res = await fetch(apiUrl(path), { headers: { ...(options.body instanceof FormData?{}:{'Content-Type':'application/json'}), ...authHeaders() }, ...options });
  } catch (e) {
    throw new Error('Сервер недоступен. Запущен ли бэкенд? (' + window.API_BASE + ')');
  }
  if (res.status===401 && account && !path.includes('/auth/')) signIn();
  if (!res.ok) {
    let text = 'Ошибка ' + res.status;
    try { const j = await res.json(); text = j.message || j.error || text; } catch (_) {}
    throw new Error(text);
  }
  const body=await res.text(); return body?JSON.parse(body):null;
}

// ---------- даты ----------
function iso(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function parseIso(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }
function addDays(d, n) { const r = new Date(d); r.setDate(r.getDate() + n); return r; }
function today() { return parseIso(new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Bishkek'}).format(new Date())); }
/** "20 янв" / "ср, 20 января" */
function fmtDate(s, withDow = false) {
  const d = typeof s === 'string' ? parseIso(s) : s;
  const base = `${d.getDate()} ${MONTHS_GEN[d.getMonth()]}`;
  return withDow ? `${DOW_SHORT[d.getDay()]}, ${base}` : base;
}
function fmtRange(a, b) { return `${fmtDate(a, true)} → ${fmtDate(b, true)}`; }
function nightsWord(n) {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return 'ночь';
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return 'ночи';
  return 'ночей';
}
function money(n) { return Number(n).toLocaleString('ru-RU').replace(/,/g, ' ') + ' сом'; }

/** Экранирование, чтобы имя гостя вроде <img onerror=...> не выполнилось (XSS). */
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ---------- параметры поиска в адресе страницы ----------
function getParams() { return Object.fromEntries(new URLSearchParams(location.search)); }
function qs(obj) {
  const p = new URLSearchParams();
  Object.entries(obj).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '' && v !== false) p.set(k, v); });
  return p.toString();
}

// ---------- карточка объявления ----------
function cardHtml(card, params) {
  const l = card.listing;
  const link = route('listing',{ id: l.id, checkIn: params.checkIn, checkOut: params.checkOut, guests: params.guests });
  const dates = params.checkIn && params.checkOut && card.total != null
    ? `<span class="pill ${card.available===false?'':'ok'}">${card.available===false?'Занято':'Свободно'} ${fmtDate(params.checkIn)} – ${fmtDate(params.checkOut)}</span>
       <span class="total-line">${card.nights} ${nightsWord(card.nights)} = ${money(card.total)}</span>`
    : '<span class="muted small">Выберите даты — покажем итог</span>';
  return `
    <div class="saveWrap">${favoriteButton(l.id)}<a class="card" href="${link}">
      <div class="card-photo">
        <img class="catalogCover" loading="lazy" src="${esc(l.photos[0])}" alt="">
        <span class="badge online">${l.imported?"Lalafo · демо":"⚡ Бронь онлайн"}</span>
      </div>
      <div class="card-body">
        <div class="price">${l.weekdayPrice.toLocaleString('ru-RU')} сом</div>
        <div class="muted small">за сутки · выходные ${l.weekendPrice.toLocaleString('ru-RU')}</div>
        <div class="title">${esc(l.title)}</div>
        <div class="row-gap">${dates}</div>
        <div class="card-foot">
          ${l.docsForAccounting ? '<span class="pill blue">📄 Документы для бухгалтерии</span>' : ''}
          <span class="muted small">📍 ${String(l.distanceKm).replace('.', ',')} км до центра · ${l.walkMinutes} мин пешком</span>
        </div>
      </div>
    </a></div>`;
}

/**
 * Календарь одного месяца. days: Map iso -> {price, busy, weekend}.
 * opts: { year, month, days, start, end, onPick(dateIso) }
 */
function renderMonth(el, opts) {
  const { year, month, days } = opts;
  let html = `<div class="cal-title">${MONTHS[month]} ${year}</div><div class="cal">`;
  html += DOW.map(d => `<div class="dow">${d}</div>`).join('');
  const offset = (new Date(year, month, 1).getDay() + 6) % 7;
  html += '<div class="day empty"></div>'.repeat(offset);
  const t = today();
  const n = new Date(year, month + 1, 0).getDate();
  for (let i = 1; i <= n; i++) {
    const d = new Date(year, month, i), key = iso(d), info = days.get(key);
    const cls = ['day'];
    if (d < t) cls.push('past');
    else if (info && info.busy) cls.push('busy');
    if (info && info.weekend) cls.push('weekend');
    if (opts.start && key === opts.start) cls.push('selected');
    if (opts.end && key === opts.end) cls.push('selected');
    if (opts.start && opts.end && key > opts.start && key < opts.end) cls.push('inrange');
    const price = info && d >= t ? `<small>${info.price}</small>` : '';
    html += `<div class="${cls.join(' ')}" data-date="${key}">${i}${price}</div>`;
  }
  html += '</div>';
  el.innerHTML = html;
  el.querySelectorAll('.day[data-date]').forEach(c => {
    if (!c.classList.contains('past')) c.addEventListener('click', () => opts.onPick(c.dataset.date));
  });
}

const STATUS_RU = { AWAITING_PAYMENT:'Ждём предоплату',
  PENDING: 'Ждёт ответа хозяина', CONFIRMED: 'Подтверждена', DECLINED: 'Хозяин отклонил',
  EXPIRED: 'Хозяин не ответил', CANCELLED: 'Вы отменили',
};
function fmtTimer(sec) { const m = Math.floor(sec / 60), s = sec % 60; return `${m}:${String(s).padStart(2, '0')}`; }


// Версия ссылок берётся из адреса общего скрипта на странице.
const UI = new URL(document.currentScript.src).searchParams.get('v');
function route(page, params={}) {
  return page+'.html?'+qs({...params,ui:UI});
}
function returnPath(path){
  const fallback=route('index');
  if(!path)return fallback;
  try{
    const url=new URL(path,location.origin);
    if(url.origin!==location.origin || !/^\/(index|listing|book|mine|status|chat|chats|favorites|host|edit)\.html$/.test(url.pathname))return fallback;
    url.searchParams.set('ui',UI);
    return url.pathname+url.search;
  }catch{return fallback}
}
document.querySelectorAll('a[data-route]').forEach(a=>a.href=route(a.dataset.route));
let account=null;
try{
  const saved=JSON.parse(sessionStorage.getItem('account'));
  if(saved?.userId>0 && (saved.token||['host','guest'].includes(saved.demo)))account=saved;
  else sessionStorage.removeItem('account');
}catch{sessionStorage.removeItem('account')}
let redirecting=false;
function signIn(){
  if(redirecting)return;
  redirecting=true;
  sessionStorage.removeItem('account');
  const target=new URL(location.href);
  target.searchParams.set("ui",UI);
  sessionStorage.setItem("back",target.pathname+target.search);
  location.replace(route('auth'));
}
function sessionKey(a){return a?.token||a?.demo||null}
async function quickTest(header){
  if(account&&!account.demo)return;
  try{
    const response=await fetch(window.API_BASE+'/api/features',{cache:'no-store'});
    if(!response.ok || (await response.json()).trial!==true)return;
  }catch{return;}
  const bar=document.createElement('section');
  bar.className='quickTest';
  bar.innerHTML='<div><b>Быстрый тест</b><small>Общие демоаккаунты. Не вводите личные данные.</small></div>'+
    '<button type="button" data-role="host">Арендодатель</button><button type="button" data-role="guest">Гость</button><span role="alert"></span>';
  for(const button of bar.querySelectorAll('button')){
    const role=button.dataset.role;
    button.setAttribute('aria-pressed',String(role===account?.demo));
    button.onclick=async()=>{
      bar.querySelectorAll('button').forEach(b=>b.disabled=true);
      try{
        const res=await fetch(window.API_BASE+'/api/trial/session',{headers:{'X-Demo-Role':role}});
        if(!res.ok)throw Error();
        const user=await res.json();
        sessionStorage.setItem('account',JSON.stringify({...user,demo:role}));
        sessionStorage.removeItem('back');
        location.assign(route(role==='host'?'host':'index'));
      }catch{
        bar.querySelector('[role=alert]').textContent='Демовход недоступен. Попробуйте ещё раз.';
        bar.querySelectorAll('button').forEach(b=>b.disabled=false);
      }
    };
  }
  if($('login'))$('login').closest('.box').before(bar);
  else header.after(bar);
}
function renderHeader(active){
  const h=document.createElement('header');
  h.className='topbar';
  h.innerHTML=`<div class="wrap topbar-in">
    <a class="logo" href="${route('index')}">lalafo</a>
    <nav>${[['guest','index','Найти жильё'],['favorites','favorites','Избранное'],['chats','chats','Чаты'],['mine','mine','Мои заявки'],['host','host','Арендодатель']].map(([key,page,name])=>
      `<a data-page="${page}" href="${route(page)}" class="${active===key?'on':''}">${name}</a>`).join('')}</nav>
    <div class="inbox">
  <button type="button" id="bell" aria-label="Уведомления" aria-expanded="false" aria-controls="inboxPanel">
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21a3 3 0 0 0 4 0M12 2v1"/>
    </svg><span class="bellLabel">Уведомления</span><span id="bellCount" hidden></span>
  </button>
  <section id="inboxPanel" aria-label="Уведомления" hidden>
    <div class="inboxHead"><strong>История уведомлений</strong><button type="button" id="readAll" hidden>Прочитать все</button></div>
    <div id="inboxError" role="status"></div>
    <div id="inboxList">Загрузка…</div>
  </section></div>
    <button class="small grey" id="access">${account?esc(account.name)+' · Выйти':'Войти'}</button></div>`;
  document.body.prepend(h);
  if (!document.body.classList.contains('browse') && !/\/(chat|chats|favorites|auth|edit|host)\.html$/.test(location.pathname)) {
    h.insertAdjacentHTML('afterend', '<form class="wrap finder secondary" action="index.html"><span class="category">Посуточная аренда</span><input type="hidden" name="ui" value="'+UI+'"><input name="q" type="search" placeholder="Я ищу…" aria-label="Поиск жилья"><button class="find">Поиск</button></form>');
  }
  quickTest(h);
  const inbox = h.querySelector(".inbox");
  if(account) {
    startInbox(inbox);
  } else {
    $("bell").title="Войдите, чтобы увидеть историю уведомлений";
    $("bell").onclick=()=>{
      if(location.pathname.endsWith("/auth.html")) {
        $("inboxPanel").hidden=!$("inboxPanel").hidden;
        $("bell").setAttribute("aria-expanded",String(!$("inboxPanel").hidden));
        $("inboxList").innerHTML="<p>Войдите, чтобы посмотреть историю уведомлений.</p>";
      } else signIn();
    };
  }
  if(account && active!=="host") api("/api/host/listings").then(items=>{
    const missing=items.filter(a=>!a.home.place).length;
    if(missing){
      const link=h.querySelector(`a[data-page="host"]`);
      link.textContent+=" ("+missing+")";
      link.title="Укажите адрес для публикации скрытых квартир";
    }
  }).catch(()=>{});
  if(location.pathname.endsWith('/auth.html')) $('access').style.display='none';
  $('access').onclick=()=>{ if(account){sessionStorage.clear();location.replace(route('index'))}else signIn() };
}
function sendJson(path,data){
  return api(path,{method:'POST',body:JSON.stringify(data)});
}
function chatLink(code,host=false,history=false){
  const label=history?'История переписки':host?'Чат с гостем':'Чат с хозяином';
  return `<a class="btn ghost small chatAction" href="${route('chat',{code,host:host?1:''})}">${label}</a>`;
}
const privatePage=document.currentScript.dataset.private;
if(privatePage){
  const main=document.querySelector('main');
  main.hidden=true;
  if(!account)signIn();
  else api('/api/session').then(profile=>{
    Object.assign(account,profile);
    const script=document.createElement('script');
    script.src=privatePage+'.js?v='+UI;
    script.onload=()=>main.hidden=false;
    script.onerror=()=>showLoadError('Не удалось загрузить страницу. Обновите её.');
    document.body.append(script);
  }).catch(e=>{if(!redirecting)showLoadError(e.message)});
  function showLoadError(message){
    main.textContent=message;
    main.hidden=false;
  }
}
window.addEventListener('pageshow',event=>{
  if(event.persisted && (privatePage || sessionKey(account)!==sessionKey(JSON.parse(sessionStorage.getItem('account')))))location.reload();
});

function startInbox(root){
const toasts = document.createElement('div');
toasts.id = 'noticeToasts';
toasts.setAttribute('aria-live','polite');
document.body.append(toasts);
const panel = $('inboxPanel');
const bell = $('bell');
const key = 'latestNotice:'+(account.demo||account.userId);
let items = [], version = 0, loading = false, signature = '';

function destination(n) {
  if(n.kind === 'MESSAGE') return route('chat',{code:n.code,host:n.host?1:''});
  return n.host ? route('host',{id:n.listingId,booking:n.code}) : route('status',{code:n.code});
}
function noticeLink(n) {
  const a = document.createElement('a');
  a.href = destination(n);
  a.className = 'noticeItem '+(n.read?'seen':'fresh');
  const stamp = new Date(n.time).toLocaleString('ru-RU',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
  a.innerHTML = `<b>${esc(n.title)}</b><span>${esc(n.detail)}</span><small>№ ${esc(n.code)} · ${stamp} · ${n.kind==='MESSAGE'?'В чат':'К заявке'} →</small>`;
  a.onclick = async e => {
    if(e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    if(!n.read) await mark([n.id]);
    location.href = a.href;
  };
  return a;
}
function toast(n) {
  const box = document.createElement('div');
  const close = document.createElement('button');
  close.textContent = '×';
  close.setAttribute('aria-label','Закрыть уведомление');
  close.onclick = () => box.remove();
  box.append(noticeLink(n),close);
  toasts.prepend(box);
  while(toasts.childElementCount>3) toasts.lastElementChild.remove();
  setTimeout(()=>box.remove(),6500);
}
function render(data) {
  items=data;
  const unread=items.filter(n=>!n.read);
  const count=unread.length;
  const newest=items[0]?.id||0;
  const previous=Number(sessionStorage.getItem(key)??(newest-1));
  if(!document.hidden){
    if(panel.hidden) unread.filter(n=>n.id>previous).slice(0,3).reverse().forEach(toast);
    sessionStorage.setItem(key,String(newest));
  }
  const next=newest+':'+unread.map(n=>n.id).join(',');
  if(signature===next)return;
  signature=next;
  $('bellCount').hidden=!count;
  $('bellCount').textContent=count>99?'99+':count;
  bell.setAttribute('aria-label',count?'Уведомления, непрочитанных: '+count:'Уведомления');
  document.title=(count?'('+count+') ':'')+document.title.replace(/^\(\d+\) /,'');
  $('readAll').hidden=!count;
  $('inboxList').replaceChildren(...items.map(noticeLink));
  if(items.length){
    const historyLabel=document.createElement("div");
    historyLabel.className="historyLabel";
    historyLabel.textContent=count ? "Непрочитанных: "+count+" · Всего: "+items.length : "Все прочитаны · Всего: "+items.length;
    $("inboxList").prepend(historyLabel);
  }
  if(!items.length) $('inboxList').innerHTML='<p>Здесь появятся уведомления о заявках и новых сообщениях.</p>';
}
async function mark(ids) {
  const request = ++version;
  try {
    const data = await sendJson('/api/notifications/read',ids);
    if(request===version)render(data);
    toasts.replaceChildren();
  } catch { $('inboxError').textContent='Не удалось отметить прочитанным. Повторите попытку.'; }
}
async function refresh() {
  if(loading) return;
  loading=true;
  const request=version;
  try {
    const data=await api('/api/notifications',{cache:'no-store'});
    if(version===request){
      $('inboxError').textContent='';
      render(data);
    }
  } catch {
    $('inboxError').textContent='Нет связи с сервером. Повторяем попытку…';
  } finally {loading=false}
}
function show(open){
  panel.hidden=!open;
  bell.setAttribute('aria-expanded',String(open));
  if(open){toasts.replaceChildren();refresh()}
}
bell.onclick=()=>show(panel.hidden);
$('readAll').onclick=()=>mark(items.filter(n=>!n.read).map(n=>n.id));
document.addEventListener('click',e=>{if(!root.contains(e.target))show(false)});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!panel.hidden){show(false);bell.focus()}});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()});
window.addEventListener('pageshow',refresh);
window.addEventListener('booking-changed',refresh);
refresh();
setInterval(refresh,3000);
}

let savedHomes=new Set();
function favoriteButton(id,wide=false){
  const active=savedHomes.has(id);
  return `<button type="button" data-favorite="${id}" class="heart ${wide?'wide':''}" aria-pressed="${active}" aria-label="${active?'Убрать из избранного':'Добавить в избранное'}"><span aria-hidden="true">${active?'♥':'♡'}</span>${wide?(active?'В избранном':'В избранное'):''}</button>`;
}
function updateHearts(){
  document.querySelectorAll('[data-favorite]').forEach(b=>{
    b.outerHTML=favoriteButton(+b.dataset.favorite,b.classList.contains('wide'));
  });
}
async function fetchFavorites(){
  const homes=await api('/api/favorites');
  savedHomes=new Set(homes.map(l=>l.id));
  updateHearts();
  return homes;
}
if(account&&($('cards')||$('savePlace')||$('similar')))fetchFavorites().catch(()=>{});
document.addEventListener('click',async e=>{
  const b=e.target.closest('[data-favorite]');
  if(!b)return;
  e.preventDefault();
  if(!account){signIn();return}
  const id=Number(b.dataset.favorite),remove=savedHomes.has(id);
  b.disabled=true;
  try{
    await api('/api/favorites/'+id,{method:remove?'DELETE':'PUT'});
    if(remove)savedHomes.delete(id);else savedHomes.add(id);
    updateHearts();
    window.dispatchEvent(new CustomEvent('saved-changed',{detail:id}));
  }catch(err){b.disabled=false;alert(err.message)}
});
window.addEventListener('pageshow',e=>{
  if(e.persisted&&account)fetchFavorites().catch(()=>{});
});

function quoteTerms(q) {
  const amount=Math.round(q.total*q.percent/100);
  return amount?'<p class="safe">После одобрения · '+q.percent+'% — '+money(amount)+'<br>При заселении — '+money(q.total-amount)+'<br>Демо · бесплатная отмена по '+fmtDate(addDays(parseIso(q.checkIn),-2))+' включительно (Бишкек). Затем предоплата переходит хозяину.</p>':'<p class="small">Без предоплаты · расчёт при заселении</p>';
}

// Keep both listing forms in the same integer range, including pasted values.
document.addEventListener('input',e=>{
  const field=e.target;
  if(field.matches('#percent,#popup input[name="rate"]') && field.value!==''){
    field.value=String(Math.min(100,Math.max(0,Math.trunc(field.valueAsNumber))));
  }
});
