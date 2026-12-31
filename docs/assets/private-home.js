const sections = [
  ['minutes', '会议纪要', 'meetings'],
  ['research', '行业研究'],
  ['macro', '宏观经济', 'luming']
]

function available(series) {
  return sections.filter(([, , course]) => !course || series.includes(course))
}

const arrow = '<svg aria-hidden="true" class="arrow" viewBox="0 0 24 24"><path d="M2 12h19m-7-7 7 7-7 7"/></svg>'
const symbols = {
  minutes: '<rect x="6" y="10" width="42" height="37" rx="3"/><path d="M6 21h42M16 5v10M38 5v10"/>' +
    '<path class="tint" stroke-width="3.25" d="M14 29h3m9 0h3m8 0h3m-26 9h3m9 0h3m8 0h3"/>',
  research: '<path d="M8 47h38M13 40V30m9 10V25m10 15V28m10 12V18"/>' +
    '<path class="tint" d="M7 24l15-12 10 5L46 5m-10 0h10v10"/><circle cx="7" cy="24" r="1.5" class="tint"/>',
  macro: '<path d="M27 13C18 7 12 7 4 8v33c9-1 15 0 23 5 7-5 13-6 23-5V8c-9-1-16 0-23 5v33M9 37q9 0 14 4m8 0q7-4 14-4"/>' +
    '<path class="tint" d="M10 16q5 0 11 3M10 22q5 0 11 3M10 28q5 0 11 3M39 9v17l-4-3-4 3V12"/>'
}

export function studyHeader({onSearch, query, section, owner, series = []}) {
  const head = document.createElement('header')
  head.className = 'qh front study-head'
  head.classList.toggle('compact', section !== 'study')
  head.innerHTML = `
    <div class="opening">
      <h1>我的私藏</h1>
      <div class="study-account">
        <a href="#saved" aria-label="我的收藏"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3h14v18l-7-5-7 5z"/></svg><span>我的收藏</span></a>
        <details>
          <summary>阅读账户<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 9 7 7 7-7"/></svg></summary>
          <div>
            ${owner ? '<button type="button" data-action="series-access">系列授权</button>' : ''}
            <button type="button" data-action="manage">${owner ? '读者稿管理' : '我的权限'}</button>
            <button type="button" data-action="password">修改密码</button>
            <button type="button" data-action="logout">退出登录</button>
          </div>
        </details>
      </div>
      <label class="finder"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="7.5"/><path d="m16 16 5 5"/></svg>
        <input type="search" aria-label="搜索私藏" placeholder="搜索纪要、行研和宏观" maxlength="96" autocomplete="off" spellcheck="false" enterkeyhint="search"><kbd>/</kbd>
      </label>
    </div>
    <img src="/assets/private.webp" width="2172" height="724" alt="">`
  const field = head.querySelector('input')
  if (available(series).length < sections.length) field.placeholder = '搜索已授权资料'
  field.value = query || ''
  field.oninput = event => { if (!event.isComposing) onSearch(field.value) }
  // Some IMEs send their final input while still composing.
  field.addEventListener('compositionend', () => onSearch(field.value))
  const menu = head.querySelector('details')
  // Safari does not focus a clicked button automatically.
  menu.onpointerdown = event => event.target.closest('button')?.focus()
  menu.onkeydown = event => {
    if (event.key === 'Escape') {
      menu.open = false
      menu.querySelector('summary').focus()
    }
  }
  menu.addEventListener('focusout', event => {
    if (!menu.contains(event.relatedTarget)) menu.open = false
  })
  for (const button of menu.querySelectorAll('button')) {
    button.onclick = () => {
      menu.open = false
      document.getElementById(button.dataset.action).click()
    }
  }
  return head
}

export function studyNav(section, series = []) {
  const nav = document.createElement('nav')
  nav.className = 'study-nav'
  nav.setAttribute('aria-label', '私藏导航')
  for (const [id, name] of [['study', '私藏首页'], ...available(series)]) {
    const link = document.createElement('a')
    link.href = '#' + id
    link.textContent = name
    if (id === section) link.setAttribute('aria-current', 'page')
    nav.append(link)
  }
  return nav
}

function categories(lessons, minutes, extraCount, series) {
  const intro = lessons.some(row => row.id === '00')
  const cards = {
    minutes: ['奇衡 DK-Capital', minutes.length + ' 篇', extraCount ? ' · ' + extraCount + ' 份补充资料' : ''],
    research: ['摸鱼<span>及其他来源</span>', '待收录'],
    macro: ['陆铭教授<span> · 穿越周期</span>', (intro ? '导语 ＋ ' : '') + (lessons.length - Number(intro)) + ' 讲']
  }
  const nav = document.createElement('nav')
  nav.setAttribute('aria-label', '资料分类')
  nav.className = 'study-shelf'
  for (const [id, name] of available(series)) {
    const [source, count, more] = cards[id]
    const link = document.createElement('a')
    link.href = '#' + id
    link.innerHTML = `<svg class="symbol" viewBox="0 0 54 54" aria-hidden="true">${symbols[id]}</svg>
      <div><h2>${name}${arrow}</h2><div>${source}</div><small>${count}<span>${more || ''}</span></small></div>`
    nav.append(link)
  }
  return nav
}

function readingLink(row, label) {
  const link = document.createElement('a')
  link.href = row.history?.finished ? row.href : row.resume || row.href
  link.innerHTML = '<span></span><span></span>' + arrow
  link.children[0].textContent = label
  link.children[1].textContent = row.title
  link.className = 'study-row'
  return link
}

function resumePanel(current, lessons, minutes) {
  const panel = document.createElement('section')
  if (!current) {
    panel.innerHTML = '<h2>从这里开始</h2>'
    const latest = minutes.reduce((last, row) => !last || row.meta.date > last.meta.date ? row : last, null)
    const intro = lessons.find(row => row.id === '00') || lessons[0]
    if (latest) panel.append(readingLink(latest, '最新纪要'))
    if (intro) panel.append(readingLink(intro, intro.id === '00' ? '课程导语' : intro.label))
    if (!latest && !intro) panel.insertAdjacentHTML('beforeend', '<p>暂时没有可阅读的资料。</p>')
    return panel
  }
  panel.innerHTML = `<h2>继续阅读</h2><div class="meta"></div><h3></h3><a class="read">接着读 ${arrow}</a>`
  const meta = panel.querySelector('.meta')
  meta.append(current.course === 'luming' ? '陆铭教授 · 穿越周期' : '奇衡 DK-Capital')
  for (const text of [current.label, '读至 ' + (current.history.progress || 0) + '%']) {
    const item = document.createElement('span')
    item.textContent = text
    meta.append(item)
  }
  panel.querySelector('h3').textContent = current.title
  panel.querySelector('.read').href = current.resume || current.href
  return panel
}

export function studyHome({lessons, meetings, recent, series = []}) {
  const home = document.createElement('div')
  home.className = 'qh study-home'
  if (!series.includes('luming')) lessons = []
  if (!series.includes('meetings')) meetings = []
  recent = recent.filter(row => series.includes(row.course))
  const minutes = meetings.filter(row => row.meta.kind === 'meeting')
  home.append(categories(lessons, minutes, meetings.length - minutes.length, series))
  const below = document.createElement('div')
  below.className = 'below'
  const current = recent.find(row => !row.history.finished)
  const list = document.createElement('section')
  list.innerHTML = '<div class="study-recent"><h2>最近阅读</h2></div>'
  if (recent.length) {
    list.firstChild.insertAdjacentHTML('beforeend', '<a href="#recent">查看全部 ' + arrow + '</a>')
    const others = recent.length === 1 ? recent : recent.filter(row => row !== current)
    for (const row of others.slice(0, 3)) list.append(readingLink(row, row.label))
  } else {
    list.insertAdjacentHTML('beforeend', '<p>暂无阅读记录。打开一篇资料后，可以从这里继续阅读。</p>')
  }
  below.append(resumePanel(current, lessons, minutes), list)
  home.append(below)
  return home
}
