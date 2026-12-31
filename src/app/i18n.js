let messages;
export let language='en';
export const t=key=>messages[key][language];
export function setLanguage(strings,lang){
  messages=strings;
  language=lang;
  document.documentElement.lang=lang==='zh'?'zh-CN':'en';
  const button=document.querySelector('#language');
  button.textContent=t('language');
  button.setAttribute('aria-label',t('switchLanguage'));
  document.querySelector('[data-page-link="about"]').textContent=t('about');
  document.querySelector('.brand').setAttribute('aria-label',t('home'));
  document.querySelector('.site-header nav').setAttribute('aria-label',t('navigation'));
  const skip=document.querySelector('.skip-link');
  skip.textContent=t('skip');
  skip.href=location.pathname+location.search+'#main';
}
export function preferredLanguage(){
  const param=new URL(location.href).searchParams.get('lang');
  if(['en','zh'].includes(param))return param;
  try{return localStorage.getItem('language')==='zh'?'zh':'en';}
  catch{return 'en';}
}
export function rememberLanguage(lang){
  try{localStorage.setItem('language',lang);}catch{/* Private browsing */}
  const url=new URL(location.href);
  url.searchParams.set('lang',lang);
  history.replaceState(history.state,'',url);
}
export function elevation(m){
  return Math.round(language==='zh'?m:m/.3048).toLocaleString('en-US')+' '+t('heightUnit');
}
