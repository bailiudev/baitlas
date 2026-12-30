import {escapeHTML as h} from './project-loader.js';
export function renderNotes(container) {
  const article=container.querySelector('.notes-copy');
  const headings=[...article.querySelectorAll('h2,h3')];
  headings.forEach((heading,i)=>{heading.id=`section-${i+1}-${heading.textContent.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')}`;heading.tabIndex=-1;});
  if(!headings.length)return;
  const currentPath=`${location.pathname}${location.search}`;
  container.querySelector('.notes-toc ol').innerHTML=headings.map((heading,i)=>`<li><a href="${h(currentPath)}#${h(heading.id)}"><span>${String(i+1).padStart(2,'0')}</span>${h(heading.textContent)}</a></li>`).join('');
  const links=[...container.querySelectorAll('.notes-toc a')];
  function markActive(id){for(const link of links){if(link.hash===`#${id}`)link.setAttribute('aria-current','location');else link.removeAttribute('aria-current');}}
  const observer=new IntersectionObserver(entries=>{const visible=entries.filter(e=>e.isIntersecting);if(visible.length)markActive(visible[0].target.id);},{rootMargin:'-5% 0px -65% 0px'});
  for(const heading of headings)observer.observe(heading);
  container.addEventListener('click',event=>{
    const link=event.target.closest('.notes-toc a');if(!link)return;
    const target=document.getElementById(link.hash.slice(1));if(!target)return;
    event.preventDefault();history.replaceState(null,'',link.href);
    target.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'});
    target.focus({preventScroll:true});markActive(target.id);
  });
  return {destroy(){observer.disconnect();}};
}
