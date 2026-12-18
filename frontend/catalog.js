function popupCard(c){
  const l=c.listing;
  const href=route('listing',{id:l.id,checkIn:current.checkIn,checkOut:current.checkOut,guests:current.guests});
  const label=labels[classify(c)];
  const a=document.createElement('a');
  a.className='popup';
  a.href=href;
  a.innerHTML='<img loading="lazy" alt="" src="'+esc(l.photos[0])+'"><b>'+esc(l.title)+'</b><br>'+
    money(rate(c))+(label?' · '+label:'')+'<br>'+
    (c.fair?'Оценка '+money(c.fair)+' · ':'')+(l.imported?'Демо · ':'')+'Открыть →';
  return a.outerHTML;
}

const pageSize=36;
let shown=0,filteredCards=[];
const markers=new Map();

function moreCards(){
  const batch=filteredCards.slice(shown,shown+pageSize);
  const start=shown;
  $('cards').insertAdjacentHTML('beforeend',batch.map(c=>cardHtml(c,current)).join(''));
  batch.forEach((c,i)=>{
    const row=$('cards').children[start+i];
    const b=classify(c);
    if(b!=null&&!$('map').closest('.geo').hidden){
      row.querySelector('.card-body').insertAdjacentHTML('beforeend',
        `<div class="tagline"><i style="background:${colors[b]}"></i>${labels[b]} · ${esc(c.listing.district)}</div>`);
    }
    row.onmouseenter=()=>markers.get(c)?.setZIndexOffset(1000).getElement()?.classList.add('hot');
    row.onmouseleave=()=>markers.get(c)?.setZIndexOffset(0).getElement()?.classList.remove('hot');
  });
  shown+=batch.length;
  $('showMore').hidden=shown>=filteredCards.length;
}

function renderCards(items){
  filteredCards=items;
  shown=0;
  $('cards').replaceChildren();
  if(!items.length){
    $('cards').innerHTML='<div class="box"><h2>Квартир не найдено</h2>Попробуйте соседний район или другие даты. <a href="'+route("index")+'">Сбросить фильтры</a></div>';
  }
  moreCards();
}

function groupPopup(rows){
  const box=document.createElement('div');
  if(rows.length>1){
    const header=document.createElement('div');
    header.className='clusterHead';
    header.textContent='Объявлений: '+rows.length;
    const bounds=L.latLngBounds(rows.map(point));
    if(!bounds.getNorthEast().equals(bounds.getSouthWest())&&map.getZoom()<map.getMaxZoom()){
      const zoom=document.createElement('button');
      zoom.type='button';
      zoom.textContent='Приблизить';
      zoom.onclick=()=>{
        map.closePopup();
        map.setView(bounds.getCenter(),Math.max(map.getZoom()+1,map.getBoundsZoom(bounds,false,[50,50])));
      };
      header.append(zoom);
    }
    box.append(header);
  }
  const list=document.createElement('div');
  const more=document.createElement('button');
  more.type='button';
  more.className='ghost full';
  more.textContent='Показать ещё';
  let cursor=0;
  more.onclick=()=>{
    list.insertAdjacentHTML('beforeend',rows.slice(cursor,cursor+12).map(popupCard).join(''));
    cursor+=12;
    more.hidden=cursor>=rows.length;
  };
  box.append(list,more);
  more.click();
  return box;
}

function drawMarkers(items){
  markers.clear();
  const compact=map.getZoom()<15;
  const groups=[];
  for(const c of items){
    const pixel=map.latLngToLayerPoint(point(c));
    let group=groups.find(g=>Math.abs(g.pixel.x-pixel.x)<(compact?29:88)&&Math.abs(g.pixel.y-pixel.y)<(compact?29:42));
    if(!group){
      group={pixel,items:[]};
      groups.push(group);
    }
    group.items.push(c);
  }
  for(const group of groups){
    const rows=group.items.sort((a,b)=>sortPrice(a)-sortPrice(b));
    const c=rows[0],idx=classify(c);
    const value=rate(c);
    const caption=rows.length===1?value:(rate(c)==null?'×'+rows.length:'от '+value+' ×'+rows.length);
    const html=`<span class="pin ${compact?'mapDot':''}" style="background:${colors[idx]||'#fff'}">${compact?(rows.length>1?rows.length:""):caption}</span>`;
    const marker=L.marker(point(c),{
      icon:L.divIcon({className:'priceIcon',html,iconSize:compact?[26,26]:[58,38]}),
      title:(labels[idx]?labels[idx]+' · ':'')+money(rate(c))
    }).addTo(pins);
    // Список загружается порциями, но в маркере доступны все объявления группы.
    marker.bindPopup(()=>groupPopup(rows),{maxHeight:260,minWidth:220});
    for(const row of rows)markers.set(row,marker);
  }
}

$('showMore').onclick=moreCards;
document.addEventListener('error',event=>{
  if(event.target.matches?.('.popup img,.card-photo img'))event.target.remove();
},true);
