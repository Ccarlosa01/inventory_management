'use strict';
window.WPM = (() => {
  const cfg = window.WPM_CONFIG;
  const token = () => localStorage.getItem(cfg.tokenKey) || '';
  function clear() { localStorage.removeItem(cfg.tokenKey); }
  async function api(action, fields={}, authenticated=true) {
    const payload = {...fields, action};
    if (authenticated) { if (!token()) throw Error('Please sign in again.'); payload.token=token(); }
    let response, result;
    try {
      response = await fetch(cfg.centralUrl, {method:'POST', body:JSON.stringify(payload), redirect:'follow', cache:'no-store'});
      if (!response.ok) throw Error('HTTP '+response.status);
      result=await response.json();
    } catch(e) { throw Error('Could not reach Central Administration. Check the web app deployment and your connection.'); }
    if (!result || result.success!==true) {
      const message=String(result?.message || 'Request failed.');
      if (authenticated && /sign in again/i.test(message)) { clear(); location.replace('login.html'); }
      throw Error(message);
    }
    return result;
  }
  function saveToken(value) { if(typeof value!=='string'||!value) throw Error('Login did not return a token.'); localStorage.setItem(cfg.tokenKey,value); }
  function el(tag, text, cls) {const e=document.createElement(tag); if(text!==undefined && text!==null)e.textContent=String(text); if(cls)e.className=cls; return e;}
  function msg(target, text='', error=false) {target.textContent=text; target.className='message'+(text?(error?' error':' success'):'');}
  function actionButton(text, handler, cls='secondary') {const b=el('button',text,cls);b.type='button';b.addEventListener('click',handler);return b;}
  async function busy(button, status, task) { if(button.disabled)return; button.disabled=true; msg(status); try{await task();}catch(e){msg(status,e.message,true);}finally{button.disabled=false;} }
  function option(value,label=value){const o=el('option',label);o.value=value;return o;}
  function fillSelect(select,items){select.replaceChildren(...items.map(x=>option(x.value,x.label)));}
  function date(value){if(!value)return '—';const d=new Date(value);return Number.isNaN(d.valueOf())?String(value):d.toLocaleString();}
  function table(headers, rows){const wrap=el('div',null,'table-wrap'), t=el('table'), head=el('thead'), hr=el('tr');headers.forEach(h=>hr.append(el('th',h)));head.append(hr);t.append(head);const body=el('tbody');for(const row of rows){const tr=el('tr');for(const value of row){const td=el('td');if(value instanceof Node)td.append(value);else td.textContent=String(value??'—');tr.append(td);}body.append(tr);}t.append(body);wrap.append(t);return wrap;}
  function logout(){clear();location.replace('login.html');}
  async function profile(){if(!token()){location.replace('login.html');throw Error('Please sign in.');}return api('getProfile');}
  return {api,token,saveToken,clear,el,msg,busy,actionButton,option,fillSelect,date,table,logout,profile};
})();
