// Compatibility entry only. The single waiter panel lives in web-client /mozo.
const target=new URL(window.location.href);
target.port=window.location.port==='4175'?'4173':'5173';
target.pathname='/mozo';target.search='';target.hash='';
window.location.replace(target.href);
