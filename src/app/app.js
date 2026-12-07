import './styles.css';
import {fetchData,loadProject,escapeHTML as h} from './project-loader.js';
import {renderProject} from './project-view.js';
import {renderCollection,renderAbout,projectURL} from './pages-view.js';
import {renderHome} from './home-view.js';

const main=document.querySelector('#main');
const params=new URLSearchParams(location.search);
const page=document.body.dataset.page;
const projectId=document.body.dataset.project;
document.querySelector('.skip-link').href=`${location.pathname}${location.search}#main`;
for(const link of document.querySelectorAll('[data-page-link]'))if(link.dataset.pageLink===page){link.classList.add('active');link.setAttribute('aria-current','page');}
const themeButton=document.querySelector('.theme-toggle');
function setTheme(theme){
  document.documentElement.dataset.theme=theme;
  localStorage.setItem('baitlas-theme',theme);
  themeButton.setAttribute('aria-label',theme==='dark'?'Turn lights on':'Turn lights off');
  themeButton.setAttribute('aria-pressed',String(theme==='dark'));
  document.querySelector('.brand img').src=new URL(`brand/logo-${theme==='dark'?'dark':'light'}.svg`,document.baseURI).href;
  document.querySelector('meta[name="theme-color"]').content=theme==='dark'?'#172b2b':'#f6f4ec';
}
setTheme(localStorage.getItem('baitlas-theme')==='dark'?'dark':'light');
themeButton.onclick=()=>setTheme(document.documentElement.dataset.theme==='dark'?'light':'dark');
try {
  if(location.protocol==='file:')throw new Error('Serve this atlas over HTTP: npm run serve.');
  if(page==='about'){
    renderAbout(main);document.title='About · Baitlas';
  }else{
    const catalog=await fetchData('resources/projects.json');
    const legacyPage=params.get('page');
    if(page==='home'&&['read','hike','about'].includes(legacyPage)){
      const legacyProject=catalog.find(p=>p.id===params.get('project'));
      const target=legacyProject&&legacyPage!=='about'?projectURL(legacyProject):legacyPage==='about'?'about/':'content/';
      const url=new URL(target,document.baseURI);url.hash=location.hash;location.replace(url.href);
    }else{
      const [legacyId,legacyEvent]=location.hash.slice(1).split('/');
      const legacyProject=catalog.find(p=>p.id===legacyId);
      if(page==='home'&&legacyProject){
        const url=new URL(projectURL(legacyProject),document.baseURI);
        if(legacyEvent)url.hash=`event=${encodeURIComponent(legacyEvent)}`;
        location.replace(url.href);
      }else if((page==='read'||page==='hike')&&projectId){
        if(!catalog.some(p=>p.id===projectId))throw new Error('This project could not be found.');
        const data=await loadProject(projectId);
        const event=location.hash.startsWith('#event=')?decodeURIComponent(location.hash.slice(7)):undefined;
        const projectView=renderProject(main,data,page,event);
        document.title=`${data.project.title} · Baitlas`;
        if(location.hash==='#map-notes'||location.hash.startsWith('#section-')||location.hash.startsWith('#reference-'))projectView.openNoteAt(location.hash.slice(1));
      }else if(page==='content'){
        const config=await fetchData('resources/directory.json').catch(()=>({}));
        renderCollection(main,catalog,config);document.title='Content · Baitlas';
      }else if(page==='home'){
        const [config,basemap]=await Promise.all([fetchData('resources/directory.json').catch(()=>({})),fetchData('resources/home-basemap.geojson').catch(()=>null)]);
        renderHome(main,catalog,config,basemap);document.title='Baitlas · Stories grounded in place';
      }
    }
  }
}catch(error){
  main.innerHTML=`<section class="error-state" role="alert"><p class="eyebrow">A SMALL DETOUR</p><h1>Let’s find our way back.</h1><p>${h(error.message)}</p><a class="underlined-link" href="content/">Try Content ↗</a></section>`;
}
