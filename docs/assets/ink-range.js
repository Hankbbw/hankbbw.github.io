// The text model is shared by selection, notes and discussion links. Inline
// formatting has no length of its own. Separate paragraphs with one newline.
const blocks = 'p,li,h2,h3,h4,h5,h6,blockquote,dt,dd,th,td,pre,figcaption'
const skip = 'details,nav,aside,dialog,script,style,button,select,textarea,[hidden],[aria-hidden=true],' +
  '.end,.postnav,.ink,.ink-skip,[data-ink-skip],.experiment,.back-to-search,.lm-clock'
const validID = /^[a-zA-Z0-9_-]{1,96}$/
const indexes = new WeakMap()

export function anchorOf(el) {
  return el.dataset.inkAnchor || el.id
}

function index(body) {
  // A page of comments may resolve many anchors in succession. Reuse the text
  // until a search, a redraw or an edit changes the underlying DOM.
  const cached = indexes.get(body)
  if (cached && !cached.watch.takeRecords().length) return cached
  cached?.watch.disconnect()
  const nodes = [], parts = [], paragraphs = new Set()
  let length = 0, previous, serial = 0, used
  function identify(block) {
    if (validID.test(anchorOf(block))) return
    used ??= new Set(Array.from(body.querySelectorAll('[id],[data-ink-anchor]'), anchorOf))
    let id
    do id = 'ink-' + (++serial)
    while (used.has(id))
    // Keep existing (including non-ASCII) links and search targets intact.
    if (block.id) block.dataset.inkAnchor = id
    else block.id = id
  }
  function read(node, block) {
    if (node.nodeType === 3) {
      if (!block || !node.length) return
      if (block !== previous) {
        if (!node.data.trim()) return
        if (length) { parts.push('\n'); length++ }
        if (!paragraphs.has(block)) {
          identify(block)
          paragraphs.add(block)
        }
        previous = block
      }
      nodes.push({node, block, start:length})
      parts.push(node.data)
      length += node.length
      return
    }
    if (node.nodeType !== 1 || node.matches(skip)) return
    if (node.localName === 'br') { previous = null; return }
    if (node.matches(blocks)) block = node
    for (const child of node.childNodes) read(child, block)
  }
  for (const item of body.children) {
    if (item.matches('.end,.postnav')) break
    read(item)
  }
  const result = {text:parts.join(''), nodes, paragraphs}
  if (globalThis.MutationObserver) {
    const watch = new MutationObserver(() => {
      indexes.delete(body)
      watch.disconnect()
    })
    watch.observe(body, {subtree:true, childList:true, characterData:true,
      attributeFilter:['id','class','data-ink-anchor','data-ink-skip','hidden','aria-hidden']})
    result.watch = watch
    indexes.set(body, result)
  }
  return result
}

export function passages(body) {
  return [...index(body).paragraphs]
}

// DOM offsets are UTF-16 code units. Never store half an emoji in a quote
// or at the 64-unit cutoff on either side of it.
function splitPair(text, at) {
  return /[\uD800-\uDBFF]/.test(text[at - 1]) && /[\uDC00-\uDFFF]/.test(text[at])
}

export function capture(body, selection = globalThis.getSelection?.()) {
  if (!selection || selection.rangeCount !== 1 || selection.isCollapsed) return null
  const range = selection.getRangeAt(0)
  for (const end of [range.startContainer, range.endContainer]) {
    if (!body.contains(end) || (end.nodeType === 1 ? end : end.parentElement).closest(skip)) return null
  }
  const {text, nodes} = index(body)
  // comparePoint also handles ranges whose endpoints are element offsets.
  function boundary(left) {
    let lo = 0, hi = nodes.length
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2), {node} = nodes[mid]
      if (range.comparePoint(node, left ? node.length : 0) < (left ? 0 : 1)) lo = mid + 1
      else hi = mid
    }
    return left ? lo : lo - 1
  }
  let first = boundary(true)
  const last = boundary(false)
  if (first > last) return null
  const a = nodes[first], b = nodes[last]
  let start = a.start + (a.node === range.startContainer ? range.startOffset : 0)
  let end = b.start + (b.node === range.endContainer ? range.endOffset : b.node.length)
  const raw = text.slice(start, end)
  if (!raw.trim()) return null
  start += raw.length - raw.trimStart().length
  end -= raw.length - raw.trimEnd().length
  if (splitPair(text, start)) start--
  if (splitPair(text, end)) end++
  if (end - start > 2000) throw Error('一次最多选中 2000 个字符，请分段划线。')
  while (nodes[first].start + nodes[first].node.length <= start) first++
  // A selection across columns in a single-column view can include hidden text.
  for (let i = first; i <= last && nodes[i].start < end; i++) {
    if (body.isConnected && nodes[i].block.checkVisibility?.() === false) {
      throw Error('选区跨过了隐藏内容，请展开全文或分段划线。')
    }
  }
  let left = Math.max(0, start - 64), right = end + 64
  if (splitPair(text, left)) left++
  if (splitPair(text, right)) right--
  return {anchor:anchorOf(nodes[first].block), quote:text.slice(start, end),
    prefix:text.slice(left, start), suffix:text.slice(end, right)}
}

// Ordinal anchors may have shifted after an edit. Score all exact matches by
// their contiguous context, withholding a highlight when the best score ties.
function offset(text, {quote, prefix = '', suffix = ''}) {
  if (!quote) return -1
  const whole = prefix + quote + suffix
  const exact = text.indexOf(whole)
  if (exact >= 0) return text.indexOf(whole, exact + 1) < 0 ? exact + prefix.length : -1
  let best = -1, found = -1
  for (let i = text.indexOf(quote); i !== -1; i = text.indexOf(quote, i + 1)) {
    let before = 0, after = 0
    while (before < prefix.length && text[i - 1 - before] === prefix[prefix.length - 1 - before]) before++
    while (after < suffix.length && text[i + quote.length + after] === suffix[after]) after++
    const score = before + after
    if (score > best) { best = score; found = i }
    else if (score === best) found = -1
  }
  return found
}

export function locate(body, entry) {
  const {text, nodes, paragraphs} = index(body)
  if (!entry.quote) return [...paragraphs].find(p => anchorOf(p) === entry.anchor) || null
  const at = offset(text, entry)
  return nodes.find(t => t.start <= at && at < t.start + t.node.length)?.block || null
}

export function paint(body, entries) {
  const parents = new Set(), marks = new Map()
  for (const mark of body.querySelectorAll('mark.ink-line')) {
    parents.add(mark.parentNode)
    mark.replaceWith(...mark.childNodes)
  }
  for (const parent of parents) parent.normalize()
  if (!entries.length) return marks

  const {text, nodes} = index(body)
  const edges = []
  for (const entry of entries) {
    const at = offset(text, entry)
    if (at < 0) continue
    edges.push({at, id:entry.id, open:true}, {at:at + entry.quote.length, id:entry.id, open:false})
  }
  edges.sort((a,b) => a.at - b.at)
  // Sweep once across the DOM. Each overlap becomes a single mark with all
  // its ids. Never replace links, search marks, emphasis or other elements.
  const active = new Set(), doc = body.ownerDocument
  let edge = 0
  function advance(pos) {
    while (edge < edges.length && edges[edge].at <= pos) {
      const {id, open} = edges[edge++]
      if (open) active.add(id)
      else active.delete(id)
    }
    return edges[edge]?.at ?? Infinity
  }
  for (const {node, start} of nodes) {
    const end = start + node.length
    if (advance(start) >= end && !active.size) continue
    const content = doc.createDocumentFragment()
    for (let pos = start, next; pos < end; pos = next) {
      next = Math.min(end, advance(pos))
      const part = node.data.slice(pos - start, next - start)
      if (!active.size) content.append(part)
      else {
        const mark = doc.createElement('mark')
        mark.className = 'ink-line'
        mark.dataset.ids = [...active].join(' ')
        mark.textContent = part
        content.append(mark)
        for (const id of active) if (!marks.has(id)) marks.set(id, mark)
      }
    }
    node.replaceWith(content)
  }
  return marks
}
