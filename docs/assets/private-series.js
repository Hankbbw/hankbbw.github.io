const titles = {meetings:'奇衡会议纪要', luming:'陆铭教授《穿越周期》'}

function el(tag, ...children) {
  const node = document.createElement(tag)
  node.append(...children)
  return node
}

function button(label, onclick, className = '') {
  return Object.assign(el('button', label), {type:'button', onclick, className})
}

export function mountSeries(root, {rpc, onError, back}) {
  const controller = new AbortController()
  const {signal} = controller
  const page = el('div')
  page.className = 'private-access series-access'
  const refresh = button('刷新名单', () => load())
  const status = el('p')
  status.setAttribute('role', 'status')
  const list = el('div')
  page.append(
    el('header', el('h1', '系列授权'), button('返回书房 →', back, 'link')),
    el('p', '站主始终可读。其他账号默认无权阅读原文，需按系列单独授权。'),
    el('p', '授权包含该系列全部原文和配图，后续更新也会开放。撤销后立即停止新的访问。读者稿权限独立管理。'),
    el('header', el('h2', '读者账号'), refresh), status, list
  )
  root.replaceChildren(page)

  function access(account, course) {
    const title = titles[course]
    const granted = account.series.includes(course)
    const action = granted ? '撤销' : '授权'
    const control = button(action, () => {
      if (refresh.disabled || signal.aborted) return
      if (!granted && !confirm('允许 ' + account.email + ' 阅读「' + title + '」的全部原文和配图吗？授权包含后续更新，持续至你撤销。')) return
      load({user_id:account.user_id, course, enabled:!granted})
    }, granted ? 'link' : '')
    control.setAttribute('aria-label', action + ' · ' + account.email + ' · ' + title)
    const line = el('div', el('span', title), el('span', granted ? '已授权' : '未授权'), control)
    line.className = 'series-grant'
    return line
  }

  async function load(change) {
    if (refresh.disabled || signal.aborted) return
    refresh.disabled = true
    list.inert = true
    status.textContent = change ? '正在更新权限…' : '正在读取账号…'
    try {
      if (change) {
        const result = await rpc('set_series', change, signal)
        if (signal.aborted) return
        if (result?.ok !== true) throw Error('未确认授权变更')
      }
      const accounts = await rpc('series_admin', {}, signal)
      if (signal.aborted) return
      list.replaceChildren(...accounts.map(account =>
        el('article', el('h3', account.email), ...Object.keys(titles).map(course => access(account, course)))
      ))
      if (!accounts.length) {
        list.append(el('article', el('h3', '尚无其他账号'),
          el('p', '请先在 Supabase 的 Authentication → Users 中创建读者账号，再刷新名单。')))
      }
      status.textContent = ''
      if (change) {
        const account = accounts.find(a => a.user_id === change.user_id)
        status.textContent = account && account.series.includes(change.course) === change.enabled
          ? account.email + ' · ' + titles[change.course] + (change.enabled ? ' 已授权' : ' 已撤销')
          : '当前权限与操作结果不一致，请核对最新名单。'
      }
    } catch (error) {
      if (signal.aborted) return
      list.replaceChildren()
      status.textContent = change ? '未能确认变更结果，请刷新名单核对。' : '读取失败，请刷新名单。'
      onError(error)
    } finally {
      list.inert = false
      refresh.disabled = false
    }
  }
  load()
  return () => {
    controller.abort()
    page.remove()
  }
}
