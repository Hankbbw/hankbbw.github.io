// Only the authenticated RPC supplies lessons, search hits and image bytes.
// Keep private text, search terms and file URLs out of browser history.
export function element(tag, cls, ...children) {
  const item = document.createElement(tag)
  if (cls) item.className = cls
  item.append(...children)
  return item
}

export function link(href, label, cls) {
  const a = element('a', cls, label)
  a.href = href
  return a
}

export function button(label, action, cls) {
  const b = element('button', cls, label)
  b.type = 'button'
  b.onclick = action
  return b
}

const lessonURL = (id, anchor) => '#lesson=' + id + (anchor ? '&p=' + anchor : '')
const meetingURL = (id, anchor) => '#meeting=' + id + (anchor ? '&p=' + anchor : '')
const clock = n => Math.floor(n / 60) + ':' + String(n % 60).padStart(2, '0')
const number = id => id === '00' ? '导语' : id
const title = row => number(row.id) + ' · ' + row.title
const lessonID = /^(?:[01]\d|20)$/
const anchorID = /^(?:section|p)-\d+$/
const videoURL = /^https:\/\/www\.bilibili\.com\/cheese\/play\/ep\d+(?:\?t=\d+)?$/
export const fold = s => s.normalize('NFKC').toLowerCase().replace(/\s+/gu, '')

function replay(url, label) {
  const a = link(url, label, 'video')
  a.target = '_blank'
  a.rel = 'noopener noreferrer'
  return a
}

// Keep offsets in the original text even when matching normalized text across inline tags.
export function highlight(target, query) {
  const term = fold(query)
  if (!term) return
  const positions = []
  let raw = 0, text = ''
  for (const ch of target.textContent) {
    const piece = fold(ch)
    for (let i = 0; i < piece.length; i++) positions.push([raw, raw + ch.length])
    raw += ch.length
    text += piece
  }
  const ranges = []
  for (let pos = text.indexOf(term); pos !== -1; pos = text.indexOf(term, pos + term.length)) {
    const start = positions[pos][0], end = positions[pos + term.length - 1][1]
    if (!ranges.length || start >= ranges.at(-1)[1]) ranges.push([start, end])
  }
  if (!ranges.length) return
  const walk = document.createTreeWalker(target, NodeFilter.SHOW_TEXT)
  const nodes = []
  let offset = 0
  while (walk.nextNode()) {
    nodes.push([walk.currentNode, offset])
    offset += walk.currentNode.length
  }
  for (const [start, end] of ranges.reverse()) {
    for (const [node, base] of nodes) {
      if (end <= base || start >= base + node.length) continue
      const range = document.createRange()
      range.setStart(node, Math.max(0, start - base))
      range.setEnd(node, Math.min(node.length, end - base))
      range.surroundContents(element('mark', 'private-hit'))
    }
  }
}

export function lessonRow(row, query = '') {
  const href = lessonURL(row.id)
  const name = link(href, row.title, 'lesson-title')
  highlight(name, query)
  const actions = element('div', 'lesson-links')
  if (row.duration) actions.append(element('time', '', clock(row.duration)))
  if (videoURL.test(row.video)) {
    const video = replay(row.video, 'B 站原课')
    video.setAttribute('aria-label', 'B 站原课 · ' + row.title)
    video.insertAdjacentHTML('afterbegin', '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="m10 8 6 4-6 4z" fill="currentColor"/></svg>')
    actions.append(video)
  }
  const handout = link(href, '图文讲义', 'handout')
  handout.setAttribute('aria-label', '图文讲义 · ' + row.title)
  handout.insertAdjacentHTML('afterbegin', '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 5q5-2 10 1 5-3 10-1v14q-5-2-10 1-5-3-10-1zM12 6v14"/></svg>')
  actions.append(handout)
  const node = element('div', 'lesson', element('i', '', number(row.id)), name, actions)
  node.dataset.lesson = row.id
  return node
}

function directory(rows, owner, view, search, index) {
  const page = element('div', 'qh private-reader')
  page.innerHTML = '<header class="front"><div class="opening"><h1>穿越周期</h1>' +
    '<p>中国经济的治理、结构与增长</p><label class="finder"><svg viewBox="0 0 24 24" aria-hidden="true">' +
    '<circle cx="10.5" cy="10.5" r="7.5"/><path d="m16 16 5 5"/></svg>' +
    '<input type="search" aria-label="搜索标题或讲义正文" placeholder="搜索标题或讲义正文" autocomplete="off" maxlength="64" enterkeyhint="search"><kbd>/</kbd></label></div>' +
    '<img src="/assets/private.webp" width="2172" height="724" alt=""></header>' +
    '<div class="shelves private-body"><section class="intro"><h2>课程目录</h2></section><div class="private-list"></div></div>' +
    '<section class="results" hidden aria-label="搜索结果"><div class="result-summary"><div class="filters" role="group" aria-label="筛选搜索结果"></div></div>' +
    '<p role="status"></p><div class="private-hits"></div></section>'
  const intro = page.querySelector('.intro'), list = page.querySelector('.private-list')
  const menu = element('nav', 'year-index')
  menu.setAttribute('aria-label', '课程分组')
  const count = owner && rows.some(r => r.id === '00') ? '导语及 ' + (rows.length - 1) + ' 讲' : rows.length + ' 篇'
  intro.append(element('p', '', owner ? '陆铭教授 主讲' : '研究笔记', '　·　', count))
  if (rows.every(r => r.duration)) {
    const minutes = Math.floor(rows.reduce((sum, r) => sum + r.duration, 0) / 60)
    intro.append(element('p', 'private-time', Math.floor(minutes / 60) + ' 小时 ' + minutes % 60 + ' 分'))
  }
  intro.append(menu)
  const preface = rows.find(r => r.id === '00')
  if (preface) list.append(lessonRow(preface))
  for (const [label, low, high] of [['宏观经济与治理', 1, 5], ['结构转型', 6, 15], ['城市与就业', 16, 20]]) {
    const group = rows.filter(r => +r.id >= low && +r.id <= high)
    if (!group.length) continue
    const chapter = element('section', 'private-group', element('h2', '', label), ...group.map(r => lessonRow(r)))
    const jump = button(label, () => chapter.scrollIntoView())
    jump.append(element('span', '', owner ? group[0].id + ' – ' + group.at(-1).id : group.length + ' 篇'))
    menu.append(jump)
    list.append(chapter)
  }
  const field = page.querySelector('input')
  const body = page.querySelector('.private-body'), results = page.querySelector('.results')
  const hits = page.querySelector('.private-hits'), status = results.querySelector('[role=status]')
  const scopes = page.querySelector('.filters')
  const clear = button('清除搜索', () => {
    field.value = ''
    change()
    field.focus()
  })
  clear.id = 'clear'
  scopes.after(clear)
  const more = button('显示更多结果', () => load())
  more.id = 'more'
  results.append(more)
  let term, titles, matches, total, timer, job
  function draw() {
    const shown = search.scope
    hits.replaceChildren()
    for (const [i, b] of [...scopes.children].entries()) {
      b.setAttribute('aria-pressed', String(shown === i))
      if (i) b.lastChild.textContent = ' ' + (i === 1 ? titles.length : total ?? '…')
    }
    if (shown !== 2) hits.append(...titles.map(r => lessonRow(r, term)))
    for (const hit of shown === 1 ? [] : matches) {
      const row = rows.find(r => r.id === hit.id)
      if (!row || !anchorID.test(hit.anchor)) continue
      const excerpt = element('span', 'excerpt', hit.text)
      highlight(excerpt, term)
      const result = link(lessonURL(hit.id, hit.anchor), element('span', 'context', title(row)), 'passage')
      result.append(excerpt)
      hits.append(result)
    }
    status.textContent = !hits.childElementCount && (total != null || shown === 1) ? '没有找到匹配内容。' : ''
    more.hidden = shown === 1 || !matches.length || matches.length >= total
  }
  async function load() {
    if (!term || view.signal.aborted || job) return
    const pending = job = new AbortController()
    more.disabled = true
    status.textContent = '正在搜索正文…'
    try {
      const data = await view.rpc('search', {q: term, offset: matches.length}, pending.signal)
      if (pending.signal.aborted) return
      matches.push(...data.hits)
      total = data.total
      draw()
    } catch (error) {
      if (!pending.signal.aborted) {
        status.textContent = '正文搜索失败，请重新搜索。'
        view.onError(error)
      }
    } finally {
      if (job === pending) { job = null; more.disabled = false }
    }
  }
  function stop() {
    clearTimeout(timer)
    job?.abort()
    job = null
  }
  function change() {
    stop()
    term = search.query = field.value.trim()
    body.hidden = !!term
    results.hidden = !term
    titles = term ? rows.filter(r => fold(title(r)).includes(fold(term))) : []
    total = null
    matches = []
    draw()
    if (term) timer = setTimeout(load, 240)
  }
  for (const [i, label] of ['全部', '标题', '正文'].entries()) {
    const b = button(label, () => { search.scope = i; draw() })
    b.append(element('span'))
    scopes.append(b)
  }
  view.signal.addEventListener('abort', stop, {once:true})
  field.oninput = change
  field.value = search.query
  window.addEventListener('keydown', event => {
    if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey ||
        event.target.isContentEditable || event.target.closest('input, textarea, select, dialog')) return
    event.preventDefault()
    field.focus()
  }, {signal:view.signal})
  change()
  view.root.replaceChildren(page)
  if (index) page.querySelector('[data-lesson="' + index + '"]')?.scrollIntoView({block:'center'})
}

// Parse in inert template content. Never insert nodes, attributes or URLs from the input.
function content(html, id, meeting) {
  const template = document.createElement('template')
  template.innerHTML = html
  const allowed = new Set(['p','h2','h3','strong','em','blockquote','ul','ol','li','figure','figcaption','br','code'])
  if (meeting) {
    for (const tag of ['ins','mark','table','thead','tbody','tr','th','td']) allowed.add(tag)
  }
  const body = element('div', 'prose')
  function copy(parent, node) {
    if (node.nodeType === Node.TEXT_NODE) { parent.append(node.data); return }
    if (node.namespaceURI !== 'http://www.w3.org/1999/xhtml') return
    const tag = node.localName
    let target
    if (tag === 'img') {
      const asset = meeting ? /^(meetings-\d\d\/[1-9]\d*\.webp)$/.exec(node.dataset.asset)
        : /^\/assets\/handouts\/(luming-\d\d\/[\w-]+\.webp)$/.exec(node.getAttribute('src'))
      if (!asset || !asset[1].startsWith((meeting ? 'meetings-' : 'luming-') + id + '/')) return
      const image = element('img')
      image.alt = node.alt
      // Reserve the actual space for portrait charts even before lazy loading.
      if (node.width > 0 && node.height > 0 && node.width <= 16383 && node.height <= 16383) {
        image.width = node.width
        image.height = node.height
      }
      const type = meeting ? '配图' : '课件'
      const slide = button('', null, 'private-slide')
      slide.dataset.asset = asset[1]
      slide.setAttribute('aria-label', '放大' + type + ' ' + image.alt)
      slide.append(image, element('span', '', '加载' + type + '…'))
      parent.append(slide)
      return
    }
    if (tag === 'a') {
      const href = node.getAttribute('href')
      if (!meeting && videoURL.test(href)) {
        target = replay(href, '')
        if (node.classList.contains('lm-clock')) target.classList.add('lm-clock')
      } else {
        for (const child of node.childNodes) copy(parent, child)
        return
      }
    } else if (allowed.has(tag)) {
      target = element(tag, tag === 'figure' ? 'slide' : '')
      if (tag === 'ol' && node.start > 1) target.start = node.start
    } else return
    if (anchorID.test(node.id)) target.id = node.id
    parent.append(tag === 'table' ? element('div', 'private-table', target) : target)
    for (const child of node.childNodes) copy(target, child)
  }
  for (const node of template.content.childNodes) copy(body, node)
  return body
}

function slides(article, id, view) {
  const type = view.course === 'meetings' ? '配图' : '课件'
  const urls = []
  const modal = element('dialog', 'private-zoom')
  modal.setAttribute('aria-label', '查看' + type)
  const big = element('img')
  const close = button('关闭', () => modal.close())
  modal.append(close, big)
  article.append(modal)
  modal.onclick = e => { if (e.target === modal) modal.close() }
  modal.onclose = () => { big.removeAttribute('src'); big.classList.remove('original') }
  big.onclick = () => big.classList.toggle('original')
  async function fetchSlide(slide) {
    const image = slide.querySelector('img'), state = slide.querySelector('span')
    slide.disabled = true
    state.textContent = '加载' + type + '…'
    try {
      const data = await view.rpc('image', {id, asset: slide.dataset.asset}, view.signal)
      if (view.signal.aborted) return
      if (!['image/webp', 'image/png', 'image/jpeg'].includes(data.mime)) throw Error('图片格式无效')
      const bytes = Uint8Array.from(atob(data.base64), c => c.charCodeAt(0))
      const url = URL.createObjectURL(new Blob([bytes], {type:data.mime}))
      urls.push(url)
      image.src = url
      await image.decode()
      if (view.signal.aborted) return
      state.remove()
      slide.onclick = () => {
        big.src = url
        big.alt = image.alt
        modal.showModal()
      }
    } catch (error) {
      if (view.signal.aborted) return
      state.textContent = '加载失败，点击重试'
      slide.onclick = () => fetchSlide(slide)
      view.onError(error)
    } finally { slide.disabled = false }
  }
  const observer = new IntersectionObserver(entries => {
    for (const {isIntersecting, target} of entries) if (isIntersecting && !view.signal.aborted) {
      observer.unobserve(target)
      fetchSlide(target)
    }
  }, {rootMargin:'300px'})
  article.querySelectorAll('.private-slide').forEach(b => observer.observe(b))
  view.signal.addEventListener('abort', () => {
    observer.disconnect()
    if (modal.open) modal.close()
    urls.forEach(url => URL.revokeObjectURL(url))
  }, {once:true})
}

let readingSize

function readingControls(body, header, post, view) {
  const tools = element('div', 'private-tools')
  function adjust(step) {
    if (step) {
      const size = Math.round(parseFloat(getComputedStyle(body).fontSize))
      readingSize = Math.min(24, Math.max(15, size + step))
    }
    if (readingSize) body.style.fontSize = readingSize + 'px'
    smaller.disabled = readingSize === 15
    larger.disabled = readingSize === 24
  }
  const smaller = button('A−', () => adjust(-1))
  const larger = button('A＋', () => adjust(1))
  smaller.setAttribute('aria-label', '减小字号')
  larger.setAttribute('aria-label', '增大字号')
  adjust(0)
  tools.append(smaller, larger)

  function toggle(key, off, on) {
    let active = !!view.history?.[key]
    const b = button('', async () => {
      b.disabled = true
      try {
        if (!await view.record({[key]: !active})) return
        active = !active
        draw()
      } finally { b.disabled = false }
    })
    function draw() {
      b.textContent = active ? on : off
      b.setAttribute('aria-pressed', String(active))
    }
    draw()
    return b
  }
  tools.append(toggle('saved', '收藏', '已收藏'))
  post.append(toggle('finished', '标为已读', '已读完'))
  header.append(tools)
}

function trackReading(body, view) {
  const {signal, record} = view
  const anchors = [...body.querySelectorAll('[id]')]
  // Opening an article should not erase a previous position before the first scroll.
  record({opened:true})
  let timer, lastY = 0
  function flush() {
    if (!timer) return
    clearTimeout(timer)
    timer = null
    if (!body.isConnected) return
    let anchor = ''
    for (const node of anchors) {
      if (node.getBoundingClientRect().top > 105) break
      anchor = node.id
    }
    const distance = Math.max(1, document.documentElement.scrollHeight - innerHeight)
    const progress = Math.min(100, Math.max(0, Math.round(scrollY / distance * 100)))
    record({anchor, progress})
  }
  window.addEventListener('scroll', () => {
    if (scrollY === lastY) return
    lastY = scrollY
    clearTimeout(timer)
    timer = setTimeout(flush, 850)
  }, {signal, passive:true})
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush() }, {signal})
  window.addEventListener('pagehide', flush, {signal})
  signal.addEventListener('abort', flush, {once:true})
}

export function reading(row, rows, view, search) {
  const article = element('article', 'private-article')
  const progress = element('div', 'progress')
  const meeting = view.course === 'meetings'
  const url = meeting ? meetingURL : lessonURL
  const path = (meeting ? '#minutes&focus=' : '#index=') + row.id
  const directoryLabel = meeting ? '纪要目录' : '课程目录'
  const source = element('p')
  if (meeting) {
    const {date, pages} = row.meta
    source.append('奇衡 DK-Capital · ', date ? date.replace('-Q2', ' 年第二季度').replaceAll('-', '.') : '补充资料')
    if (pages) source.append(' · 合订本第 ' + pages + ' 页')
  } else source.append(view.course ? '陆铭教授' : '陆铭')
  source.append(' · ', link(path, directoryLabel))
  if (!meeting && videoURL.test(row.video)) source.append(' · ', replay(row.video, 'B 站原课' + (row.duration ? ' ' + clock(row.duration) : '')))
  const header = element('header', 'headline', element('h1', '', meeting ? row.title : title(row)), element('div', 'source', source))
  const body = content(row.html, row.id, meeting)
  const headings = [...body.querySelectorAll('h2[id], h3[id]')]
  const outline = element('ol')
  const sections = headings.map(h => {
    const item = link(url(row.id, h.id), h.textContent)
    outline.append(element('li', '', item))
    return item
  })
  const label = meeting ? '本篇目录' : '讲义目录'
  const details = element('details', '', element('summary', '', label), outline.cloneNode(true))
  if (sections.length) body.prepend(details)
  const nav = element('nav')
  if (sections.length) nav.append(element('b', '', label), outline)
  else nav.append(link(path, '← 返回' + directoryLabel, 'back-to-search'))
  nav.append(link(url(row.id), '回到顶部 ↑'))
  nav.setAttribute('aria-label', '正文目录')
  const aside = element('aside', '', nav)
  const panel = element('div', 'reading', aside, body)
  if (search.query) {
    const back = link('#results', '← 返回搜索结果', 'back-to-search')
    nav.prepend(back)
    panel.append(back.cloneNode(true))
  }
  const at = rows.findIndex(x => x.id === row.id)
  const post = element('div', 'postnav')
  if (at > 0) post.append(link(url(rows[at - 1].id), meeting ? '← 上一篇' : rows[at - 1].id === '00' ? '← 导语' : '← 上一讲'))
  post.append(link(path, directoryLabel))
  if (rows[at + 1]) post.append(link(url(rows[at + 1].id), meeting ? '下一篇 →' : '下一讲 →'))
  const copyLabel = meeting ? '复制本篇链接' : '复制讲义链接'
  const copy = button(copyLabel, async () => {
    const address = location.origin + location.pathname + location.hash
    try { await navigator.clipboard.writeText(address); copy.textContent = '链接已复制' }
    catch { if (!view.signal.aborted) window.prompt(copyLabel, address) }
  })
  copy.setAttribute('aria-live', 'polite')
  post.append(copy)
  const mark = element('img')
  mark.src = '/assets/mark.svg'
  mark.width = 36
  mark.alt = ''
  const credit = meeting ? '奇衡 DK-Capital' : view.owner || view.course ? '主讲人：陆铭教授' : '研究笔记'
  body.append(element('div', 'end', mark, credit), post)
  article.append(progress, header, panel)
  view.root.replaceChildren(article)
  if (view.record) {
    readingControls(body, header, post, view)
    trackReading(body, view)
  }
  slides(article, row.id, view)

  let current, selected
  function update() {
    const distance = document.documentElement.scrollHeight - innerHeight
    progress.style.transform = 'scaleX(' + Math.min(1, scrollY / Math.max(1, distance)) + ')'
    if (!sections.length || !aside.clientHeight) return
    const index = scrollY >= distance - 1 ? sections.length - 1 :
      Math.max(0, headings.filter(h => h.getBoundingClientRect().top <= 105).length - 1)
    const active = sections[index]
    if (current === active) return
    current?.removeAttribute('aria-current')
    active.setAttribute('aria-current', 'location')
    current = active
    const pane = aside.getBoundingClientRect(), rect = active.getBoundingClientRect()
    if (rect.top < pane.top || rect.bottom > pane.bottom) aside.scrollTop += rect.top - pane.top - (pane.height - rect.height) / 2
  }
  window.addEventListener('scroll', update, {signal:view.signal, passive:true})
  window.addEventListener('resize', update, {signal:view.signal})
  function jump(anchor) {
    details.open = false
    if (selected) {
      selected.classList.remove('found')
      for (const m of selected.querySelectorAll('mark.private-hit')) m.replaceWith(m.textContent)
      selected.normalize()
    }
    selected = anchorID.test(anchor) && body.querySelector('#' + anchor)
    if (selected) {
      if (search.query) highlight(selected, search.query)
      const match = selected.querySelector('mark.private-hit')
      if (match) selected.classList.add('found')
      const target = match || selected
      target.scrollIntoView({block:match ? 'center' : 'start'})
    } else window.scrollTo(0, 0)
    update()
  }
  article.onclick = e => {
    const a = e.target.closest('a')
    if (a && a.href === location.href) {
      e.preventDefault()
      jump(new URLSearchParams(location.hash.slice(1)).get('p'))
    }
  }
  return jump
}

export function mountReader(root, {rpc, owner, onError}) {
  const search = {query:'', scope:0}
  let controller, activeID, jump
  async function route() {
    if (activeID && location.hash === '#top') {
      history.replaceState(null, '', lessonURL(activeID))
      return jump()
    }
    const params = new URLSearchParams(location.hash.slice(1))
    const id = params.get('lesson')
    if (id && activeID === id && jump) return jump(params.get('p'))
    controller?.abort()
    controller = new AbortController()
    const {signal} = controller
    const view = {root, rpc, owner, onError, signal}
    activeID = jump = null
    root.replaceChildren(element('p', 'private-notice', '正在读取…'))
    try {
      const rows = (await rpc('list', {}, signal)).filter(r => lessonID.test(r.id))
      if (signal.aborted) return
      if (!rows.length) {
        root.replaceChildren(element('p', 'private-notice', '暂无可以阅读的资料。'))
        return
      }
      if (!id) {
        if (params.has('index')) { search.query = ''; search.scope = 0 }
        const index = params.get('index')
        directory(rows, owner, view, search, lessonID.test(index) ? index : '')
        return
      }
      if (!rows.some(r => r.id === id)) throw Error('讲义不可用')
      const row = await rpc('lesson', {id}, signal)
      if (signal.aborted) return
      if (row.id !== id) throw Error('讲义不可用')
      jump = reading(row, rows, view, search)
      activeID = id
      jump(params.get('p'))
    } catch (error) {
      if (signal.aborted) return
      controller.abort()
      root.replaceChildren(element('p', 'private-notice', '无法读取资料。', link('#', '返回目录', 'text-link'), '　', button('重试', route)))
      onError(error)
    }
  }
  window.addEventListener('hashchange', route)
  route()
  return () => {
    window.removeEventListener('hashchange', route)
    controller.abort()
    jump = null
    search.query = ''
    root.replaceChildren()
  }
}
