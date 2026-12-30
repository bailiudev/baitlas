import {escapeHTML as h} from '../app/escape.js';
import {toolbarIcon} from '../app/toolbar-icon.js';

export function projectPage(project,{title,label,info}){
  const {title:storyTitle=title,body,period,date,samples}=info;
  let notes=body;
  if(period&&!samples)notes=`<p class="page-period">${h(period)}</p>`+notes;
  if(samples){
    notes=`<div class="trail-profile" data-samples="${h(JSON.stringify(samples))}" data-stats="${h(label.subtitle)}">
      <time datetime="${h(date)}">${h(date.replaceAll('-','.'))}<span></span></time>
    </div>`+notes;
  }
  return `<section class="project-canvas" data-pending data-note="default" aria-label="${h(title)} project canvas">
    <div id="map" class="canvas-map" role="region" tabindex="0" aria-label="Interactive map of ${h(title)}"></div>
    <button id="reset-map" class="leaflet-control-overview" type="button" aria-label="Fit complete project map" title="Fit map"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M9 4H4v5m11-5h5v5m0 6v5h-5M4 15v5h5"/></svg></button>
    <div class="map-labels" role="group" aria-label="Map pages"></div>
    <section id="map-notes" class="notes-section" aria-labelledby="note-title">
      <div class="note-toolbar">
        <a class="story-overview" href="${project.id+'/'}" aria-label="Back to overview" title="Back to overview" hidden>${toolbarIcon('M17 10H3m6-6-6 6 6 6')}</a>
        <h1 id="note-title" class="note-title"${label?.number?` data-stage="${label.number}"`:""}>${h(storyTitle)}</h1>
        <div>
          <button type="button" class="note-expand" aria-controls="story-content" aria-label="Expand story">${toolbarIcon('M4 10h12M10 4v12')}</button>
          <button type="button" class="note-collapse" aria-controls="story-content" aria-label="Hide story">${toolbarIcon('M4 10h12')}</button>
        </div>
      </div>
      <div id="story-content" class="note-content">
        <div class="project-note trip-note prose">${notes}</div>
      </div>
    </section>
  </section>`;
}
