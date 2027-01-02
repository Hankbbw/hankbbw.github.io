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
  const reading = document.querySelector('.reading')
  const headings = Array.from(document.querySelectorAll('.prose h2, .prose figure.slide[id]'))
  const links = document.querySelectorAll('aside li a')
  const outline = document.querySelector('.source a[href="/handouts/#course-10"]') && document.querySelector('aside')
  function updateReading() {
    const distance = reading.getBoundingClientRect().bottom + scrollY - innerHeight
    const fraction = Math.min(1, Math.max(0, scrollY / Math.max(distance, 1)))
    progress.style.transform = 'scaleX(' + fraction + ')'
    // Search centres the match. Use that line while it is centred, then follow scrolling.
    const mark = outline && document.querySelector('.prose > .found:target mark')
    const line = mark?.getBoundingClientRect().top
    const reading = Math.abs(line - innerHeight / 2) < 48 ? line + 1 : 100
    const current = fraction >= .999 ? headings.length - 1 :
      headings.filter(h => h.getBoundingClientRect().top < reading).length - 1
    const active = links[current]
    if (outline?.clientHeight && active && !active.hasAttribute('aria-current')) {
      const pane = outline.getBoundingClientRect()
      const item = active.getBoundingClientRect()
      // Scroll the outline only, never the article or the user's viewport.
      if (item.top < pane.top || item.bottom > pane.bottom)
        outline.scrollTop += item.top - pane.top - (pane.height - item.height) / 2
    }
    links.forEach((link, i) => {
      if (i === current) link.setAttribute('aria-current', 'location')
      else link.removeAttribute('aria-current')
    })
  }
  addEventListener('scroll', updateReading, {passive:true})
  addEventListener('resize', updateReading)
  updateReading()
  document.querySelector('details').addEventListener('click', event => {
    if (event.target.closest('a')) event.currentTarget.open = false
  })
}
