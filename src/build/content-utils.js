import {parse as yaml} from 'yaml';
import {marked} from 'marked';
import sanitizeHtml from 'sanitize-html';
export {yaml};
export function markdown(text, id) {
  return sanitizeHtml(marked.parse(text), {
    allowedTags:[...sanitizeHtml.defaults.allowedTags,'img'],
    allowedAttributes:{a:['href','rel'],img:['src','alt','title','loading']},
    allowedSchemes:['https','http'],
    transformTags:{
      a: (tag,attrs)=>({tagName:tag,attribs:{...attrs,rel:'noopener noreferrer'}}),
      img: (tag,attrs)=> {
        // Author paths are relative to the project's root. Keep the entire runtime local.
        if(!id) throw new Error('Images require a project directory');
        if(!/^images\/[a-zA-Z0-9_-][a-zA-Z0-9_.-]*\.(?:avif|gif|jpe?g|png|svg|webp)$/i.test(attrs.src||'') || attrs.src.split('/').includes('..')) throw new Error(`Image must be inside images/: ${attrs.src}`);
        return {tagName:tag,attribs:{...attrs,src:`resources/projects/${id}/${attrs.src}`,loading:'lazy'}};
      }
    }
  });
}
