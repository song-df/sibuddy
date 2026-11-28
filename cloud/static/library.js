'use strict';

// The vault key exists only in this page. The cloud stores authenticated ciphertext.
const cloudLibrary = (() => {
  const enc = new TextEncoder(), dec = new TextDecoder();
  const entries = new Map(), revisions = new Map(), permitted = new Set();
  let masterBytes, sessionProfile, state, master, pendingVault, cursor = 0, generation = 0, editing = '', syncing = false;
  const root = '/sibuddy/library';
  const random = n => crypto.getRandomValues(new Uint8Array(n));
  const importKey = raw => crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt']);
  const join = (...parts) => {
    const result = new Uint8Array(parts.reduce((n,p)=>n+p.length,0));
    let offset=0;
    for(const part of parts){ result.set(part,offset); offset+=part.length; }
    return result;
  };
  function b64(bytes) {
    let text='';
    for(let i=0;i<bytes.length;i+=16384) text+=String.fromCharCode(...bytes.subarray(i,i+16384));
    return btoa(text);
  }
  async function passwordKey(pass,salt) {
    const material=await crypto.subtle.importKey('raw',enc.encode(pass),'PBKDF2',false,['deriveKey']);
    return crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',iterations:600000,salt},material,
      {name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  }
  async function seal(key,bytes,label) {
    const iv=random(12);
    return join(iv,new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(label)},key,bytes)));
  }
  async function unseal(key,bytes,label) {
    return new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(0,12),additionalData:enc.encode(label)},key,bytes.slice(12)));
  }
  function label(...parts){return JSON.stringify(['sibuddy-v1',state.owner,...parts]);}
  const uuid=()=>crypto.randomUUID().replaceAll('-','');
  const profileId='00000000000000000000000000000001';
  function bind(id,fn) {
    byId(id).addEventListener('submit',async event=>{
      event.preventDefault();
      const button=event.submitter;
      if(button) button.disabled=true;
      const output=byId(id==='library-unlock'?'vault-notice':'node-message');
      const session=csrf;
      try {
        if(!state) await refresh();
        if(!state || session!==csrf) throw Error('账号会话已改变，请重新打开工作台。');
        await fn();
      } catch(e){output.textContent=e.name==='OperationError'?'解锁失败，请核对口令或恢复密钥。':e.message;}
      finally { if(button) button.disabled=false; }
    });
  }
  function lock() {
    generation++; syncing=false; if(masterBytes)masterBytes.fill(0); masterBytes=null; sessionProfile=null; master=null; pendingVault=null; entries.clear(); revisions.clear(); permitted.clear();
    editing=''; cursor=0; byId('vault-pass').value=''; byId('vault-notice').textContent='';
    byId('library-model').reset(); byId('assistant-resource').reset(); byId('assistant-prompt').value='';
    byId('vault-confirm').hidden=true; byId('vault-lock').hidden=true; byId('library-unlock').hidden=false;
    byId('vault-submit').textContent=state?.vault?'解锁资料库':'建立资料库';
    byId('memory-list').replaceChildren();
    if(workbenchNode==='account'){resetWorkbench(); workbenchNode='account';threadId=newCloudId();drawWorkbench();}
  }
  function close(){lock();state=null;workbenchNode='';}
  function selectSource(){
    const source=byId('model-source').value;
    byId('pc-choice').hidden=source!=='pc';byId('fallback-choice').hidden=source!=='pc';
    const own=source==='own'||(source==='pc'&&byId('model-fallback').value==='own');
    for(const id of ['model-address','model-name','model-key']) {
      byId(id).hidden=!own; document.querySelector('label[for="'+id+'"]').hidden=!own;
    }
  }
  async function open(account) {
    const session=csrf, info=await api(root);
    if(csrf!==session)return;
    if(state && state.owner!==info.owner) close();
    state=info;
    workbenchNode='account';threadId=threadId||newCloudId();
    const pro=info.rights.edition==='advanced';
    byId('empty-title').textContent='今天想聊些什么？';
    byId('empty-hint').textContent='懂你的工作，守护你的隐私';
    byId('active-node').textContent=pro?'Pro':'基础版';
    byId('sidebar-node').querySelector('span').textContent='账号与模型';
    byId('edition-services').hidden=!info.upgrades;
    byId('pc-download').hidden=!pro;
    byId('authorize-sync').hidden=!pro||!info.nodes?.length;
    byId('library-sync-state').textContent=pro?(info.nodes||[]).map(n=>n.label+' · '+(!n.key?'电脑离线或锁定':!n.granted?'待授权':({synced:'已同步',failed:'同步失败，保留双方资料',pending:'待同步'}[n.sync]||'待同步'))).join('，'):'';
    byId('node-history').hidden=!pro||nativeAccount||!account.nodes?.length;
    byId('edition-usage').textContent=pro?'平台用量 '+info.rights.used_calls+' / '+info.rights.call_limit+' 次':'基础版 · 自备模型';
    byId('edition-apply').textContent=pro?'申请本周远程部署指导':'申请升级 Pro';
    byId('edition-apply').disabled=pro?info.rights.guidance!=='available':!!info.rights.upgrade_pending;
    for(const el of document.querySelectorAll('[data-pro]')) el.hidden=!pro||nativeAccount;
    for(const id of ['assistant-node','workbench-model','nodes']){
      byId(id).hidden=true;
      const label=document.querySelector('label[for="'+id+'"]');if(label)label.hidden=true;
    }
    byId('workbench-model').nextElementSibling.hidden=true;
    const editingModel=byId('node-panel').open && document.activeElement?.closest('#library-model');
    if(!editingModel){
    byId('model-source').replaceChildren(new Option('自备模型','own'));
    if(pro) { byId('model-source').add(new Option('平台额度','platform')); byId('model-source').add(new Option('PC 本机模型','pc')); }
    byId('model-source').value=info.policy.mode;
    byId('model-fallback').value=info.policy.fallback;
    const choices=byId('pc-model');choices.replaceChildren();
    for(const node of info.nodes||[]){
      for(const p of node.models||[]){
        if(p.machine)choices.add(new Option(node.label+' · '+p.model,JSON.stringify([node.id,p.id])));
      }
    }
    if(info.policy.node)choices.value=JSON.stringify([info.policy.node,info.policy.model]);
    }
    byId('vault-submit').textContent=info.vault?'解锁资料库':'建立资料库';
    byId('vault-pass').placeholder=info.vault?'输入资料库口令':'为云端记忆设置独立口令';
    selectSource(); draw(); renderMemory();
  }
  function draw() {
    workbenchRecords.clear();threadChanges.clear();
    for(const [id,v] of entries) {
      if(v.kind==='turn')workbenchRecords.set(id,{...v,id,kind:'chat',state:v.ephemeral?'session':'stored'});
      if(v.kind==='thread')threadChanges.set(v.thread,v.action);
    }
    drawWorkbench();
    const profile=entries.get(profileId)||sessionProfile;
    const source=state.policy.mode;
    setModelLabel(source==='pc'?'PC 工作模型':source==='platform'?'平台额度':profile?.model||'配置模型',source==='pc'?'local':'');
    byId('assistant-route').textContent=source==='pc'&&!state.policy.fallback?'所有 AI 处理限所选 PC 本机模型。':'按账号选择的模型处理已授权内容。';
  }
  async function pull() {
    if(!master || syncing)return;
    syncing=true;
    const key=master, gen=generation;
    try {
      let more=true;
      while(more){
        const page=await api(root+'/items?after='+cursor);
        if(gen!==generation)return;
        for(const item of page.items){
          let value=null;
          if(item.sealed){
            const bytes=fromBase64(item.sealed), aad=label(item.id,item.kind,item.revision);
            const dek=await unseal(key,bytes.slice(0,60),aad+'/key');
            value=JSON.parse(dec.decode(await unseal(await importKey(dek),bytes.slice(60),aad)));
          }
          if(gen!==generation)return;
          revisions.set(item.id,item.revision);
          if(value)entries.set(item.id,{...value,kind:item.kind});else{entries.delete(item.id);permitted.delete(item.id);}
          cursor=item.sequence;
        }
        more=page.more;
      }
      draw();renderMemory();
    } finally {if(gen===generation) syncing=false;}
  }
  async function put(id,kind,value) {
    if(!master)throw Error('请先解锁云端记忆库。');
    const base=revisions.get(id)||0, aad=label(id,kind,base+1), gen=generation;
    let sealed='';
    if(value){
      const dek=random(32);
      sealed=b64(join(await seal(master,dek,aad+'/key'),await seal(await importKey(dek),enc.encode(JSON.stringify(value)),aad)));
    }
    if(gen!==generation)throw Error('资料库已锁定。');
    const row=await api(root+'/items','POST',{id,kind,base,sealed});
    if(gen!==generation)return;
    revisions.set(id,row.revision);
    if(value)entries.set(id,{...value,kind});else{entries.delete(id);permitted.delete(id);}
    draw();renderMemory();
  }
  function renderMemory() {
    const list=byId('memory-list');list.replaceChildren();
    for(const [id,v] of entries){
      if(v.kind!=='memory')continue;
      const card=document.createElement('details');list.append(card);
      text(card,'summary',v.title||'收藏');text(card,'p',v.text);
      if(v.file){
        const download=text(card,'button','下载 '+v.file.name,'quiet-button');
        download.type='button';download.onclick=()=>{
          const url=URL.createObjectURL(new Blob([fromBase64(v.file.content_base64)]));
          const a=document.createElement('a');a.href=url;a.download=v.file.name;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
        };
      }
      const labelEl=document.createElement('label'), check=document.createElement('input');
      check.type='checkbox';check.disabled=Array.isArray(v.properties?.allowed_purposes)&&!v.properties.allowed_purposes.includes('owner');
      check.checked=!check.disabled&&permitted.has(id);check.onchange=()=>check.checked?permitted.add(id):permitted.delete(id);
      labelEl.append(check,'允许本次对话使用这条记忆的文字');card.append(labelEl);
      const edit=text(card,'button','编辑','quiet-button');edit.type='button';
      edit.onclick=()=>{editing=id;byId('resource-title').value=v.title;byId('resource-text').value=v.text;byId('resource-text').focus();};
      const del=text(card,'button','删除','quiet-button');del.type='button';
      del.onclick=async()=>{if(confirm('删除这条记忆及其同步副本？'))try{await put(id,'memory',null);}catch(e){byId('vault-notice').textContent=e.message;}};
    }
  }
  async function unlocked(raw) {
    masterBytes=raw;master=await importKey(raw);byId('library-unlock').hidden=true;byId('vault-lock').hidden=false;
    byId('vault-confirm').hidden=true;byId('vault-notice').textContent='资料库已解锁。';byId('vault-pass').value='';
    await pull();
    const profile=entries.get(profileId)||sessionProfile;
    if(profile){byId('model-address').value=profile.base_url;byId('model-name').value=profile.model;}
    // A bound PC provides a temporary ECDH public key after its local vault is unlocked.
    if(state.rights.edition==='advanced')await shareWithPC(raw);
  }
  async function shareWithPC(raw){
    if(window.sibuddyShareWithPC)await window.sibuddyShareWithPC({raw,state,root,importKey,seal,label,b64});
  }
  function install(){
    byId('model-source').onchange=selectSource;byId('model-fallback').onchange=selectSource;
    byId('vault-lock').onclick=lock;
    byId('authorize-sync').onclick=async()=>{
      if(!masterBytes){byId('node-message').textContent='请先解锁资料库。';return;}
      try{await shareWithPC(masterBytes);await refresh();}catch(e){byId('node-message').textContent=e.message;}
    };
    byId('resource-panel').addEventListener('toggle',()=>{if(byId('resource-panel').open&&master)pull().catch(e=>byId('vault-notice').textContent=e.message);});
    bind('library-unlock',async()=>{
      const pass=byId('vault-pass').value, vault=state.vault;
      if(vault){
        const recovery=byId('vault-recover').checked;
        const key=recovery?await importKey(fromBase64(pass.trim())):await passwordKey(pass,fromBase64(vault.salt));
        await unlocked(await unseal(key,fromBase64(recovery?vault.recovery:vault.password),label(recovery?'recovery':'password')));
      }else{
        if(pass.length<8)throw Error('请设置至少 8 位的资料库口令。');
        const raw=random(32),recovery=random(32),salt=random(16);
        const vault={salt:b64(salt),password:b64(await seal(await passwordKey(pass,salt),raw,label('password'))),
          recovery:b64(await seal(await importKey(recovery),raw,label('recovery')))};
        pendingVault={raw,vault};byId('vault-notice').textContent='请离线保存恢复密钥：'+b64(recovery);
        byId('vault-confirm').hidden=false;
      }
    });
    byId('vault-confirm').onclick=async()=>{
      const pending=pendingVault;if(!pending)return;
      try{await api(root+'/vault','POST',pending.vault);state.vault=pending.vault;pendingVault=null;await unlocked(pending.raw);}
      catch(e){byId('vault-notice').textContent=e.message;}
    };
    bind('library-model',async()=>{
      const mode=byId('model-source').value, fallback=mode==='pc'?byId('model-fallback').value:'';
      let external;
      if(mode==='own'||fallback==='own'){
        const base_url=byId('model-address').value.trim(),model=byId('model-name').value.trim();
        const old=entries.get(profileId)||sessionProfile;
        const api_key=byId('model-key').value.trim()||(old?.base_url===base_url?old.api_key:'');
        if(!/^https:\/\//.test(base_url)||!model||!api_key)throw Error('请填写 HTTPS 模型地址、模型名及 Key。');
        external={base_url,model};
        if(master) await put(profileId,'profile',{base_url,model,api_key});
        else sessionProfile={base_url,model,api_key}; byId('model-key').value='';
      }
      const [node,model]=mode==='pc'?JSON.parse(byId('pc-model').value||'["",""]'):['',''];
      state.policy=await api(root+'/policy','POST',{mode,node,model,fallback,external});
      draw();byId('node-message').textContent=sessionProfile&&!master?'工作模型已选中。本次登录使用的 Key 可在解锁后保存。':'工作模型已保存。';
    });
    bind('edition-request',async()=>{
      const pro=state.rights.edition==='advanced';
      await api('/sibuddy/'+(pro?'guidance':'upgrade'),'POST',{contact:byId('edition-contact').value.trim()});
      await refresh();byId('node-message').textContent='申请已提交。';
    });
  }
  async function manageThread(thread,action) {
    if(action==='delete'){
      for(const [id,v] of [...entries])if(v.kind==='turn'&&v.conversation_id===thread)await put(id,'turn',null);
    }
    const old=[...entries].find(([,v])=>v.kind==='thread'&&v.thread===thread);
    await put(old?.[0]||uuid(),'thread',{thread,action});
  }
  async function submit(event,kind) {
    if(working)return;
    const msg=byId(kind==='chat'?'assistant-message':'resource-message');
    if(!master&&kind==='collection'){if(!byId('resource-panel').open)byId('resource-panel').showModal();byId('vault-notice').textContent='请先建立或解锁云端记忆库。';return;}
    working=true;updateComposer();const gen=generation;
    try{
      if(kind==='collection'){
        const old=entries.get(editing), input=byId('resource-file').files[0];
        const file=input?await fileData(input):old?.file;
        const v={...old,title:byId('resource-title').value.trim(),text:byId('resource-text').value.trim(),file:file||null};
        if(!v.text&&!file)throw Error('请填写文字或选择文件。');
        await put(editing||uuid(),'memory',v);editing='';byId('assistant-resource').reset();msg.textContent='已保存到云端记忆库。';return;
      }
      const prompt=byId('assistant-prompt').value.trim();if(!prompt)return;
      const memories=[...permitted].map(id=>entries.get(id)).filter(v=>v && (!v.properties?.allowed_purposes || v.properties.allowed_purposes.includes('owner'))).map(v=>v.title+'\n'+v.text);
      const history=[...entries.values()].filter(v=>v.kind==='turn'&&v.conversation_id===threadId).sort((a,b)=>a.created_at.localeCompare(b.created_at)).slice(-12)
        .flatMap(v=>[{role:'user',content:v.text},{role:'assistant',content:v.assistant}]);
      const id=uuid(), conversation_id=threadId;
      const data={id,text:memories.length?'本人授权参考的记忆：\n'+memories.join('\n\n')+'\n\n我的问题：'+prompt:prompt,history,source:state.policy.mode};
      if(data.source==='own')data.profile=entries.get(profileId)||sessionProfile;
      msg.textContent='正在等待工作模型…';
      let reply;
      try{reply=await api(root+'/answer','POST',data);}
      catch(e){
        if(e.status!==503||data.source!=='pc'||!state.policy.fallback||!confirm('PC 模型尚未接单，使用账号已允许的备用模型？'))throw e;
        data.source=state.policy.fallback;if(data.source==='own')data.profile=entries.get(profileId)||sessionProfile;
        reply=await api(root+'/answer','POST',data);
      }
      if(gen!==generation)return;
      const turn={kind:'turn',text:prompt,assistant:reply.assistant,model:reply.model,route:reply.route,
        origin:nativeAccount?'phone':'cloud',conversation_id,created_at:new Date().toISOString()};
      if(master) await put(id,'turn',turn);
      else {entries.set(id,{...turn,ephemeral:true});draw();}
      if(byId('assistant-prompt').value.trim()===prompt)byId('assistant-prompt').value='';
      msg.textContent=master?'':'资料库已锁定，本次对话仅在当前页面保存。';
    }catch(e){msg.textContent=e.message;}finally{working=false;updateComposer();}
  }
  document.addEventListener('DOMContentLoaded',install);
  function changeThread(){permitted.clear(); renderMemory();}
  return {open,close,submit,manageThread,changeThread};
})();
