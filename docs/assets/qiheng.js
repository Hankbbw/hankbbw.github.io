const find = document.querySelector('#find')
const finder = find.parentElement
const promptAll = find.placeholder
const overview = document.querySelector('.overview')
const jump = document.querySelector('.lesson-jump')
const jumpInput = jump.querySelector('input')
const jumpHint = document.querySelector('#jump-hint')
const shelves = document.querySelector('.shelves')
const results = document.querySelector('.results')
const matches = document.querySelector('#matches')
const statusLine = results.querySelector('[role="status"]')
const filters = [...results.querySelectorAll('[data-scope]')]
const more = document.querySelector('#more')
const retry = document.querySelector('#retry-search')
const pageTitle = document.title
const indexURL = document.currentScript.src.replace('qiheng.js', shelves.dataset.index || 'passages.js')
const resultIcon = document.querySelector('#result-icon')?.content.firstElementChild || document.querySelector('.volume .arrow')
const batch = 20
let scope = 'all'
let limit = batch
let indexState = 'idle'
let directory
let composing = false
let titles = []
let bodyHits = []
const catalogue = [...document.querySelectorAll('[data-name] .lesson')].map(row => {
  const part = row.closest('[data-name]')
  const course = part.querySelector('h1').textContent
  const number = row.querySelector('i').textContent
  const title = row.querySelector('.lesson-title').textContent
  const source = row.querySelector('.handout')?.getAttribute('href')
  const extra = row.dataset.series ? ' 公众号 奇衡涨知识 ' + row.dataset.series + ' ' + row.querySelector('time').dateTime : ''
  return {row, part, course, number, title, source, passages:[],
    key:fold(part.dataset.name + part.dataset.part + number + title + extra), local:fold(number + title + extra)}
})
finder.hidden = false

// Keep browsing lightweight. The text index is needed only for search.
function loadPassages() {
  if (indexState !== 'idle') return
  indexState = 'loading'
  const script = document.createElement('script')
  script.src = indexURL
  script.onerror = () => {
    script.remove()
    indexState = 'failed'
    if (!composing) search(true)
  }
  script.onload = async () => {
    if (!window.qhPassages) return script.onerror()
    // Let a slow phone process typing and paint the title hits between batches.
    let start = performance.now()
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
      if (performance.now()-start > 9) {
        if (globalThis.scheduler?.yield) await scheduler.yield()
        else await new Promise(resolve=>setTimeout(resolve,0))
        start = performance.now()
      }
    }
    indexState = 'ready'
    if (!composing) search(true)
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

function currentSearch() {
  return searchParams(find.value, directory?.id.slice('course-'.length), scope)
}

function passageLink(lesson, passage) {
  const link = document.createElement('a')
  link.className = 'passage'
  link.href = lesson.source + '?' + currentSearch() + '#' + passage.id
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

function render(keepTitles = false) {
  const loading = indexState === 'loading'
  const failed = indexState === 'failed'
  // An asynchronous body response must not displace keyboard focus on a title.
  if (!keepTitles) matches.replaceChildren()
  for (const button of filters) {
    const mode = button.dataset.scope
    button.setAttribute('aria-pressed', String(mode === scope))
    if (mode === 'titles') button.querySelector('span').textContent = titles.length
    if (mode === 'body') button.querySelector('span').textContent = loading ? '检索中' : failed ? '' : ' ' + bodyHits.length
  }
  const headingHits = scope === 'body' ? [] : titles
  const passages = scope === 'titles' ? [] : bodyHits
  const total = headingHits.length + passages.length
  let group
  let current
  for (const lesson of keepTitles ? [] : headingHits.slice(0, limit)) {
    if (directory) group = matches
    else if (current !== lesson.part) {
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
    if (lesson.part.id === 'course-10') copy.querySelector('i').className = 'long'
    if (lesson.source) {
      for (const link of copy.querySelectorAll('.lesson-title,.handout')) link.href = lesson.source + '?' + currentSearch()
    }
    group.append(copy)
  }
  for (const [lesson, passage] of passages.slice(0, Math.max(0, limit - headingHits.length))) {
    matches.append(passageLink(lesson, passage))
  }
  more.hidden = total <= limit
  more.textContent = '显示更多结果（还剩 ' + Math.max(0, total - limit) + ' 条）'
  retry.hidden = !failed
  statusLine.textContent = failed ? '正文加载失败，仍可查标题，命中 ' + titles.length + ' 条。'
    : loading ? '标题命中 ' + titles.length + ' 条，正文检索中'
    : total ? '找到 ' + total + ' 条结果' + (total > limit ? '，已显示 ' + limit + ' 条' : '')
    : scope === 'all' ? '没有找到相关标题或正文' : '当前分类没有匹配结果'
  // Without a cached page the browser may restore scroll before body hits exist.
  const saved = history.state?.result
  if (saved) {
    const link = matches.querySelectorAll('a')[saved.index]
    if (link?.href === saved.href) {
      link.focus({preventScroll:true})
      scrollTo(0, saved.y)
      history.replaceState({...history.state, result:null}, '')
    }
  }
}

function search(keepTitles = false) {
  const query = fold(find.value)
  const list = directory?.querySelector('.lessons') || shelves
  list.hidden = !!query
  results.hidden = !query
  if (!query) {
    matches.replaceChildren()
    statusLine.textContent = ''
    return
  }
  loadPassages()
  const lessons = directory ? catalogue.filter(lesson => lesson.part === directory) : catalogue
  titles = lessons.filter(lesson => (directory ? lesson.local : lesson.key).includes(query))
  bodyHits = []
  if (indexState === 'ready') for (const lesson of lessons) {
    for (const passage of lesson.passages) {
      if (passage.key.includes(query)) bodyHits.push([lesson, passage])
    }
  }
  render(keepTitles)
}

function remember(result) {
  const fragment = fold(find.value) ? currentSearch() : directory?.id || 'top'
  history.replaceState({scope, limit, number:jumpInput.value, result}, '', '#' + fragment)
}

matches.addEventListener('click', event => {
  const link = event.target.closest('a')
  if (!link || link.target || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
  remember({index:[...matches.querySelectorAll('a')].indexOf(link), href:link.href, y:scrollY})
})

function input() {
  if (!fold(find.value)) scope = 'all'
  limit = batch
  remember()
  search()
}

function lessonNumber(number) {
  const value = fold(number)
  return /^\d+(-\d+)?$/.test(value) ? value.split('-').map(Number).join('-') : ''
}

function resetJump() {
  jumpInput.removeAttribute('aria-invalid')
  jumpHint.replaceChildren()
}

jumpInput.addEventListener('input', resetJump)
jump.addEventListener('submit', event => {
  event.preventDefault()
  resetJump()
  const number = lessonNumber(jumpInput.value)
  const rows = catalogue.filter(lesson => lesson.part === directory && number && lessonNumber(lesson.number) === number)
  if (!rows.length) {
    jumpInput.setAttribute('aria-invalid', 'true')
    jumpHint.textContent = directory.id === 'course-00' ? '请输入目录中已有的年份。' : '请输入目录中已有的课号。'
    jumpInput.focus()
    return
  }
  remember()
  if (rows.length === 1) return rows[0].row.querySelector('.lesson-title').click()
  jumpHint.textContent = '本课有多篇讲义，请选择'
  for (const {row} of rows) jumpHint.append(row.querySelector('.lesson-title').cloneNode(true))
})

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
  composing = false
  const target = document.getElementById(location.hash.slice(1))
  const params = new URLSearchParams(location.hash.slice(1))
  const query = params.get('q')
  const course = query ? document.getElementById('course-' + params.get('course')) : target
  const next = course?.matches('.directory,.lesson-year') ? course.closest('.directory') : null

  // Share one search control and one result list across the overview and courses.
  if (directory) {
    directory.classList.remove('is-open')
    directory.querySelector('.lessons').hidden = false
  }
  directory = next
  if (directory) {
    directory.classList.add('is-open')
    directory.querySelector('.format').after(finder, jump)
  } else {
    overview.querySelector('.opening').append(finder)
  }
  const page = directory || overview
  page.append(results)
  document.title = directory ? directory.querySelector('h1').textContent + ' · ' + pageTitle : pageTitle
  find.placeholder = directory ? '本课程内查找' : promptAll
  find.setAttribute('aria-label', directory ? '本课程内查找标题或讲义正文' : promptAll)
  jump.hidden = !directory || directory.id === 'course-10'
  jumpInput.placeholder = directory?.id === 'course-00' ? '跳到哪一年' : '跳到第几课'
  jumpInput.setAttribute('aria-label', jumpInput.placeholder)
  jumpInput.inputMode = directory?.id === 'course-08' ? 'text' : 'numeric'
  jumpInput.value = history.state?.number || ''
  resetJump()
  find.value = query || ''
  const filter = params.get('scope') || history.state?.scope
  scope = filters.some(button => button.dataset.scope === filter) ? filter : 'all'
  limit = history.state?.limit || batch
  search()
  if (query) return
  if (target?.matches('.lesson-year')) {
    target.querySelector('h2').focus({preventScroll:true})
    target.scrollIntoView()
  } else if (directory) {
    directory.querySelector('h1').focus({preventScroll:true})
    scrollTo(0, 0)
  } else if (target === find) {
    find.focus()
  } else if (location.hash === '#top' || !location.hash) {
    scrollTo(0, 0)
  }
  markYear()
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
  matches.querySelectorAll('.lesson-title,.passage')[firstNew]?.focus()
})
retry.addEventListener('click', () => {
  indexState = 'idle'
  results.querySelector('[aria-pressed="true"]').focus({preventScroll:true})
  search()
})
// The fragment selects the course. Keep it when moving within the same page.
document.querySelector('footer a[href="#top"]').addEventListener('click', event => {
  event.preventDefault()
  scrollTo(0, 0)
  document.querySelector('.brand').focus({preventScroll:true})
})
document.querySelector('.skip').addEventListener('click', event => {
  event.preventDefault()
  const heading = document.querySelector('.lesson-year:target h2') || directory?.querySelector('h1') || document.querySelector('.opening h1')
  heading.tabIndex = -1
  heading.focus({preventScroll:true})
  heading.scrollIntoView()
})
find.addEventListener('focus', loadPassages)
find.addEventListener('compositionstart', () => { composing = true })
find.addEventListener('input', event => { if (!composing && !event.isComposing) input() })
find.addEventListener('compositionend', () => {
  composing = false
  input()
})
document.querySelector('#clear').addEventListener('click', clearSearch)
addEventListener('hashchange', navigate)
addEventListener('pageshow', markYear)
addEventListener('scroll', markYear, {passive:true})
addEventListener('resize', markYear)
addEventListener('keydown', event => {
  if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing || composing || event.defaultPrevented) return
  if (document.activeElement !== find && (document.activeElement.isContentEditable ||
      document.activeElement.matches('input,textarea,select'))) return
  if (event.key === '/' && document.activeElement !== find && find.offsetWidth) {
    event.preventDefault()
    find.focus()
  } else if (event.key === 'Escape' && !results.hidden && find.offsetWidth) {
    event.preventDefault()
    clearSearch()
  }
})
navigate()
