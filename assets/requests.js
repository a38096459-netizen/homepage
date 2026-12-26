// 영상 신청은 본인 확인을 거친 별도의 RPC만 사용한다.
window.VideoBoard = (() => {
  const { $, esc, fmt, readPage } = KIT;
  const states = {pending:'처리 대기', done:'처리 완료', declined:'제공 불가'};
  let admin, root, page = 0, pending = false, serial = 0, working = false;
  const drafts = new Map();
  async function rpc(name, args = {}) {
    const r = await readPage((client, signal) => client.rpc(name,args).abortSignal(signal));
    if (r.error) throw r.error;
    return r.data;
  }
  function badge(n) {
    const el = $('vrCount');
    if (!el) return;
    el.textContent = n;
    el.style.display = n ? '' : 'none';
  }
  async function count() {
    const start = serial;
    try {
      const data = await rpc('vr_list',{p_pending:true,p_offset:0});
      if (start === serial) badge(data.waiting);
    } catch { if (start === serial) badge(0); }
  }
  function msg(el, text, ok = false) {
    el.className = 'msg ' + (ok ? 'ok' : 'err');
    el.textContent = text;
  }
  function init() {
    root = $('vrBoard');
    admin = !$('vrForm');
    pending = admin;
    root.innerHTML = '<div class="vrRow vrFilters"><h2>'+(admin?'영상 신청':'내 신청 내역')+'</h2>'+
      '<div class="vrRow"><select class="in" aria-label="신청 상태" id="vrFilter"><option value="all">전체</option><option value="pending">처리 대기</option></select>'+
      '<button class="btn small" id="vrRefresh">새로고침</button></div></div>'+
      (admin?'<p class="vrHelp">영상은 <a href="#videos">보강 영상</a>에서 학생에게 열어 주세요. 아래에서 처리 상태와 답변을 저장하면 학생이 신청 내역에서 확인할 수 있어요.</p>':'')+
      '<div id="vrList" aria-live="polite"></div><div class="vrRow vrPages"></div>';
    $('vrFilter').value = pending ? 'pending' : 'all';
    $('vrFilter').onchange = () => { pending = $('vrFilter').value==='pending'; page=0; open(); };
    $('vrRefresh').onclick = () => { $('vrNotice').textContent=''; if(!admin) $('vrResult').textContent=''; open(); };
    if (!admin) {
      $('vrForm').onsubmit = apply;
      $('vrForm').oninput = () => { $('vrResult').textContent=''; $('vrNotice').textContent=''; };
    }
  }
  async function apply(e) {
    e.preventDefault();
    if (working) return;
    $('vrNotice').textContent = '';
    const form = e.currentTarget, result = $('vrResult');
    const args = {p_date:$('vrDate').value,p_lesson:$('vrLesson').value.trim(),p_note:$('vrNote').value.trim()};
    if (!args.p_lesson) { msg(result,'수업명이나 단원을 적어 주세요.'); $('vrLesson').focus(); return; }
    working = true;
    for (const el of form.elements) el.disabled = true;
    msg(result,'신청 중…',true);
    try {
      await rpc('vr_apply',args);
      form.reset();
      msg(result,'신청했어요. 아래에서 처리 상태를 확인해 주세요.',true);
      page = 0;
    } catch (err) {
      msg(result,err.code === '23505' ? '같은 날짜와 수업으로 대기 중인 신청이 있어요.' : '신청 여부를 확인하지 못했어요. 내역을 먼저 확인해 주세요.');
    } finally {
      for (const el of form.elements) el.disabled = false;
      working = false;
      open();
    }
  }
  function entry(item) {
    const row = document.createElement('article');
    row.className = 'card vrItem';
    const wait = item.status === 'pending', done = item.status === 'done';
    const label = states[item.status];
    const ident = admin ? '<p class="vrIdentity">'+esc(item.student_name)+' ('+esc(item.login_id)+') · '+esc(item.class_names||'반 미배정')+'</p>' : '';
    row.innerHTML = '<div class="vrRow"><span class="tag '+(wait?'brand':done?'ok':'bad')+'">'+esc(label)+'</span><time>'+esc(fmt(item.created_at))+' 신청</time></div>'+
      ident+'<h3>'+esc(item.lesson)+'</h3><div class="vrDate">'+esc(item.lesson_date)+' 수업</div>'+
      (item.note?'<p class="vrNote">'+esc(item.note)+'</p>':'')+
      (item.reply?'<div class="vrReply"><b>선생님 답변</b>'+esc(item.reply)+'</div>':'');
    if (!admin && done) row.insertAdjacentHTML('beforeend','<div class="vrRow"><a class="btn small" href="makeup.html">수업 영상 보기 →</a></div>');
    if (!admin && (!wait || item.reply)) return row;
    const actions = document.createElement('div');
    actions.className = 'vrRow';
    actions.innerHTML = '<span class="msg" role="status"></span>';
    const info = actions.firstChild;
    let status, reply;
    if (admin) {
      const key = 'reply-'+item.id;
      row.insertAdjacentHTML('beforeend','<label class="f" for="'+esc(key)+'">학생에게 남길 답변</label><textarea class="in" rows="2" maxlength="500" id="'+esc(key)+'"></textarea>');
      reply = row.querySelector('textarea');
      actions.insertAdjacentHTML('beforeend','<select class="in" aria-label="처리 상태">'+Object.entries(states).map(([k,v])=>'<option value="'+k+'">'+v+'</option>').join('')+'</select>');
      status = actions.querySelector('select');
      const draft = drafts.get(item.id);
      reply.value = draft?.reply ?? item.reply ?? '';
      status.value = draft?.status ?? item.status;
      if (draft && draft.rev !== item.revision) msg(info,'다른 화면에서 변경됐어요. 이전에 작성한 내용을 확인한 뒤 저장해 주세요.');
      reply.oninput = status.onchange = () => drafts.set(item.id,{reply:reply.value,status:status.value,rev:item.revision});
    }
    const save = document.createElement('button');
    save.className = 'btn small'+(admin?' primary':'');
    save.textContent = admin?'저장':'신청 취소';
    actions.append(save);
    row.append(actions);
    save.onclick = async () => {
      if (working || (!admin && !confirm('이 영상 신청을 취소할까요?'))) return;
      working = true;
      $('vrNotice').textContent = '';
      if(!admin) $('vrResult').textContent = '';
      root.inert = true;
      if (reply) reply.disabled = true;
      try {
        const ok = admin ? await rpc('vr_review',{p_id:item.id,p_revision:item.revision,p_status:status.value,p_reply:reply.value.trim()})
                         : await rpc('vr_withdraw',{p_id:item.id});
        if (!ok) { msg(info,'이미 변경됐어요. 새로고침해 주세요.'); return; }
        drafts.delete(item.id);
        msg($('vrNotice'),admin?'처리 상태와 답변을 저장했어요.':'신청을 취소했어요.',true);
        working = false;
        await open();
      } catch { msg(info,'결과를 확인하지 못했어요. 새로고침해 주세요.'); }
      finally { working=false; root.inert=false; if(reply) reply.disabled=false; }
    };
    return row;
  }
  async function open() {
    if (!root) {
      init();
      $('vrList').insertAdjacentHTML('beforebegin','<div id="vrNotice" role="status"></div>');
    }
    if (working) return;
    const seq=++serial, list=$('vrList'), pages=root.querySelector('.vrPages');
    pages.replaceChildren();
    list.textContent='신청 내역을 불러오고 있어요.';
    try {
      const {items,waiting}=await rpc('vr_list',{p_pending:pending,p_offset:page*20});
      if(seq!==serial) return;
      badge(waiting);
      if (!items.length && page>0) { page--; return open(); }
      list.replaceChildren(...items.slice(0,20).map(entry));
      if (!items.length) list.innerHTML='<div class="empty">'+(pending?'대기 중인 신청이 없어요.':'아직 신청한 영상이 없어요.')+'</div>';
      for (const step of [-1,1]) {
        if (step<0 ? !page : items.length<=20) continue;
        const button=document.createElement('button');
        button.className='btn small';
        button.textContent=step<0?'← 이전':'다음 →';
        button.onclick=()=>{page+=step; open(); root.scrollIntoView({block:'start'});};
        pages.append(button);
      }
    } catch {
      if(seq===serial) list.innerHTML='<p class="msg err">내역을 불러오지 못했어요. 새로고침하거나 다시 로그인해 주세요.</p>';
    }
  }
  return {open,count};
})();
