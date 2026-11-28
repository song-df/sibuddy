'use strict';

const nativeAccount = new URLSearchParams(location.search).get('client') === 'phone';
const scanned = false;
const byId = id => document.getElementById(id);
document.documentElement.dataset.console = 'account';
let csrf='', working=false;
function showAuthMode(mode) {
  const signup=mode==='signup';
  byId('auth-controls').hidden=signup;
  byId('login-methods').hidden=true;
  byId('scan-login').hidden=true;
  byId('message').textContent='';
  byId('notice').hidden=true;
  byId('title').hidden=!signup;
  if(signup)byId('title').textContent='注册云端账号';
  if(byId('registration')){byId('registration').hidden=!signup;byId('signup-invite').hidden=signup;}
}
function signedOut() {
  csrf='';cloudLibrary.close();resetWorkbench();setDrawer(false);
  for(const panel of document.querySelectorAll('dialog[open]'))panel.close();
  byId('entry').hidden=false;byId('workspace').hidden=true;
  byId('console-page').classList.remove('workbench-open');
  byId('device-options').hidden=true;byId('remember-control').hidden=false;
  byId('login-form').reset();showAuthMode('password');
}
async function refresh() {
  const account=await api('/account');
  await cloudLibrary.open(account);
  byId('account-name').textContent=account.username;
}
async function entered(state) {
  csrf=state.csrf_token;
  byId('entry').hidden=true;byId('workspace').hidden=false;
  byId('console-page').classList.add('workbench-open');
  await refresh();
}

async function cloudLoginProof(username, password) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({name:'PBKDF2', hash:'SHA-256', iterations:600000,
    salt:encoder.encode(document.documentElement.dataset.loginDomain+'\0'+username)}, key, 256);
  return 'cloud-login-v1.'+btoa(String.fromCharCode(...new Uint8Array(bits))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
}

async function api(path, method='GET', body) {
  const session = csrf;
  const response = await fetch('/api/v1/console'+path, {method, credentials:'same-origin',
    headers:{'Content-Type':'application/json', 'X-CSRF-Token':session}, body:body == null ? undefined : JSON.stringify(body)});
  const data = await response.json();
  if (!response.ok) {
    if (session && session === csrf && (response.status === 401 || data.detail?.code === 'csrf_invalid')) signedOut();
    throw Object.assign(new Error(data.detail?.message || '请求未完成，请重试。'), {status: response.status});
  }
  return data;
}


function text(parent, tag, value, className) {
  const element = document.createElement(tag);
  element.textContent = value;
  if (className) element.className = className;
  parent.append(element);
  return element;
}


let workbenchNode = '', workbenchPending = null, workbenchReading = false;
let renderedRecords = '', renderedNodes = '';
let workbenchNodes = [];
const workbenchRecords = new Map();
let threadId = '', archive = [], directory = [], historyVersion = 0, directoryRequest = 0;
let loadedThread = '', loadedStamp = '', renderedDirectory = '';
const drafts = new Map();
let modelCatalog=[], cloudFallback='', preferredModel='', threadChanges=new Map();

const newCloudId = () => 'cloud:' + crypto.randomUUID().replaceAll('-', '');
const fromBase64 = value => Uint8Array.from(atob(value), c => c.charCodeAt(0));
const toBase64 = value => btoa(String.fromCharCode(...new Uint8Array(value)));
function recordThread(item) { return item.conversation_id || 'cloud:legacy'; }


function threadDirectory() {
  const threads = new Map(directory.map(item => [item.id, item]));
  for (const item of workbenchRecords.values()) {
    if (item.kind !== 'chat') continue;
    const id = recordThread(item);
    if (!threads.has(id)) threads.set(id, {id, origin:item.origin || 'cloud', title:item.text?.slice(0,36) || '历史对话', updated_at:item.created_at});
  }
  for (const [id, draft] of drafts) {
    if (draft && !threads.has(id)) threads.set(id, {id, origin:'cloud', title:'新对话（草稿）'});
  }
  for (const [id, action] of threadChanges) {
    if (action==='delete') threads.delete(id);
    else if (threads.has(id)) threads.set(id,{...threads.get(id),archived:action==='archive'});
  }
  return [...threads.values()].sort((a,b) => (b.updated_at || '').localeCompare(a.updated_at || ''));
}

function drawDirectory() {
  const threads = threadDirectory();
  const version = JSON.stringify([threadId, threads]);
  if (version === renderedDirectory) return;
  renderedDirectory = version;
  const groups = document.createDocumentFragment();
  for (const [origin, label] of Object.entries({...window.SibuddyUI.conversationGroups,archived:'已存档'})) {
    const section = document.createElement('section');
    text(section, 'h2', label);
    const items = threads.filter(t => origin==='archived' ? t.archived : !t.archived && t.origin===origin);
    if (origin==='archived' && !items.length) continue;
    for (const item of items) {
      const row=document.createElement('div'); row.className='thread-row'; section.append(row);
      const button = text(row, 'button', item.title, 'nav-item');
      row.insertAdjacentHTML('beforeend',window.SibuddyUI.manageButton(item));
      button.type = 'button'; button.title = item.title;
      button.dataset.thread = item.id;
      if (threadId === item.id) { button.classList.add('current'); button.setAttribute('aria-current', 'page'); }
    }
    if (!items.length) text(section, 'small', '暂无对话');
    groups.append(section);
  }
  byId('thread-list').replaceChildren(groups);
  byId('workspace-title').textContent = threads.find(t => t.id === threadId)?.title || 'AI 对话';
}


function selectThread(id) {
  if (working || workbenchPending || !workbenchNode) return;
  if (id!==threadId && workbenchNode==='account') cloudLibrary.changeThread();
  drafts.set(threadId, byId('assistant-prompt').value);
  ++historyVersion; threadId = id; archive = []; loadedThread = ''; loadedStamp = '';
  byId('assistant-message').textContent = '';
  byId('assistant-prompt').value = drafts.get(id) || '';
  drawWorkbench(true); setDrawer(false);
  const item = directory.find(t => t.id === id);
  if (item && workbenchNode !== 'account') loadThread(item);
  byId('assistant-prompt').focus();
}

function resetWorkbench() {
  modelCatalog=[];cloudFallback='';preferredModel='';threadChanges.clear();
  workbenchNode = ''; ++historyVersion; ++directoryRequest;
  threadId = ''; directory = []; archive = []; loadedThread = ''; loadedStamp = ''; drafts.clear();
  renderedDirectory = ''; byId('thread-list').replaceChildren(); byId('history-status').textContent = '';
  workbenchPending = null;
  workbenchRecords.clear();
  renderedRecords = '';
  byId('assistant-log').replaceChildren();
  byId('resource-log').replaceChildren();
  byId('assistant-empty').hidden = false;
  byId('assistant-route').textContent = '';
  byId('assistant-message').textContent = '';
  byId('resource-message').textContent = '';
  byId('assistant-send').reset();
  byId('assistant-resource').reset();
}

function setModelLabel(label, route) {
  const current = byId('model-label');
  current.textContent = label;
  current.parentElement.dataset.route = route;
  current.parentElement.title = label;
}

function updateComposer() {
  const archived = threadDirectory().some(t => t.id === threadId && t.archived);
  byId('assistant-node').disabled = !workbenchNode || working;
  byId('assistant-prompt').disabled = !workbenchNode || archived;
  byId('assistant-prompt').placeholder = archived ? '移出存档后可继续聊天' : workbenchNode ? '告诉分身你的想法' : '等待可信电脑接入';
  byId('send-message').disabled = !workbenchNode || archived || working;
  for (const button of document.querySelectorAll('[data-needs-node]')) {
    button.disabled = !workbenchNode;
  }
}


function drawWorkbench(follow = false) {
  drawDirectory();
  updateComposer();
  const archived = new Set(archive.filter(m => m.role !== 'user').map(m => m.cloud_staging_id));
  const current = [...workbenchRecords.values()].filter(item => item.kind === 'chat' && recordThread(item) === threadId && !(item.state === 'synced' && archived.has(item.id)));
  const live = new Map(current.map(item => [item.id, item]));
  const saved = archive.filter(m => {
    const item = live.get(m.cloud_staging_id);
    return !item || !(m.role === 'user' ? item.text : item.assistant);
  });
  const items = [...saved.map(m => ({kind:'chat', text:m.role === 'user' ? m.text : '', assistant:m.role === 'user' ? '' : m.text,
    state:'synced', created_at:m.created_at})), ...current].sort((a,b) => (a.created_at || '').localeCompare(b.created_at || ''));
  const resources = [...workbenchRecords.values()].filter(item => item.kind === 'resource');
  const version = JSON.stringify([threadId, items, resources]);
  if (version === renderedRecords) return;
  renderedRecords = version;
  const container = byId('assistant-log');
  const scroll = byId('conversation-scroll');
  const top = scroll.scrollTop;
  const nearEnd = scroll.scrollHeight - scroll.clientHeight - top < 48;
  const messages = document.createDocumentFragment();
  const resourceRows = document.createDocumentFragment();
  for (const item of [...items, ...resources]) {
    const row = document.createElement('article');
    row.className = 'chat-turn';
    if (item.kind === 'resource') {
      row.classList.add('resource-turn');
      text(row, 'strong', item.title || '已提交资料');
    } else {
      if (item.text) text(row, 'p', item.text, 'user-text');
      if (item.assistant) {
        const response = document.createElement('div');
        response.className = 'agent-response';
        text(response, 'strong', 'AI拍档');
        text(response, 'p', item.assistant);
        row.append(response);
      }
    }
    const state = {session:'仅当前页面',stored:'已保存到云端',queued:'等待模型处理',running_local:'电脑模型处理中',running_cloud:'第三方模型处理中',
      ready:'已加密暂存，等待电脑接收',synced:'已同步到电脑'}[item.state] || item.state;
    const route = item.route === 'local' ? '电脑本地模型' : item.route === 'third_party' ? '第三方模型' : '';
    const outcome = item.status === 'failed' ? '处理失败' : item.status === 'unknown' ? '结果待确认' : '';
    text(row, 'small', [outcome, state, route, item.model].filter(Boolean).join(' · '), 'chat-status');
    (item.kind === 'resource' ? resourceRows : messages).append(row);
  }
  byId('resource-log').replaceChildren(resourceRows);
  byId('assistant-empty').hidden = items.length > 0;
  container.replaceChildren(messages);
  scroll.scrollTop = follow || nearEnd ? scroll.scrollHeight : top;
}


function fileData(file) {
  if (file.size > 4 * 1024 * 1024) throw new Error('文件超过 4 MiB。');
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({name:file.name, content_base64:reader.result.split(',')[1]});
    reader.onerror = () => reject(new Error('无法读取所选文件。'));
    reader.readAsDataURL(file);
  });
}


const narrow = matchMedia('(max-width: 740px)');
function setDrawer(open, restoreFocus = false) {
  const toggle = byId('open-navigation');
  byId('workbench-sidebar').classList.toggle('drawer-open', open);
  byId('agent-view').inert = open;
  byId('drawer-backdrop').hidden = !open;
  toggle.setAttribute('aria-expanded', String(open));
  if (open) byId('return-chat').focus();
  else if (restoreFocus) toggle.focus();
}
byId('open-navigation').addEventListener('click', () => setDrawer(true));
for (const id of ['close-navigation', 'drawer-backdrop']) {
  byId(id).addEventListener('click', () => setDrawer(false, true));
}
byId('return-chat').addEventListener('click', () => {
  selectThread(newCloudId());
});
narrow.addEventListener('change', () => setDrawer(false));
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !document.querySelector('dialog[open]') && !byId('drawer-backdrop').hidden) setDrawer(false, true);
});
for (const button of document.querySelectorAll('[data-open-panel]')) {
  button.addEventListener('click', () => {
    const panel = byId(button.dataset.openPanel);
    if (!byId('drawer-backdrop').hidden) setDrawer(false, true);
    panel.showModal();
  });
}
for (const button of document.querySelectorAll('[data-close-panel]')) {
  button.addEventListener('click', () => button.closest('dialog').close());
}

byId('login-form').addEventListener('submit',async event=>{
  event.preventDefault();if(working)return;working=true;
  try {
    const username=byId('username').value, proof=await cloudLoginProof(username,byId('password').value);
    const auth=await api('/login','POST',{username,proof,remember_login:byId('remember-login').checked});
    byId('login-form').reset();await entered(auth);
  } catch(e){byId('message').textContent=e.message;}
  finally{working=false;}
});
byId('logout').onclick=async()=>{await api('/logout','POST',{});signedOut();};
byId('refresh').onclick=()=>refresh().catch(e=>byId('node-message').textContent=e.message);
byId('assistant-send').onsubmit=event=>{event.preventDefault();cloudLibrary.submit(event,'chat');};
byId('assistant-resource').onsubmit=event=>{event.preventDefault();cloudLibrary.submit(event,'collection');};
byId('assistant-prompt').onkeydown=event=>window.SibuddyUI.submitChatOnEnter(event,event.target.form);
byId('send-message').innerHTML=window.SibuddyUI.icon('arrow',18);
byId('thread-list').onclick=event=>{
  const menu=event.target.closest('[data-thread-id]');
  if(menu){const item=threadDirectory().find(t=>t.id===menu.dataset.threadId);
    if(item)window.SibuddyUI.manageDialog(item,action=>cloudLibrary.manageThread(item.id,action),menu);
  }else{const row=event.target.closest('[data-thread]');if(row)selectThread(row.dataset.thread);}
};
byId('mobile-new-chat').onclick=()=>selectThread(newCloudId());
api('/session').then(entered).catch(signedOut);

if (byId('registration') && !scanned) {
  const address = byId('signup-address');
  const verify = byId('signup-verify');
  const message = byId('signup-message');
  let challenge = '';
  function updateSendButton(sent) {
    byId('signup-send').textContent = sent ? '重新发送验证码' : '发送验证码';
    byId('signup-send').classList.toggle('secondary', sent);
    byId('signup-send').classList.toggle('primary', !sent);
  }
  byId('show-signup').addEventListener('click', () => {
    if (working) return;
    updateSendButton(Boolean(challenge));
    showAuthMode('signup');
    address.focus();
  });
  byId('show-login').addEventListener('click', () => {
    if (working) return;
    challenge = '';
    verify.hidden = true;
    verify.reset();
    byId('signup-email').reset();
    message.textContent = '';
    showAuthMode('password');
    byId('username').focus();
  });
  address.addEventListener('input', () => {
    updateSendButton(false);
    challenge = '';
    verify.hidden = true;
    byId('signup-code').value = '';
    message.textContent = '';
  });
  byId('signup-email').addEventListener('submit', async event => {
    event.preventDefault();
    if (working) return;
    working = true;
    address.readOnly = true;
    message.textContent = '正在发送…';
    try {
      const result = await api('/registration/send', 'POST', {email:address.value.trim()});
      challenge = result.challenge;
      updateSendButton(true);
      verify.hidden = false;
      byId('signup-code').value = '';
      message.textContent = '验证码已发往 ' + address.value + '，10 分钟内有效。';
      byId('signup-code').focus();
    } catch (error) { message.textContent = error.message; }
    finally { working = false; address.readOnly = false; }
  });
  verify.addEventListener('submit', async event => {
    event.preventDefault();
    if (working || !challenge) return;
    working = true;
    address.readOnly = true;
    try {
      const username = byId('signup-name').value;
      const code = byId('signup-code').value;
      const proof = await cloudLoginProof(username, byId('signup-password').value);
      await api('/registration/verify', 'POST', {challenge, code, username, proof});
      challenge = '';
      verify.reset();
      verify.hidden = true;
      byId('signup-email').reset();
      message.textContent = '';
      showAuthMode('password');
      byId('username').value = username;
      byId('message').textContent = '邮箱已验证，账号已激活。请输入密码登录。';
      byId('password').focus();
    } catch (error) { message.textContent = error.message; }
    finally { working = false; address.readOnly = false; }
  });
}
