import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {test} from 'node:test'
import {runInNewContext} from 'node:vm'

const source = readFileSync(new URL('../docs/assets/journal.js', import.meta.url), 'utf8')

// The same published outline can link to headings or directly to figures.
function readerPage(books = null) {
  const listeners = {}, progress = {style:{}}
  const screen = {scrollY:0, innerHeight:800, addEventListener:(key, fn) => { listeners[key] = fn }}
  const ids = ['section-1', 'section-3', 'section-2']
  const chapters = ids.map((id, index) => ({
    id, localName:index === 1 ? 'figure' : 'h2',
    getBoundingClientRect:() => ({top:500 + 1000 * index - screen.scrollY}),
    focus:options => { screen.focused = {id, preventScroll:options.preventScroll} }
  }))
  function menu() {
    const links = ids.map(id => ({
      hash:'#' + id,
      setAttribute(name, value) { this[name] = value },
      removeAttribute(name) { delete this[name] },
      closest() { return this }
    }))
    return {links, querySelectorAll:() => links, contains:link => links.includes(link)}
  }
  const desktop = menu(), mobile = menu()
  const reader = {
    querySelector:s => ({aside:desktop, '.prose > details':mobile, '[aria-controls="post-books"]':books?.toggle})[s],
    getBoundingClientRect:() => ({bottom:3800 - screen.scrollY}),
    addEventListener:screen.addEventListener
  }
  screen.document = {
    querySelector:s => ({'.progress':progress, '.reading':reader})[s],
    getElementById:id => id === 'post-books' ? books : chapters.find(node => node.id === id)
  }
  runInNewContext(source, screen, {filename:'journal.js'})
  function scroll(y, fraction, chapter) {
    screen.scrollY = y
    listeners.scroll()
    assert.equal(progress.style.transform, 'scaleX(' + fraction + ')')
    for (const menu of [desktop, mobile]) {
      assert.deepEqual(menu.links.filter(a => a['aria-current'] === 'location').map(a => a.hash),
        chapter ? ['#' + chapter] : [])
    }
  }
  return {screen, listeners, mobile, desktop, chapters, scroll}
}

test('公开长文首次更新、滚动、图目录、末尾与回滚', () => {
  const {scroll} = readerPage()
  scroll(0, 0)
  scroll(600, .2, 'section-1')
  scroll(1500, .5, 'section-3')
  scroll(3700, 1, 'section-2')
  scroll(600, .2, 'section-1')
})

test('手机目录保持原生锚点，聚焦目标并合拢，修饰键打开例外', () => {
  const {screen, listeners, mobile, chapters} = readerPage()
  assert.equal(chapters[1].tabIndex, -1)
  mobile.open = true
  const target = mobile.links[1]
  listeners.click({target, metaKey:true})
  assert.equal(mobile.open, true)
  assert.equal(screen.focused, undefined)
  listeners.click({target, preventDefault:() => assert.fail('禁止接管原生锚点')})
  assert.equal(mobile.open, false)
  assert.deepEqual(screen.focused, {id:'section-3', preventScroll:true})
})

test('定位原有笔记或分享片段时先展开参考书目', () => {
  const toggle = {
    hidden:true, 'aria-expanded':'false',
    getAttribute(name) { return this[name] },
    setAttribute(name, value) { this[name] = value }
  }
  const books = {toggle, addEventListener(name, fn) { this[name] = fn }}
  readerPage(books)
  assert.equal(toggle.hidden, false)
  books['ink-reveal']()
  assert.equal(toggle['aria-expanded'], 'true')
  books['ink-reveal']()
  assert.equal(toggle['aria-expanded'], 'true')
  toggle.onclick()
  assert.equal(toggle['aria-expanded'], 'false')
})

test('课件原图链接可独立打开，放大器关闭后焦点回到同一插图', () => {
  const {screen, listeners} = readerPage()
  const zoom = {}, close = {}, original = {}
  const image = {classList:{toggle() { return this.large = !this.large }}}
  const target = {
    href:'/assets/handouts/lesson/image.webp',
    closest() { return this }, matches:() => true, querySelector:() => ({alt:'原课件'}),
    focus(options) { this.returned = options.preventScroll }
  }
  screen.HTMLDialogElement = class {
    showModal() { this.open = true }
    close() { this.open = false; this.onclose() }
    remove() { this.removed = true }
    setAttribute() {}
    querySelectorAll() { return [zoom, close] }
    querySelector(selector) { return selector === 'img' ? image : original }
  }
  let modal, prevented = false
  screen.document.createElement = () => new screen.HTMLDialogElement()
  screen.document.body = {append(dialog) { modal = dialog }}
  const click = {target, preventDefault:() => { prevented = true }}
  listeners.click({...click, ctrlKey:true})
  assert.equal(prevented, false)
  assert.equal(modal, undefined)
  listeners.click(click)
  assert.ok(prevented && modal.open)
  assert.equal(original.href, target.href)
  assert.equal(image.src, target.href)
  zoom.onclick()
  assert.equal(image.classList.large, true)
  image.onclick()
  assert.equal(image.classList.large, false)
  close.onclick()
  assert.ok(modal.removed && target.returned)
})
