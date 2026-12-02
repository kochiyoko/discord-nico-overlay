// Fragments are not sent as HTTP URLs. Clear them before using the authenticated APIs.
export function sessionKey(role){
  const storage=`nico-${role}-key-v1`,value=new URLSearchParams(location.hash.slice(1)).get(role);
  if(value&&/^[a-f0-9]{64}$/.test(value))sessionStorage.setItem(storage,value);
  if(location.hash)history.replaceState(null,'',location.pathname+location.search);
  return sessionStorage.getItem(storage)||'';
}
