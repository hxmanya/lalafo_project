renderHeader('favorites');
async function showSaved(){
  try{
    const listings=await fetchFavorites();
    $('notice').innerHTML=listings.length?'Сохранено: '+listings.length:
      'Здесь появятся квартиры, которые вы отметите сердечком. <a href="'+route('index')+'">Найти жильё →</a>';
    $('items').innerHTML=listings.map(listing=>cardHtml({listing},{})).join('');
  }catch(e){$('notice').textContent=e.message}
}
window.addEventListener('saved-changed',showSaved);
window.addEventListener('pageshow',e=>{if(e.persisted)showSaved()});
showSaved();
