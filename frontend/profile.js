const profileGroups = {
  'О квартире': [
    ['area','Площадь, м²','number',10000], ['beds','Спальные места','text',100],
    ['floor','Этаж','text',30], ['view','Вид из окна','text',100],
    ['deposit','Залог, сом','number',10000000], ['monthly','Помесячная аренда','choice'],
    ['description','Описание','textarea']
  ],
  'Правила': [
    ['checkIn','Заезд с','time',5], ['checkOut','Выезд до','time',5],
    ['contactless','Бесконтактное заселение','choice'], ['children','Можно с детьми','choice'],
    ['pets','Можно с питомцами','choice'], ['smoking','Можно курить','choice'],
    ['parties','Разрешены вечеринки','choice'], ['rules','Другие правила','textarea']
  ]
};
