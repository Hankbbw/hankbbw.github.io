const slider = document.querySelector('#sold')
if (slider) {
  function recalculate() {
    const sold = Number(slider.value)
    document.querySelector('#remaining').textContent = 100 - sold
    for (const id of ['lost', 'others', 'loss']) {
      document.getElementById(id).textContent = sold
    }
    document.querySelector('.debtbar div').style.width = (100 - sold) + '%'
    slider.setAttribute('aria-valuetext', sold + ' 亿美元')
  }
  slider.addEventListener('input', recalculate)
  recalculate()
}

const copy = document.querySelector('#copy')
if (copy) {
  const url = document.querySelector('link[rel="canonical"]').href
  const label = copy.textContent
  copy.hidden = false
  let timer
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(url)
      copy.textContent = '链接已复制'
      clearTimeout(timer)
      timer = setTimeout(() => { copy.textContent = label }, 2200)
    } catch {
      window.prompt(label, url)
    }
  })
}

const progress = document.querySelector('.progress')
if (progress) {
  const reader = document.querySelector('.reading')
  const toc = reader.querySelector('.prose > details')
  const outline = reader.querySelector('aside')
  const links = outline.querySelectorAll('li a')
  const mobile = toc.querySelectorAll('li a')
  // Both section titles and slides can be chapters. Use the published links
  // as the source of truth, including pages with out-of-order section IDs.
  const chapters = Array.from(links, link => document.getElementById(link.hash.slice(1)))
  for (const chapter of chapters) if (chapter) chapter.tabIndex = -1
  reader.addEventListener('click', event => {
    if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    const link = event.target.closest('a')
    if (!link) return
    if (toc.contains(link) || outline.contains(link)) {
      const chapter = document.getElementById(link.hash.slice(1))
      if (!chapter) return
      toc.open = false
      chapter.focus({preventScroll:true})
      // The browser still handles the fragment, scrolling, history and Back.
    } else if (link.matches('.slide > a, .price-history > a') && link.querySelector('img') &&
               typeof HTMLDialogElement !== 'undefined' && HTMLDialogElement.prototype.showModal) {
      viewImage(link)
      event.preventDefault()
    }
  })

  const books = document.getElementById('post-books')
  if (books) {
    const toggle = reader.querySelector('[aria-controls="post-books"]')
    toggle.hidden = false
    function expand(open) {
      toggle.setAttribute('aria-expanded', String(open))
      updateReading()
    }
    toggle.onclick = () => expand(toggle.getAttribute('aria-expanded') !== 'true')
    books.addEventListener('ink-reveal', () => expand(true))
  }

  let current = -1
  function updateReading() {
    const distance = reader.getBoundingClientRect().bottom + scrollY - innerHeight
    const fraction = Math.min(1, Math.max(0, scrollY / Math.max(distance, 1)))
    progress.style.transform = 'scaleX(' + fraction + ')'
    // Search centres the match. Use that line while it is centred, then follow scrolling.
    const mark = reader.querySelector('.prose > .found:target mark')
    const line = mark?.getBoundingClientRect().top
    const threshold = Math.abs(line - innerHeight / 2) < 48 ? line + 1 : 100
    const next = fraction >= .999 ? chapters.length - 1 :
      chapters.findLastIndex(chapter => chapter && chapter.getBoundingClientRect().top < threshold)
    if (current === next) return
    for (const list of [links, mobile]) {
      list[current]?.removeAttribute('aria-current')
      list[next]?.setAttribute('aria-current', 'location')
    }
    current = next
    const active = links[next]
    if (outline.clientHeight && active) {
      const pane = outline.getBoundingClientRect()
      const item = active.getBoundingClientRect()
      // Scroll the outline only, never the article or the user's viewport.
      if (item.top < pane.top || item.bottom > pane.bottom)
        outline.scrollTop += item.top - pane.top - (pane.height - item.height) / 2
    }
  }
  addEventListener('scroll', updateReading, {passive:true})
  addEventListener('resize', updateReading)
  addEventListener('pageshow', updateReading)
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(updateReading).observe(reader)
  updateReading()
}

function viewImage(link) {
  const dialog = document.createElement('dialog')
  dialog.className = 'journal-zoom'
  dialog.setAttribute('aria-label', '查看大图')
  dialog.innerHTML = '<div><a target="_blank" rel="noopener">打开原图 ↗</a>' +
    '<button type="button">放大</button><button type="button" autofocus>关闭</button></div>' +
    '<section tabindex="0" aria-label="图片"><img></section>'
  const [zoom, close] = dialog.querySelectorAll('button')
  const image = dialog.querySelector('img')
  image.src = dialog.querySelector('a').href = link.href
  image.alt = link.querySelector('img').alt
  image.onclick = zoom.onclick = () => {
    const large = image.classList.toggle('large')
    zoom.textContent = large ? '适应窗口' : '放大'
  }
  close.onclick = () => dialog.close()
  dialog.onclick = event => { if (event.target === dialog) dialog.close() }
  dialog.onclose = () => {
    dialog.remove()
    link.focus({preventScroll:true})
  }
  document.body.append(dialog)
  dialog.showModal()
}
