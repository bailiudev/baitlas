// Resolve before validation and Markdown compilation so each locale follows
// the same constraints as a monolingual project.
export function localized(value,language){
  if(!value || typeof value!=='object')return value;
  if(Object.hasOwn(value,'en')||Object.hasOwn(value,'zh')){
    if(typeof value.en!=='string'||!value.en.trim()||
      Object.keys(value).some(k=>!['en','zh'].includes(k)||typeof value[k]!=='string'))
      throw Error('Invalid localized text: '+JSON.stringify(value));
    return value[language]?.trim()?value[language]:value.en;
  }
  for(const key of Object.keys(value))value[key]=localized(value[key],language);
  return value;
}

// Only differing text goes in the runtime dictionary. Never duplicate GPS
// tracks, image assets, styles or the terrain manifest.
export function translations(base,translated){
  const changes=[];
  function visit(a,b,path){
    if(a===b)return;
    if(typeof a==='string'&&typeof b==='string'){
      changes.push([path,b]);
      return;
    }
    if(!a||!b||typeof a!=='object'||typeof b!=='object')
      throw Error('Language-dependent structure: '+path.join('.'));
    for(const key of Object.keys(b))visit(a[key],b[key],[...path,key]);
  }
  visit(base,translated,[]);
  return changes;
}
