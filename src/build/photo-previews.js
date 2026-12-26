import sharp from 'sharp';
import path from 'node:path';
import {mkdir} from 'node:fs/promises';

// Keep originals out of src/srcset, even on high-DPR screens.
export async function preparePhotos(item,dest,version) {
  const prefix=`resources/projects/${item.id}/`;
  const photos=new Map();
  await mkdir(path.join(dest,'images/previews'),{recursive:true});
  for(const file of item.runtimeAssets){
    if(!file.startsWith('images/')||file.startsWith('images/thumb_'))continue;
    const input=sharp(path.join(item.dir,file)).rotate();
    const variants=[];
    for(const width of [480,840]){
      const target=`images/previews/${path.basename(file)}-${width}.webp`;
      const info=await input.clone().resize({width,withoutEnlargement:true})
        .webp({quality:80}).toFile(path.join(dest,target));
      if(variants.at(-1)?.width!==info.width)variants.push({url:prefix+target+'?v='+version,...info});
      if(info.width<width)break;
    }
    photos.set(prefix+file,variants);
    if(file===`images/${item.project.home?.photo}.jpg`) item.cover=variants.at(-1).url.split('?')[0];
  }
  function previews(html) {
    let first=true;
    return html.replace(/<img\b([^>]*?)\s*\/?>/g,(_,attrs)=>{
      const src=attrs.match(/\ssrc="([^"]+)"/)?.[1];
      attrs=attrs.replace(/\s(?:src|loading)="[^"]*"/g,'');
      const variants=photos.get(src);
      if(!variants)throw new Error('Missing preview for '+src);
      const {width,height,url}=variants[0];
      const set=variants.map(v=>v.url+' '+v.width+'w').join(', ');
      const loading=first?'loading="eager" fetchpriority="high"':'loading="lazy"';
      first=false;
      return `<button type="button" class="photo-open" aria-haspopup="dialog" data-original="${src}?v=${version}"><img src="${url}" srcset="${set}" sizes="(max-width: 767px) calc(100vw - 36px), 420px" width="${width}" height="${height}"${attrs} ${loading} /></button>`;
    });
  }
  item.notes=previews(item.notes);
  for(const day of item.days)day.notes=previews(day.notes);
  for(const key of Object.keys(item.cards))item.cards[key]=previews(item.cards[key]);
}
