const find = document.querySelector('#find')
const shelves = document.querySelector('.shelves')
const results = document.querySelector('.results')
const matches = document.querySelector('#matches')
const statusLine = results.querySelector('[role="status"]')
const filters = [...results.querySelectorAll('[data-scope]')]
const more = document.querySelector('#more')
const pageTitle = document.title
const indexURL = document.currentScript.src.replace('qiheng.js', shelves.dataset.index || 'passages.js')
const resultIcon = document.querySelector('#result-icon')?.content.firstElementChild || document.querySelector('.volume .arrow')
const batch = 20
let scope = 'all'
let limit = batch
let loading = false
let failed = false
let titles = []
let bodyHits = []
const catalogue = [...document.querySelectorAll('[data-name] .lesson')].map(row => {
  const part = row.closest('[data-name]')
  const course = part.dataset.name
  const number = row.querySelector('i').textContent
  const title = row.querySelector('.lesson-title').textContent
  const source = row.querySelector('.handout')?.getAttribute('href')
  return {row, part, course, number, title, source, passages:[],
    key:fold(course + part.dataset.part + number + title)}
})
find.parentElement.hidden = false

// Keep browsing lightweight. The text index is needed only for search.
function loadPassages() {
  if (loading || window.qhPassages) return
  loading = true
  failed = false
  const script = document.createElement('script')
  script.src = indexURL
  script.onload = () => {
    for (const lesson of catalogue) {
      if (!lesson.source) continue
      const slug = lesson.source.split('/').at(-2)
      let heading = ''
      for (const [id, text] of window.qhPassages[slug] || []) {
        if (id.startsWith('replay-section-')) continue
        const section = id.startsWith('section-')
        if (section) heading = text
        lesson.passages.push({id, text, key:fold(text), heading:section ? '小节标题' : heading})
      }
    }
    loading = false
    search()
  }
  script.onerror = () => {
    loading = false
    failed = true
    search()
  }
  document.head.append(script)
}

function excerpt(text, query) {
  const output = document.createElement('span')
  output.className = 'excerpt'
  const ranges = matchRanges(text, query)
  if (!ranges.length) {
    output.textContent = text
    return output
  }
  const [first, end] = ranges[0]
  let from = Math.max(0, first - 30)
  const until = Math.min(text.length, Math.max(from + 92, end + 28))
  if (from) output.append('…')
  for (const [a, b] of ranges) {
    if (a >= until) break
    const mark = document.createElement('mark')
    mark.textContent = text.slice(a, b)
    output.append(text.slice(from, a), mark)
    from = b
  }
  if (from < until) output.append(text.slice(from, until))
  if (until < text.length) output.append('…')
  return output
}

function passageLink(lesson, passage) {
  const link = document.createElement('a')
  link.className = 'passage'
  link.href = lesson.source + '?q=' + encodeURIComponent(find.value.trim()) + '#' + passage.id
  const label = document.createElement('span')
  label.className = 'context'
  const course = document.createElement('b')
  course.textContent = lesson.course
  const name = lesson.part.id === 'course-00' ? lesson.title : lesson.number + ' · ' + lesson.title
  label.append(course, name)
  if (passage.heading) {
    const heading = document.createElement('span')
    heading.textContent = passage.heading
    label.append(heading)
  }
  link.append(label, excerpt(passage.text, fold(find.value)), resultIcon.cloneNode(true))
  return link
}

function render() {
  matches.replaceChildren()
  for (const button of filters) {
    const mode = button.dataset.scope
    button.setAttribute('aria-pressed', String(mode === scope))
    if (mode === 'titles') button.querySelector('span').textContent = titles.length
    if (mode === 'body') button.querySelector('span').textContent = loading || failed ? '…' : bodyHits.length
  }
  const headingHits = scope === 'body' ? [] : titles
  const passages = scope === 'titles' ? [] : bodyHits
  const total = headingHits.length + passages.length
  let group
  let current
  for (const lesson of headingHits.slice(0, limit)) {
    if (current !== lesson.part) {
      current = lesson.part
      group = document.createElement('section')
      const heading = document.createElement('h3')
      const link = document.createElement('a')
      link.href = '#' + (current.id || 'top')
      link.textContent = lesson.course
      link.append(resultIcon.cloneNode(true))
      heading.append(link)
      group.append(heading)
      matches.append(group)
    }
    const copy = lesson.row.cloneNode(true)
    copy.removeAttribute('id')
    if (current.id === 'course-10') copy.querySelector('i').className = 'long'
    group.append(copy)
  }
  for (const [lesson, passage] of passages.slice(0, Math.max(0, limit - headingHits.length))) {
    matches.append(passageLink(lesson, passage))
  }
  more.hidden = total <= limit
  more.textContent = '显示更多结果（还剩 ' + Math.max(0, total - limit) + ' 条）'
  statusLine.textContent = failed ? '讲义正文未能加载，仍可搜索标题。请刷新后重试。'
    : loading ? '正在读取讲义正文…'
    : total ? '' : scope === 'all' ? '没有找到相关标题或正文' : '当前分类没有匹配结果'
}

function search() {
  const query = fold(find.value)
  shelves.hidden = !!query
  results.hidden = !query
  if (!query) return
  titles = catalogue.filter(lesson => lesson.key.includes(query))
  bodyHits = []
  for (const lesson of catalogue) {
    for (const passage of lesson.passages) {
      if (passage.key.includes(query)) bodyHits.push([lesson, passage])
    }
  }
  render()
}

function remember() {
  const fragment = fold(find.value) ? '#q=' + encodeURIComponent(find.value.trim()) : '#top'
  history.replaceState({scope, limit}, '', fragment)
}

function input() {
  if (!fold(find.value)) scope = 'all'
  else if (!failed) loadPassages()
  limit = batch
  remember()
  search()
}

function clearSearch() {
  find.value = ''
  input()
  find.focus()
}

const yearLinks = [...document.querySelectorAll('.year-index a')]
const yearGroups = yearLinks.map(link => document.getElementById(link.hash.slice(1)))
function markYear() {
  if (!yearGroups[0]?.offsetWidth) return
  const at = yearGroups.findLastIndex(group => group.getBoundingClientRect().top <= innerHeight / 4)
  const active = yearLinks[Math.max(0, at)]
  if (active.hasAttribute('aria-current')) return
  for (const link of yearLinks) link.removeAttribute('aria-current')
  active.setAttribute('aria-current', 'location')
}

function navigate() {
  const target = document.getElementById(location.hash.slice(1))
  const current = target?.closest('.directory')
  document.title = current ? current.dataset.name + ' · ' + pageTitle : pageTitle
  if (current) {
    if (target.matches('.lesson-year')) {
      target.querySelector('h2').focus({preventScroll:true})
      target.scrollIntoView()
      markYear()
      return
    }
    current.querySelector('h1').focus({preventScroll:true})
    scrollTo(0, 0)
    markYear()
    return
  }
  const query = new URLSearchParams(location.hash.slice(1)).get('q')
  if (query || location.hash === '#top' || !location.hash) {
    find.value = query || ''
    scope = history.state?.scope || 'all'
    limit = history.state?.limit || batch
    if (query) loadPassages()
    search()
    if (!query) scrollTo(0, 0)
  }
}

for (const button of filters) {
  button.addEventListener('click', () => {
    scope = button.dataset.scope
    limit = batch
    remember()
    render()
  })
}
more.addEventListener('click', () => {
  const firstNew = matches.querySelectorAll('.lesson-title,.passage').length
  limit += batch
  remember()
  render()
  matches.querySelectorAll('.lesson-title,.passage')[firstNew]?.focus({preventScroll:true})
})
// The fragment selects the course. Keep it when moving within the same page.
document.querySelector('footer a[href="#top"]').addEventListener('click', event => {
  event.preventDefault()
  scrollTo(0, 0)
  document.querySelector('.brand').focus({preventScroll:true})
})
document.querySelector('.skip').addEventListener('click', event => {
  event.preventDefault()
  const heading = document.querySelector('.directory:target h1, .lesson-year:target h2') || document.querySelector('.opening h1')
  heading.tabIndex = -1
  heading.focus({preventScroll:true})
  heading.scrollIntoView()
})
find.addEventListener('focus', loadPassages)
find.addEventListener('input', event => { if (!event.isComposing) input() })
find.addEventListener('compositionend', input)
document.querySelector('#clear').addEventListener('click', clearSearch)
addEventListener('hashchange', navigate)
addEventListener('pageshow', markYear)
addEventListener('scroll', markYear, {passive:true})
addEventListener('resize', markYear)
addEventListener('keydown', event => {
  if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return
  if (event.key === '/' && document.activeElement !== find && find.offsetWidth) {
    event.preventDefault()
    find.focus()
  } else if (event.key === 'Escape' && !results.hidden && find.offsetWidth) {
    event.preventDefault()
    clearSearch()
  }
})
navigate()
