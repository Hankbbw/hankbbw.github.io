// Run with node --test tests/ink-range.mjs. Full DOM coverage is in ink-range.html.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {anchorOf, capture, locate, passages} from '../docs/assets/ink-range.js'

// Small text-only fixture for exercising quote recovery without a DOM dependency.
function paragraphs(...strings) {
  const children = strings.map((data, i) => {
    const block = {nodeType:1, dataset:{}, id:'p-' + (i + 1), localName:'p',
      closest:() => null, matches:selector => selector.split(',').includes('p')}
    block.childNodes = [{nodeType:3, data, length:data.length, parentElement:block, i}]
    return block
  })
  const body = {children, contains:node => children.includes(node.parentElement)}
  const line = i => children[i].childNodes[0]
  function select(i, start, j = i, end = line(j).length) {
    return capture(body, {rangeCount:1, getRangeAt:() => ({
      startContainer:line(i), startOffset:start, endContainer:line(j), endOffset:end,
      comparePoint(node, pos) {
        if (node.i < i || node.i === i && pos < start) return -1
        if (node.i > j || node.i === j && pos > end) return 1
        return 0
      }
    })})
  }
  return {body, select}
}

test('只记录有效选区，跨段保留换行', () => {
  const {body, select} = paragraphs('原话：   积累', '复利  真谛')
  assert.equal(capture(body, null), null)
  assert.equal(capture(body, {rangeCount:0}), null)
  assert.equal(capture(body, {rangeCount:1, isCollapsed:true}), null)
  assert.equal(select(0, 3, 0, 6), null)
  const hit = select(0, 3, 1, 4)
  assert.deepEqual(hit, {anchor:'p-1', prefix:'原话：   ', quote:'积累\n复利', suffix:'  真谛'})
  assert.equal(locate(body, hit), body.children[0])
  assert.equal(select(0, 8, 1, 2).anchor, 'p-2')
})

test('短选区、代理对和长度上限', () => {
  const {select} = paragraphs('🌱' + '甲'.repeat(63) + '🍃' + '乙'.repeat(63) + '🌲')
  const hit = select(0, 66, 0, 67)
  assert.equal(hit.prefix, '甲'.repeat(63))
  assert.equal(hit.quote, '🍃')
  assert.equal(hit.suffix, '乙'.repeat(63))
  assert.equal(paragraphs('🌲'.repeat(1000)).select(0,0).quote.length, 2000)
  assert.throws(() => paragraphs('甲'.repeat(2001)).select(0,0), /2000/)
})

test('段落插入、重复文本消歧、删除及无依据的重复不猜测', () => {
  const hit = paragraphs('旧句，利率下降。','新句，利率回升。').select(1,3,1,5)
  const {body} = paragraphs('插入开头','旧句，利率下降。','改写，利率回升。')
  assert.equal(anchorOf(locate(body, hit)), 'p-3')
  assert.equal(locate(body, {...hit, quote:'已经删除'}), null)
  assert.equal(locate(body, {anchor:'p-2', quote:'利率'}), null)
  assert.equal(locate(body, {anchor:'p-2'}), body.children[1])
  assert.equal(locate(paragraphs('甲乙甲乙').body, {quote:'甲',prefix:'无',suffix:'乙'}), null)
})

test('长文末尾和全部段落', () => {
  const {body, select} = paragraphs(...Array.from({length:3000}, (_, i) => '第' + i + '段'))
  assert.equal(passages(body).length, 3000)
  const hit = select(2998,1,2999,5)
  assert.equal(hit.quote, '2998段\n第2999')
  assert.equal(locate(body,hit), body.children[2998])
})
