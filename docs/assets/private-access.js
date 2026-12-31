// All authorisation is enforced by the server. These controls only present its decisions.
const modes = {private:'仅本人', paused:'暂停申请', invite:'受邀账号可申请', open:'所有已开户读者可申请'}
const states = {pending:'待审核', more:'待补充', denied:'未通过', approved:'已通过', withdrawn:'已撤回', expired:'已超时'}
const clock = new Intl.DateTimeFormat('zh-CN', {
  timeZone:'Asia/Singapore', dateStyle:'medium', timeStyle:'short', hourCycle:'h23'
})
const stamp = iso => clock.format(new Date(iso))
const today = () => new Date(Date.now() + 8*3600000).toISOString().slice(0, 10)
const active = iso => !iso || Date.parse(iso) > Date.now()
const term = iso => iso ? '截止 ' + stamp(iso) : '长期有效'
const grantText = g => g.revoked_at ? '已撤销' : (active(g.expires_at) ? term(g.expires_at) : '已到期')

function el(tag, ...content) {
  const node = document.createElement(tag)
  node.append(...content)
  return node
}
const row = (...items) => Object.assign(el('div', ...items), {className:'private-actions'})
const hint = text => el('p', text)
const input = (type, props) => Object.assign(el('input'), {type, autocomplete:'off'}, props)
const button = (text, onclick, cls='') => Object.assign(el('button', text), {type:'button', onclick, className:cls})
const alertBox = () => {
  const box = el('p')
  box.setAttribute('role','alert')
  return box
}

function expiry() {
  const date = input('date', {min:today()})
  const unlimited = input('checkbox')
  unlimited.onchange = () => {
    date.disabled = unlimited.checked
    if (unlimited.checked) date.value = ''
  }
  return {
    fields:row(el('label','有效至（含当天）',date), el('label',unlimited,'确认长期有效')),
    value() {
      if (unlimited.checked) return null
      date.min = today()
      date.required = true
      if (!date.reportValidity()) return
      // The chosen day ends at the next midnight in UTC+8.
      return new Date(Date.parse(date.value + 'T00:00:00+08:00') + 86400000).toISOString()
    }
  }
}

// Re-encode before upload to strip embedded metadata and cap the payload.
async function prepareProof(file) {
  const image = await createImageBitmap(file)
  const canvas = el('canvas')
  try {
    for (const limit of [2200, 1600, 1100]) {
      const scale = Math.min(1, limit / Math.max(image.width, image.height))
      canvas.width = Math.max(1, Math.round(image.width * scale))
      canvas.height = Math.max(1, Math.round(image.height * scale))
      const ctx = canvas.getContext('2d', {alpha:false})
      ctx.fillStyle = '#fff'
      ctx.fillRect(0,0,canvas.width,canvas.height)
      ctx.drawImage(image,0,0,canvas.width,canvas.height)
      const data = canvas.toDataURL('image/jpeg', .86)
      if (data.startsWith('data:image/jpeg;base64,') && data.length <= 1333333)
        return {mime:'image/jpeg', base64:data.split(',')[1]}
    }
  } finally {
    image.close()
    canvas.width = canvas.height = 0
  }
}

export function mountAccess(root, {rpc, profile, onError, refresh, back}) {
  const page = el('section')
  page.className = 'private-access'
  const title = el('header', el('h1',profile.owner ? '读者稿管理' : '我的阅读权限'))
  if (profile.can_read || profile.owner) title.append(button(profile.series?.length ? '返回私藏 →' : '返回课程目录 →',back,'link'))
  page.append(title, hint(profile.email))
  if (profile.owner || profile.mode !== 'private') page.append(hint('陆铭 ·《穿越周期》读者稿　｜　时间均为新加坡时间（UTC+8）'))
  root.replaceChildren(page)
  let disposed = false
  let busy = false
  const urls = new Set()
  const closeImage = url => {
    if (urls.delete(url)) URL.revokeObjectURL(url)
  }

  async function run(action) {
    if (disposed || busy) return
    busy = true
    page.inert = true
    page.setAttribute('aria-busy','true')
    try {
      await action()
    } catch (err) {
      if (!disposed) onError(err)
    } finally {
      page.inert = false
      page.removeAttribute('aria-busy')
      busy = false
    }
  }
  async function mutate(op, args) {
    if (disposed) return
    await rpc(op,args)
    if (!disposed) await refresh()
  }
  function change(op,args,question) {
    if (confirm(question)) run(() => mutate(op,args))
  }
  function section(heading) {
    const block = el('section', el('h2',heading))
    page.append(block)
    return block
  }

  function reader() {
    const {request, grant, mode, can_apply, can_read} = profile
    if (profile.series?.length) {
      const names = {meetings:'奇衡会议纪要', luming:'陆铭教授《穿越周期》'}
      section('已授权系列').append(...profile.series.map(course => hint(names[course])))
    }
    if (mode === 'private') {
      if (!can_read) section('暂无阅读权限').append(hint('请联系站主开通相应系列。'))
      return
    }
    if (grant) section('课程资格').append(hint(grantText(grant)))
    if (request) {
      const summary = section('最近申请 · ' + states[request.status])
      summary.append(hint('提交于 ' + stamp(request.created_at)))
      if (request.note) summary.append(hint('审核意见　' + request.note))
      if (request.status === 'pending') {
        summary.append(button('撤回申请', () => change('withdraw',{id:request.id},'撤回本次申请并删除凭证？已有资格不变。')))
        return
      }
    }
    if (!can_apply) {
      if (!can_read) page.append(hint(mode === 'paused' ? '本课程暂停接受申请。' : '当前账号暂不能申请。'))
      return
    }
    if (profile.can_read_draft && grant && !grant.expires_at) return
    const action = request?.status === 'more' ? '补交凭证' : grant ? '申请续期' : '申请阅读'
    const area = section(action)
    const file = input('file',{accept:'image/jpeg,image/png,image/webp',required:true})
    const error = alertBox()
    const confirmRedaction = input('checkbox',{required:true})
    const form = el('form',
      hint('通过后可阅读已开放的研究笔记，不含逐字稿、原课件和私人记录。'),
      hint('请保留课程名、已购状态和有效期，遮挡姓名、订单号、金额、二维码等隐私。凭证仅供站主审核，处理或撤回后删除。'),
      el('label','一张已购截图（JPG、PNG 或 WebP，最大 5 MB）',file),
      el('label',confirmRedaction,'我已遮挡个人隐私信息'),error,
      Object.assign(el('button',action), {type:'submit',className:'primary'}))
    file.onchange = () => { confirmRedaction.checked = false; error.textContent = '' }
    form.onsubmit = event => {
      event.preventDefault()
      const source = file.files[0]
      if (!source || !['image/jpeg','image/png','image/webp'].includes(source.type) || source.size > 5*1024*1024) {
        error.textContent = '请选择 5 MB 以内的 JPG、PNG 或 WebP 图片。'
        return
      }
      run(async () => {
        error.textContent = ''
        const data = await prepareProof(source).catch(() => null)
        if (!data) {
          error.textContent = '无法处理这张图片，请裁剪后重试。'
          return
        }
        await mutate('apply',data)
      })
    }
    area.append(form)
  }

  function review(request) {
    const {email,id} = request
    const proof = el('div')
    const until = expiry()
    const note = Object.assign(el('textarea'), {maxLength:200, rows:2, autocomplete:'off'})
    let url
    const toggle = button('查看凭证', () => {
      if (url) {
        closeImage(url)
        url = null
        proof.replaceChildren()
        toggle.textContent = '查看凭证'
        return
      }
      run(async () => {
        const data = await rpc('proof',{id})
        if (disposed) return
        if (!['image/jpeg','image/png','image/webp'].includes(data.mime)) throw Error('无法显示凭证')
        const bytes = Uint8Array.from(atob(data.base64), ch => ch.charCodeAt(0))
        url = URL.createObjectURL(new Blob([bytes], {type:data.mime}))
        urls.add(url)
        proof.append(Object.assign(el('img'),{src:url,alt:'本次申请的打码购买凭证'}))
        toggle.textContent = '收起凭证'
      })
    })
    function decide(decision) {
      const message = note.value.trim()
      note.setCustomValidity(decision !== 'approved' && !message ? '请填写原因，方便读者补充或核对。' : '')
      if (!note.reportValidity()) return
      const expires_at = decision === 'approved' ? until.value() : null
      if (expires_at === undefined) return
      const summary = decision === 'approved' ? '开通本课读者版，' + term(expires_at)
        : decision === 'more' ? '请读者补充凭证' : '拒绝本次申请'
      change('review',{id,decision,note:message,expires_at},email + ' · ' + summary + '？本次凭证将被删除。')
    }
    return el('article',row(el('strong',email),stamp(request.created_at),toggle),proof,
      until.fields,el('label','审核意见（读者可见）',note),
      row(button('通过',()=>decide('approved'),'primary'),button('请补充',()=>decide('more')),button('拒绝',()=>decide('denied'),'link')))
  }

  function grantEditor(grant) {
    const {user_id,email,revoked_at} = grant
    const until = expiry()
    const save = button('更新期限', () => {
      const expires_at = until.value()
      if (expires_at !== undefined)
        change('grant',{user_id,expires_at,revoke:false},'更新 ' + email + ' 的本课资格，' + term(expires_at) + '？')
    }, 'primary')
    const revoke = button('撤销资格', () =>
      change('grant',{user_id,revoke:true,expires_at:null},'撤销 ' + email + ' 的本课资格？不影响其他读者。'),'link')
    const line = row(el('strong',email),grantText(grant))
    if (revoked_at) return line
    return el('details',el('summary',email + ' · ' + grantText(grant)),until.fields,row(save,revoke))
  }

  function publication(material) {
    const {id,published,title,share_until} = material
    const text = el('div')
    const preview = button('预览读者版',() => {
      if (text.firstChild) {
        text.replaceChildren()
        preview.textContent = '预览读者版'
        return
      }
      run(async () => {
        const data = await rpc('preview',{id})
        if (!disposed) {
          text.append(el('p',data.text))
          preview.textContent = '收起预览'
        }
      })
    })
    const toggle = button(published?'下架':'上架',() => change('publish',{id,published:!published},
      published ? '下架《' + title + '》？所有读者将无法阅读。' : '已核对分享许可，确认上架《' + title + '》读者版？'))
    toggle.disabled = !published && !active(share_until)
    return el('article',row(el('strong',title),published?'已上架':'未上架',preview,toggle),
      hint('分享许可 · ' + (active(share_until) ? term(share_until) : '已过期')),text)
  }

  async function admin() {
    const {requests,grants,materials,invites} = await rpc('admin',{})
    if (disposed) return
    const pending = requests.filter(r => r.status === 'pending')
    const available = materials.filter(m => m.published && active(m.share_until))
    const queue = section('待审核 · ' + pending.length)
    queue.append(hint('当前模式 · ' + modes[profile.mode] + '。通过申请只授予本课读者版资格。'))
    queue.append(...pending.map(review))
    const published = section('读者版资料 · 已开放 ' + available.length + ' 篇')
    if (!materials.length) published.append(hint('尚未导入独立读者稿。原文和配图权限请在「系列授权」中单独管理。'))
    published.append(...materials.map(publication))
    const settings = section('阅读与申请')
    const picker = el('select')
    for (const [mode,label] of Object.entries(modes)) {
      const option = Object.assign(el('option',label),{value:mode,selected:mode === profile.mode})
      option.disabled = (!available.length || (mode === 'paused' && profile.mode === 'private')) && mode !== 'private'
      picker.append(option)
    }
    const save = button('确认切换', () => {
      const mode = picker.value
      if (mode !== profile.mode) change('mode',{mode},'切换为「' + modes[mode] + '」？' +
        (mode === 'private' ? '所有读者将暂停阅读读者稿，原文授权不变。' : '仍在有效期内的读者可以阅读已上架读者稿。'))
    })
    save.disabled = true
    picker.onchange = () => { save.disabled = picker.value === profile.mode || picker.selectedOptions[0].disabled }
    settings.append(row(el('label','读者稿模式',picker),save),
      hint('「仅本人」关闭申请和读者稿阅读。「暂停申请」保留已有资格。原文授权请在「系列授权」中单独管理。'))
    const invite = section('邀请名单')
    invite.append(hint('只影响受邀模式下的申请资格。请先为读者开户，移出名单不会撤销已授予的阅读权限。'))
    const email = input('email',{required:true,maxLength:254})
    const form = el('form',row(el('label','读者邮箱',email),Object.assign(el('button','加入名单'),{type:'submit'})))
    form.onsubmit = event => {
      event.preventDefault()
      run(()=>mutate('invite',{email:email.value.trim(),remove:false}))
    }
    invite.append(form)
    for (const address of invites)
      invite.append(row(address,button('移出名单',()=>change('invite',{email:address,remove:true},'从邀请名单移除 ' + address + '？'),'link')))
    const list = section('阅读资格 · ' + grants.length)
    list.append(grants.length ? hint('展开账号可调整有效期或撤销资格。') : hint('尚未授权任何读者。'), ...grants.map(grantEditor))
    const history = requests.filter(r => r.status !== 'pending')
    if (history.length) {
      const log = section('审核记录')
      log.append(...history.map(r=>el('details',el('summary',r.email + ' · ' + states[r.status]),hint('提交于 ' + stamp(r.created_at)),hint(r.note || '无附言'))))
    }
  }
  if (profile.owner) run(admin)
  else reader()
  return () => {
    disposed = true
    urls.forEach(closeImage)
    page.remove()
  }
}
