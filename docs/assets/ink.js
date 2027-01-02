// Shared by public articles and the authenticated reader. The host supplies
// the exact document key and a session-bound RPC, never a browser-side user id.
const {capture, paint, locate, passages, anchorOf} = await import('./ink-range.js' + new URL(import.meta.url).search)
const el = (tag, cls, ...contents) => {
  const node = document.createElement(tag)
  node.className = cls
  node.append(...contents)
  return node
}
const button = (label, action, cls='') => Object.assign(el('button',cls,label),{type:'button',onclick:action})
const link = (href, text) => Object.assign(el('a','',text),{href})
const field = (label, control) => el('label','ink-field',label,control)
const text = (maxLength,value='') => Object.assign(el('textarea',''),{maxLength,value,rows:5})
const summary = value => el('blockquote','ink-excerpt',value)
const stamp = value => new Date(value).toLocaleString('zh-CN',{month:'numeric',day:'numeric',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})
const status = () => {
  const node = el('div','ink-feedback')
  node.setAttribute('role','status')
  return node
}

function composer(ctx, title, submit, action) {
  const dialog = el('dialog','ink ink-modal')
  const close = () => dialog.close()
  const top = el('div','ink-row',el('h2','',title),button('关闭',close))
  const form = el('form','')
  form.method = 'dialog'
  const content = el('div','ink-inputs')
  const error = status()
  const send = Object.assign(el('button','ink-solid',submit),{type:'submit'})
  const bottom = el('div','ink-row',send)
  form.append(content,error,bottom)
  dialog.append(top,form)
  dialog.setAttribute('aria-label',title)
  document.body.append(dialog)
  function dispose() {
    dialog.remove()
    ctx.signal.removeEventListener('abort',dispose)
  }
  ctx.signal.addEventListener('abort',dispose,{once:true})
  dialog.onclose = dispose
  dialog.oncancel = e => { if (form.inert) e.preventDefault() }
  async function run(job) {
    if (form.inert || ctx.signal.aborted) return
    form.inert = true
    top.lastChild.disabled = true
    error.textContent = '正在提交…'
    try {
      await job(form)
      close()
    } catch (e) {
      if (ctx.signal.aborted) return
      error.textContent = e.status || e instanceof RangeError ? e.message : '未能确认提交结果，请刷新核对。'
      if (e.status===401 || e.status===403) ctx.onError?.(e)
    } finally {
      form.inert = false
      top.lastChild.disabled = false
    }
  }
  form.onsubmit = e => { e.preventDefault(); run(action) }
  queueMicrotask(() => {
    if (!dialog.isConnected) return
    dialog.showModal()
    dialog.querySelector('textarea,input')?.focus()
  })
  return {content,bottom,run,send,dialog}
}

export function editNote(ctx, note, refresh) {
  const body = text(6000,note.body)
  const tags = Object.assign(el('input',''),{
    value:(note.tags || []).join('，'),placeholder:'用逗号分隔，最多 12 个',maxLength:420
  })
  const modal = composer(ctx,note.id ? '编辑笔记' : '写想法','保存笔记',async () => {
    const labels = [...new Set(tags.value.split(/[,，、]/).map(s=>s.trim()).filter(Boolean))]
    if (labels.length>12 || labels.some(s=>s.length>32 || s.includes('#'))) throw new RangeError('最多 12 个标签，每个不超过 32 字，请去掉 #。')
    const {doc,id,updated_at,anchor,quote,prefix,suffix} = note
    await ctx.api('save',{doc,id,updated_at,anchor,quote,prefix,suffix,body:body.value.trim(),tags:labels})
    refresh()
  })
  modal.content.append(summary(note.quote),field('我的想法 · 仅自己可见',body),field('标签',tags))
  if (note.id) modal.bottom.append(button('删除划线和笔记',() => {
    if (confirm('确定删除这条划线、笔记及相关关联？')) modal.run(async () => {
      await ctx.api('erase',{id:note.id,updated_at:note.updated_at})
      refresh()
    })
  },'ink-danger'))
}

function signIn(ctx, intent) {
  const email = Object.assign(el('input',''),{type:'email',name:'email',required:true,autocomplete:'username'})
  const password = Object.assign(el('input',''),{type:'password',name:'password',required:true,autocomplete:'current-password'})
  const check = Object.assign(el('input',''),{type:'checkbox',name:'remember',checked:true})
  const modal = composer(ctx,'登录阅读账户','登录',form=>ctx.login(form,intent))
  modal.content.append(field('邮箱',email),field('密码',password),el('label','ink-check',check,'记住登录状态'))
  modal.bottom.append(link('/private/','申请注册'))
}

function write(ctx, intent, refresh) {
  const {position,reply} = intent
  const box = text(2000)
  box.required = true
  const title = reply ? '回复 '+reply.name : position ? '评论这段话' : '写评论'
  const modal = composer(ctx,title,reply?'发布回复':'发布评论',async () => {
    if (!box.value.trim()) throw new RangeError('请输入评论。')
    const result = await ctx.api('comment',{doc:ctx.doc,...position,body:box.value.trim(),parent:reply?.id})
    refresh(result.id)
  })
  if (reply || position) modal.content.append(summary(reply?.body || position.quote))
  modal.content.append(field(ctx.doc.startsWith('/') ? '公开可见 · 请勿写入私人信息' : '仅本篇有阅读权限的用户可见',box))
}

function copy(value, url, tell) {
  if (!navigator.clipboard) return prompt(url?'复制段落链接':'复制原文',value)
  navigator.clipboard.writeText(value).then(()=>tell(url?'段落链接已复制':'原文已复制'))
    .catch(()=>prompt(url?'复制段落链接':'复制原文',value))
}

// A link contains only the published path (or the existing private route)
// and a paragraph id. Never append the selection, a note, or a search term.
function selectText(ctx, act, tell) {
  const {body,signal} = ctx
  let chosen, frame
  const bar = el('div','ink ink-select')
  bar.hidden = true
  bar.setAttribute('role','toolbar')
  bar.setAttribute('aria-label','选中文字')
  document.body.append(bar)
  function hide(clear=false) {
    bar.hidden = true
    if (clear) window.getSelection()?.removeAllRanges()
    chosen = null
  }
  function action(kind) {
    if (!chosen) return
    const position = chosen
    hide(true)
    if (kind==='copy') return copy(position.quote,false,tell)
    if (kind==='share') {
      const path = ctx.route ? location.pathname+ctx.route+'&p=' : ctx.doc+'#'
      return copy(location.origin+path+position.anchor,true,tell)
    }
    act({kind,position})
  }
  for (const [kind,label] of [['line','划线'],['note','写想法'],['comment','段落评论'],['copy','复制'],['share','分享']]) {
    bar.append(button(label,()=>action(kind)))
  }
  bar.onmousedown = e => e.preventDefault()
  function place() {
    const selection = window.getSelection()
    if (!chosen || !selection?.rangeCount || selection.isCollapsed) return hide()
    const rect = selection.getRangeAt(0).getBoundingClientRect()
    if (rect.bottom<0 || rect.top>innerHeight) { bar.hidden=true; return }
    bar.hidden = false
    const width = bar.offsetWidth, height = bar.offsetHeight
    bar.style.left = Math.max(8, Math.min((rect.left+rect.right-width)/2, innerWidth-width-8))+'px'
    const y = rect.top > height+18 ? rect.top-height-10 : rect.bottom+12
    bar.style.top = Math.min(y,innerHeight-height-12)+'px'
  }
  function change() {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(()=>{
      const selection = window.getSelection()
      if (!selection?.rangeCount || selection.isCollapsed || !body.contains(selection.anchorNode) ||
          !body.contains(selection.focusNode)) return hide()
      try { chosen = capture(body,selection) }
      catch (e) { hide(); tell(e.message); return }
      if (chosen) place()
      else hide()
    })
  }
  document.addEventListener('selectionchange',change,{signal})
  window.addEventListener('resize',place,{signal})
  window.addEventListener('scroll',()=>{ if (chosen) place() },{signal,passive:true})
  document.addEventListener('keydown',e=>{
    if (e.key==='Escape' && !bar.hidden) hide(true)
    if (e.key==='Tab' && chosen && !bar.hidden && !bar.contains(e.target)) {
      e.preventDefault()
      bar.firstChild.focus({preventScroll:true})
    }
  },{signal})
  signal.addEventListener('abort',()=>{cancelAnimationFrame(frame);bar.remove()},{once:true})
}

// Render replies once, underneath the nearest visible parent. Cap visual
// indentation for mobile. A hidden/deleted parent never reveals its text.
function threads(items) {
  const children = new Map(), keys = new Set(items.map(c=>c.id)), roots = []
  for (const entry of items) {
    if (!keys.has(entry.parent)) roots.push(entry)
    else {
      if (!children.has(entry.parent)) children.set(entry.parent,[])
      children.get(entry.parent).push(entry)
    }
  }
  const result = [], stack = roots.reverse().map(c=>[c,0])
  while (stack.length) {
    const [entry,level] = stack.pop()
    result.push([entry,level])
    for (const child of children.get(entry.id)||[]) stack.push([child,Math.min(2,level+1)])
  }
  return result
}

export function attach(ctx) {
  const {article,body,signal,doc,profile,api} = ctx
  const top = el('div','ink ink-tools')
  const section = el('section','ink ink-section')
  const list = el('div','ink-list')
  const info = status(), message = status()
  message.classList.add('ink-status')
  message.hidden = true
  const toast = status()
  toast.classList.add('ink-toast')
  document.body.append(toast)
  const notesTab = button('本篇笔记',()=>show('notes'))
  const commentsTab = button('评论',()=>show('discussion'))
  const tabs = el('div','ink-tabs',commentsTab)
  const reload = button('刷新',()=>sync())
  const writeButton = button('写评论',()=>act({kind:'comment'}),'ink-solid')
  const tools = el('div','ink-row',tabs,reload,writeButton)
  const more = button('加载更多评论',()=>loadDiscussion(true),'ink-more')
  more.hidden = true
  const hint = el('div','ink-hint','选中文字可划线、写想法或评论')
  const notesCount = button('本篇笔记',()=>jumpTab('notes'))
  const commentsCount = button('评论',()=>jumpTab('discussion'))
  const controls = el('div','ink-row',notesCount,commentsCount)
  if (profile) {
    tabs.append(notesTab)
    if (ctx.login) controls.append(link('/private/#notes','我的笔记'),link('/private/#inbox','通知'),button('退出',ctx.logout))
  } else controls.append(button('登录',()=>signIn(ctx)))
  top.append(hint,controls)
  article.querySelector('.headline').append(top,message)
  section.append(tools,info,list,more)
  article.querySelector('.reading').after(section)
  const publicPage = doc.startsWith('/')
  let mode='discussion', notes=[], posts=[], lines=new Map(), total=0, timer, notesRun=0, postsRun=0
  let noteIssue='', postIssue='', started=false
  const targets = new Map()
  function tell(value) {
    if (signal.aborted) return
    clearTimeout(timer)
    toast.textContent = value
    timer = setTimeout(()=>{toast.textContent=''},3600)
  }
  function fail(e) {
    if (signal.aborted || e.name==='AbortError') return
    if (e.status===401 || e.status===403) ctx.onError?.(e)
    else tell(e.status ? e.message : '无法同步，请检查网络后刷新。')
  }
  async function safe(control,work) {
    if (control.disabled) return
    control.disabled = true
    try { await work() } catch(e) { fail(e) }
    finally { control.disabled=false }
  }
  // Keep the original paragraph text unchanged so search and saved ranges
  // continue to refer to the same characters, even after an edit.
  const markers = new Map()
  function clearMarkers() {
    for (const [node,mark] of markers) {
      mark.remove()
      node.classList.remove('ink-annotated')
    }
    markers.clear()
  }
  function drawMarkers() {
    clearMarkers()
    const groups = new Map()
    for (const post of posts) {
      if (!post.quote) continue
      const node = locate(body,post)
      if (!node) continue
      if (!groups.has(node)) groups.set(node,[])
      groups.get(node).push(post.id)
    }
    for (const [node,ids] of groups) {
      const b = button('',()=>focusPost(ids[0]),'ink-marker')
      b.dataset.total = ids.length
      b.setAttribute('aria-label','查看这段的 '+ids.length+' 条评论')
      node.classList.add('ink-annotated')
      node.append(b)
      markers.set(node,b)
    }
  }
  function paintNotes() {
    if (signal.aborted) return
    lines = paint(body,notes)
    drawMarkers()
  }
  function scroll(node) {
    if (!node) return tell('原文已调整，暂时无法准确定位。')
    ctx.reveal?.(node)
    node.scrollIntoView({block:'center'})
    node.classList.remove('ink-focus')
    void node.offsetWidth
    node.classList.add('ink-focus')
  }
  function focusNote(id) {
    const note = notes.find(n=>n.id===id)
    if (!note) return tell('这条笔记已不可用。')
    if (lines.has(id)) scroll(lines.get(id))
    else { show('notes'); scroll(targets.get(id)) }
  }
  function focusPost(id) {
    show('discussion')
    if (!targets.has(id)) return tell('该评论已不可见。')
    scroll(targets.get(id))
  }
  function act(intent) {
    if (signal.aborted) return
    if (!profile) return signIn(ctx,intent)
    const {kind,position} = intent
    if (kind==='open') return jumpTab('notes')
    if (kind==='comment') return write(ctx,intent,id=>loadDiscussion(false,id))
    const note = {doc,...position}
    if (kind==='note') return editNote(ctx,note,()=>loadNotes(true))
    if (kind==='line') api('save',note).then(()=>loadNotes(true)).catch(fail)
    if (kind==='like') like(intent.target)
    if (kind==='report') report(intent.target)
  }
  function like(entry,control) {
    const run = async () => {
      const next = await api('like',{id:entry.id,liked:!entry.liked})
      if (signal.aborted) return
      if (!control) return loadDiscussion()
      Object.assign(entry,next)
      drawLike(entry,control)
    }
    if (control) safe(control,run)
    else run().catch(fail)
  }
  function drawLike(entry,b) {
    b.textContent = (entry.liked?'已赞':'赞')+(entry.likes?' '+entry.likes:'')
    b.setAttribute('aria-pressed',String(entry.liked))
  }
  function report(entry) {
    const box = text(300)
    box.required = true
    const modal = composer(ctx,'举报评论','提交举报',async()=>{
      await api('report',{id:entry.id,body:box.value.trim()})
      tell('已交由站主处理')
      loadDiscussion()
    })
    modal.content.append(summary(entry.body),field('举报原因 · 仅站主处理',box))
  }
  function card(post,level) {
    const row = el('div','ink-entry')
    targets.set(post.id,row)
    row.style.setProperty('--level',level)
    row.append(el('div','ink-by',el('strong','',post.name),post.mine?' · 我':'',el('time','',stamp(post.created_at))))
    if (post.parent) row.append(el('div','ink-context',post.reply_name ? '回复 '+post.reply_name : '原评论已不可见'))
    if (post.quote) {
      const source = button(post.quote,()=>scroll(locate(body,post)),'ink-excerpt')
      if (!locate(body,post)) {
        source.disabled=true
        row.append(el('div','ink-context','这段摘录与当前原文不匹配'))
      } else source.title='回到原文'
      row.append(source)
    }
    const up = button('',()=>profile ? like(post,up) : act({kind:'like',target:post}))
    drawLike(post,up)
    const links = el('div','ink-row',up,button('回复',()=>act({kind:'comment',reply:post})))
    if (!post.mine && !profile?.owner) {
      const flag = button(post.reported?'已举报':'举报',()=>act({kind:'report',target:post}))
      flag.disabled = post.reported
      links.append(flag)
    }
    function change(action,label) {
      const b = button(label,()=> {
        if (!confirm('确定'+label+'这条评论？'+(action==='delete'?'删除后无法恢复。':''))) return
        safe(b,async()=>{
          await api(profile.owner?'moderate':'remove',{id:post.id,action})
          loadDiscussion()
          ctx.badges?.()
        })
      })
      links.append(b)
    }
    if (profile?.owner) change('hide','隐藏')
    if (post.mine || profile?.owner) change('delete','删除')
    row.append(el('p','ink-text',post.body),links)
    return row
  }
  function noteCard(note) {
    const row = el('div','ink-entry')
    targets.set(note.id,row)
    const jump = button(note.quote,()=>focusNote(note.id),'ink-excerpt')
    if (!lines.has(note.id)) {
      jump.disabled = true
      row.append(el('div','ink-context','原文已调整，保留原摘录'))
    }
    row.append(jump)
    if (note.body) row.append(el('p','ink-text',note.body))
    row.append(el('div','ink-row',stamp(note.updated_at),...note.tags.map(t=>el('span','','#'+t)),
      button('编辑',()=>editNote(ctx,note,()=>loadNotes(true)))))
    return row
  }
  function show(next=mode) {
    mode = next
    const personal = mode==='notes'
    targets.clear()
    notesTab.setAttribute('aria-pressed',String(personal))
    commentsTab.setAttribute('aria-pressed',String(!personal))
    writeButton.hidden = personal
    more.hidden = personal || total<=posts.length || !!postIssue
    info.textContent = personal ? noteIssue || (notes.length ? '仅自己可见' : '选中原文，划线或写下想法。笔记仅自己可见。') :
      postIssue || (publicPage ? '公开讨论' : '仅本篇有阅读权限的用户可见') + (posts.length ? '' : ' · 暂无评论')
    list.replaceChildren(...(personal ? notes.map(noteCard) : threads(posts).map(([post,level])=>card(post,level))))
  }
  function jumpTab(next) {
    if (!profile && next==='notes') return act({kind:'open'})
    show(next)
    section.scrollIntoView({block:'start'})
  }
  async function loadNotes(saved=false) {
    if (!profile) return
    const run = ++notesRun
    try {
      const rows = []
      let page
      do {
        page = await api('notes',{doc,offset:rows.length})
        if (signal.aborted || run!==notesRun) return
        rows.push(...page.items)
      } while (page.items.length && rows.length<page.total)
      notes = [...new Map(rows.map(x=>[x.id,x])).values()]
      noteIssue=''
      paintNotes()
      notesCount.textContent = notesTab.textContent = '本篇笔记 '+notes.length
      if (saved) tell('已同步到我的笔记')
    } catch(e) { noteIssue='笔记同步失败，请刷新。'; fail(e) }
    if (!signal.aborted && mode==='notes') show()
  }
  async function loadDiscussion(append=false,target) {
    const run = ++postsRun
    more.disabled=true
    try {
      const rows = append ? posts.slice() : []
      let page
      do {
        page = await api('discussion',{doc,offset:rows.length})
        if (signal.aborted || run!==postsRun) return
        rows.push(...page.items)
      } while (page.items.length && rows.length<page.total && target && !rows.some(c=>c.id===target))
      total = page.total
      posts = [...new Map(rows.map(x=>[x.id,x])).values()]
      postIssue=''
      drawMarkers()
      commentsCount.textContent = commentsTab.textContent = '评论 '+total
      if (target) return focusPost(target)
    } catch(e) { postIssue='评论加载失败，请刷新。'; fail(e) }
    finally { if (run===postsRun) more.disabled=false }
    if (!signal.aborted && mode==='discussion') show()
  }
  async function sync() {
    const params = new URLSearchParams(location.hash.slice(1))
    const target = !started && params.get('comment')
    const note = !started && params.get('note')
    started=true
    reload.disabled=true
    await Promise.all([loadNotes(),loadDiscussion(false,target)])
    reload.disabled=false
    if (!signal.aborted && note) {
      if (profile) focusNote(note)
      else tell('请登录后查看自己的笔记。')
    }
  }
  function navigate() {
    const params = new URLSearchParams(location.hash.slice(1))
    if (params.has('note')) focusNote(params.get('note'))
    else if (params.has('comment')) loadDiscussion(false,params.get('comment'))
    else {
      const id = publicPage ? location.hash.slice(1) : params.get('p')
      if (/^ink-\d+$/.test(id || '')) scroll(passages(body).find(p=>anchorOf(p)===id))
    }
  }
  if (profile) body.addEventListener('click',e=>{
    if (e.target.closest('a,button') || !window.getSelection()?.isCollapsed) return
    const mark = e.target.closest('mark.ink-line')
    if (!mark) return
    const ids = mark.dataset.ids.split(' ')
    const note = notes.find(n=>ids.includes(n.id))
    if (!note) return
    if (ids.length===1) editNote(ctx,note,()=>loadNotes(true))
    else { show('notes'); scroll(targets.get(note.id)) }
  },{signal})
  selectText(ctx,act,tell)
  signal.addEventListener('abort',()=>{
    clearTimeout(timer)
    clearMarkers()
    if (notes.length) paint(body,[])
    top.remove(); section.remove(); toast.remove(); message.remove()
  },{once:true})
  window.addEventListener('hashchange',navigate,{signal})
  document.addEventListener('visibilitychange',()=>{
    if (!document.hidden && !document.querySelector('.ink-modal[open]')) sync()
  },{signal})
  if (/^(?:#ink-|.*&p=ink-)/.test(location.hash)) requestAnimationFrame(()=>{if (!signal.aborted) navigate()})
  show()
  sync()
  return {resume:act,paintNotes}
}
