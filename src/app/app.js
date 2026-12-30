import {startAnalytics} from './analytics.js';
import {enablePhotos} from './photo-view.js';
import './styles.css';
import '../../data/shared/layout/header.css';
import './about.css';
import {fetchData,loadProject,escapeHTML as h} from './project-loader.js';
import {renderProject} from './project-view.js';
import {renderCollection,projectURL} from './pages-view.js';

const main=document.querySelector('#main');
const params=new URLSearchParams(location.search);
const page=document.body.dataset.page;
const projectId=document.body.dataset.project;
document.querySelector('.skip-link').href=`${location.pathname}${location.search}#main`;
for(const link of document.querySelectorAll('[data-page-link]'))if(link.dataset.pageLink===page){link.classList.add('active');link.setAttribute('aria-current','page');}
try {
  if(location.protocol==='file:')throw new Error('Serve this atlas over HTTP: npm run serve.');
  if(page==='about'){
    document.title='About · Baitlas';
    startAnalytics();
  }else if(page==='project'&&projectId){
    enablePhotos(main);
    const data=await loadProject(projectId);
    // Old chapter bookmarks now point at the corresponding static page.
    const chapter=new URLSearchParams(location.hash.slice(1)).get('chapter');
    if(chapter&&chapter!==projectId&&Object.hasOwn(data.pages,chapter)){
      location.replace(new URL(projectId+'/'+chapter+'/',document.baseURI));
    }else{
      renderProject(main,data);
      document.title=`${data.page.title} · Baitlas`;
      startAnalytics();
    }
  }else{
    const catalog=await fetchData('resources/projects.json');
    const legacyPage=params.get('page');
    if(page==='home'&&['read','hike','about'].includes(legacyPage)){
      const legacyProject=catalog.find(p=>p.id===params.get('project'));
      const target=legacyProject&&legacyPage!=='about'?projectURL(legacyProject):legacyPage==='about'?'about/':'./';
      const url=new URL(target,document.baseURI);url.hash=location.hash;location.replace(url.href);
    }else{
      const [legacyId,legacyEvent]=location.hash.slice(1).split('/');
      const legacyProject=catalog.find(p=>p.id===legacyId);
      if(page==='home'&&legacyProject){
        const url=new URL(projectURL(legacyProject),document.baseURI);
        if(legacyEvent)url.hash=`event=${encodeURIComponent(legacyEvent)}`;
        location.replace(url.href);
      }else if(page==='home'){
        const config=await fetchData('resources/directory.json').catch(()=>({}));
        renderCollection(main,catalog,config);
        startAnalytics();
      }
    }
  }
}catch(error){
  if(page==='project'){
    console.error(error);
    const message=document.createElement('p');
    message.className='map-error';
    message.setAttribute('role','alert');
    message.textContent='Map unavailable. Reload to try again.';
    main.append(message);
  }else main.innerHTML=`<section class="error-state" role="alert"><p class="eyebrow">A SMALL DETOUR</p><h1>Let’s find our way back.</h1><p>${h(error.message)}</p><a class="underlined-link" href="./">Back to Home ↗</a></section>`;
}
