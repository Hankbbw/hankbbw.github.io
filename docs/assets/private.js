// Only the reviewed module whose digest is pinned here may run on this origin.
const clientVersion = '4cc6c49759c9a3425a01bbb7101aa6d434c352d4a5a22d0917619c75c2b5f5d5'
const registrationPath = '/functions/v1/registration'
const adminViews = ['registrations', 'approvals', 'users', 'series-access']

async function digestHex(bytes) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  return Array.from(digest, b => b.toString(16).padStart(2,'0')).join('')
}

async function loadClient(rpc, signal) {
  const build = await rpc('ui', {version:clientVersion})
  if (typeof build?.code !== 'string') throw Error('Missing client')
  const bytes = new TextEncoder().encode(build.code)
  if (await digestHex(bytes) !== clientVersion) {
    throw Error('Client integrity check failed')
  }
  signal.throwIfAborted()
  const url = URL.createObjectURL(new Blob([bytes], {type:'text/javascript'}))
  try { return await import(url) } finally { URL.revokeObjectURL(url) }
}

const host = 'https://mscglxihnbwirvwhrcxn.supabase.co'
// Public client identifier. The server checks each session and course grant.
const apikey = 'sb_publishable_82tTEiq9jP6zcfQYhjitcQ_YZR4z4EC'
const byId = id => document.getElementById(id)
const main = byId('main')
const article = main.querySelector('article')
const gate = !article && main.firstElementChild.cloneNode(true)
const ink = await import('./ink.js' + new URL(import.meta.url).search).catch(() => null)
let guest, signingIn = false
// Public articles share sign-in and token rotation. They never load the study
// client, lesson catalogue, private text, account email or course grants.
function publicPage(options) {
  guest?.abort()
  guest = new AbortController()
  const {signal} = guest
  const doc = new URL(document.querySelector('link[rel="canonical"]').href).pathname
  const api = async (op, args) => {
    if (op !== 'discussion') throw Error('请先登录')
    if (args.paragraph) return request('/rest/v1/rpc/public_paragraph',
      {page:doc,paragraph:args.paragraph,skip_rows:args.offset || 0},null,signal)
    return request('/rest/v1/rpc/public_discussion',{page:doc,skip_rows:args.offset || 0},null,signal)
  }
  const login = async (form, intent) => {
    signingIn = true
    try { await authenticate(form, intent) } finally { signingIn = false }
  }
  const view = ink?.attach({article,body:article.querySelector('.prose'),doc,signal,login,
    api:options ? (op,args)=>options.margins(op,args,signal) : api,
    profile:options?.profile,onError:options?.onError,logout:options?.logout})
  if (options?.profile && options.intent) view?.resume(options.intent)
  const controller = guest
  return () => controller.abort()
}
const account = byId('account')
let active

// Persist only a rotating refresh token, never the password, profile or reading data.
const sessionKey = 'hank.private.session.v1'
const week = 7 * 24 * 60 * 60 * 1000

function clearViews() {
  try {
    sessionStorage.removeItem('hank.private.notebook.v1')
    sessionStorage.removeItem('hank.private.inbox.v1')
  } catch { /* Storage may be disabled. */ }
}

function savedSession() {
  try {
    const saved = JSON.parse(localStorage.getItem(sessionKey))
    if (saved && typeof saved.id === 'string' && typeof saved.token === 'string' &&
        saved.token && Number.isFinite(saved.until) && saved.until > Date.now() &&
        saved.until <= Date.now() + week) return saved
    if (saved) localStorage.removeItem(sessionKey)
  } catch { /* Storage can be unavailable in a restricted browser. */ }
  return null
}

function saveSession(saved) {
  try {
    localStorage.setItem(sessionKey, JSON.stringify(saved))
    return true
  } catch { return false }
}

function forgetSession(saved) {
  if (saved && savedSession()?.id === saved.id) {
    try { localStorage.removeItem(sessionKey) } catch { /* Server logout still runs. */ }
  }
}

function notice(message = '') {
  const box = article ? article.querySelector('.ink-status') : byId('notice')
  if (!box) return
  box.textContent = message
  box.hidden = !message
}

async function request(path, body, token, signal) {
  const headers = {apikey, 'Content-Type':'application/json'}
  if (token) headers.Authorization = 'Bearer ' + token
  const response = await fetch(host + path, {
    method:path === '/auth/v1/user' ? 'PUT' : 'POST', headers, signal,
    credentials:'omit', cache:'no-store', referrerPolicy:'no-referrer',
    redirect:'error', keepalive:path.startsWith('/auth/v1/logout') || body.op === 'record',
    body:JSON.stringify(body)
  })
  if (response.status === 204) return
  const data = await response.json()
  if (response.ok) return data
  let message = '暂时无法连接阅读服务，请稍后重试。'
  if (response.status === 429) message = '操作过于频繁，请稍后再试。'
  else if (path === registrationPath && response.status === 400) message = '请检查邮箱、密码和申请理由。密码至少 12 个字符，最多 72 字节。'
  else if (path === registrationPath && response.status === 409) message = '该邮箱已有账号，请在用户管理中核对。'
  else if (path.endsWith('grant_type=password')) message = '邮箱或密码不正确，请重试。'
  else if (data.code === 'P0001') message = data.message
  else if (path.endsWith('/user')) message = '未能修改密码，请重新登录后换一个新密码。'
  throw Object.assign(Error(message), {status:response.status})
}

// Accept only a content-addressed file on the authenticated project origin.
async function loadImageFile(file, jwt, signal) {
  const path = file.object_path
  if (file.mime !== 'image/webp' || typeof path !== 'string' || !/^[a-f0-9]{64}[.]webp$/.test(path)) {
    throw Error('图片路径无效')
  }
  const response = await fetch(host + '/storage/v1/object/authenticated/journal-slides/' + path, {
    headers:{apikey, Authorization:'Bearer ' + jwt}, signal, credentials:'omit',
    redirect:'error', cache:'no-store', referrerPolicy:'no-referrer'
  })
  if (!response.ok || response.headers.get('Content-Type')?.split(';')[0] !== 'image/webp') {
    throw Error('课件暂时不可用')
  }
  const bytes = new Uint8Array(await response.arrayBuffer())
  if (await digestHex(bytes) + '.webp' !== path) throw Error('图片内容校验失败')
  // Older, still-pinned readers expect the original RPC response format.
  let binary = ''
  for (let i = 0; i < bytes.length; i += 16384) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 16384))
  }
  return {mime:file.mime, base64:btoa(binary)}
}

function showSignup() {
  notice()
  main.querySelector('.lead').replaceChildren(byId('registration-form').content.cloneNode(true))
  const form = byId('signup')
  const fields = form.elements
  fields.email.focus()
  byId('back-login').onclick = () => showLogin()
  form.onsubmit = async event => {
    event.preventDefault()
    if (form.inert) return
    const email = fields.email.value.trim()
    const password = fields.password.value
    const reason = fields.reason.value.trim()
    if (password !== fields.confirm.value) return notice('两次输入的密码不一致。')
    if (new TextEncoder().encode(password).length > 72) return notice('密码过长，请缩短至 72 字节以内。')
    if (!reason) return notice('请填写申请理由。')
    form.inert = true
    notice('正在提交…')
    try {
      const result = await request(registrationPath, {email,password,reason})
      if (!form.isConnected) return
      if (!result?.ok) throw Error('Unknown result')
      form.reset()
      showLogin('注册申请已提交，登录可查看审核进度。已有账号请使用原密码登录。')
      byId('login').elements.email.value = email
    } catch (e) {
      if (form.isConnected) notice(e.status ? e.message : '未能确认提交结果，请尝试登录查看状态。')
    } finally { form.inert = false }
  }
}

function showLogin(message, interrupted) {
  if (article) {
    publicPage()
    notice(message)
    return
  }
  account.hidden = true
  byId('identity').textContent = ''
  main.replaceChildren(gate.cloneNode(true))
  notice(message)
  const form = byId('login')
  const remember = form.elements.remember
  remember.onchange = () => { form.querySelector('.session-scope').hidden=remember.checked }
  remember.onchange()
  const options = byId('restore-options')
  if (interrupted && savedSession()?.id === interrupted.id) {
    options.hidden = false
    byId('retry-login').onclick = restore
    byId('forget-login').onclick = () => {
      forgetSession(interrupted)
      if (savedSession()?.id === interrupted.id) return notice('未能清除记录，请检查浏览器的存储权限。')
      showLogin('已清除此浏览器的登录记录。')
    }
  }
  const submit = form.querySelector('button')
  const signup = byId('open-signup')
  signup.disabled = false
  signup.onclick = showSignup
  submit.disabled = false
  form.onsubmit = async event => {
    event.preventDefault()
    if (submit.disabled) return
    signup.disabled = submit.disabled = true
    options.inert = true
    notice('正在登录…')
    try {
      await authenticate(form)
    } catch (e) {
      if (!form.isConnected) return
      signup.disabled = submit.disabled = false
      options.inert = false
      form.elements.password.value = ''
      notice(e.status ? e.message : '无法连接阅读服务，请检查网络后重试。')
    }
  }
}

async function authenticate(form, intent) {
  const data = new FormData(form)
  const auth = await request('/auth/v1/token?grant_type=password', {
    email:data.get('email').trim(), password:data.get('password')
  })
  if (!form.isConnected) return signOut(auth)
  form.reset()
  const remember = data.has('remember')
  const saved = remember && navigator.locks && crypto.randomUUID
    ? {id:crypto.randomUUID(), token:auth.refresh_token, until:Date.now() + week}
    : null
  const persisted = saved && saveSession(saved)
  // A manual login can follow an interrupted restore. Respect the new choice.
  if (!persisted) forgetSession(savedSession())
  clearViews()
  await start(auth, persisted ? saved : null, intent)
  if (active && remember && !persisted) notice('此浏览器无法记住登录，本次登录仅在当前页面有效。')
}

function signOut(auth) {
  return request('/auth/v1/logout?scope=local', {}, auth.access_token).catch(() => {
    if (!active) notice('本页已退出，服务器暂时无法确认注销。')
  })
}

async function start(auth, saved, intent) {
  const lifetime = new AbortController()
  const {signal} = lifetime
  let profile, dispose, renewal, timer, expiryTimer, restoreTimer, view, refreshing
  let client, selected, paused=false
  function close(message = '已退出登录。', keep = false) {
    if (signal.aborted) return
    // Flush the last position while the reader and session are still available.
    dispose?.()
    ink?.discardDraft()
    article?.querySelector('.ink-retry')?.remove()
    if (!keep || message) clearViews()
    client = null
    lifetime.abort()
    clearTimeout(timer)
    clearTimeout(expiryTimer)
    clearTimeout(restoreTimer)
    active = null
    if (!keep) {
      forgetSession(saved)
      if (!article) history.replaceState(null, '', location.pathname)
      if (auth) signOut(auth)
    }
    if (!article || message) showLogin(message, keep && message && saved)
  }
  active = {leave:() => close('', !!saved)}

  function currentSession() {
    signal.throwIfAborted()
    const current = savedSession()
    if (current?.id !== saved.id) {
      close('登录已结束，请重新登录。')
      signal.throwIfAborted()
    }
    return current
  }

  // Other tabs may have rotated this token or signed out while we waited.
  async function renew() {
    const current = saved ? currentSession() : null
    const next = await request('/auth/v1/token?grant_type=refresh_token',
      {refresh_token:current ? current.token : auth.refresh_token}, null, signal)
    signal.throwIfAborted()
    if (saved) {
      const latest = currentSession()
      if (!saveSession({...latest, token:next.refresh_token})) {
        forgetSession(saved)
        saved = null
        notice('此浏览器无法继续记住登录。')
      }
    }
    auth = next
  }
  function onError(e) {
    if (signal.aborted || e.name === 'AbortError') return
    if (e.status === 401 || e.status === 403) return close('登录或阅读权限已失效，请重新登录。')
    notice(e.status ? e.message : '操作未完成，请检查网络并重试。')
  }
  async function token() {
    if (saved) currentSession()
    if (!auth || auth.expires_at * 1000 < Date.now() + 60000) {
      renewal ??= (saved ? navigator.locks.request(sessionKey, renew) : renew())
        .catch(e => {
          if ([400, 401, 403].includes(e.status)) close('登录已过期，请重新登录。')
          throw e
        })
        .finally(() => { renewal = null })
      await renewal
    }
    signal.throwIfAborted()
    return auth.access_token
  }
  async function rpc(op, params = {}, routeSignal) {
    // During pagehide dispatch the small keepalive write before the first await.
    const write = op === 'record'
    if (write && saved && savedSession()?.id !== saved.id) throw new DOMException('Session ended', 'AbortError')
    const jwt = write && auth?.expires_at * 1000 > Date.now() + 60000 ? auth.access_token : await token()
    const reply = await request('/rest/v1/rpc/reading', {op, params}, jwt, write ? undefined : routeSignal || signal)
    const result = op === 'image' && reply?.object_path
      ? await loadImageFile(reply, jwt, routeSignal || signal) : reply
    signal.throwIfAborted()
    if (saved) currentSession()
    return result
  }
  async function margins(op, params = {}, routeSignal) {
    const reply = await request('/rest/v1/rpc/margins', {op,params}, await token(), routeSignal || signal)
    signal.throwIfAborted()
    if (saved) currentSession()
    return reply
  }
  async function createAccount(email, password) {
    const result = await request(registrationPath, {email,password,manual:true}, await token(), signal)
    if (!result?.ok || !result.user_id) throw Error('Missing account')
    return rpc('registration_review', {user_id:result.user_id, email, status:'approved'})
  }
  function pause() {
    if (signal.aborted || paused || !profile) return
    paused=true
    clearTimeout(timer)
    ink?.holdDraft()
    dispose?.()
    dispose=null
    const panel = document.createElement('div')
    panel.className='ink ink-retry'
    panel.setAttribute('role','status')
    panel.append('暂时无法验证阅读权限，已暂停显示私人内容。联网后可重试。')
    const retry=document.createElement('button')
    retry.type='button'
    retry.textContent='重新验证'
    retry.onclick=async()=>{ retry.disabled=true; await check(true); retry.disabled=false }
    const logout=document.createElement('button')
    logout.type='button'
    logout.textContent='退出登录'
    logout.onclick=()=>close()
    panel.append(retry,logout)
    if (article) article.querySelector('.headline').append(panel)
    else {
      account.hidden=true
      byId('identity').textContent=''
      main.replaceChildren(panel)
    }
    notice()
    timer=setTimeout(check,15000)
  }

  async function reapply(event) {
    event.preventDefault()
    const form=event.target
    if (form.inert) return
    const reason=form.elements.reason.value.trim()
    if (!reason) return notice('请填写复核说明。')
    form.inert=true
    notice('正在提交…')
    try {
      await rpc('registration_reapply',{reason})
      if (form.isConnected) await check(true)
    } catch (e) {
      if (form.isConnected) onError(e)
    } finally { form.inert=false }
  }
  function display(next, course) {
    if (signal.aborted) return
    dispose?.()
    dispose = null
    notice()
    if (article) {
      dispose = publicPage({profile,onError,logout:() => close(),margins,intent})
      intent = null
      return
    }
    const approved = profile.registration === 'approved'
    view = !approved ? 'status' : next === 'status' ? 'read' : next
    selected = view === 'manage' ? course : undefined
    byId('identity').textContent = profile.email
    byId('manage').textContent = profile.owner ? '读者稿管理' : '我的权限'
    for (const id of adminViews) byId(id).hidden = !profile.owner
    for (const id of ['library','manage','password']) byId(id).hidden = !approved
    account.hidden = view === 'read'
    if (!approved) {
      const state = {
        pending:['注册审核中', '请稍后刷新查看进度。账号通过后，私藏原文还需按系列申请。'],
        denied:['注册申请未通过', '可补充说明申请复核。首次可直接提交，之后每 24 小时可提交一次。'],
        disabled:['账号已停用', '如需恢复使用，请联系站主。']
      }[profile.registration] || ['暂时无法进入', '请联系站主。']
      main.replaceChildren(byId('registration-state').content.cloneNode(true))
      main.querySelector('h1').textContent = state[0]
      main.querySelector('p').textContent = state[1]
      const note = main.querySelector('.review-note')
      note.hidden = !profile.note
      if (profile.note) note.textContent = '审核意见 · ' + profile.note
      if (profile.registration==='denied') {
        const form=byId('reapply')
        form.hidden=false
        form.onsubmit=reapply
      }
      byId('refresh-registration').onclick = () => check(true)
    } else if (view === 'read') {
      dispose = client.mountStudy(main, {rpc, profile:{...profile,notebookSession:saved?.id},
        onError, ink, margins, apply:id => display('manage', id)})
    } else if (adminViews.includes(view) && profile.owner) {
      dispose = client.mountSeries(main, {rpc, profile, onError, back, createAccount,
        section:view === 'series-access' ? 'series' : view})
    } else if (view === 'manage') {
      dispose = client.mountAccess(main, {rpc, profile, onError, back, course:selected, refresh:() => check(true)})
    } else {
      main.replaceChildren(byId('change-password').content.cloneNode(true))
      byId('cancel').onclick = back
      byId('change').onsubmit = changePassword
    }
    window.scrollTo(0, 0)
  }
  function back() {
    history.replaceState(null, '', location.pathname)
    display('read')
  }
  async function changePassword(e) {
    e.preventDefault()
    const form = e.target
    const fields = new FormData(form)
    const password = fields.get('password')
    if (password !== fields.get('confirm')) return notice('两次输入的密码不一致。')
    form.inert = true
    try {
      await request('/auth/v1/user', {password}, await token(), signal)
      close('密码已修改，请使用新密码登录。')
    } catch (error) { onError(error) }
    finally { form.inert = false }
  }
  async function check(force = false) {
    if (signal.aborted) return
    if (refreshing) {
      if (!force) return
      await refreshing
      if (signal.aborted) return
    }
    clearTimeout(timer)
    try {
      refreshing = (async () => {
        if (article) return margins('account')
        const result = await rpc('profile')
        if (result.registration === 'approved') client ??= await loadClient(rpc,signal)
        else client = null
        signal.throwIfAborted()
        return result
      })()
      const next = await refreshing
      const changed = !profile || next.registration !== profile.registration || next.note !== profile.note ||
        JSON.stringify(next.series_requests) !== JSON.stringify(profile.series_requests) ||
        JSON.stringify(next.request) !== JSON.stringify(profile.request) ||
        next.version !== profile.version || next.can_read_draft !== profile.can_read_draft ||
        next.can_read !== profile.can_read || next.owner !== profile.owner
      if (paused && !navigator.onLine) {
        timer=setTimeout(check,15000)
        return
      }
      const lostAccess = profile && (profile.owner!==next.owner || profile.registration!==next.registration ||
        (profile.can_read_draft && !next.can_read_draft) ||
        (profile.series || []).some(course=>!next.series?.includes(course)))
      if (force || changed || paused) {
        if (!lostAccess) ink?.holdDraft()
        profile=next
        paused=false
        article?.querySelector('.ink-retry')?.remove()
        if (lostAccess) {
          ink?.discardDraft()
          dispose?.()
          dispose=null
          clearViews()
        }
        display(view || 'read', selected)
      } else profile=next
      const expires = (profile.access || []).map(item => Date.parse(item.expires_at))
      if (profile.can_read_draft) expires.push(Date.parse(profile.grant?.expires_at))
      const interval = article || profile.owner ? 60000 : 15000
      const delay = Math.min(interval, ...expires.filter(t => t > Date.now()).map(t => Math.max(500, t - Date.now())))
      timer = setTimeout(check, delay)
    } catch (e) {
      if (signal.aborted) return
      if (article && e.status === 403) {
        close('该账号暂不可参与讨论，请前往私藏查看审核状态。', !!saved)
      } else if (e.status === 401 || e.status === 403) {
        close('登录或阅读权限已失效，请重新登录。')
      } else if (!profile) {
        close('暂时无法验证阅读权限，请检查网络后重试。', !!saved)
      } else if (paused) timer = setTimeout(check, 15000)
      else pause()
    } finally { refreshing = null }
  }
  if (saved) {
    expiryTimer = setTimeout(() => close('记住登录已到期，请重新登录。'), saved.until - Date.now())
    window.addEventListener('storage', event => {
      if (saved && (!event.key || event.key === sessionKey) && savedSession()?.id !== saved.id) {
        close('此浏览器的登录已结束。', true)
      }
    }, {signal})
  }
  if (!article) {
    byId('logout').addEventListener('click', () => close(), {signal})
    byId('library').addEventListener('click', back, {signal})
    byId('manage').addEventListener('click', () => display('manage'), {signal})
    for (const id of adminViews) byId(id).addEventListener('click', () => { if (profile.owner) display(id) }, {signal})
    byId('password').addEventListener('click', () => display('password'), {signal})
  }
  window.addEventListener('offline',pause,{signal})
  window.addEventListener('online',()=>{ if (paused) check(true) },{signal})
  document.addEventListener('click',e=>{
    if (saved || e.defaultPrevented || !profile) return
    const a = e.target.closest('a[href]')
    if (!a || a.origin!==location.origin || (a.pathname===location.pathname && a.search===location.search)) return
    if (!confirm('本次登录仅在当前页面有效。前往其他页面后，查看笔记或参与讨论需重新登录。继续前往？')) {
      e.preventDefault()
      e.stopImmediatePropagation()
    }
  },{signal,capture:true})
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check() }, {signal})
  // Cover both the cross-tab lock and the two requests needed to restore access.
  if (!auth) restoreTimer = setTimeout(() => close('自动登录超时，请重试或使用密码登录。', true), 15000)
  await check()
  clearTimeout(restoreTimer)
}

function restore() {
  const saved = savedSession()
  if (!saved || !navigator.locks) {
    clearViews()
    return showLogin()
  }
  if (!article) main.replaceChildren()
  notice('正在恢复登录…')
  start(null, saved)
}

window.addEventListener('pagehide', () => {
  if (active) active.leave()
  else if (!article) showLogin()
  guest?.abort()
})
window.addEventListener('pageshow', event => {
  if (event.persisted) restore()
})
window.addEventListener('storage', event => {
  if (!article || active || signingIn || event.key !== sessionKey) return
  const saved = savedSession()
  if (!saved) return
  // The same remembered session rotates its token on refresh. React only
  // to a new login, even when several pages show an unapproved account.
  try { if (JSON.parse(event.oldValue)?.id === saved.id) return } catch { /* replace invalid record */ }
  restore()
})
restore()
