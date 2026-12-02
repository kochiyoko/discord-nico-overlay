export const adminKey=app=>new URLSearchParams(new URL(app.adminUrl).hash.slice(1)).get('admin');
export const viewKey=app=>new URLSearchParams(new URL(app.overlayUrl).hash.slice(1)).get('view');
export const adminHeaders=app=>({Authorization:`Bearer ${adminKey(app)}`});
export const adminState=async app=>(await fetch(app.base+'/api/state',{headers:adminHeaders(app)})).json();
export const eventsUrl=app=>`${app.base}/events?access=${viewKey(app)}`;
export const overlayUrl=(app,query='')=>{const url=new URL(app.overlayUrl);url.search=query;return url.href;};
