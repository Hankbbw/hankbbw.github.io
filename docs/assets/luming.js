import {mountReader} from './luming-reader.js'
import {mountAccess} from './luming-access.js'

const host = 'https://mscglxihnbwirvwhrcxn.supabase.co'
// Public client identifier. The server checks each session and course grant.
const apikey = 'sb_publishable_82tTEiq9jP6zcfQYhjitcQ_YZR4z4EC'
const byId = id => document.getElementById(id)
const main = byId('main')
const gate = main.firstElementChild.cloneNode(true)
const account = byId('account')
let active

function notice(message = '') {
  const box = byId('notice')
  box.textContent = message
  box.hidden = !message
}

async function request(path, body, token, signal) {
  const headers = {apikey, 'Content-Type':'application/json'}
  if (token) headers.Authorization = 'Bearer ' + token
  const response = await fetch(host + path, {
    method:path === '/auth/v1/user' ? 'PUT' : 'POST', headers, signal,
    credentials:'omit', cache:'no-store', referrerPolicy:'no-referrer',
    redirect:'error', keepalive:path.startsWith('/auth/v1/logout'),
    body:JSON.stringify(body)
  })
  if (response.status === 204) return
  const data = await response.json()
  if (response.ok) return data
  let message = '暂时无法连接阅读服务，请稍后重试。'
  if (response.status === 429) message = '操作过于频繁，请稍后再试。'
  else if (path.endsWith('grant_type=password')) message = '邮箱或密码不正确，请重试。'
  else if (data.code === 'P0001') message = data.message
  else if (path.endsWith('/user')) message = '未能修改密码，请重新登录后换一个新密码。'
  throw Object.assign(Error(message), {status:response.status})
}

function showLogin(message) {
  account.hidden = true
  byId('identity').textContent = ''
  main.replaceChildren(gate.cloneNode(true))
  notice(message)
  const form = byId('login')
  const submit = form.querySelector('button')
  submit.disabled = false
  form.onsubmit = async event => {
    event.preventDefault()
    if (submit.disabled) return
    submit.disabled = true
    notice('正在登录…')
    const data = new FormData(form)
    try {
      const auth = await request('/auth/v1/token?grant_type=password', {
        email:data.get('email').trim(), password:data.get('password')
      })
      if (!form.isConnected) return signOut(auth)
      form.reset()
      await start(auth)
    } catch (e) {
      if (!form.isConnected) return
      submit.disabled = false
      form.elements.password.value = ''
      notice(e.status ? e.message : '无法连接阅读服务，请检查网络后重试。')
    }
  }
}

function signOut(auth) {
  return request('/auth/v1/logout?scope=local', {}, auth.access_token).catch(() => {
    if (!active) notice('本页已退出，服务器暂时无法确认注销。')
  })
}

// Credentials live only in this page. A late response must never restore a closed view.
async function start(auth) {
  const lifetime = new AbortController()
  const {signal} = lifetime
  let profile, dispose, renewal, timer, view, refreshing
  function close(message = '已退出登录。') {
    if (signal.aborted) return
    lifetime.abort()
    clearTimeout(timer)
    dispose?.()
    active = null
    history.replaceState(null, '', location.pathname)
    showLogin(message)
    signOut(auth)
  }
  active = {close}
  function onError(e) {
    if (signal.aborted || e.name === 'AbortError') return
    if (e.status === 401 || e.status === 403) return close('登录或阅读权限已失效，请重新登录。')
    notice(e.status ? e.message : '操作未完成，请检查网络并重试。')
  }
  async function token() {
    if (auth.expires_at * 1000 < Date.now() + 60000) {
      renewal ??= request('/auth/v1/token?grant_type=refresh_token',
        {refresh_token:auth.refresh_token}, null, signal)
        .then(next => { auth = next })
        .catch(e => { close('登录已过期，请重新登录。'); throw e })
        .finally(() => { renewal = null })
      await renewal
    }
    signal.throwIfAborted()
    return auth.access_token
  }
  async function rpc(op, params = {}, routeSignal) {
    const jwt = await token()
    const result = await request('/rest/v1/rpc/reading', {op, params}, jwt, routeSignal || signal)
    signal.throwIfAborted()
    return result
  }
  function display(next) {
    if (signal.aborted) return
    dispose?.()
    dispose = null
    notice()
    view = next === 'read' && !profile.can_read ? 'manage' : next
    byId('identity').textContent = profile.email
    byId('manage').textContent = profile.owner ? '阅读管理' : '我的权限'
    byId('library').hidden = !profile.can_read
    account.hidden = false
    if (view === 'read') {
      dispose = mountReader(main, {rpc, owner:profile.owner, onError})
    } else if (view === 'manage') {
      dispose = mountAccess(main, {rpc, profile, onError, back, refresh:() => check(true)})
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
      refreshing = rpc('profile')
      const next = await refreshing
      const changed = !profile || next.version !== profile.version ||
        next.can_read !== profile.can_read || next.owner !== profile.owner
      profile = next
      if (force || changed) display(view || 'read')
      const expiry = Date.parse(profile.grant?.expires_at)
      const delay = profile.can_read && expiry ? Math.min(60000, Math.max(1000, expiry - Date.now())) : 60000
      timer = setTimeout(check, delay)
    } catch (e) {
      if (!profile || !profile.owner || e.status === 401 || e.status === 403) {
        close('无法验证阅读权限，请重新登录。')
      } else {
        onError(e)
        timer = setTimeout(check, 60000)
      }
    } finally { refreshing = null }
  }
  byId('logout').addEventListener('click', () => close(), {signal})
  byId('library').addEventListener('click', back, {signal})
  byId('manage').addEventListener('click', () => display('manage'), {signal})
  byId('password').addEventListener('click', () => display('password'), {signal})
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check() }, {signal})
  await check()
}

window.addEventListener('pagehide', () => {
  if (active) active.close()
  else showLogin()
})
showLogin()
