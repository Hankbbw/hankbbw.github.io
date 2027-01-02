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

// A draft is retained only in this page's memory while its existing login is
// being rechecked. Never keep the editor DOM, the login form or a session key.
let editor, held

export function canLeave() {
  if (!editor) return true
  if (editor.busy()) return false
  if (!editor.dirty()) return true
  if (!confirm('还有未提交的内容。确定放弃修改并离开？')) return false
  editor.close()
  return true
}
export function holdDraft() {
  if (editor?.dirty()) held = editor.snapshot()
}
export function discardDraft() { held = null }

function takeDraft(doc) {
  const draft = held
  held = null
  if (draft?.at === location.href && (!doc || draft.doc === doc)) return draft
}

export function recoverNote(ctx, notes, refresh) {
  const draft = takeDraft()
  if (draft?.kind !== 'note') return
  const note = notes.get(draft.id)
  if (note?.doc === draft.doc) editNote(ctx,note,refresh,draft)
}

function composer(ctx, title, submit, action, draft, restored) {
  const dialog = el('dialog','ink ink-modal')
  const top = el('div','ink-row',el('h2','',title),button('关闭',ask))
  const form = el('form','')
  form.method = 'dialog'
  const content = el('div','ink-inputs')
  const error = status()
  const send = Object.assign(el('button','ink-solid',submit),{type:'submit'})
  const bottom = el('div','ink-row',send)
  const keep = button('继续写',()=>{ warning.hidden=true; form.hidden=form.inert=false; fieldFocus?.focus() },'ink-solid')
  const warning = el('div','ink-warning',el('p','','还有未提交的内容。'),
    el('div','ink-row',keep,button('放弃修改',close,'ink-danger')))
  warning.hidden = true
  form.append(content,error,bottom)
  dialog.append(top,form,warning)
  dialog.setAttribute('aria-label',title)
  document.body.append(dialog)
  // A software keyboard can shrink the visual viewport without a layout resize.
  const viewport = window.visualViewport
  const resizeSource = viewport || window
  function fit() {
    const visual = viewport && Math.abs(viewport.scale-1)<.01
    const height = visual ? viewport.height : innerHeight
    const top = visual ? Math.max(0,viewport.offsetTop) : 0
    dialog.style.setProperty('--ink-view',height+'px')
    dialog.style.top = top+'px'
    dialog.style.bottom = Math.max(0,innerHeight-top-height)+'px'
  }
  const observer = new ResizeObserver(() => {
    const field = document.activeElement
    if (content.contains(field)) field.scrollIntoView({block:'nearest',behavior:'instant'})
  })
  let fields = [], initial = [], submitting = false, fieldFocus
  const current = {
    busy:()=>submitting,
    dirty:()=>fields.some((node,i)=>node.value!==initial[i]),
    snapshot:()=>({...draft,at:location.href,values:fields.map(node=>node.value),uncertain:submitting || !!draft.uncertain}),
    close
  }
  function ask() {
    if (submitting) return
    if (!current.dirty()) return close()
    if (warning.hidden) {
      fieldFocus = fields.includes(document.activeElement) ? document.activeElement : fields[0]
      form.hidden = form.inert = true
      warning.hidden = false
    }
    keep.focus()
  }
  function close() {
    if (editor===current) editor=null
    dialog.close()
  }
  function guard(e) {
    if (current.dirty()) { e.preventDefault(); e.returnValue = true }
  }
  function dispose() {
    if (editor===current) editor=null
    observer.disconnect()
    resizeSource.removeEventListener('resize',fit)
    viewport?.removeEventListener('scroll',fit)
    dialog.remove()
    window.removeEventListener('beforeunload',guard)
    ctx.signal.removeEventListener('abort',dispose)
  }
  ctx.signal.addEventListener('abort',dispose,{once:true})
  // Consecutive platform close requests are not always cancelable. Only an
  // explicit close clears editor, and an aborted session must never reopen.
  dialog.onclose = () => {
    if (editor!==current || ctx.signal.aborted || !dialog.isConnected || (!submitting && !current.dirty())) return dispose()
    dialog.showModal()
    ask()
  }
  dialog.onkeydown = e => {
    if (e.key!=='Escape' || e.defaultPrevented || e.isComposing) return
    e.preventDefault()
    e.stopPropagation()
    if (!e.repeat) ask()
  }
  dialog.oncancel = e => { e.preventDefault(); ask() }
  async function run(job) {
    if (form.inert || ctx.signal.aborted) return
    submitting = form.inert = true
    top.lastChild.disabled = true
    error.textContent = '正在提交…'
    try {
      await job(form)
      close()
    } catch (e) {
      if (ctx.signal.aborted) return
      if (draft && !e.status && !(e instanceof RangeError)) draft.uncertain=true
      error.textContent = e.status || e instanceof RangeError ? e.message : '未能确认提交结果，请先核对原记录。'
      if (e.status===401 || e.status===403) ctx.onError?.(e)
    } finally {
      submitting = form.inert = false
      top.lastChild.disabled = false
    }
  }
  form.onsubmit = e => { e.preventDefault(); run(action) }
  queueMicrotask(() => {
    if (!dialog.isConnected) return
    if (draft) {
      editor = current
      fields = [...content.querySelectorAll('textarea,input')]
      initial = fields.map(node=>node.value)
      if (restored) {
        fields.forEach((node,i)=>{ node.value=restored.values[i] })
        error.textContent = restored.uncertain ? '已恢复输入。上次提交结果未确认，请先核对原记录。' : '已恢复未提交的内容。'
      }
      window.addEventListener('beforeunload',guard)
    }
    fit()
    resizeSource.addEventListener('resize',fit)
    viewport?.addEventListener('scroll',fit)
    observer.observe(content)
    dialog.showModal()
    dialog.querySelector('textarea,input')?.focus()
  })
  return {content,bottom,run,send,dialog,error}
}

export function editNote(ctx, note, refresh, restored) {
  const {doc,id,updated_at,anchor,quote,prefix,suffix} = note
  const draft = restored || {kind:'note',doc,id,updated_at,position:{anchor,quote,prefix,suffix},
    request_id:id ? undefined : crypto.randomUUID()}
  const body = text(6000,note.body)
  const tags = Object.assign(el('input',''),{
    value:(note.tags || []).join('，'),placeholder:'用逗号分隔，最多 12 个',maxLength:420
  })
  const modal = composer(ctx,note.id ? '编辑笔记' : '写想法','保存笔记',async () => {
    const labels = [...new Set(tags.value.split(/[,，、]/).map(s=>s.trim()).filter(Boolean))]
    if (labels.length>12 || labels.some(s=>s.length>32 || s.includes('#'))) throw new RangeError('最多 12 个标签，每个不超过 32 字，请去掉 #。')
    await ctx.api('save',{doc,id,updated_at:draft.updated_at,anchor,quote,prefix,suffix,body:body.value.trim(),tags:labels,request_id:draft.request_id})
    refresh()
  },draft,restored)
  if (restored && id && draft.updated_at!==updated_at) {
    modal.content.append(el('p','ink-reason','原笔记已有更新。可复制下面的草稿，关闭后查看最新版。'))
    modal.send.disabled=true
  }
  modal.content.append(summary(note.quote),field('我的想法 · 仅自己可见',body),field('标签',tags))
  if (note.id && !modal.send.disabled) modal.bottom.append(button('删除划线和笔记',() => {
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
  const scope = el('p','ink-context','仅当前页面有效，打开其他页面需重新登录。')
  scope.hidden=true
  check.onchange = () => { scope.hidden=check.checked }
  modal.content.append(field('邮箱',email),field('密码',password),el('label','ink-check',check,'记住登录状态（此浏览器 7 天）'),scope)
  modal.bottom.append(link('/private/','申请注册'))
}

function write(ctx, intent, refresh, restored) {
  const {position,reply} = intent
  const draft = restored || {kind:'comment',doc:ctx.doc,position,id:reply?.id,request_id:crypto.randomUUID()}
  const box = text(2000)
  box.required = true
  const title = reply ? '回复 '+reply.name : position ? '评论这段话' : '写评论'
  const modal = composer(ctx,title,reply?'发布回复':'发布评论',async () => {
    if (!box.value.trim()) throw new RangeError('请输入评论。')
    const result = await ctx.api('comment',{doc:ctx.doc,...position,body:box.value.trim(),parent:reply?.id,request_id:draft.request_id})
    refresh(result.id,position)
  },draft,restored)
  if (reply || position) modal.content.append(summary(reply?.body || position.quote))
  modal.content.append(field(ctx.doc.startsWith('/') ? '公开可见 · 请勿写入私人信息' : '仅本篇有阅读权限的用户可见',box))
}

function copy(value, url, tell, signal) {
  if (!navigator.clipboard) return prompt(url?'复制段落链接':'复制原文',value)
  navigator.clipboard.writeText(value).then(()=>tell(url?'段落链接已复制':'原文已复制'))
    .catch(()=>{ if (!signal.aborted) prompt(url?'复制段落链接':'复制原文',value) })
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
    bar.hidden = extras.hidden = true
    expand.setAttribute('aria-expanded','false')
    if (clear) window.getSelection()?.removeAllRanges()
    chosen = null
  }
  function action(kind) {
    if (!chosen) return
    const position = chosen
    hide(true)
    if (kind==='copy') return copy(position.quote,false,tell,signal)
    if (kind==='share') {
      const path = ctx.route ? location.pathname+ctx.route+'&p=' : ctx.doc+'#'
      return copy(location.origin+path+position.anchor,true,tell,signal)
    }
    act({kind,position})
  }
  for (const [kind,label] of [['line','划线'],['note','私记'],['comment','评论'],['copy','复制']]) {
    bar.append(button(label,()=>action(kind)))
  }
  const share = button('复制段落链接',()=>action('share'))
  const extras = el('div','ink-extra',share)
  if (ctx.route) extras.append(el('small','','仅获授权的读者可打开'))
  extras.hidden=true
  const expand = button('更多',()=>{
    extras.hidden = !extras.hidden
    expand.setAttribute('aria-expanded',String(!extras.hidden))
    place()
  })
  expand.setAttribute('aria-expanded','false')
  bar.append(expand,extras)
  bar.onmousedown = e => e.preventDefault()
  let range
  function place() {
    if (!chosen || !range) return hide()
    const rect = range.getBoundingClientRect()
    if (rect.bottom<0 || rect.top>innerHeight) { bar.hidden=true; return }
    bar.hidden = false
    const width = bar.offsetWidth, height = bar.offsetHeight
    bar.style.left = Math.max(8, Math.min((rect.left+rect.right-width)/2, innerWidth-width-8))+'px'
    const y = rect.top > height+18 ? rect.top-height-10 : rect.bottom+12
    bar.style.top = Math.max(8,Math.min(y,innerHeight-height-12))+'px'
  }
  function change() {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(()=>{
      const selection = window.getSelection()
      if (bar.contains(document.activeElement) && selection?.isCollapsed) return
      if (!selection?.rangeCount || selection.isCollapsed || !body.contains(selection.anchorNode) ||
          !body.contains(selection.focusNode)) return hide()
      try { chosen = capture(body,selection) }
      catch (e) { hide(); tell(e.message); return }
      if (chosen) {
        range = selection.getRangeAt(0).cloneRange()
        place()
      } else hide()
    })
  }
  document.addEventListener('selectionchange',change,{signal})
  window.addEventListener('resize',place,{signal})
  window.addEventListener('scroll',()=>{ if (chosen) place() },{signal,passive:true})
  document.addEventListener('keydown',e=>{
    if (e.key==='Escape' && !bar.hidden) {
      if (!extras.hidden) { expand.click(); expand.focus() }
      else hide(true)
    }
    if (e.key==='Tab' && bar.contains(e.target) &&
        (e.shiftKey ? e.target===bar.firstChild : e.target===(extras.hidden ? expand : share))) {
      hide()
      return
    }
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
  const hint = el('div','ink-hint','选中文字可划线、写私记或评论')
  const notesCount = button('笔记',()=>jumpTab('notes'))
  const commentsCount = button('评论',()=>jumpTab('discussion'))
  const controls = el('div','ink-row',notesCount,commentsCount)
  const toc = body.querySelector('#reading-toc')
  if (toc?.querySelector('a')) {
    const toggle = button('目录',()=>{
      toc.open = !toc.open
      if (toc.open) (toc.querySelector('a[aria-current]') || toc.querySelector('a')).focus()
    },'ink-contents')
    toggle.setAttribute('aria-controls',toc.id)
    const update = () => toggle.setAttribute('aria-expanded',String(toc.open))
    toc.addEventListener('toggle',update,{signal})
    update()
    controls.prepend(toggle)
  }
  if (profile) {
    tabs.append(notesTab)
    if (ctx.login) {
      const trigger = el('summary','','账户')
      const menu = el('details','ink-account',trigger,el('div','',link('/private/#notes','我的笔记'),
        link('/private/#inbox','通知'),button('退出登录',ctx.logout)))
      document.addEventListener('click',e=>{ if (!menu.contains(e.target)) menu.open=false },{signal})
      menu.onkeydown = e => { if (e.key==='Escape') { menu.open=false; trigger.focus() } }
      menu.onfocusout = e => { if (e.relatedTarget && !menu.contains(e.relatedTarget)) menu.open=false }
      controls.append(menu)
    }
  } else controls.append(button('登录',()=>signIn(ctx)))
  const returnToText = button('回到刚才读的位置',()=>returnTo())
  const all = button('全部评论',()=>discussionAt())
  const back = el('div','ink-row ink-back',returnToText,all)
  top.append(hint,controls)
  article.querySelector('.headline').append(top,message)
  section.append(back,tools,info,list,more)
  article.querySelector('.reading').after(section)
  const publicPage = doc.startsWith('/')
  let mode='discussion', notes=[], posts=[], lines=new Map(), total=0, timer, notesRun=0, postsRun=0
  let noteIssue='正在读取笔记…', postIssue='正在读取讨论…', started=false, paragraph, origin, known=[]
  const failedReads=new Set(), pendingReads=new Set(), confirmed=new Set()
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
    const missing = new Set(known)
    for (const post of posts) {
      if (!post.quote || !post.anchor) continue
      missing.delete(post.anchor)
      const node = locate(body,post)
      if (node) groups.set(node,post.anchor)
    }
    // Large threads include a complete list of visible anchors on page one.
    if (missing.size) for (const node of passages(body)) {
      if (missing.has(anchorOf(node))) groups.set(node,anchorOf(node))
    }
    for (const [node,anchor] of groups) {
      const b = button('',()=>discussionAt(anchor,node),'ink-marker')
      b.title='查看本段讨论'
      b.setAttribute('aria-label',b.title)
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
  function scroll(node,block='center') {
    if (!node) return tell('原文已调整，暂时无法准确定位。')
    node.dispatchEvent(new Event('ink-reveal',{bubbles:true}))
    ctx.reveal?.(node)
    node.scrollIntoView({block})
    node.classList.remove('ink-focus')
    void node.offsetWidth
    node.classList.add('ink-focus')
  }
  function pause(node,arrival=false) {
    ctx.position?.pause()
    if (node) {
      const rect=node.getBoundingClientRect()
      origin = {node,top:rect.bottom>0 && rect.top<innerHeight ? rect.top : undefined}
    }
    else if (!origin) {
      const resume = arrival && ctx.resumeAnchor && document.getElementById(ctx.resumeAnchor)
      origin = resume && body.contains(resume) ? {node:resume} : {y:scrollY}
    }
  }
  function returnTo(node) {
    const where = origin
    origin = null
    ctx.position?.resume()
    if (node) scroll(node)
    else if (where?.node?.isConnected) {
      scroll(where.node,'start')
      if (Number.isFinite(where.top)) window.scrollBy(0,where.node.getBoundingClientRect().top-where.top)
    }
    else window.scrollTo({top:where?.y || 0,behavior:'instant'})
  }
  function focusNote(id) {
    const note = notes.find(n=>n.id===id)
    if (!note) return tell('这条笔记已不可用。')
    if (lines.has(id)) returnTo(lines.get(id))
    else { pause(); show('notes'); scroll(targets.get(id)) }
  }
  function isArrival(id) {
    const params = new URLSearchParams(location.hash.slice(1))
    return profile && params.get('inbox')==='1' && params.get('comment')===id
  }
  // Refreshing or foregrounding the page can replace a row while the request
  // is in flight. Keep the retry with the reply ID, independent of that DOM.
  function renderReceipt(id) {
    const row=targets.get(id)
    if (!row || mode!=='discussion') return
    row.querySelector('.ink-receipt')?.remove()
    if (!failedReads.has(id)) return
    const receipt=status()
    receipt.classList.add('ink-receipt')
    const retry=button('重试标为已读',()=>markRead(id))
    retry.disabled=pendingReads.has(id)
    receipt.append('未能更新已读状态。',retry)
    row.append(receipt)
  }
  async function markRead(id) {
    const target=targets.get(id)
    if (signal.aborted || mode!=='discussion' || !target?.isConnected || document.hidden ||
        pendingReads.has(id) || confirmed.has(id) || !isArrival(id)) return
    const rect=target.getBoundingClientRect()
    if (!rect.height || rect.bottom<=0 || rect.top>=innerHeight) return
    pendingReads.add(id)
    renderReceipt(id)
    try {
      await api('seen',{id})
      if (signal.aborted) return
      confirmed.add(id)
      failedReads.delete(id)
      ctx.badges?.()
    } catch (e) {
      if (e.status===401 || e.status===403) fail(e)
      else failedReads.add(id)
    } finally {
      pendingReads.delete(id)
      if (!signal.aborted) renderReceipt(id)
    }
  }
  function focusPost(id) {
    pause(null,isArrival(id))
    show('discussion')
    const target = targets.get(id)
    if (!target) {
      info.textContent='这条评论已不可见。'
      section.scrollIntoView({block:'start'})
      return
    }
    scroll(target)
  }
  function discussionAt(anchor,node) {
    pause(node)
    paragraph=anchor
    posts=[]
    total=0
    postIssue='正在读取讨论…'
    show('discussion')
    section.scrollIntoView({block:'start'})
    const initialY=scrollY
    loadDiscussion().then(()=>{
      if (!signal.aborted && mode==='discussion' && paragraph===anchor && Math.abs(scrollY-initialY)<2)
        section.scrollIntoView({block:'start'})
    })
  }
  function publish(id,position) {
    if (position) pause(locate(body,position))
    paragraph=undefined
    loadDiscussion(false,id)
  }
  function act(intent) {
    if (signal.aborted) return
    if (!profile) return signIn(ctx,intent)
    const {kind,position} = intent
    if (kind==='open') return jumpTab('notes')
    if (kind==='comment') return write(ctx,intent,publish)
    const note = {doc,...position}
    if (kind==='note') return editNote(ctx,note,()=>loadNotes(true))
    if (kind==='line') api('save',{...note,request_id:crypto.randomUUID()}).then(()=>loadNotes(true)).catch(fail)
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
  function report(entry,restored) {
    const box = text(300)
    box.required = true
    const modal = composer(ctx,'举报评论','提交举报',async()=>{
      await api('report',{id:entry.id,body:box.value.trim()})
      tell('已交由站主处理')
      loadDiscussion()
    },{kind:'report',doc,id:entry.id},restored)
    modal.content.append(summary(entry.body),field('举报原因 · 仅站主处理',box),el('p','ink-context','交给站主判断，举报不会自动隐藏评论。'))
  }
  function card(post,level) {
    const row = el('div','ink-entry')
    targets.set(post.id,row)
    row.style.setProperty('--level',level)
    row.append(el('div','ink-by',el('strong','',post.name),post.mine?' · 我':'',el('time','',stamp(post.created_at))))
    if (post.parent) row.append(el('div','ink-context',post.reply_name ? '回复 '+post.reply_name : '原评论已不可见'))
    if (post.quote) {
      const source = button(post.quote,()=>returnTo(locate(body,post)),'ink-excerpt')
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
        const excerpt = post.body.slice(0,48)+(post.body.length>48?'…':'')
        const consequence = action==='delete' ? '永久删除后无法恢复。' : '读者将看不到这条评论，站主可恢复。'
        if (!confirm('确定'+label+'「'+excerpt+'」？'+consequence)) return
        safe(b,async()=>{
          await api(profile.owner?'moderate':'remove',{id:post.id,action})
          loadDiscussion()
          ctx.badges?.()
        })
      })
      if (action==='delete') {
        b.className='ink-danger'
        links.append(el('details','ink-options',el('summary','','更多'),b))
      } else links.append(b)
    }
    if (profile?.owner) change('hide','隐藏')
    if (post.mine || profile?.owner) change('delete','永久删除')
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
    writeButton.hidden = personal || !!paragraph
    all.hidden = personal || !paragraph
    returnToText.textContent = paragraph ? '回到原段' : '回到刚才读的位置'
    returnToText.hidden = !origin
    back.hidden = all.hidden && returnToText.hidden
    more.hidden = personal || total<=posts.length || !!postIssue
    info.textContent = personal ? noteIssue || (notes.length ? '仅自己可见' : '选中原文，划线或写下想法。笔记仅自己可见。') :
      postIssue || (publicPage ? '公开讨论' : '仅本篇有阅读权限的用户可见') + (posts.length ? '' : ' · 暂无评论')
    list.replaceChildren(...(personal ? notes.map(noteCard) : threads(posts).map(([post,level])=>card(post,level))))
    const arrival = new URLSearchParams(location.hash.slice(1)).get('comment')
    if (!personal && arrival && targets.has(arrival) && isArrival(arrival)) {
      if (failedReads.has(arrival)) renderReceipt(arrival)
      else requestAnimationFrame(()=>markRead(arrival))
    }
  }
  function jumpTab(next) {
    if (!profile && next==='notes') return act({kind:'open'})
    origin={y:scrollY}
    pause()
    if (next==='discussion' && paragraph) return discussionAt()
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
      notesCount.textContent = '笔记 '+notes.length
      notesTab.textContent = '本篇笔记 '+notes.length
      if (saved) tell('已同步到我的笔记')
    } catch(e) { noteIssue='笔记同步失败，请刷新。'; fail(e) }
    if (!signal.aborted && mode==='notes') show()
  }
  async function loadDiscussion(append=false,target,depth=0) {
    const run = ++postsRun
    const scope = paragraph
    more.disabled=true
    try {
      const rows = append ? posts.slice() : []
      let page
      do {
        page = await api('discussion',{doc,offset:rows.length,paragraph:scope})
        if (signal.aborted || run!==postsRun) return
        if (rows.length===0 && !scope) known = page.paragraphs || page.items.filter(x=>x.quote).map(x=>x.anchor)
        rows.push(...page.items)
      } while (page.items.length && rows.length<page.total && (rows.length<depth || (target && !rows.some(c=>c.id===target))))
      total = page.total
      posts = [...new Map(rows.map(x=>[x.id,x])).values()]
      postIssue=''
      if (scope) {
        if (!total) known=known.filter(id=>id!==scope)
        if (Number.isInteger(page.document_total)) commentsCount.textContent='评论 '+page.document_total
        commentsTab.textContent='本段讨论 '+total
      } else commentsCount.textContent = commentsTab.textContent = '评论 '+total
      drawMarkers()
      if (target) return focusPost(target)
    } catch(e) {
      if (run!==postsRun || signal.aborted) return
      postIssue='评论加载失败，请刷新。'
      fail(e)
    } finally { if (run===postsRun) more.disabled=false }
    if (!signal.aborted && mode==='discussion') show()
  }
  function restoreEditor() {
    if (!profile || noteIssue || postIssue || !held || editor) return
    const draft = takeDraft(doc)
    if (!draft) return
    if (draft.kind==='note') {
      const note = draft.id ? notes.find(n=>n.id===draft.id) : {doc,...draft.position}
      if (note) editNote(ctx,note,()=>loadNotes(true),draft)
      else tell('原笔记已不可用。')
    } else {
      const reply = posts.find(c=>c.id===draft.id)
      if (draft.id && !reply) return tell('原评论已不可用。')
      if (draft.kind==='comment') write(ctx,{position:draft.position,reply},publish,draft)
      else if (draft.kind==='report') report(reply,draft)
    }
  }
  async function sync() {
    const params = new URLSearchParams(location.hash.slice(1))
    const target = !started && params.get('comment')
    const note = !started && params.get('note')
    const parent = held?.at===location.href && held.doc===doc && held.kind!=='note' && held.id
    reload.disabled=true
    await Promise.all([loadNotes(),loadDiscussion(false,parent || target,posts.length)])
    if (signal.aborted) return
    started=!postIssue && !noteIssue
    reload.disabled=false
    if (note && !noteIssue) {
      if (profile) focusNote(note)
      else tell('请登录后查看自己的笔记。')
    }
    restoreEditor()
  }
  function navigate() {
    const params = new URLSearchParams(location.hash.slice(1))
    if (params.has('note')) focusNote(params.get('note'))
    else if (params.has('comment')) {
      paragraph=undefined
      loadDiscussion(false,params.get('comment'))
    }
    else {
      const id = publicPage ? location.hash.slice(1) : params.get('p')
      if (/^ink-\d+$/.test(id || '')) returnTo(passages(body).find(p=>anchorOf(p)===id))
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
    else { pause(mark); show('notes'); scroll(targets.get(note.id)) }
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
