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
  const headings = Array.from(document.querySelectorAll('.prose h2, .prose figure.slide[id]'))
  const links = document.querySelectorAll('aside li a')
  function updateReading() {
    const distance = document.documentElement.scrollHeight - innerHeight
    const fraction = Math.min(1, Math.max(0, scrollY / Math.max(distance, 1)))
    progress.style.transform = 'scaleX(' + fraction + ')'
    const current = fraction >= .999 ? headings.length - 1 :
      headings.filter(h => h.getBoundingClientRect().top < 100).length - 1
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
