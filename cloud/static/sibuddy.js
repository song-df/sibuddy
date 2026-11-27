'use strict';
const el = id => document.getElementById(id);
const embedded = location.hash === '#app';
let csrf = '', config, challenge, rights, turns = [], busy = false;
function notice(message) { el('status').textContent = message; }
async function api(path, data) {
  const response = await fetch('/api/v1/console/' + path, {
    method: data === undefined ? 'GET' : 'POST', credentials: 'same-origin',
    headers: {'Content-Type':'application/json','X-CSRF-Token':csrf},
    body: data === undefined ? undefined : JSON.stringify(data)
  });
  const result = await response.json();
  if (!response.ok) {
    if (response.status === 401 && csrf && !embedded) location.reload();
    throw new Error(result.detail?.message || '云端请求失败。');
  }
  return result;
}
async function proof(username, password) {
  const encode = value => new TextEncoder().encode(value);
  const key = await crypto.subtle.importKey('raw', encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',iterations:600000,
    salt:encode(config.login_domain+'\0'+username)}, key, 256);
  return 'cloud-login-v1.' + btoa(String.fromCharCode(...new Uint8Array(bits))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
}
function onForm(id, callback) {
  el(id).onsubmit = async event => {
    event.preventDefault();
    const form = event.currentTarget, button = form.querySelector('button');
    if (button.disabled) return;
    button.disabled = true;
    try { await callback(new FormData(form)); }
    catch (error) { notice(error.message); }
    finally { button.disabled = false; }
  };
}
function modelControls() {
  el('profile').hidden = rights.edition === 'advanced' && el('route').value === 'managed';
}
async function refresh() {
  const prior = rights;
  rights = await api('sibuddy/account');
  const pro = rights.edition === 'advanced';
  el('edition').textContent = pro ? '进阶版 · sibuddy-pro' : '基础版';
  el('rights').hidden = !rights.upgrades;
  el('routeLabel').hidden = !pro;
  if (!prior || prior.edition !== rights.edition) {
    el('route').value = pro && rights.model_ready && rights.used_calls < rights.call_limit ? 'managed' : 'own';
    el('settings').open = el('route').value === 'own';
  }
  modelControls();
  el('proLinks').hidden = !pro || embedded;
  el('request').disabled = pro ? rights.guidance !== 'available' : rights.upgrade_pending;
  el('contactLabel').hidden = el('request').disabled;
  el('request').textContent = pro ? ({available:'申请本周远程指导',requested:'本周已申请',handled:'本周申请已处理'}[rights.guidance])
      : rights.upgrade_pending ? '已提交升级申请' : '申请升级';
  el('usage').textContent = pro ? ('平台模型已用 '+rights.used_calls+' / '+rights.call_limit+' 次。'
    +(rights.tokens == null ? '' : '供应商已返回 '+rights.tokens+' tokens。')
    +(rights.model_ready ? '' : '平台模型尚未配置。')+'电脑端远程部署指导初期每周一次。')
    : '进阶版提供平台模型额度、电脑私人节点和完整工作台。电脑端远程部署指导初期每周一次。';
}
async function enter(state) {
  csrf = state.csrf_token;
  await refresh();
  el('auth').hidden = true; el('desk').hidden = false; el('logout').hidden = embedded;
  el('login').reset(); el('verify').reset(); notice('');
}
async function login(form, registering) {
  const username = form.get('username').trim();
  const credentials = {username, proof:await proof(username,form.get('password'))};
  if (registering) await api('registration/verify',{...credentials, challenge, code:form.get('code')});
  await enter(await api('login',credentials));
}
onForm('login', form => login(form,false));
onForm('sendCode', async form => {
  const reply = await api('registration/send',{email:form.get('email').trim()});
  challenge = reply.challenge; el('verify').hidden = false; notice('请查收邮箱验证码。');
});
onForm('verify', form => login(form,true));
el('route').onchange = modelControls;
el('request').onclick = async () => {
  el('request').disabled = true;
  try { await api('sibuddy/'+(rights.edition === 'advanced' ? 'guidance' : 'upgrade'),{contact:el('contact').value.trim()}); await refresh(); notice('申请已提交。'); }
  catch (error) { notice(error.message); el('request').disabled = false; }
};
el('refresh').onclick = () => refresh().catch(error => notice(error.message));
el('logout').onclick = async () => {
  try { await api('logout',{}); location.reload(); } catch(error) { notice(error.message); }
};
el('clear').onclick = () => { if (!busy) { turns = []; el('messages').replaceChildren(); notice(''); } };
function message(who, content) {
  const item = document.createElement('article'), title = document.createElement('strong'), body = document.createElement('p');
  title.textContent = who; body.textContent = content; item.append(title,body); el('messages').append(item);
}
onForm('chat', async () => {
  const text = el('prompt').value.trim();
  if (!text || busy) return;
  let history = turns.slice(-24);
  const data = {id:crypto.randomUUID().replaceAll('-',''),text,history};
  if (!el('profile').hidden) {
    data.profile = {base_url:el('base').value.trim(),model:el('model').value.trim(),api_key:el('key').value.trim()};
    if (!Object.values(data.profile).every(Boolean)) {
      el('settings').open = true; notice('请先填写模型地址、名称和 API Key。'); return;
    }
  }
  while (history.length && new Blob([JSON.stringify(data)]).size > 125*1024) history.splice(0,2);
  busy = true; el('clear').disabled = true; notice('正在等待模型回复…');
  try {
    const result = await api('sibuddy/chat',data);
    message('你',text); message('AI拍档',result.assistant);
    turns.push({role:'user',content:text},{role:'assistant',content:result.assistant});
    if (el('prompt').value.trim() === text) el('prompt').value = '';
    notice(''); if (rights.upgrades) await refresh();
  } finally { busy = false; el('clear').disabled = false; }
});
(async () => {
  config = await api('sibuddy/config'); el('base').value = config.base_url; el('model').value = config.model;
  el('signup').hidden = !config.registration;
  try { await enter(embedded ? {csrf_token:'native-app'} : await api('session')); }
  catch (error) { el('auth').hidden = false; notice(csrf ? error.message : ''); }
})().catch(error => notice(error.message));
