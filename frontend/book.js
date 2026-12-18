// Форма заявки. После отправки — на страницу статуса с кодом заявки.
renderHeader('guest');
const p = getParams();
let listing = null;

function msg(text) { $('msg').innerHTML = text ? `<div class="msg err">${esc(text)}</div>` : ''; }

async function init() {
  if (!p.id || !p.checkIn || !p.checkOut) { location.href = route('index'); return; }
  $('back').href = route('listing',p);
  listing = await api('/api/listings/' + p.id);
  if(listing.imported){
    document.querySelector('h1').textContent='Демо-заявка на бронь';
    document.querySelector('#form .note').textContent='Заявку и ваши контактные данные увидит демо-арендодатель проекта. Бронь действует только внутри сайта, без реального заселения и оплаты.';
  }
  const q = await api(`/api/listings/${p.id}/quote?checkIn=${p.checkIn}&checkOut=${p.checkOut}`);
  $('dates').textContent = `${fmtRange(p.checkIn, p.checkOut)} (${q.nights} ${nightsWord(q.nights)})`;
  $('guestsLbl').textContent = p.guests || 1;
  $('photo').style.backgroundImage = `url('${listing.photos[0]}')`;
  $('title').textContent = listing.title;
  $('needDocs').checked = listing.docsForAccounting;
  $('needDocs').disabled = !listing.docsForAccounting;
  if (!listing.docsForAccounting) $('needDocs').parentElement.insertAdjacentHTML('beforeend', '<span class="muted small"> — этот хозяин документы не даёт</span>');
  $('breakdown').innerHTML = `<div><span>${q.nights} ${nightsWord(q.nights)}</span><span>${money(q.total)}</span></div><div class="total"><span>Итого</span><span>${money(q.total)}</span></div>`;
  $('breakdown').insertAdjacentHTML('beforeend',quoteTerms(q));
  $('send').textContent = 'Отправить запрос · ' + money(q.total);
  $('send').disabled = !q.available;
  if (!q.available) msg('Эти даты уже заняты — вернитесь и выберите другие');
  for(const field of ['name','phone']){
    $(field).value=account[field];
    $(field).readOnly=true;
  }
}

async function send(e) {
  e && e.preventDefault();
  msg('');
  const name = $('name').value.trim(), phone = $('phone').value.trim();
  if (name.length < 2) return msg('Укажите имя');
  if (phone.replace(/\D/g, '').length < 9) return msg('Укажите телефон, например +996 555 123 456');
  $('send').disabled = true;
  try {
    const b = await api('/api/bookings', {
      method: 'POST',
      body: JSON.stringify({
        listingId: Number(p.id), checkIn: p.checkIn, checkOut: p.checkOut, guests: Number(p.guests || 1),
        guestName: name, guestPhone: phone, comment: $('comment').value.trim(), needDocs: $('needDocs').checked,
      }),
    });

    location.href = route('status',{code:b.id});
  } catch (err) { msg(err.message); $('send').disabled = false; }
}

$('send').onclick = send;
$('form').onsubmit = send;
init().catch(e => msg(e.message));
