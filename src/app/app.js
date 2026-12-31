import strings from '../../data/shared/i18n.yaml';
import {t,setLanguage,preferredLanguage,rememberLanguage} from './i18n.js';
import {startAnalytics} from './analytics.js';
import {enablePhotos} from './photo-view.js';
import './styles.css';
import '../../data/shared/layout/header.css';
import './about.css';
import {fetchData,loadProject} from './project-loader.js';
import {escapeHTML as h} from './escape.js';
import {renderProject} from './project-view.js';
import {renderCollection,projectURL} from './pages-view.js';

setLanguage(strings,'en');
const main=document.querySelector('#main');
const params=new URLSearchParams(location.search);
const page=document.body.dataset.page;
const projectId=document.body.dataset.project;
for(const link of document.querySelectorAll('[data-page-link]'))if(link.dataset.pageLink===page){link.classList.add('active');link.setAttribute('aria-current','page');}

function legacyURL(catalog){
  const type=params.get('page');
  const query=['read','hike','about'].includes(type);
  const [id,event]=location.hash.slice(1).split('/');
  const project=catalog.find(p=>p.id===(query?params.get('project'):id));
  if(!query&&!project)return;
  const url=new URL(type==='about'?'about/':project?projectURL(project):'./',document.baseURI);
  if(query)url.hash=location.hash;
  else if(event)url.hash='event='+encodeURIComponent(event);
  return url;
}

try {
  if(location.protocol==='file:')throw new Error('Serve this atlas over HTTP: npm run serve.');
  if(page==='about'){
    document.title='About · Baitlas';
    startAnalytics();
  }else if(page==='project'&&projectId){
    enablePhotos(main);
    const data=await loadProject(projectId);
    if(data.redirect)location.replace(new URL(data.redirect,document.baseURI));
    else{
      const button=document.querySelector('#language');
      const english=main.querySelector('.project-canvas').cloneNode(true);
      const chinese=main.querySelector('#zh-page')?.content.firstElementChild;
      let dispose;
      function show(lang){
        const state=dispose?.();
        setLanguage(strings,lang);
        const model=data.resolve(lang);
        if(state||lang==='zh')main.replaceChildren((lang==='zh'?chinese:english).cloneNode(true));
        dispose=renderProject(main,model,state);
        document.title=`${model.page.title} · Baitlas`;
        button.onclick=()=>{
          const next=lang==='en'?'zh':'en';
          rememberLanguage(next);
          show(next);
        };
      }
      button.disabled=!data.languages.includes('zh');
      show(button.disabled?'en':preferredLanguage());
      startAnalytics();
    }
  }else if(page==='home'){
    const catalog=await fetchData('resources/projects.json');
    const redirect=legacyURL(catalog);
    if(redirect)location.replace(redirect);
    else{
      const config=await fetchData('resources/directory.json').catch(()=>({}));
      renderCollection(main,catalog,config);
      startAnalytics();
    }
  }
}catch(error){
  if(page==='project'){
    console.error(error);
    const message=document.createElement('p');
    message.className='map-error';
    message.setAttribute('role','alert');
    message.textContent=t('mapError');
    main.append(message);
  }else main.innerHTML=`<section class="error-state" role="alert"><p class="eyebrow">A SMALL DETOUR</p><h1>Let’s find our way back.</h1><p>${h(error.message)}</p><a class="underlined-link" href="./">Back to Home ↗</a></section>`;
}
