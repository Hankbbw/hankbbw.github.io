const version = new URL(import.meta.url).search
const [{studyHeader, studyHome, studyNav}, {element:el, link, button, reading, fold, highlight}] = await Promise.all([
  import('./private-home.js' + version),
  import('./private-reader.js' + version)
])

const groups = ['宏观经济与治理','结构转型','城市与就业']
const group = n => !n ? '导语' : groups[n <= 5 ? 0 : n <= 15 ? 1 : 2]
const minutes = row => row.course === 'meetings'
const extra = row => row.meta.kind === 'extra'
const key = row => row.course + ':' + row.id
const anchors = /^(?:section|p)-\d+$/
const displayDate = date => date.replace('-Q2',' 年二季度').replaceAll('-','.')
const sortDate = row => row.meta.date.replace('-Q2','-04-01')
const sortMeetings = (a,b) => sortDate(a).localeCompare(sortDate(b)) || a.id.localeCompare(b.id)
const message = text => el('p','private-notice',text)
const blank = text => el('div','study-empty',message(text),link('#study','返回私藏 →','text-link'))

function makeRow(data, course, history) {
  const row = {...data, course, history:history || {}, meta:data.meta || {}}
  row.href = (minutes(row) ? '#meeting=' : '#lesson=') + row.id
  row.label = minutes(row) ? extra(row) ? '补充资料' : displayDate(row.meta.date) :
    row.id === '00' ? '导语' : '第 ' + Number(row.id) + ' 讲'
  row.source = minutes(row) ? '奇衡 DK-Capital' : '陆铭教授'
  row.group = minutes(row) ? (extra(row) ? '补充资料' : row.meta.date.slice(0,4)) : group(Number(row.id))
  row.resume = row.href + (anchors.test(row.history.anchor) ? '&p=' + row.history.anchor : '')
  return row
}

function searchable(row) {
  const tags = minutes(row) ? ['会议纪要', row.meta.date, row.meta.date.replaceAll('-','')] :
    ['宏观经济','穿越周期','中国经济的治理、结构与增长']
  return fold([row.source,row.label,row.title,row.group,...tags].join(' '))
}

// A leading author or category scopes a multi-word full-text query to that series.
function bodyQuery(course, query) {
  const [first, ...rest] = query.split(/\s+/)
  if (!rest.length) return query
  if (/^(奇衡|会议纪要|DK-Capital)$/i.test(first)) return course === 'meetings' ? rest.join(' ') : ''
  if (/^(陆铭|陆铭教授|宏观经济|穿越周期)$/.test(first)) return course === 'luming' ? rest.join(' ') : ''
  return query
}

function pick(options, selected, choose) {
  const bar = el('div','study-options')
  for (const name of options) {
    const b = button(name, () => choose(name))
    b.setAttribute('aria-pressed',String(name === selected))
    bar.append(b)
  }
  return bar
}

function collection(title, subtitle = '') {
  const page = el('section','study-list',el('h1','',title))
  if (subtitle) page.append(el('p','study-subtitle',subtitle))
  return page
}

// Only authorized catalogues live in this mount. The URL contains no query or private title.
export function mountStudy(root, {rpc, profile, onError}) {
  const lifetime = new AbortController()
  const {signal} = lifetime
  const original = profile.series
  const series = [...original]
  if (profile.can_read_draft && !original.includes('luming')) series.push('luming')
  const state = {minutes:'全部', macro:'全部', research:'全部', newest:true}
  const records = new Map(), entries = new Map(), pending = new Map()
  let catalogue, routeController, current, jump, query = '', from = '#study'
  let lastResultsY = 0, searchDepth = {}
  const header = studyHeader({onSearch:search, query, section:'study', owner:profile.owner, series})
  const input = header.querySelector('input')
  const panel = el('div','study-body')
  const breadcrumb = el('div','study-path')
  root.replaceChildren(header, breadcrumb, panel)

  function record(row, patch) {
    const k = key(row)
    const old = records.get(k) || {}
    const next = {...old,...patch}
    if (patch.opened) next.opened_at = new Date().toISOString()
    records.set(k,next)
    // Serialize writes to one document without delaying navigation or blocking another one.
    const send = () => rpc('record',{course:row.course,id:row.id,...patch})
    const previous = pending.get(k)
    const work = (previous && !routeController?.signal.aborted ? previous.then(send) : send()).then(result => {
      if (records.get(k) === next) records.set(k,result)
      return true
    }).catch(error => {
      if (records.get(k) === next) records.set(k,old)
      if (!signal.aborted) onError(error)
      return false
    }).finally(() => { if (pending.get(k) === work) pending.delete(k) })
    pending.set(k,work)
    return work
  }

  async function load() {
    const [history,...lists] = await Promise.all([rpc('history',{},signal),
      ...series.map(course => rpc('list',{course},signal))])
    if (signal.aborted) return
    for (const item of history) records.set(key(item),item)
    lists.forEach((rows,i) => {
      for (const data of rows) {
        const course = series[i]
        if (!/^\d{2}$/.test(data.id)) continue
        const row = makeRow(data,course)
        entries.set(key(row),row)
      }
    })
  }

  function item(row, {context=false, saved=false, term=''}={}) {
    const title = link(row.href,row.title,'study-title')
    if (term) highlight(title,term)
    const text = el('div','study-name',title)
    if (context) text.prepend(el('span','study-context',row.source))
    const tools = el('div','study-trail')
    if (row.history.finished) tools.append(el('span','','已读完'))
    else if (row.history.progress) tools.append(link(row.resume,'读至 '+row.history.progress+'%'))
    else if (minutes(row) && row.meta.pages) tools.append(el('span','','第 '+row.meta.pages+' 页'))
    if (row.duration) tools.append(el('time','',Math.floor(row.duration/60)+':'+String(row.duration%60).padStart(2,'0')))
    if (!minutes(row) && /^https:\/\/www\.bilibili\.com\/cheese\/play\/ep\d+$/.test(row.video)) {
      const video = link(row.video,'B 站原课 ↗')
      video.target = '_blank'
      video.rel = 'noopener noreferrer'
      tools.append(video)
    }
    const entry = el('div','study-entry',el('span','study-date',row.label),text,tools)
    entry.dataset.item = row.id
    if (original.includes(row.course)) {
      const save = button('', async () => {
        save.disabled = true
        if (await record(row,{saved:!records.get(key(row))?.saved})) {
          if (saved && entry.isConnected) return render()
          update()
        }
        save.disabled = false
      },'study-star')
      save.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3h14v18l-7-5-7 5z"/></svg>'
      function update() {
        const selected = !!records.get(key(row))?.saved
        save.setAttribute('aria-pressed',String(selected))
        save.setAttribute('aria-label',(selected?'取消收藏':'收藏')+' · '+row.label+' '+row.title)
      }
      update()
      entry.append(save)
    }
    return entry
  }

  function directory(section,rows,focus) {
    const macro = section === 'macro'
    const page = macro ? collection('穿越周期','陆铭教授 · 中国经济的治理、结构与增长') :
      collection('奇衡 DK-Capital','会议纪要与来信 · '+rows.filter(r=>!extra(r)).length+' 篇正文 · '+rows.filter(extra).length+' 份补充资料')
    const choices = macro ? groups : [...new Set(rows.map(r=>r.group))].sort().reverse().filter(g=>g!=='补充资料')
    if (!macro && rows.some(extra)) choices.push('补充资料')
    const target = rows.find(row => row.id === focus)
    if (target && state[section] !== '全部' && state[section] !== target.group) state[section] = '全部'
    const active = state[section]
    const bar = pick(['全部',...choices],active,value => {
      state[section] = value
      history.replaceState(null,'','#'+section)
      render()
    })
    if (!macro && active !== '补充资料') bar.append(button(state.newest?'最新在前 ↓':'最早在前 ↑',() => {
      state.newest = !state.newest
      history.replaceState(null,'','#minutes')
      render()
    },'study-sort'))
    page.append(bar)
    const order = macro ? ['导语',...groups] : [...(state.newest ? choices.filter(g=>g!=='补充资料') :
      choices.filter(g=>g!=='补充资料').reverse()),'补充资料']
    for (const name of order) {
      if (active !== '全部' && active !== name) continue
      const matches = rows.filter(r=>r.group===name)
      if (!matches.length) continue
      if (!macro && name !== '补充资料') matches.sort((a,b) =>
        (state.newest?-1:1)*sortDate(a).localeCompare(sortDate(b)) || a.id.localeCompare(b.id))
      if (name !== '导语' && active==='全部') page.append(el('h2','',name+(!macro && name!=='补充资料'?' 年':'')))
      for (const row of matches) page.append(item(row))
    }
    panel.replaceChildren(page)
    if (target) page.querySelector('[data-item="'+target.id+'"]')?.scrollIntoView({block:'center'})
  }

  function search(value) {
    const next = value.trim()
    // A composition commit may also dispatch a regular input event.
    if (next === query && (!next || location.hash === '#results')) return
    if (next && location.hash !== '#results') {
      from = location.hash || '#study'
      history.pushState(null,'','#results')
    }
    query = next
    if (!query) history.replaceState(null,'',from)
    lastResultsY = 0
    searchDepth = {}
    render()
  }

  function results(rows,routeSignal) {
    const page = collection('搜索结果')
    const terms = query.split(/\s+/).map(fold)
    const titles = rows.filter(row=>terms.every(term=>searchable(row).includes(term)))
    const clear = button('清除搜索',()=>{ input.value=''; search(''); input.focus() },'text-link')
    page.append(el('div','study-summary',el('h2','','标题与来源 · '+titles.length),clear))
    for (const row of titles) page.append(item(row,{context:true,term:query}))
    if (!titles.length && /行业研究|摸鱼/.test(query)) page.append(link('#research','行业研究 · 暂未收录','text-link'))
    panel.replaceChildren(page)
    const jobs = series.filter(course => bodyQuery(course,query)).map(course => {
      const term = bodyQuery(course,query)
      const name = course==='meetings'?'会议纪要':'宏观经济'
      const head = el('h2','',name+'正文')
      const hits = el('div')
      const more = button('显示更多',()=>requestNext(),'text-link')
      const status = el('p','study-subtitle','正在搜索…')
      status.setAttribute('role','status')
      more.hidden = true
      page.append(head,hits,status,more)
      let offset = 0
      async function requestNext() {
        more.disabled = true
        try {
          const result = await rpc('search',{course,q:term,offset},routeSignal)
          if (routeSignal.aborted) return
          head.textContent = name+'正文 · '+result.total
          status.textContent = result.total?'':'没有匹配的正文段落。'
          for (const hit of result.hits) {
            const row = entries.get(course+':'+hit.id)
            if (!row || !anchors.test(hit.anchor)) continue
            const excerpt = el('span','',hit.text)
            highlight(excerpt,term)
            const before = excerpt.querySelector('mark')?.previousSibling
            if (before?.length > 32) before.textContent = '…' + [...before.textContent].slice(-24).join('')
            const a = link(row.href+'&p='+hit.anchor,el('b','',row.label+' · '+row.title),'study-match')
            a.append(excerpt)
            hits.append(a)
          }
          offset += result.hits.length
          more.hidden = !result.hits.length || offset>=result.total
          if (!more.hidden && offset < (searchDepth[course]||0)) return await requestNext()
          searchDepth[course]=offset
        } catch (err) {
          if (!routeSignal.aborted) {
            status.textContent='搜索暂时失败。'
            more.hidden=false
            more.textContent='重试'
            onError(err)
          }
        } finally { more.disabled=false }
      }
      return requestNext
    })
    const timer = setTimeout(async () => {
      await Promise.all(jobs.map(job=>job()))
      if (!routeSignal.aborted && lastResultsY) window.scrollTo(0,lastResultsY)
    },240)
    routeSignal.addEventListener('abort',()=>clearTimeout(timer),{once:true})
  }

  async function render() {
    if (signal.aborted) return
    const fragment = location.hash.slice(1)
    const params = new URLSearchParams(fragment)
    const id = params.get('meeting') ?? params.get('lesson')
    const course = params.has('meeting') ? 'meetings' : 'luming'
    if (current && fragment==='top') {
      history.replaceState(null,'',current.href)
      return jump()
    }
    if (current && current.id===id && current.course===course) return jump(params.get('p'))
    if (panel.querySelector('.study-match') && id) lastResultsY = scrollY
    routeController?.abort()
    current = jump = null
    routeController = new AbortController()
    const routeSignal = routeController.signal
    const view = fragment.split('&')[0]
    const section = id ? course==='meetings'?'minutes':'macro' : params.has('index') ? 'macro' :
      ['minutes','macro','research','saved','recent'].includes(view) ? view :
      view==='results' && query ? 'results' : 'study'
    if (!id && section!=='results') { query=''; input.value='' }
    header.querySelector('details').open = false
    header.classList.toggle('compact',section!=='study')
    breadcrumb.replaceChildren()
    if (section!=='study') breadcrumb.append(studyNav(section,series))
    if (section!=='results' || !input.matches(':focus')) window.scrollTo(0,0)
    try {
      if (!catalogue) {
        panel.replaceChildren(message('正在打开私藏…'))
        catalogue = load().catch(err=>{catalogue=null;throw err})
      }
      await catalogue
      if (routeSignal.aborted) return
      const all = [...entries.values()].map(row => makeRow(row,row.course,records.get(key(row))))
      const lessons = all.filter(r=>!minutes(r))
      const meetings = all.filter(minutes).sort(sortMeetings)
      const recent = all.filter(r=>r.history.opened_at).sort((a,b)=>Date.parse(b.history.opened_at)-Date.parse(a.history.opened_at))
      if (id !== null) {
        const target = entries.get(course+':'+id)
        if (!target) return panel.replaceChildren(blank('该资料不存在或尚未授权。'))
        const rows = minutes(target) ? meetings.filter(r=>extra(r)===extra(target)) : lessons
        panel.replaceChildren(message('正在读取…'))
        const row = await rpc('lesson',{course,id},routeSignal)
        if (routeSignal.aborted) return
        if (row.id!==id) throw Error('资料编号不符')
        const details = {root:panel,signal:routeSignal,owner:profile.owner,onError,
          rpc:(operation,args,abort)=>rpc(operation,{...args,course},abort)}
        if (original.includes(course)) Object.assign(details,{course,history:records.get(key(target))||{},
          record:patch=>record(target,patch)})
        jump=reading(row,rows,details,{query:bodyQuery(course,query) || query})
        current=target
        jump(params.get('p'))
      } else if (section==='study') {
        panel.replaceChildren(studyHome({lessons,meetings,recent,series}))
      } else if (section==='results') results(all,routeSignal)
      else if (section==='macro' || section==='minutes') {
        const authorised=series.includes(section==='macro'?'luming':'meetings')
        if (!authorised) return panel.replaceChildren(blank('该系列尚未授权。'))
        directory(section,section==='macro'?lessons:meetings,params.get('focus')||params.get('index'))
      } else if (section==='research') {
        const page=collection('行业研究','按来源归档行业与公司研究')
        page.append(pick(['全部','摸鱼','其他来源'],state.research,name=>{state.research=name;render()}),
          blank((state.research==='全部'?'行业研究':state.research)+' · 暂未收录'))
        panel.replaceChildren(page)
      } else {
        const saved = section==='saved'
        const rows = saved?all.filter(r=>r.history.saved):recent
        const page=collection(saved?'我的收藏':'最近阅读')
        if (!rows.length) page.append(blank(saved?'还没有收藏。点击篇名旁的书签即可收藏。':'还没有阅读记录。'))
        for (const row of rows) page.append(item(row,{context:true,saved}))
        panel.replaceChildren(page)
      }
    } catch (error) {
      if (routeSignal.aborted) return
      panel.replaceChildren(el('div','private-notice','无法读取资料。',link('#study','返回私藏','text-link'),'　',button('重试',render)))
      onError(error)
    }
  }
  window.addEventListener('hashchange',render,{signal})
  window.addEventListener('keydown',event=>{
    if (event.isComposing || event.keyCode === 229) return
    if (event.key==='/' && !event.metaKey && !event.ctrlKey && !event.altKey &&
        !event.target.closest('input,textarea,select,dialog') && !event.target.isContentEditable) {
      event.preventDefault()
      input.focus()
    }
    if (event.target===input && event.key==='Enter') search(input.value)
    if (event.target===input && event.key==='Escape' && input.value) {
      event.preventDefault()
      input.value=''
      search('')
    }
  },{signal})
  render()
  return () => {
    routeController?.abort()
    lifetime.abort()
    entries.clear()
    records.clear()
    root.replaceChildren()
  }
}
