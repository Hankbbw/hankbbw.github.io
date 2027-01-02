// Match the same way in the catalogue and the original, including full-width text.
const fold = text => text.normalize('NFKC').toLowerCase().replace(/\s+/gu, '')

// The directory fragment and the handout query carry the same search context.
function searchParams(query, course, scope) {
  let params = 'q=' + encodeURIComponent(query.trim())
  if (/^\d{2}$/.test(course)) params += '&course=' + course
  if (scope === 'titles' || scope === 'body') params += '&scope=' + scope
  return params
}

// Keep the source offsets for highlighting, even across spaces or inline tags.
function matchRanges(text, query) {
  const offsets = []
  let compact = ''
  let offset = 0
  for (const character of text) {
    const part = fold(character)
    const next = offset + character.length
    for (let i = 0; i < part.length; i++) offsets.push([offset, next])
    compact += part
    offset = next
  }
  const ranges = []
  let start = 0
  while (query && (start = compact.indexOf(query, start)) !== -1) {
    const end = start + query.length
    const first = offsets[start][0]
    const last = offsets[end - 1][1]
    if (!ranges.length || first >= ranges[ranges.length - 1][1]) ranges.push([first, last])
    start = end
  }
  return ranges
}

function highlightPassage(target, query) {
  const ranges = matchRanges(target.textContent, query)
  if (!ranges.length) return
  // Walk text nodes only. Keep the lecture's emphasis, links and existing anchors.
  const walker = document.createTreeWalker(target, NodeFilter.SHOW_TEXT)
  const nodes = []
  let position = 0
  while (walker.nextNode()) {
    const node = walker.currentNode
    nodes.push([node, position])
    position += node.length
  }
  ranges.reverse()
  for (const [node, offset] of nodes) {
    for (const [start, end] of ranges) {
      if (end <= offset || start >= offset + node.length) continue
      const range = document.createRange()
      range.setStart(node, Math.max(0, start - offset))
      range.setEnd(node, Math.min(node.length, end - offset))
      range.surroundContents(document.createElement('mark'))
    }
  }
  target.classList.add('found')
  target.tabIndex = -1
  target.focus({preventScroll:true})
  // A long paragraph can extend below the viewport, so position the actual match.
  const mark = target.querySelector('mark')
  window.addEventListener('load', () => requestAnimationFrame(() => {
    if (location.hash === '#' + target.id) mark.scrollIntoView({block:'center'})
  }), {once:true})
}

// During deferred script execution the browser may not have applied :target yet.
const passageTarget = document.getElementById(location.hash.slice(1))
const params = new URLSearchParams(location.search)
const keyword = params.get('q')
const readingPage = document.querySelector('.reading')
if (readingPage && keyword) {
  if (passageTarget?.closest('.prose') && /^(p|section)-\d+$/.test(passageTarget.id)) {
    highlightPassage(passageTarget, fold(keyword))
  }
  const back = document.createElement('a')
  back.className = 'back-to-search'
  back.href = document.querySelector('.mast nav [aria-current]').href + '#' +
    searchParams(keyword, params.get('course'), params.get('scope'))
  back.textContent = '← 返回搜索结果'
  document.querySelector('aside nav').prepend(back)
  readingPage.append(back.cloneNode(true))
  // Return to the same filter, page and scroll position if we arrived from this search.
  readingPage.addEventListener('click', event => {
    if (!event.target.closest('.back-to-search') || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
    const nav = window.navigation
    const previous = nav?.canGoBack && nav.entries()[nav.currentEntry.index - 1]?.url
    if (previous === back.href || previous === new URL('../index.html' + back.hash, location.href).href) {
      event.preventDefault()
      history.back()
    }
  })
}
