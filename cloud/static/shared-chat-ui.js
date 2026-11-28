(() => {
  'use strict';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const paths = {
    home:'M3 10 12 3l9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z',
    library:'M4 4h5v16H4zM12 4h3v16h-3zM18 4l3 15',
    phone:'M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM11 18h2',
    upload:'M12 16V3m-5 5 5-5 5 5M4 16v5h16v-5',
    layers:'m3 7 9-5 9 5-9 5zM3 12l9 5 9-5M3 17l9 5 9-5',
    file:'M14 3H5v18h14V8zM14 3v5h5M8 12h8M8 16h6',
    sparkles:'m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5zM20 2v4M18 4h4',
    search:'M16 16l5 5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0',
    check:'m5 12 4 4L19 6',
    identity:'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 21v-2a8 8 0 0 1 16 0v2',
    history:'M3 11a9 9 0 1 1 3 8M3 4v7h7M12 7v5l3 2',
    shield:'m12 2 9 4v6c0 5-9 10-9 10S3 17 3 12V6zM8 12l3 3 5-6',
    share:'M8 8 16 4M8 14l8 5M8 11a3 3 0 1 1-6 0 3 3 0 0 1 6 0M22 3a3 3 0 1 1-6 0 3 3 0 0 1 6 0M22 20a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
    inbox:'M3 4h18v16H3zM3 13h5l2 3h4l2-3h5',
    globe:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M3 12h18M12 3c5 5 5 13 0 18-5-5-5-13 0-18',
    message:'M21 4H3v14h5l4 4v-4h9zM7 9h10M7 13h6',
    sliders:'M5 3v5m0 6v7M12 3v11m0 5v2M19 3v2m0 6v10M2 8h6v6H2zM9 14h6v5H9zM16 5h6v6h-6z',
    edit:'m4 16 12-12 4 4L8 20H4zM14 6l4 4',
    key:'M14 8a5 5 0 1 1-10 0 5 5 0 0 1 10 0M12 12l9 9M17 17l3-3M14 14l3-3',
    send:'m3 3 19 9-19 9 4-9zM7 12h15',
    chart:'M4 3v18h17M8 16v-5M13 16V7M18 16v-8',
    calendar:'M3 5h18v16H3zM7 2v6M17 2v6M3 10h18M7 14h3M14 14h3',
    settings:'M9 3h6l1 4 4 1v7l-4 1-1 5H9l-1-5-4-1V8l4-1zM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
    monitor:'M2 3h20v14H2zM8 21h8M12 17v4',
    cpu:'M6 6h12v12H6zM9 9h6v6H9zM9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4',
    database:'M3 5c0-4 18-4 18 0s-18 4-18 0v14c0 4 18 4 18 0V5M3 12c0 4 18 4 18 0',
    trash:'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7',
    terminal:'M3 4h18v16H3zM6 8l4 4-4 4M13 16h5',
    lock:'M5 10h14v11H5zM8 10V6a4 4 0 0 1 8 0v4M12 14v3',
    alert:'m12 3 10 18H2zM12 9v5M12 17v1',
    users:'M15 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M3 21v-2a8 8 0 0 1 16 0v2M18 3c4 1 4 7 0 8M20 14c3 1 3 4 3 7',
    arrow:'M4 12h16M14 6l6 6-6 6',
    chevron:'m9 5 7 7-7 7',
    plus:'M12 5v14M5 12h14',
    close:'m6 6 12 12M18 6 6 18',
    menu:'M4 6h16M4 12h16M4 18h16',
    sun:'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1 1M18 18l1 1M5 19l1-1M18 6l1-1',
    moon:'M21 13A9 9 0 0 1 11 3a9 9 0 1 0 10 10',
    pause:'M8 5v14M16 5v14',
    play:'m8 4 13 8-13 8z',
    bell:'M5 16h14l-2-4V8a5 5 0 0 0-10 0v4zM10 20h4',
    download:'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
    folder:'M3 5h7l2 3h9v13H3z',
    eye:'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
    refresh:'M3 10a9 9 0 0 1 15-6l3 3M21 2v5h-5M21 14a9 9 0 0 1-15 6l-3-3M3 22v-5h5',
    mic:'M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3M5 11a7 7 0 0 0 14 0M12 18v3M9 21h6'
  };
  const icon=(name,size=18)=>`<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]||paths.file}"/></svg>`;
  function submitChatOnEnter(event, form) {
    if (!form || event.defaultPrevented || event.key !== 'Enter' || event.shiftKey ||
        event.altKey || event.ctrlKey || event.metaKey || event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    const send = form.querySelector('button[type="submit"]');
    if (!event.repeat && send && !send.disabled && event.target.value.trim()) form.requestSubmit(send);
  }
  const btn=(label,action,variant='secondary',extra='')=>`<button type="button" class="btn btn-${variant}" ${action?`data-action="${esc(action)}"`:''} ${extra}>${label}</button>`;
  const field=(label,name,value='',type='text',extra='')=>`<label class="field"><span>${esc(label)}</span><input type="${esc(type)}" name="${esc(name)}" value="${esc(value)}" ${extra}></label>`;
  window.SibuddyUI = {
    conversationGroups: {pc: '电脑端对话', cloud: '云端对话', phone: '手机端对话'},
    esc,icon,btn,field,submitChatOnEnter,
    recordingStrip() {
      return `<button type="button" class="chat-record-cancel" data-action="chat-voice-cancel" aria-label="取消录音" title="取消录音">${icon('close', 16)}</button><canvas class="chat-voice-wave" role="img" aria-label="麦克风实时音波"></canvas>`;
    },
    drawVoiceWave(canvas, levels) {
      if (!canvas) return;
      const width = canvas.clientWidth, height = canvas.clientHeight;
      if (!width || !height) return;
      const scale = window.devicePixelRatio || 1;
      if (canvas.width !== Math.round(width * scale)) canvas.width = Math.round(width * scale);
      if (canvas.height !== Math.round(height * scale)) canvas.height = Math.round(height * scale);
      const ctx = canvas.getContext('2d');
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      ctx.clearRect(0, 0, width, height);
      const count = Math.max(1, Math.min(levels.length, Math.floor(width / 7)));
      const step = width / count;
      ctx.strokeStyle = getComputedStyle(canvas).color;
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      for (let i = 0; i < count; i++) {
        const rms = levels[levels.length - count + i];
        const halfBar = Math.min((height - 4) / 2, Math.sqrt(rms) * 23);
        const x = (i + 0.5) * step;
        ctx.globalAlpha = 0.45 + 0.55 * (i + 1) / count;
        ctx.beginPath();
        ctx.moveTo(x, height / 2 - halfBar);
        ctx.lineTo(x, height / 2 + Math.max(0.1, halfBar));
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    },
    manageButton: item => btn('⋯','manage-thread','ghost',`data-thread-id="${esc(item.id)}" aria-label="管理对话：${esc(item.title)}" title="管理对话"`),
    manageDialog(item, apply, opener) {
      const dialog = document.createElement('dialog');
      dialog.className = 'thread-menu'; dialog.setAttribute('aria-label','管理对话');
      if (opener) dialog.classList.add('thread-dropdown');
      dialog.innerHTML = `<h3>${esc(item.title)}</h3><form method="dialog"><button value="cancel" autofocus>关闭</button>
        <button type="button" data-op="${item.archived ? 'restore' : 'archive'}">${item.archived ? '移出存档' : '存档'}</button>
        <button type="button" data-op="delete">删除对话</button></form><p role="status"></p>`;
      document.body.append(dialog);
      dialog.addEventListener('close',()=>dialog.remove(),{once:true});
      if (opener) {
        const cancel = dialog.querySelector('[value="cancel"]');
        cancel.hidden = true;
        cancel.textContent = '取消';
        dialog.querySelector('[data-op]').autofocus = true;
        const position = () => {
          if (!opener.isConnected) { dialog.close(); return; }
          const anchor = opener.getBoundingClientRect(), box = dialog.getBoundingClientRect();
          const below = anchor.bottom + 4;
          dialog.style.left = Math.max(8, Math.min(anchor.right - box.width, innerWidth - box.width - 8)) + 'px';
          dialog.style.top = (below + box.height <= innerHeight - 8 ? below : Math.max(8, anchor.top - box.height - 4)) + 'px';
        };
        const resize = new ResizeObserver(position);
        resize.observe(dialog);
        window.addEventListener('resize', position);
        window.addEventListener('scroll', position, true);
        opener.focus({preventScroll:true});
        opener.setAttribute('aria-expanded','true');
        dialog.addEventListener('close', () => {
          resize.disconnect();
          window.removeEventListener('resize', position);
          window.removeEventListener('scroll', position, true);
          opener.setAttribute('aria-expanded','false');
        }, {once:true});
        dialog.addEventListener('click', event => {
          if (event.target !== dialog) return;
          const box = dialog.getBoundingClientRect();
          if (event.clientX < box.left || event.clientX >= box.right || event.clientY < box.top || event.clientY >= box.bottom) dialog.close();
        });
        dialog.addEventListener('keydown', event => {
          if (!['ArrowDown','ArrowUp'].includes(event.key)) return;
          const buttons = [...dialog.querySelectorAll('button:not([hidden]):not(:disabled)')];
          if (!buttons.length) return;
          event.preventDefault();
          buttons[(buttons.indexOf(document.activeElement) + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length].focus();
        });
        dialog.showModal();
        position();
      } else dialog.showModal();
      dialog.addEventListener('click',async event=>{
        const button=event.target.closest('[data-op]'); if (!button || button.disabled) return;
        const action=button.dataset.op, status=dialog.querySelector('[role="status"]');
        if (action==='delete' && !button.dataset.confirm) {
          status.textContent='将删除整段聊天记录，并按资料库规则清理依赖记录。此操作无法撤销。';
          button.dataset.confirm='true'; button.textContent='确认删除';
          if (opener) {
            dialog.querySelector('[value="cancel"]').hidden = false;
            dialog.querySelector('[data-op]:not([data-op="delete"])').hidden = true;
            dialog.querySelector('[value="cancel"]').focus();
          }
          return;
        }
        const buttons=[...dialog.querySelectorAll('button')];
        buttons.forEach(b=>b.disabled=true);
        try { await apply(action); dialog.close(); }
        catch(error) {status.textContent=error.message || '操作失败，请重试。'; buttons.forEach(b=>b.disabled=false);}
      });
    },
    helpButton:(topic,label="使用帮助")=>btn('<span aria-hidden="true">?</span>','usage-help','ghost',`data-topic="${esc(topic)}" aria-label="${esc(label)}" title="${esc(label)}"`),
    badge:(label,tone='muted')=>`<span class="badge badge-${esc(tone)}">${esc(label)}</span>`,
    textarea:(label,name,value='',extra='')=>`<label class="field"><span>${esc(label)}</span><textarea name="${esc(name)}" rows="5" ${extra}>${esc(value)}</textarea></label>`,
    select:(label,name,options,value='')=>`<label class="field"><span>${esc(label)}</span><select name="${esc(name)}">${options.map(o=>{const [v,l]=Array.isArray(o)?o:[o,o];return `<option value="${esc(v)}" ${String(v)===String(value)?'selected':''}>${esc(l)}</option>`;}).join('')}</select></label>`,
    panel:(title,body,extra='')=>`<section class="panel"><header class="panel-header"><h2>${title}</h2>${extra}</header><div class="panel-body">${body}</div></section>`,
    empty:(title,description,actionHTML='')=>`<div class="empty-state"><div class="empty-icon">${icon('layers',28)}</div><h3>${esc(title)}</h3><p>${esc(description)}</p>${actionHTML}</div>`,
    table:(headers,rows)=>`<div class="table-wrap"><table><thead><tr>${headers.map(h=>`<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map(row=>`<tr>${row.map(cell=>`<td>${cell}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`,
    row:(title,sub,right='',iconName='file')=>`<div class="item-row"><div class="item-icon">${icon(iconName)}</div><div class="item-copy"><strong>${title}</strong><span>${sub}</span></div><div class="item-end">${right}</div></div>`,
    stat:(label,value,sub='',tone='purple')=>`<div class="stat stat-${esc(tone)}"><span class="stat-label">${esc(label)}</span><strong class="metric">${esc(value)}</strong><span class="stat-sub">${esc(sub)}</span></div>`,
    notice:(text,tone='info')=>`<div class="notice notice-${esc(tone)}">${icon(tone==='danger'||tone==='warning'?'alert':'shield')}<div>${text}</div></div>`
  };
})();
