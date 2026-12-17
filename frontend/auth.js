renderHeader('');
$('access').hidden=true;
$('toggle').onclick=()=>{
  $('login').hidden=!$('login').hidden;
  $('register').hidden=!$('login').hidden;
  $('toggle').textContent=$('login').hidden?'Уже есть аккаунт':'Создать аккаунт';
  document.querySelector('h1').textContent=$('login').hidden?'Регистрация':'Вход в lalafo';
};
async function enter(path,body){
  try{
    const user=await sendJson('/api/auth/'+path,body);
    sessionStorage.setItem('account',JSON.stringify(user));
    const back=sessionStorage.getItem('back');
    sessionStorage.removeItem('back');
    location.replace(returnPath(back));
  }catch(e){$('error').textContent=e.message}
}
for(const id of ['login','register']) $(id).onsubmit=e=>{
  e.preventDefault(); enter(id,Object.fromEntries(new FormData(e.target)));
};

const destination=sessionStorage.getItem('back');
if(destination){
  $('reason').hidden=false;
  $('reason').textContent=destination.includes('book.html')
    ? 'Чтобы отправить заявку, войдите или создайте аккаунт. Даты поездки сохранятся.'
    : 'Войдите или создайте аккаунт, чтобы продолжить.';
}
