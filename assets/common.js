// 모든 화면이 함께 쓰는 도우미. config.js → supabase-js → 이 파일 순서로 불러온다.
(function () {
  const C = window.KIT_CONFIG;
  if (!C) { document.body.innerHTML = '<p style="padding:40px">assets/config.js 를 불러오지 못했어요.</p>'; return; }

  document.documentElement.style.setProperty('--brand', C.BRAND_COLOR || '#2F6FED');
  const notSetUp = /YOUR-PROJECT|YOUR_KEY/.test(C.SUPABASE_URL + C.SUPABASE_KEY);

  const pendingOnly = document.currentScript && document.currentScript.hasAttribute('data-pending-only');
  let sb = null;
  if (!notSetUp && !pendingOnly && window.supabase && typeof window.supabase.createClient === 'function') try {
    sb = window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_KEY, {
    // getSession() 자체는 중단 신호를 받지 않으므로 실제 갱신 통신에도 제한을 둔다
    global: { fetch: (url, init) => {
      if (!String(url).includes('/auth/v1/token?grant_type=refresh_token')) return fetch(url, init);
      return timed(async signal => {
        const r = await fetch(url, { ...init, signal });
        await r.clone().arrayBuffer();
        return r;
      }, 12000);
    } },
    // detectSessionInUrl: 주소(#access_token=…)에 든 로그인 정보로 계정이 바뀌지 않게 — 이 키트는 아이디·비밀번호 로그인만 쓴다
    auth: { persistSession: true, autoRefreshToken: true, storageKey: 'kit-auth', detectSessionInUrl: false },
    });
  } catch (_) { sb = null; }

  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const $ = id => document.getElementById(id);

  // 아이디 → 로그인용 이메일(엣지 함수 kit 의 loginEmail 과 같은 규칙)
  function loginEmail(loginId) {
    const bytes = new TextEncoder().encode(String(loginId).trim().toLowerCase());
    return 's' + Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('') + '@' + C.STUDENT_EMAIL_DOMAIN;
  }

  // 날짜·시각은 기기 시간대와 상관없이 한국 시간으로 보여 준다
  function kstParts(t) { const d = new Date(new Date(t).getTime() + 9 * 3600e3); return { y: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes() }; }
  function fmt(t) {
    if (!t) return '';
    const a = kstParts(t), n = kstParts(Date.now()), p = x => String(x).padStart(2, '0');
    const same = a.y === n.y && a.mo === n.mo && a.d === n.d;
    return (same ? '오늘 ' : a.mo + '/' + a.d + ' ') + p(a.h) + ':' + p(a.mi);
  }
  function fmtDay(t) { if (!t) return ''; const a = kstParts(t); return a.mo + '월 ' + a.d + '일'; }

  // 세션 갱신을 기다리는 시간까지 포함한다. 늦게 끝난 작업은 저장 전에 signal도 확인한다
  async function timed(make, ms = 15000) {
    const ctl = new AbortController();
    let timer;
    try {
      return await Promise.race([
        new Promise((_, no) => { timer = setTimeout(() => { ctl.abort(); no(new Error('timeout')); }, ms); }),
        make(ctl.signal),
      ]);
    } finally { clearTimeout(timer); }
  }
  // 로그인 도구가 없어도 이 화면을 열 때 남아 있던 로그인만 지울 수 있다
  function loginUnavailable(){
    if (sb || notSetUp || pendingOnly) return false;
    const owner = { uid: storedUid(), sid: storedSid(), mark: logoutMark() };
    guardBack();
    document.body.innerHTML = '<div class="wrap narrow"><div class="card"><p role="alert">로그인에 필요한 도구를 불러오지 못했어요. 인터넷 연결을 확인하고 다시 읽어 주세요.</p><button class="btn" id="libRetry">다시 읽기</button>'
      + (owner.uid ? '<p>이 기기에 로그인이 남아 있을 수 있어요. 공용 기기라면 로그인 정보를 지워 주세요.</p><button class="btn" id="libOut">이 기기에서 로그아웃</button>' : '') + '</div></div>';
    $('libRetry').onclick = () => location.reload();
    if ($('libOut')) $('libOut').onclick = () => logoutFor(owner);
    return true;
  }
  // 로그인 확인 중에도 화면을 열 때의 로그인만 지울 수 있게 한다
  function loginBar() {
    const owner = { uid: storedUid(), sid: storedSid(), mark: logoutMark() };
    header('<button class="btn small" id="hOut">로그아웃</button>');
    $('hOut').onclick = () => logoutFor(owner);
    if ($('outBtn')) $('outBtn').onclick = $('hOut').onclick;
  }
  // 권한 확인 중 서버가 액세스 토큰을 거절하면 같은 로그인에 한해 한 번 갱신한다.
  function authRejected(r) {
    const err = r.error || {};
    return r.status === 401 || err.status === 401 || ['PGRST301','PGRST303'].includes(err.code)
      || /^(?:jwt expired|invalid jwt|not authenticated)\b/i.test(err.message || '');
  }
  let accountHome = 'index.html';
  // 로그인 확인. want = 'student' | 'admin' | 'any'. 맞지 않으면 login.html 로.
  async function requireLogin(want, onSessionChange) {
    if (!sb) { location.replace('login.html'); throw new Error('not set up'); }
    mine = { uid: storedUid(), sid: storedSid(), mark: logoutMark() };
    const check = async make => {
      const r = await timed(make).catch(() => ({ error: { message: 'network' } }));
      if (gone || logoutMark() !== mine.mark || storedUid() !== mine.uid || storedSid() !== mine.sid) {
        if (!gone) { dropPending(storedUid()); leaveNow(); }
        throw new Error('switched');
      }
      return r;
    };
    const gs = await check(() => sb.auth.getSession());
    const data = gs.data || {};
    // 로그인 갱신이 연결 문제로 실패한 것(저장된 로그인은 남아 있음)은 «로그인 안 됨»으로 보내지 않는다 — 연결 안내와 «로그아웃»을 둔다
    if (!data.session && storedUid()) netFail({ message: 'network' });
    if (!data.session) { dropPending(); location.replace('login.html'); throw new Error('no session'); }   // 로그인이 없으면 이 탭에 남은 질문 원문부터 지운다
    const uid0 = data.session.user.id;
    if (uid0 !== mine.uid || sidOf(data.session.access_token) !== mine.sid) { leaveNow(); throw new Error('switched'); }
    let pc = pinned(data.session.access_token);
    // 이 화면이 처음 읽은 «그» 로그인일 때만(같은 학생이 새로 로그인한 세션도 건드리지 않게 세션 번호까지 본다) 이 기기 로그인을 지운다
    const dropMine = () => dropIfMine();
    // 로그아웃한 로그인(다른 탭이 서버 응답 전에 다시 저장했을 수 있음)이면 들이지 않는다
    if (loggedOutSession(data.session)) { dropPending(); await dropMine(); location.replace('login.html'); throw new Error('logged out'); }
    dropPending(uid0);                                       // 지금 로그인한 사람 것이 아닌 «올리다 만 질문» 원문은 지운다(다른 탭에서 계정이 바뀐 뒤 이 화면으로 바로 온 경우)
    let refreshed = false;
    const read = async query => {
      const result = await check(signal => query(pc, signal));
      if (!result.error || !authRejected(result) || refreshed) return result;
      refreshed = true;
      // 다른 탭에서 이미 갱신했다면 최신 세션으로 재시도한다.
      const latest = await check(() => sb.auth.getSession());
      if (!latest.data?.session || latest.error) netFail();
      const fresh = latest.data.session.access_token === data.session.access_token
        ? await check(() => sb.auth.refreshSession()) : latest;
      const session = fresh.data?.session;
      if (fresh.error || !session) {
        const err = fresh.error || {};
        if (err.status === 401 || (err.status === 400 && /^(?:invalid refresh token|refresh token (?:not found|expired))\b/i.test(err.message || '')) || ['refresh_token_not_found','refresh_token_already_used','session_not_found','session_expired'].includes(err.code)) {
          netFail({ status: 401 });
        }
        netFail();
      }
      if (!mine.sid || session.user?.id !== uid0 || sidOf(session.access_token) !== mine.sid || loggedOutSession(session)) {
        leaveNow(); throw new Error('switched');
      }
      data.session = session;
      pc = pinned(session.access_token);
      return check(signal => query(pc, signal));
    };
    const a = await read((client, signal) => client.rpc('is_admin').abortSignal(signal));
    if (a.error || typeof a.data !== 'boolean') netFail(a);
    const isAdmin = !!a.data;
    let me = null;
    if (!isAdmin) {
      const r = await read((client, signal) => client.rpc('my_profile').abortSignal(signal).maybeSingle());     // 이름·아이디·연락처 끝 4자리만(메모·보호자 연락처는 학생에게 안 옴)
      if (r.error && r.error.details === 'pw_pending') {
        dropPending(); clearLoginId(); await dropMine();
        const same = !gone && logoutMark() === mine.mark && (!storedUid() || (storedUid() === mine.uid && storedSid() === mine.sid));
        if (same) {
          try { sessionStorage.setItem('kit_new_id', JSON.stringify({ ...mine, q: '?msg=pw_pending', at: Date.now() })); } catch (_) {}
        }
        location.replace(same ? 'login.html?msg=pw_pending' : 'login.html');
        throw new Error('pw_pending');
      }
      if (r.error) netFail(r);
      me = r.data;
      // 쉬는 학생·등록 안 된 계정: 이 기기에서만 로그아웃(다른 기기 세션은 건드리지 않음)
      // 비밀번호를 새로 받아 예전 로그인이 끝난 경우는 «다시 로그인»으로 안내한다
      if (!me) {
        const k = await read((client, signal) => client.rpc('kit_session_ok').abortSignal(signal));
        if (k.error) netFail(k);
        const gone = k.data === false;
        dropPending(); await dropMine(); location.replace('login.html?msg=' + (gone ? 'again' : 'inactive')); throw new Error('inactive');
      }
    }
    if (want === 'admin' && !isAdmin) { location.replace('home.html'); throw new Error('not admin'); }
    // 선생님이 정해 준 비밀번호 그대로면 먼저 바꾸게 한다(내 화면에서)
    if (me && me.must_change_pw && !/home\.html$/.test(location.pathname)) { location.replace('home.html'); throw new Error('must change pw'); }
    accountHome = isAdmin ? 'admin.html' : 'home.html';
    const logo = document.querySelector('header.top .logo');
    if (logo) logo.href = accountHome;
    // 학생 인증이 끝난 화면에서만 카카오톡 상담을 표시한다.
    if (me && !isAdmin && !me.must_change_pw && !document.querySelector('.student-contact')) {
      document.body.insertAdjacentHTML('beforeend', "<a class=\"student-contact\" href=\"https://pf.kakao.com/_xcZxlkX/chat\" target=\"_blank\" rel=\"noopener noreferrer\" aria-label=\"To Ryoomath · 카카오톡 1:1 상담 (새 창)\"><img src=\"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEQAAABFCAMAAADEkbAlAAACHFBMVEUAAAD//wD65AD74wD74QD64QD74QD64QD85AD64gD/7QD74QD/6AD64QD/5wD33QHQtQehhg9+YRRuUhZfQhlQMhtAIx5BJB5/YhTs0wOkiA5DJR08Hh5EJh3XvgaGahNCJR5CJB2HaxPfxgVvUhZwUxbgxwX43wGliQ6lig754AHgxwRkRxhlSBjiyATcwgVRMxvdxAVMLxxNMBzZwAZJKxxKLBxmShiegg/YvwY/Ih7awAWEZxPw1gJMLhx5XRV6XhWIbBNsUBdbPhpiRRmFaBNXORpgQxlFJx3x2AKtkg3UugZjRhh0WBby2QL33gFIKx2KbhLMsgj64QHnzgSwlQxrTheOchHSuAfTuQfkywT12wG+owrOswdSNBtaPRqbgBDbwQWxlgxFKB2RdhGPcxFVOBu7oAo/IR7VuwapjQ2YfBB4WxW8oQrr0gNdPxlpTBf23AHBpwrexQXXvQajhw49Hx7nzQPmzQQ+IB5iRRirjw2miw60mQuvlAxxVBaQdBFhRBm3nAvBpgn02wJ9YBS5nwuymAzNswjEqQnlzASYfRB8XxTHrQjv1QJ3WhWegw/LsAhoSxfhxwReQBlyVhZOMRx2WRVcPxpTNht1WRaAZBRnSxh7XxS0mgy9ogpLLRzpzwOVeRCojA2ZfhC2mwtWOBrz2gKafxCojQ6RdRFfQRnWvAbKrwicgA9ZOxrRtgfdwwWOcxJrTxeZD0SAAAAAD3RSTlMAATiHxd/4/0zUDrMh1iDpfNnaAAAC7UlEQVR4AaTBhQFCUQwDwDytUfbfFnfn5w4npbY+pvxsjt5qwR01WcAUVx6yUDhOVimL5RoHnkJIx14IJbCjQlKgmJCsoAqtogmtoQutYwhtYAptQt7akloPTJYzARSGy6c49pyxbdu2bdu2+ZlrGz9xkwzvrc5NT+0TlN843dY2tnb2Do5Ozo4O9i62NtbQpRdxdbN3pwkPezfXB0U8vbwp4OPrKR3x86eugECpSFCwDy1wDwk1joSF00BEpFEkypGGomMsRzxjKSEu3lIkJoFSEv30I0ERlJQUpBtJpjRbvUhKKqU5pelE0vkAvuJIhjsVmVnZmnDSOyeXqrx8qnwKCqkoiqaquEQYKaWqDNfKWQpUkPSprKqmoga16r6unpoGYaSRqqbmlla0tbS0J8RWVaKDZCfQRUU3esj0OvRS4y+K1PXxWj8CqRiAbX3doGnELhRDw9QkiCL1NIuMoGgUYyaR8SpMaA3VpCASbxaZUvbTiLofKZnB7G2Dc4LIvFlkAbZcXEL+vYhixJs30gSRZdPIyhJWyTWs349sWGOTN+oFkZlFk8gWMDk5WYKlxbuIH7eBAl5xrhJEsGMS2cU1f5NHvIf9ImpWIYoM3EX82LePg2LFIY6USNnx8Um4Fkk8xZw3VWfCSC2vneOCXbj0oeIXNDtfQvVrDX4j+bs1Vqn6QxjBn7wy/Nff5D/l1Lj8y//sFP87+zz6j4rHT6iyhzjylA/wTCdS95jS/oFOBJ7elPT8hW5E/oImoB/BS0p5BUsRvKaxxU1YjmDNiQac38AogrK3tOhxFIwjePfeh7o8PoRKTnKiqCNzrB6QjJxQaPWoDZCOfKS5laKm9kmopCOfbg79+dTzy0T7cdRkKMT0Iy+oSf1aBRniyC5VUyPAT0QKSK68nIE00bS8k/z2HfJ+jA1LB2GjjMymFtI6CCyYhmyeSGJXhSqdJqp036jSkaROl5byzjXVuvmUDzhQPvRBtUEYCoeDqAgAJV5JeYzxaW4AAAAASUVORK5CYII=\" alt=\"\" width=\"36\" height=\"36\"><span>To Ryoomath</span></a>");
    }
    watchAuth(uid0, mine.sid, onSessionChange);
    guardBack();
    return { session: data.session, isAdmin: !!isAdmin, me };
  }
  // 뒤로 가기 캐시(bfcache): 로그인한 화면을 떠날 때 내용을 가려 두고, 캐시에서 되살아나면 새로 열어 로그인부터 다시 확인한다
  // (로그아웃한 뒤 뒤로 가기로 학생 명단·연락처가 다시 보이지 않게)
  let guarded = false;
  function guardBack() {
    if (guarded) return; guarded = true;
    window.addEventListener('pagehide', () => { document.documentElement.style.visibility = 'hidden'; });
    window.addEventListener('pageshow', e => { if (e.persisted) { document.documentElement.style.visibility = 'hidden'; location.reload(); } else document.documentElement.style.visibility = ''; });
  }
  // 이 화면이 처음 읽은 로그인(사용자·세션 번호) — 이 화면이 로그인 정보를 지울 때는 지금 저장된 로그인이 이것일 때만
  let mine = null;
  function storedSid() { try { const v = JSON.parse(localStorage.getItem('kit-auth') || 'null'); return sidOf(v && v.access_token); } catch (_) { return '?'; } }
  function dropIfMine() {
    const owner = mine;
    return timed(signal => authLock(() => {
      if (signal.aborted || !owner || storedUid() !== owner.uid || storedSid() !== owner.sid || logoutMark() !== owner.mark) return;
      try {
        const v = JSON.parse(localStorage.getItem('kit-auth') || 'null');
        localStorage.removeItem('kit-auth');
        if (v && v.access_token) revokeSession(v.access_token, 'local');
      } catch (_) {}
    })).catch(() => {});
  }
  // 다른 탭에서 로그아웃하거나 다른 계정으로 로그인하면 이 화면의 개인정보를 바로 지우고 로그인 화면으로
  let watching = false, quiet = false, gone = false, missed = false;
  // 비밀번호를 바꾼 직후 새 비밀번호로 다시 로그인하는 동안에는 «로그아웃됨» 알림으로 화면을 지우지 않는다.
  // 다른 계정으로 바뀐 것은 이 동안에도 언제나 처리한다(공용 컴퓨터에서 다른 학생이 로그인한 경우)
  //  조용히 하는 동안 놓친 «로그아웃» 알림은 기억했다가, 조용히 끝날 때 이 기기에 로그인이 없으면 그때 화면을 지운다
  function quietAuth(on) { quiet = !!on; if (on) missed = false; else if (missed) { missed = false; if (!storedUid() && watching) leaveNow(); } }
  let leaveNow = () => { document.body.innerHTML = ''; clearLoginId(); location.replace('login.html'); };
  // 이 화면이 이미 다른 계정 때문에 닫혔는지(비동기 작업이 이어서 로그인 정보를 건드리지 않게)
  function authGone() { return gone; }
  // 이 기기에 지금 저장된 로그인 사용자 id(없으면 '')
  function storedUid() { try { const v = JSON.parse(localStorage.getItem('kit-auth') || 'null'); return (v && v.user && v.user.id) || ''; } catch (_) { return '?'; } }
  function clearLoginId() {
    try { ['kit_new_id', 'kit_new_id_changed', 'kit_new_id_mark'].forEach(k => sessionStorage.removeItem(k)); } catch (_) {}
  }
  function watchAuth(uid, sid, onSessionChange) {
    if (watching || !sb) return; watching = true;
    const leave = () => { gone = true; document.body.innerHTML = ''; clearLoginId(); dropPending(); location.replace('login.html'); };
    leaveNow = leave;
    // 같은 학생이 비밀번호를 바꿔 다시 로그인했으면 작성 중인 글을 지우지 않고 제출만 막는다
    const changed = s => {
      if (onSessionChange && s.user.id === uid && storedUid() === uid && logoutMark() === mine.mark) { onSessionChange(); return; }
      leave();
    };
    const wipe = () => { if (quiet) { missed = true; return; } leave(); };
    sb.auth.onAuthStateChange((event, session) => {
      if (session && session.user && (session.user.id !== uid || (sid !== undefined && sidOf(session.access_token) !== sid))) return changed(session);
      if (event === 'INITIAL_SESSION' && !session && sid !== undefined && storedUid() === uid && storedSid() === sid) return;
      if (event === 'SIGNED_OUT' || !session) wipe();
    });
    // 같은 브라우저의 다른 탭이 로그인 정보를 바꾼 것도 잡는다(storage 알림)
    window.addEventListener('storage', e => {
      // 다른 탭의 «로그아웃»(로그아웃 표시가 바뀜)은 비밀번호를 바꾸는 중(조용히)이라도 바로 화면을 지운다
      if (e.key === 'kit-logout-n') return leave();
      if (e.key === null && e.storageArea === localStorage) {
        if (storedUid() !== uid || logoutMark() !== mine.mark) return leave();
        if (sid !== undefined && storedSid() !== sid) return onSessionChange ? onSessionChange() : leave();
        return;
      }
      if (e.key !== 'kit-auth') return;
      try { const v = e.newValue ? JSON.parse(e.newValue) : null; if (v && v.user && (v.user.id !== uid || (sid !== undefined && sidOf(v.access_token) !== sid))) changed(v); else if (!v || !v.user) wipe(); } catch (_) { leave(); }
    });
  }
  // 비밀번호를 바꾼 뒤 다시 로그인: 저장하지 않는 따로 만든 클라이언트로 먼저 로그인해 보고, 같은 사람이고
  //  그 사이 이 기기에 다른 계정이 로그인하지 않았을 때만 이 브라우저의 로그인으로 넣는다(다른 학생의 로그인을 덮지 않게).
  //  돌려줌: ok(들어감) · wrong(그 비밀번호로 안 됨) · other(다른 계정이 로그인해 있어 넣지 않음) · fail(연결 등)
  //  since: 비밀번호 바꾸기를 시작할 때의 로그아웃 표시(logoutMark) — 그 뒤에 이 브라우저 어느 탭에서든 «로그아웃»을 눌렀으면 다시 로그인하지 않는다(공용 컴퓨터)
  //  마지막 확인과 저장은 로그인·로그아웃과 같은 브라우저 잠금 안에서 한다(그 사이 다른 탭이 계정을 바꾸지 못하게)
  //  sid0: 바꾸기를 시작한 로그인의 세션 번호 — 그 사이 같은 학생이 다른 탭에서 새로 로그인했으면(세션 번호가 다름) 그 로그인을 덮지 않는다
  async function reSignIn(email, password, uid, since, sid0, onInstalled) {
    if (!sb) return 'fail';
    // 탭 사이 잠금(Web Locks)이 없는 브라우저는 자동으로 다시 로그인하지 않는다 — 다른 학생 로그인과 순서가 섞일 수 있어서(직접 로그인하게 함)
    if (!(navigator.locks && navigator.locks.request)) return 'fail';
    return timed(async signal => {
    // 임시 클라이언트에서 세션 확인까지 끝낸다. 늦게 온 응답은 공용 로그인에 쓸 수 없다
    const tmp = window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_KEY, { global: { fetch: (url, init) => fetch(url, { ...init, signal }) }, auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'kit-tmp-' + Math.random().toString(36).slice(2) } });
    let si; try { si = await tmp.auth.signInWithPassword({ email, password }); } catch (_) { return 'fail'; }
    if (si.error) return /invalid|credentials/i.test(si.error.message || '') ? 'wrong' : 'fail';
    const ses = si.data && si.data.session;
    if (!ses || !si.data.user || si.data.user.id !== uid) return 'fail';
    if (signal.aborted) return 'fail';
    const verified = await tmp.auth.setSession({ access_token: ses.access_token, refresh_token: ses.refresh_token });
    const next = verified.data && verified.data.session;
    if (signal.aborted || verified.error || !next || !next.user || next.user.id !== uid || !next.refresh_token) return 'fail';
    const nextSid = sidOf(next.access_token);
    if (!nextSid || nextSid !== sidOf(ses.access_token)) return 'fail';
    const res = await authLock(() => {
      if (signal.aborted) return 'fail';
      const st = storedUid();
      if (gone || (st && st !== uid) || (since !== undefined && logoutMark() !== since)) return 'other';
      if (st === uid && sid0 && storedSid() !== sid0) return 'mine';     // 같은 학생의 새 로그인이 이미 있다 — 그대로 쓴다
      // 잠금 안에서는 확인을 마친 세션만 동기적으로 저장한다. 통신을 기다리며 잠금을 잡지 않는다
      try { localStorage.setItem('kit-auth', JSON.stringify(next)); } catch (_) { return 'fail'; }
      // 저장하는 동안 다른 탭에서 «로그아웃»을 눌렀으면(그 탭이 잠금을 기다리다 닫혔을 수 있음) 방금 넣은 로그인을 다시 지운다
      if (gone || (since !== undefined && logoutMark() !== since)) {
        if (storedUid() === uid && storedSid() === nextSid) { try { localStorage.removeItem('kit-auth'); } catch (_) {} }
        missed = true; return 'other';
      }
      if (storedUid() !== uid || storedSid() !== nextSid) return 'other';
      if (onInstalled) onInstalled(nextSid);
      return 'ok';
    });
    if (res !== 'ok') revokeSession(next.access_token, 'local');
    return res === 'mine' ? 'ok' : res;
    }, 20000).catch(() => 'fail');
  }
  // 접속 토큰을 고정한 요청용 클라이언트(저장 안 함) — 보내는 사이 다른 탭에서 계정이 바뀌어도 공용 클라이언트가 새 계정 토큰으로 보내지 않게
  function pinned(token, signal) { return temporary(signal, token); }
  function temporary(signal, token) {
    const global = {};
    if (token) global.headers = { Authorization: 'Bearer ' + token };
    if (signal) global.fetch = (url, init) => fetch(url, { ...init, signal });
    return window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_KEY, { global,
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'kit-pin-' + Math.random().toString(36).slice(2) } });
  }
  // 로그인 정보를 바꾸는 일(로그인·로그아웃·자동 재로그인)을 이 브라우저의 모든 탭에서 하나씩만 하게 하는 잠금(지원하지 않으면 그냥 실행)
  function authLock(fn) { return navigator.locks && navigator.locks.request ? navigator.locks.request('kit-auth-switch', fn) : Promise.resolve().then(fn); }
  // 로그아웃 표시(모든 탭 공용): 로그아웃할 때마다 새 무작위 번호를 적는다. 작업 시작 때 읽은 값과 지금 값이 다르면 그 사이 로그아웃한 것
  //  (기기 시계를 쓰지 않는다 — 시계가 뒤로 가도 정상 로그인을 막지 않게)
  function logoutMark() { try { return localStorage.getItem('kit-logout-n') || ''; } catch (_) { return ''; } }
  try { localStorage.removeItem('kit-logout-at'); } catch (_) {}   // 옛 판이 남긴 시각 기록 정리
  // 로그아웃한 로그인인지: 로그아웃할 때 그 로그인의 세션 번호(접속 토큰 안의 session_id — 비밀값이 아님)를 적어 둔다
  //  (서버 로그아웃이 끝나기 전에 다른 탭이 같은 로그인을 다시 저장해도 들이지 않게)
  function sidOf(tok) { try { const p = String(tok || '').split('.')[1]; const j = JSON.parse(atob(p.replace(/-/g, '+').replace(/_/g, '/'))); return String(j.session_id || ''); } catch (_) { return ''; } }
  try { localStorage.removeItem('kit-logout-rt'); } catch (_) {}   // 옛 판이 남긴 기록(갱신 토큰 앞부분) 정리
  function loggedOutSession(s) { try { const t = localStorage.getItem('kit-logout-sid'); return !!(t && s && sidOf(s.access_token) === t); } catch (_) { return false; } }
  // 이 탭에 남은 «올리다 만 질문» 원문(질의응답)을 지운다 — 로그아웃·계정 교체 때
  //  keepUid: 이 사용자 것(qna_pending_<uid>…)은 남긴다(주지 않으면 전부 지움)
  //  남기는 것도 한 시간이 지난 원문은 지운다(질문 화면을 떠나 있어도 보관 기한이 지켜지게 — 내 화면·영상 화면을 열 때마다)
  function dropPending(keepUid) {
    try {
      for (let i = sessionStorage.length - 1; i >= 0; i--) {
        const k = sessionStorage.key(i); if (!k || k.indexOf('qna_pending_') !== 0) continue;
        if (!(keepUid && k.indexOf('qna_pending_' + keepUid) === 0)) { sessionStorage.removeItem(k); continue; }
        let v = null; try { v = JSON.parse(sessionStorage.getItem(k) || 'null'); } catch (_) {}
        const live = x => x && x.at && Date.now() - x.at < 3600e3;
        if (Array.isArray(v)) { const a = v.filter(live); if (!a.length) sessionStorage.removeItem(k); else if (a.length !== v.length) sessionStorage.setItem(k, JSON.stringify(a)); }
        else if (!live(v)) {
          // 미확인 요청은 원문·사진 경로만 지운다. 번호는 게시 여부를 확인하거나 닫을 때까지 남긴다
          if (v && v.req && k === 'qna_pending_' + keepUid) {
            const ref = JSON.stringify({ req: v.req, at: v.at });
            if (sessionStorage.getItem(k) !== ref) sessionStorage.setItem(k, ref);
          } else sessionStorage.removeItem(k);
        }
      }
    } catch (_) {}
  }
  // 통신 오류: 로그아웃시키지 않고 다시 해 보라고 안내. 로그인이 만료된 경우만 로그인 화면으로.
  function netFail(result = {}) {
    //  로그인 만료: 이 화면이 연 그 로그인일 때만 지운다(늦게 온 오류가 그 사이 로그인한 다른 학생·같은 학생의 새 로그인을 지우지 않게)
    if (authRejected(result)) { dropPending(); dropIfMine().finally(() => location.replace('login.html')); throw new Error('expired'); }
    const owner = mine;
    watchAuth(owner.uid, owner.sid);
    guardBack();
    if (gone || !owner.uid || owner.uid === '?' || storedUid() !== owner.uid || storedSid() !== owner.sid || logoutMark() !== owner.mark) { leaveNow(); throw new Error('switched'); }
    // 로그인은 된 상태일 수 있다 — 공용 컴퓨터에서 그대로 두고 가지 않게 «로그아웃»도 함께 둔다
    document.body.innerHTML = '<div style="max-width:420px;margin:80px auto;padding:24px;text-align:center;font-family:sans-serif">'
      + '<p style="font-size:17px;font-weight:700">연결이 잠깐 끊겼어요.</p><p style="color:var(--muted,#aca9a5)">인터넷 연결을 확인하고 다시 열어 주세요. 로그인은 된 채예요 — 그만 쓰려면 «로그아웃»을 눌러 주세요.</p>'
      + '<button id="nfRe" style="margin-top:12px;padding:10px 18px;font-size:15px">다시 열기</button> <button id="nfOut" style="margin-top:12px;padding:10px 18px;font-size:15px">로그아웃</button></div>';
    document.getElementById('nfRe').onclick = () => location.reload();
    document.getElementById('nfOut').onclick = () => logoutFor(owner);
    throw new Error('network');
  }
  // 옛 판의 시청 기록에서 유튜브 번호를 지운다. 다른 학생의 기록도 실시간 여부와 본 칸만 남긴다
  function cleanVideoKey(k) {
    if (!k || !k.startsWith('mk_v3_')) return;
    try {
      const raw = localStorage.getItem(k);
      if (!raw || !raw.includes('"liveId"')) return;
      try {
        const v = JSON.parse(raw);
        v.stream = !!(v.stream || v.liveId); delete v.liveId;
        if (localStorage.getItem(k) === raw) localStorage.setItem(k, JSON.stringify(v));
      } catch (_) { if (localStorage.getItem(k) === raw) localStorage.removeItem(k); }
    } catch (_) {}
  }
  function cleanVideoIds() {
    try { for (let i = localStorage.length - 1; i >= 0; i--) cleanVideoKey(localStorage.key(i)); } catch (_) {}
  }
  cleanVideoIds();
  window.addEventListener('storage', e => cleanVideoKey(e.key));
  // 로그아웃: 화면부터 비우고, 서버 로그아웃이 실패(통신 오류)해도 이 기기의 로그인은 반드시 지운다
  //  누른 시각을 먼저 남긴다 — 진행 중인 비밀번호 변경의 자동 재로그인이 이 로그아웃 뒤에 다시 로그인하지 않게
  //  이 기기의 로그인 정보는 서버 응답을 기다리지 않고 먼저(바로) 지운다 — 느린 인터넷에서 누르고 곧바로 탭을 닫아도 남지 않게.
  //  서버 로그아웃(모든 기기)은 지운 로그인의 토큰으로 탭을 닫아도 이어지는 요청(keepalive)으로 보낸다
  function revokeSession(tok, scope) {
    if (!tok || !sb) return;
    return timed(signal => fetch(C.SUPABASE_URL + '/auth/v1/logout?scope=' + scope, { method: 'POST', keepalive: true, signal, headers: { apikey: C.SUPABASE_KEY, Authorization: 'Bearer ' + tok } })).catch(() => {});
  }
  function logout() { return logoutFor(null); }
  async function logoutFor(owner) {
    let v = null;
    try { v = JSON.parse(localStorage.getItem('kit-auth') || 'null'); } catch (_) {}
    const tok = (v && v.access_token) || '';
    // 장애 화면을 만든 로그인과 다르면 지금 로그인한 사람은 건드리지 않는다
    if (owner && (gone || !v || !v.user || v.user.id !== owner.uid || sidOf(tok) !== owner.sid || logoutMark() !== owner.mark)) { leaveNow(); return; }
    gone = true;
    document.body.innerHTML = '';
    clearLoginId();
    dropPending();
    try { localStorage.removeItem('kit-auth'); } catch (_) {}                       // 로그인 정보 삭제가 먼저(아래 기록이 저장 공간 부족으로 실패해도 반드시 지움)
    try { localStorage.setItem('kit-logout-n', Date.now().toString(36) + Math.random().toString(36).slice(2)); } catch (_) {}
    try { const sid = sidOf(tok); if (sid) localStorage.setItem('kit-logout-sid', sid); } catch (_) {}
    cleanVideoIds();
    revokeSession(tok, 'global');
    if (sb) {
      await timed(signal => authLock(() => {
        if (signal.aborted) return;
        // 잠금을 기다리는 동안 새로 들어온 로그인은 지우지 않는다
        const same = () => !storedUid() || (v && v.user && storedUid() === v.user.id && storedSid() === sidOf(tok));
        // 갱신 중이던 옛 로그인이 다시 적혔을 때만 지운다. 공용 클라이언트의 통신은 기다리지 않는다
        if (same()) { try { localStorage.removeItem('kit-auth'); } catch (_) {} }
      })).catch(() => {});
    }
    location.replace('login.html');
  }
  // 학생 로그인 이메일 → 아이디(loginEmail 의 반대). 학생 이메일이 아니면 ''
  function loginIdOf(email) {
    const m = String(email || '').match(/^s([0-9a-f]+)@/i); if (!m || m[1].length % 2) return '';
    try { return new TextDecoder().decode(new Uint8Array(m[1].match(/../g).map(h => parseInt(h, 16)))); } catch (_) { return ''; }
  }

  // 수식(KaTeX) — $…$, $$…$$, \(…\), \[…\]. 글자를 esc 로 넣은 뒤 그 요소에 대고 부른다.
  let katexP = null;
  function loadKatex() {
    if (katexP) return katexP;
    katexP = new Promise(ok => {
      const css = document.createElement('link'); css.rel = 'stylesheet';
      css.href = 'https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.css'; document.head.appendChild(css);
      const s1 = document.createElement('script'); s1.src = 'https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.js';
      s1.onload = () => {
        const s2 = document.createElement('script'); s2.src = 'https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/contrib/auto-render.min.js';
        s2.onload = () => ok(true); s2.onerror = () => ok(false); document.head.appendChild(s2);
      };
      s1.onerror = () => ok(false); document.head.appendChild(s1);
    });
    return katexP;
  }
  // 글(질문 본문·답변)마다 따로 그린다 — 한 사람이 \gdef 로 정의한 명령이 다른 사람 글의 수식을 바꾸지 못하게
  async function renderMath(el) {
    if (!el || !(await loadKatex()) || !window.renderMathInElement) return;
    const parts = el.querySelectorAll('.q-body, .txt, [data-math]');
    (parts.length ? Array.from(parts) : [el]).forEach(x => window.renderMathInElement(x, {
      delimiters: [
        { left: '$$', right: '$$', display: true }, { left: '\\[', right: '\\]', display: true },
        { left: '$', right: '$', display: false }, { left: '\\(', right: '\\)', display: false },
      ],
      // maxSize·maxExpand: 수식 하나가 화면 전체를 덮을 만큼 크게(\\rule{9999em}… 등) 그려지지 않게
      throwOnError: false, strict: 'ignore', trust: false, macros: {}, maxSize: 5, maxExpand: 200,
    }));
  }

  // 사진: 긴 변 1600px JPEG 로 줄인다(폰 사진 4~8MB → 수백 KB)
  function shrinkImage(file) {
    return new Promise((ok, no) => {
      const img = new Image(), url = URL.createObjectURL(file);
      img.onload = () => {
        // 메모리가 모자란 기기(아이폰 사파리 등)에서 캔버스를 못 만들 수 있다 — 어떤 경우에도 끝(성공·실패)을 알린다
        try {
          const s = Math.min(1, 1600 / Math.max(img.width, img.height));
          const c = document.createElement('canvas');
          c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
          const g = c.getContext('2d'); if (!g) throw new Error('canvas');
          g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
          URL.revokeObjectURL(url);
          c.toBlob(b => b ? ok(b) : no(new Error('blob')), 'image/jpeg', 0.85);
        } catch (e) { URL.revokeObjectURL(url); no(e); }
      };
      img.onerror = () => { URL.revokeObjectURL(url); no(new Error('img')); };
      img.src = url;
    });
  }

  // 무작위 파일 이름(사진 경로에 누가 올렸는지 드러나지 않게)
  function randomName() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    const a = new Uint8Array(16); crypto.getRandomValues(a); return Array.from(a, b => b.toString(16).padStart(2, '0')).join('');
  }
  // Supabase 는 한 번에 1000행까지만 준다 — make(from, to) 가 .range(from, to) 를 붙인 질의를 돌려주면 끝까지 모아 준다
  async function fetchAll(make) {
    const out = [];
    for (let i = 0; ; i += 1000) {
      const { data, error } = await make(i, i + 999);
      if (error) throw error;
      out.push(...(data || []));
      if (!data || data.length < 1000) return out;
    }
  }

  // 학생 목록 조회는 로그인 갱신까지 시간을 제한하고, 확인한 접속 토큰으로만 보낸다
  function readPage(make) {
    const owner = mine;
    const current = () => owner && !gone && storedUid() === owner.uid && storedSid() === owner.sid && logoutMark() === owner.mark;
    return timed(async signal => {
      if (!current()) throw new Error('switched');
      const { data } = await sb.auth.getSession();
      const s = data && data.session;
      if (signal.aborted || !current() || !s || !s.user || s.user.id !== owner.uid || sidOf(s.access_token) !== owner.sid) throw new Error('switched');
      const r = await make(pinned(s.access_token), signal);
      if (!current()) throw new Error('switched');
      return r;
    });
  }
  // 영상 권한 거절과 다른 기기에서 끝난 로그인을 구별한다
  async function checkVideoSession(){
    const owner = mine;
    const r = await readPage((pc, signal) => pc.rpc('kit_session_ok').abortSignal(signal));
    if (r.error || typeof r.data !== 'boolean') throw new Error('session check');
    if (r.data) return;
    if (!quiet && !gone && owner === mine && storedUid() === owner.uid && storedSid() === owner.sid && logoutMark() === owner.mark) {
      gone = true; document.body.innerHTML = ''; clearLoginId(); dropPending();
      dropIfMine().finally(() => location.replace('login.html?msg=again'));
    }
    throw new Error('switched');
  }
  // 영상 목록은 끊긴 묶음만 한 번 더 읽는다
  function myVideos() {
    return fetchAll(async (a, b) => {
      const read = () => readPage((pc, signal) => pc.rpc('my_makeup_videos').range(a, b).abortSignal(signal));
      const r = await read().catch(error => ({ error }));
      if (r.error && !gone && r.error.message !== 'switched' && (!r.status || r.status === 408 || r.status >= 500)) return read();
      return r;
    }).then(async rows => {
      if (!rows.length) await checkVideoSession();
      return rows;
    });
  }

  // 사진 주소는 5분만 쓰는 임시 주소로 받는다(반에서 빠지거나 쉬게 되면 곧 못 보게). 실패하면 빈 결과 → 화면이 «사진을 못 불러옴»을 표시
  //  · 같은 사진은 받은 주소를 2분 넘게 남았으면 다시 쓴다(목록을 다시 그릴 때마다 새 주소 → 사진을 또 내려받아 무료 전송량이 빨리 차지 않게)
  //  · 한 번에 500장씩 나눠 받는다(저장 공간은 한 요청에 1,000장까지) — 한 묶음이 실패해도 다른 묶음은 쓴다
  const urlCache = new Map();
  async function signUrls(bucket, paths, fresh) {
    const out = {}, now = Date.now(), need = [];
    for (const p of new Set(paths || [])) {
      const c = !fresh && urlCache.get(bucket + '|' + p);
      if (c && c.exp - now > 120e3) out[p] = c.url; else need.push(p);
    }
    for (let i = 0; i < need.length; i += 500) {
      try {
        const { data, error } = await timed(() => sb.storage.from(bucket).createSignedUrls(need.slice(i, i + 500), 300));
        if (error) continue;
        (data || []).forEach(x => { if (x.signedUrl) { out[x.path] = x.signedUrl; urlCache.set(bucket + '|' + x.path, { url: x.signedUrl, exp: now + 300e3 }); } });
      } catch (e) { /* 이 묶음만 못 받음 */ }
    }
    return out;
  }
  // 창(dialog) 열기·닫기 — 오래된 Safari(15.3 이하)처럼 showModal 이 없으면 그냥 펼쳐 보인다
  function openDlg(d) {
    if (typeof d.showModal === 'function') { if (!d.open) d.showModal(); return; }
    d.setAttribute('open', ''); d.classList.add('dlg-fallback');
    // 대체 창도 닫을 때 «close» 알림을 보낸다(비밀번호 원문 지우기 같은 정리가 돌게)
    if (typeof d.close !== 'function') d.close = () => { if (!d.hasAttribute('open')) return; d.removeAttribute('open'); d.classList.remove('dlg-fallback'); d.dispatchEvent(new Event('close')); };
  }
  function closeDlg(d) { if (typeof d.close === 'function') d.close(); else { d.removeAttribute('open'); d.dispatchEvent(new Event('close')); } }

  // 머리글(로고 + 오른쪽 버튼들)
  function header(rightHtml) {
    const h = document.createElement('header'); h.className = 'top';
    h.innerHTML = '<a class="logo" href="index.html"><svg aria-hidden="true" viewBox="0 0 36 40" fill="none" stroke="currentColor"><circle cx="18" cy="20" r="14.5" opacity=".55"/><path d="M18 0 Q19 18 36 20 Q19 22 18 40 Q17 22 0 20 Q17 18 18 0" fill="currentColor" stroke="none"/><path d="M8 10 28 30M8 30 28 10" opacity=".85"/></svg><em>You&#39;re</em> Team Revolver</a><nav>' + (rightHtml || '') + '</nav>';
    h.querySelector('.logo').href = accountHome;
    document.body.prepend(h);
    return h;
  }
  function setTitle(t) { document.title = (t ? t + ' · ' : '') + C.ACADEMY_NAME; }

  // 어느 화면에 있든 «올리다 만 질문» 원문의 한 시간 보관 기한을 지킨다(1분마다·화면으로 돌아올 때 — 지금 로그인한 사람 것만 남기고 그것도 한 시간이 지나면 지움)
  const sweepPending = () => { const u = storedUid(); dropPending(u && u !== '?' ? u : ''); };
  sweepPending();
  setInterval(sweepPending, 60e3);
  window.addEventListener('pageshow', sweepPending);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') sweepPending(); });
  window.KIT = { C, sb, esc, $, timed, loginBar, loginUnavailable, checkVideoSession, loginEmail, loginIdOf, quietAuth, authGone, storedUid, dropPending, reSignIn, authLock, logoutMark, sidOf, storedSid, pinned, temporary, revokeSession, fmt, fmtDay, requireLogin, logout, logoutFor, renderMath, shrinkImage, signUrls, header, setTitle, notSetUp, randomName, fetchAll, readPage, myVideos, openDlg, closeDlg };
})();
