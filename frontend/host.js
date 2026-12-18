renderHeader('host');
const tabs=['Обзор','Календарь','Брони','Объекты и цены','Аналитика'];
const query=getParams();
let tab=query.booking?2:query.id?3:0, unit=Number(query.id)||0;
let start=iso(today()), span=14, search='', status='', page=0;
let homes=[], orders=[], ratings={}, version=0;
const shift=(d,n)=>iso(addDays(parseIso(d),n));
const dates=from=>Array.from({length:span},(_,i)=>shift(from,i));
const filtered=()=>homes.filter(x=>!unit||x.listing.id===unit);
const bookings=()=>orders.filter(v=>!unit||v.booking.listingId===unit);
const active=v=>['PENDING','AWAITING_PAYMENT','CONFIRMED'].includes(v.status);
const covers=(b,d)=>b.checkIn<=d&&d<b.checkOut;
const empty='<p class="muted">Здесь пока нет записей.</p>';
const stateName=v=>v.status==='CANCELLED'?'Отменено':v.settlement.arrived?'Заселён':v.settlement.state==='DISPUTED'?'Спор':STATUS_RU[v.status];
const ledger={HELD:'В резерве',REFUNDED:'Возвращено',FORFEITED:'Поздняя отмена · хозяину',RELEASED:'Выплачено',DISPUTED:'Спор · заморожено'};
const rating=id=>{
  const list=ratings[id]?.reviews||[];
  return list.length?'★ '+(list.reduce((s,r)=>s+r.stars,0)/list.length).toFixed(1).replace('.',',')+' · отзывов: '+list.length:'Без отзывов';
};
function table(columns,rows){
  return rows?`<div class="scrollGrid"><table><thead><tr>${columns.map(t=>`<th>${t}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>`:empty;
}
function controls(){
  $('rail').innerHTML='<small>Управление жильём</small><h3>Кабинет хозяина</h3>'+tabs.map((t,i)=>`<button data-tab="${i}" class="${tab===i?'on':''}">${t}</button>`).join('');
  $('head').innerHTML=`<div><small>${fmtDate(today(),true)}</small><h1>${tabs[tab]}</h1></div><button data-refresh class="grey" aria-label="Обновить">↻</button><a class="btn" href="${route('edit')}">+ Новое объявление</a>`;
  $('filters').innerHTML=`<select id="unit" aria-label="Объект"><option value="0">Все объекты (${homes.length})</option>${homes.map(({listing:l})=>`<option value="${l.id}">#${l.id} · ${esc(l.title)}</option>`).join('')}</select>`+
    ([0,1,4].includes(tab)?`<button data-move="-1" class="grey">‹</button><input aria-label="Начало периода" type="date" id="from" value="${start}"><button data-move="1" class="grey">›</button><select id="length" aria-label="Период"><option value="7">7 дней</option><option value="14">14 дней</option><option value="30">30 дней</option></select><button class="ghost" data-today>Сегодня</button>`:
    `<input type="search" id="find" placeholder="${tab===2?'Гость, телефон или номер':'Название, район или номер'}" value="${esc(search)}">`)+
    (tab===2?`<select id="stage" aria-label="Статус"><option value="">Все статусы</option>${Object.entries(STATUS_RU).map(([k,v])=>`<option value="${k}">${k==='CANCELLED'?'Отменено':v}</option>`).join('')}</select>`:'');
  $('unit').value=unit;
  $('unit').onchange=e=>{unit=+e.target.value;page=0;paint()};
  if($('from')){
    $('length').value=span;
    $('length').onchange=e=>{span=+e.target.value;paint()};
    $('from').onchange=e=>{if(e.target.value){start=e.target.value;paint()}};
  }
  if($('find'))$('find').oninput=e=>{search=e.target.value;page=0;paint()};
  if($('stage')){
    $('stage').value=status;
    $('stage').onchange=e=>{status=e.target.value;page=0;paint()};
  }
}
function rowsPage(rows,render){
  const count=Math.max(1,Math.ceil(rows.length/30));
  page=Math.min(count-1,Math.max(0,page));
  return render(rows.slice(page*30,page*30+30))+(count>1?`<div class="actions"><button data-page-step="-1">‹</button>${page+1} / ${count}<button data-page-step="1">›</button></div>`:'');
}
function bookingTable(items){
  return table(['Гость','Объект','Заезд и выезд','Стоимость','Статус'],items.map(v=>{
    const b=v.booking;
    return `<tr><td><button class="plain" data-order="${b.id}">${esc(b.guestName)}</button><small>№ ${b.id} · ${rating(b.id)}</small></td><td>${esc(v.listing.listing.title)}</td><td>${fmtRange(b.checkIn,b.checkOut)}</td><td>${money(b.totalPrice)}</td><td><button class="bookingState ${v.status}" data-order="${b.id}">${stateName(v)} →</button></td></tr>`;
  }).join(''));
}
function calendar(items){
  const days=dates(start);
  return table(['Объект / сом',...days.map(d=>fmtDate(d,true))],items.map(({listing:l,blocks,visible})=>{
    const busy=orders.filter(v=>active(v)&&v.booking.listingId===l.id);
    return `<tr><td><button class="plain" data-price="${l.id}">${esc(l.title)}</button></td>`+days.map(d=>{
      const v=busy.find(x=>covers(x.booking,d));
      const closed=blocks.includes(d);
      const price=[5,6].includes(parseIso(d).getDay())?l.weekendPrice:l.weekdayPrice;
      return `<td>${v?`<button class="slot ${v.status}" data-order="${v.id}">${esc(v.booking.guestName)}</button>`:`<button class="slot ${closed?'blocked':''}" data-day="${d}" data-id="${l.id}" ${!visible||d<iso(today())?'disabled':''}>${closed?'Закрыто':visible?price:'Скрыто'}</button>`}</td>`;
    }).join('')+'</tr>';
  }).join(''));
}
function prices(items){
  return table(['Жильё','Вс–чт','Пт–сб','Предоплата','Управление'],items.map(({listing:l,percent,visible,home,reserved})=>`<tr>
    <td><b>${esc(l.title)}</b><small>${esc(l.district)} · ${visible?'Опубликовано':home.place?'Скрыто':'Нужен адрес'}</small></td>
    <td>${money(l.weekdayPrice)}</td><td>${money(l.weekendPrice)}</td><td>${percent}%</td>
    <td><button class="plain" data-price="${l.id}">Тарифы</button> · <a href="${route('edit',{id:l.id})}">Изменить</a>
    <small>${home.place?`<button class="plain" data-toggle="${l.id}" ${reserved&&visible?'disabled':''}>${visible?'Скрыть':'Показать'}</button>`:''}
    <button class="plain" data-remove="${l.id}" ${reserved?'disabled':''}>Удалить</button></small></td></tr>`).join(''));
}
function report(from){
  const days=dates(from), selected=filtered(), end=shift(from,span);
  const counts=days.map(()=>0);
  const rows=selected.map(({listing:l,blocks})=>{
    const stays=orders.filter(v=>v.booking.listingId===l.id);
    const confirmed=stays.filter(v=>v.status==='CONFIRMED');
    let nights=0,closed=0;
    days.forEach((d,i)=>{
      if(confirmed.some(v=>covers(v.booking,d))){counts[i]++;nights++}
      else if(blocks.includes(d))closed++;
    });
    const arrivals=confirmed.filter(v=>v.booking.checkIn>=from&&v.booking.checkIn<end);
    const paid=stays.filter(v=>v.booking.checkIn>=from&&v.booking.checkIn<end&&ledger[v.settlement.state]&&v.settlement.state!=='REFUNDED');
    return {name:l.title,nights,closed,count:arrivals.length,sum:arrivals.reduce((a,v)=>a+v.booking.totalPrice,0),paid:paid.reduce((a,v)=>a+v.settlement.amount,0)};
  });
  const total=k=>rows.reduce((a,x)=>a+x[k],0);
  const capacity=selected.length*span;
  return {rows,counts,days,capacity,nights:total('nights'),closed:total('closed'),values:[100*total('nights')/(capacity||1),total('sum'),total('count'),total('paid')]};
}
function metrics(r,prev){
  return '<div class="metrics">'+['Загрузка','Сумма броней','Заезды','Предоплаты'].map((label,i)=>{
    const value=r.values[i],diff=value-prev.values[i];
    return `<section><span>${label}</span><strong>${i===0?+value.toFixed(2)+'%':i===2?value:money(value)}</strong><small>${diff?(diff>0?'↑ ':'↓ ')+(i===0?Math.abs(diff).toFixed(2)+' п. п.':i===2?Math.abs(diff):money(Math.abs(diff))):'Без изменений'}</small></section>`;
  }).join('')+'</div>';
}
function analytics(r,prev){
  const cols=['Объект','Загрузка','Занято ночей','Заезды','Сумма','Предоплата'];
  const occupied=r.nights+r.closed;
  const peak=Math.max(1,...r.counts,...prev.counts);
  return `<div class="plots"><section><h3>Загрузка по дням</h3><small>● ${fmtRange(start,r.days.at(-1))}　 <span style="color:#8875d5">● ${fmtRange(prev.days[0],prev.days.at(-1))}</span></small>
    <div class="bars">${r.days.map((d,i)=>`<div title="${fmtDate(d)} · ${r.counts[i]} из ${r.rows.length}"><i style="height:${r.counts[i]*90/peak}%"></i><i style="height:${prev.counts[i]*90/peak}%"></i><small>${span<30||i%3===0?d.slice(-2):''}</small></div>`).join('')}</div></section>
    <section><h3>Занятость в ночах</h3><div class="ring" style="--part:${100*r.nights/(occupied||1)}%;${occupied?'':'background:#eee'}"><b>${occupied}</b></div>
    Брони · ${r.nights}<br>Закрыто вручную · ${r.closed}<br>Осталось · ${r.capacity-occupied}</section></div>
    <details><summary>Как считаются показатели</summary>Загрузка — подтверждённые ночи от всех ночей выбранных объектов. Ожидающие заявки не входят в брони. Суммы и предоплаты относятся к дате заезда, включая резервы и удержанные при отмене суммы, без возвратов. Сравнение с предыдущим периодом той же длины.</details>
    <section><button class="btn ghost" style="float:right" id="csvReport">Скачать CSV</button><h3>По объектам</h3>${rowsPage(r.rows,items=>table(cols,items.map(x=>`<tr><td>${esc(x.name)}</td><td>${+(100*x.nights/span).toFixed(2)}%</td><td>${x.nights}</td><td>${x.count}</td><td>${money(x.sum)}</td><td>${money(x.paid)}</td></tr>`).join('')))}</section>`;
}
function paint(){
  const match=s=>s.toLowerCase().includes(search.trim().toLowerCase());
  const content=$('workspace');
  if(!homes.length){content.innerHTML='<section>Добавьте первую квартиру, чтобы управлять бронированиями.</section>';return}
  if(tab===1)content.innerHTML=`<section class="timeline"><h3>Занятость · ${fmtRange(start,shift(start,span-1))}</h3><p>Нажмите на цену, чтобы закрыть ночи, или на имя гостя для просмотра брони.</p>${rowsPage(filtered(),calendar)}</section>`;
  if(tab===2){
    const items=bookings().filter(v=>(!status||v.status===status)&&match([v.booking.guestName,v.booking.guestPhone,v.id,v.listing.listing.title].join(' ')));
    content.innerHTML=`<section><h3>Все даты · ${items.length}</h3>${rowsPage(items,bookingTable)}</section>`;
  }
  if(tab===3)content.innerHTML=`<section><h3>Тарифы за ночь</h3><p>Изменения действуют для новых заявок.</p>${rowsPage(filtered().filter(({listing:l})=>match([l.title,l.id,l.district].join(' '))),prices)}</section>`;
  if(tab===0||tab===4){
    const r=report(start),prev=report(shift(start,-span));
    const pending=bookings().filter(v=>v.status==='PENDING');
    content.innerHTML=metrics(r,prev)+(tab===4?analytics(r,prev):`<section><h3>Нужен ответ · ${pending.length}</h3>${bookingTable(pending.slice(0,10))}</section><section><h3>Ближайшие заезды</h3>${bookingTable(bookings().filter(v=>v.status==='CONFIRMED'&&v.booking.checkIn>=start&&v.booking.checkIn<shift(start,span)).sort((a,b)=>a.booking.checkIn.localeCompare(b.booking.checkIn)).slice(0,10))}</section>`);
  }
}
function modal(title,body,submit,label='Сохранить'){
  const dlg=$('popup');
  dlg.innerHTML=`<form><div class="dialogHeading"><button class="grey" aria-label="Закрыть" type="button" data-close>×</button><h2>${esc(title)}</h2></div>${body}<p id="formError"></p>${submit?`<button class="full">${label}</button>`:''}</form>`;
  if(!dlg.open)dlg.showModal();
  dlg.querySelector('form').onsubmit=async e=>{
    e.preventDefault();
    if(!submit)return;
    const btn=e.submitter;
    if(btn)btn.disabled=true;
    try{await submit(new FormData(e.target));dlg.close();await reloadDesk()}
    catch(error){$('formError').textContent=error.message}
    finally{if(btn)btn.disabled=false}
  };
}
function openOrder(id){
  const v=orders.find(x=>x.id===id);
  if(!v)return;
  const b=v.booking,p=v.settlement,profile=ratings[id];
  const reviews=profile?.reviews||[];
  const pending=v.status==='PENDING'&&!v.ownListing;
  const review=p.arrived&&!profile?.reviewed&&!v.ownListing;
  modal('Бронь № '+id,`<span class="bookingState ${v.status}">${stateName(v)}</span>
    <h3>${esc(v.listing.listing.title)}</h3>${fmtRange(b.checkIn,b.checkOut)} · ${b.guests} гост. · ${money(b.totalPrice)}
    <p>${esc(b.comment)} ${b.needDocs?' · Нужны документы':''}</p>
    <div class="safe">${p.amount?esc(ledger[p.state]||'Предоплата')+' · '+money(p.amount):'Без предоплаты'} · демо</div>
    <h3>${esc(b.guestName)}　${rating(id)}</h3>${esc(b.guestPhone||'')}
    ${reviews.length?'<h4>Отзывы хозяев</h4>'+reviews.map(r=>`<p><b class="gold">${'★'.repeat(r.stars)}</b> ${esc(r.text)}</p>`).join(''):''}
    <div class="actions">${chatLink(id,true,v.ownListing)}</div>
    ${pending?`<p>Ответ до ${new Date(b.expiresAt).toLocaleTimeString('ru',{timeZone:'Asia/Bishkek'})} по Бишкеку</p><div class="actions"><button type="button" data-decision="confirm" data-id="${id}">Одобрить</button><button type="button" class="ghost-pink" data-decision="decline" data-id="${id}">Отклонить</button></div>`:''}
    ${review?`<h3>Как прошло проживание?</h3>
      <div class="stars">${[1,2,3,4,5].map(n=>`<label><input required type="radio" name="stars" aria-label="${n}" value="${n}">★</label>`).join('')}</div>
      <div class="tags">${['Чисто после выезда','Соблюдал правила','Был на связи','Нужна уборка','Повреждено имущество','Снова приму гостя'].map(t=>`<label><input type="checkbox" name="tag" value="${t}">${t}</label>`).join('')}</div>
      <textarea name="text" required maxlength="350" placeholder="Комментарий для других хозяев"></textarea>`:profile?.reviewed?'<p>Отзыв опубликован</p>':''}`,
    review?f=>sendJson('/api/host/bookings/'+id+'/feedback',{stars:+f.get('stars'),text:[...f.getAll('tag'),f.get('text')].join(' · ')}):null,'Опубликовать отзыв о госте');
}
const put=(url,body)=>api(url,{method:'PUT',body:JSON.stringify(body)});
async function reloadDesk(){
  const seq=++version;
  const result=await Promise.all([api('/api/host/listings'),api('/api/mine?host=true'),api('/api/host/ratings')]);
  if(seq!==version)return;
  [homes,orders,ratings]=result;
  if(!homes.some(x=>x.listing.id===unit))unit=0;
  controls();paint();
  window.dispatchEvent(new Event('booking-changed'));
}
document.querySelector('.desk').addEventListener('click',async e=>{
  const btn=e.target.closest('button');
  if(!btn)return;
  const d=btn.dataset;
  try{
    if(d.tab){tab=+d.tab;page=0;search=status='';controls();paint()}
    if(d.pageStep){page+=Number(d.pageStep);paint()}
    if(d.move||'today'in d){start=d.move?shift(start,span*Number(d.move)):iso(today());controls();paint()}
    if('close'in d)$('popup').close();
    if('refresh'in d)await reloadDesk();
    if(d.order)openOrder(d.order);
    if(d.decision){
      await sendJson('/api/host/bookings/'+d.id+'/'+d.decision,{});
      $('popup').close();await reloadDesk();
    }
    if(d.price){
      const {listing:l,percent}=homes.find(x=>x.listing.id===+d.price);
      modal('Тарифы за ночь',`<p>${esc(l.title)}</p><label>Вс–чт, сом<input required type="number" min="300" max="100000" name="wd" value="${l.weekdayPrice}"></label>
        <label>Пт–сб, сом<input required type="number" min="300" max="100000" name="we" value="${l.weekendPrice}"></label>
        <label>Предоплата, %<input type="number" name="rate" min="0" max="100" required value="${percent}"></label>
        <p class="safe">0% — без предоплаты. Процент фиксируется в момент заявки.</p>`,
        f=>put('/api/host/listings/'+l.id+'/prices',{weekdayPrice:+f.get('wd'),weekendPrice:+f.get('we'),percent:+f.get('rate')}));
    }
    if(d.day){
      const closed=homes.find(x=>x.listing.id===+d.id).blocks.includes(d.day);
      const path='/api/host/listings/'+d.id+'/block';
      modal((closed?'Открыть':'Закрыть')+' ночи с '+fmtDate(d.day),`<label>Последняя ночь включительно<input type="date" required name="last" min="${d.day}" max="${shift(d.day,29)}" value="${d.day}"></label>`,f=>{
        const to=shift(f.get('last'),1);
        if(!closed&&orders.some(v=>v.booking.listingId===+d.id&&active(v)&&v.booking.checkIn<to&&v.booking.checkOut>d.day))throw Error('В этом периоде есть брони');
        return closed?api(path+'?from='+d.day+'&to='+to,{method:'DELETE'}):sendJson(path,{from:d.day,to});
      });
    }
    if(d.toggle||d.remove){
      const id=+(d.toggle||d.remove);
      const path='/api/host/listings/'+id;
      if(d.remove){if(!confirm('Удалить объявление № '+id+'?'))return;await api(path,{method:'DELETE'})}
      else await put(path+'/visibility?visible='+!homes.find(x=>x.listing.id===id).visible,{});
      await reloadDesk();
    }
  }catch(err){($('popup').open?$('formError'):$('notice')).textContent=err.message}
});
reloadDesk().then(()=>{if(query.booking)openOrder(query.booking)}).catch(e=>$('notice').textContent=e.message);
setInterval(async()=>{
  if(document.hidden||$('popup').open)return;
  try{
    const updated=await api('/api/mine?host=true');
    if(JSON.stringify(updated.map(x=>[x.id,x.status,x.settlement]))!==JSON.stringify(orders.map(x=>[x.id,x.status,x.settlement])))await reloadDesk();
  }catch(e){$('notice').textContent=e.message}
},6000);

document.addEventListener('click',event=>{
  if(event.target.id!=='csvReport')return;
  const r=report(start);
  const values=[['Объект','Загрузка %','Ночей','Закрыто вручную','Заезды','Сумма, сом','Предоплата, сом'],
    ...r.rows.map(x=>[x.name,(100*x.nights/span).toFixed(2),x.nights,x.closed,x.count,x.sum,x.paid])];
  const quote=v=>'"'+String(v).replace(/^\s*[=+@-]/,"'$&").replaceAll('"','""')+'"';
  const csv=values.map(row=>row.map(quote).join(';')).join('\r\n');
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob(['\uFEFF',csv],{type:'text/csv;charset=utf-8'}));
  a.download='lalafo-'+r.days[0]+'_'+r.days.at(-1)+'.csv';
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
});
