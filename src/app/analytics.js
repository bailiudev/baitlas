const measurementId='G-4EYYB4PNC5';
let enabled=false;

function gtag(){
  window.dataLayer.push(arguments);
}

export function startAnalytics(){
  if(enabled||!['baitlas.com','www.baitlas.com'].includes(location.hostname))return;
  enabled=true;
  window.dataLayer=window.dataLayer||[];
  gtag('js',new Date());
  // One automatic page view per document. Map state changes use custom events.
  gtag('config',measurementId,{allow_google_signals:false,allow_ad_personalization_signals:false});
  const script=document.createElement('script');
  script.async=true;
  script.src='https://www.googletagmanager.com/gtag/js?id='+measurementId;
  document.head.append(script);
}

export function track(name,params={}){
  if(enabled)gtag('event',name,{project_id:document.body.dataset.project,...params});
}
