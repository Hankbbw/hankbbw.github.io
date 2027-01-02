"""Render a Markdown journal into the docs/ folder published by GitHub Pages."""
from datetime import date, datetime, timezone, timedelta
from email.utils import format_datetime
from hashlib import sha256
from html import escape
import json
import re

import catalogue
from handouts import ROOT, OUT, QIHENG, read_courses, render_text

POSTS = sorted((ROOT/'posts').glob('*.md'), reverse=True)
GITHUB_USER = 'Hankbbw'
BASE = f'https://{GITHUB_USER.lower()}.github.io'
NAME = 'Hank 的投资笔记'
PRIVATE_LABEL = '私藏'
ABOUT = (
    '我是 Hank，一位金融、商业领域的学生和业余投资人。',
    '这里记录我对金融、商业和投资的思考，仅代表个人观点，不构成投资建议。',
    '投资有风险，入市需谨慎。',
)
BIO = ''.join(ABOUT)
GH = f'https://github.com/{GITHUB_USER}'
RIGHT = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12h19m-7-7 7 7-7 7"/></svg>'
COURSES = '<p class="find-courses">找课程讲义？<a class="text-link" href="/handouts/#find">去奇衡查标题或正文 →</a></p>'
RSS = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="19" r="1.3" fill="currentColor"/><path d="M4 11a9 9 0 0 1 9 9M4 4a16 16 0 0 1 16 16"/></svg>'


def read_post(path):
    # File names give posts permanent URLs even when the headline changes.
    day = date.fromisoformat(path.stem[:10])
    slug = path.stem[11:]
    assert re.fullmatch('[a-z0-9-]+', slug)
    title, intro, text = path.read_text().strip().split('\n\n', 2)
    assert title.startswith('# ')
    category = re.match(r'<!-- 分类：(.*?) -->', text)
    tags = category[1] if category else ''
    html, headings = render_text(text)
    minutes = max(1, round(len(re.sub(r'<[^>]*>|\s', '', html))/350))
    if '<!-- reserves -->' in html:
        html = html.replace('<!-- reserves -->', (ROOT/'scripts/reserves.html').read_text())
    return dict(day=day, slug=slug, title=title[2:], intro=intro, tags=tags, body=html,
                minutes=minutes, headings=headings, url=f'/posts/{slug}/')


def asset_pair(name, extra=''):
    # The catalogue script loads passages.js with the same content version.
    assets = OUT/'assets'
    content = (assets/f'{name}.css').read_bytes() + (assets/f'{name}.js').read_bytes()
    version = sha256(content + extra.encode()).hexdigest()[:12]
    return (f'<link rel="stylesheet" href="/assets/{name}.css?v={version}">\n'
            f'<script defer src="/assets/{name}.js?v={version}"></script>\n')


def page(route, title, description, content, active='', cover='', assets='', version_journal=False):
    target = OUT / route.lstrip('/')
    target.mkdir(exist_ok=True, parents=True)
    title = escape(title) + ' · ' + NAME if title else NAME
    nav = ''.join(f'<a href="{url}"' + (' aria-current="page"' if label == active else '') +
                  f'>{label}</a>' for label, url in [('首页','/'),('奇衡','/handouts/'),(PRIVATE_LABEL,'/private/'),
                                                   ('归档','/archive/'),('关于','/#about')])
    image = f'<meta property="og:image" content="{BASE}{cover}">' if cover else ''
    stylesheet = '/assets/journal.css?v=' + sha256((OUT/'assets/journal.css').read_bytes()).hexdigest()[:12]
    journal = '/assets/journal.js'
    if version_journal:
        journal += '?v=' + sha256((OUT/'assets/journal.js').read_bytes()).hexdigest()[:12]
    (target/'index.html').write_text(f'''<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#fcfaf3">
<title>{title}</title>
<meta name="description" content="{escape(description)}">
<link rel="canonical" href="{BASE}{route}">
<link rel="icon" href="/assets/mark.svg" type="image/svg+xml">
<link rel="alternate" type="application/rss+xml" href="/feed.xml" title="{NAME}">
<meta property="og:title" content="{title}">
<meta property="og:type" content="{'article' if route.startswith(('/posts/', '/handouts/')) and route.count('/') > 2 else 'website'}">
<meta property="og:description" content="{escape(description)}">
<meta property="og:url" content="{BASE}{route}">
{image}
<link rel="stylesheet" href="{stylesheet}">
<script src="{journal}" defer></script>
{assets}</head>
<body id="top">
<a class="skip" href="#main">跳到正文</a>
<header class="mast wrap">
  <a href="/" class="brand"><img width="43" height="40" src="/assets/mark.svg" alt="">{NAME}</a>
  <nav aria-label="主导航">{nav}<a class="feed" href="/feed.xml" aria-label="RSS 订阅" title="RSS 订阅">{RSS}</a></nav>
</header>
{content}
<footer class="wrap"><span>© {POSTS[0].name[:4]} Hank</span><a href="{GH}">GitHub ↗</a><a href="/feed.xml">RSS</a><a href="#top">回到顶部 ↑</a></footer>
</body></html>
''')


def meta(p, author=False):
    byline = '<span>Hank</span>' if author else ''
    return (f'<div class="meta"><time datetime="{p["day"]}">{p["day"]:%Y.%m.%d}</time>'
            f'{byline}<span>{p["tags"].replace("、"," / ")}</span><span>约 {p["minutes"]} 分钟</span></div>')


def contents(p, base=''):
    return '<ol>' + ''.join(f'<li><a href="{base}#{id}">{title}</a></li>'
                            for id, title in p['headings']) + '</ol>'


def entry(p):
    return (f'<a class="entry" href="{p["url"]}"><time datetime="{p["day"]}">{p["day"]:%m.%d}</time>'
            f'<strong>{escape(p["title"])}</strong><span>{p["tags"]}</span>{RIGHT}</a>')


def cover_for(p):
    asset = f'/assets/{p["slug"]}.webp'
    return asset if (OUT / asset[1:]).exists() else ''


def home(posts):
    p = posts[0]
    headline = re.sub(r'泡沫|国债', r'<span>\g<0></span>', escape(p['title']))
    intro = re.sub(r'\.{6}$', '……', p['intro'])
    about = ''.join(f'<p>{escape(line)}</p>' for line in ABOUT)
    cover = cover_for(p)
    small = f'/assets/{p["slug"]}-840.webp'
    responsive = (f' srcset="{small} 840w, {cover} 1536w" sizes="(max-width:700px) min(89vw, 420px), 1536px"'
                  if cover and (OUT / small[1:]).is_file() else '')
    art = f'<img class="engraving" src="{cover}"{responsive} alt="" width="1536" height="1024" fetchpriority="high">' if cover else ''
    old = ('<section class="previous"><h2>往期文章</h2>' +
           ''.join(map(entry, posts[1:5])) + '</section>') if len(posts)>1 else ''
    page('/', '', BIO, f'''<main class="wrap" id="main">
<section class="feature {'plain' if not cover else ''}">
  <div class="lead">
    <h1><a href="{p['url']}">{headline}</a></h1>
    {meta(p)}
    <p>{escape(intro)}</p>
    <a class="read" href="{p['url']}">阅读全文 {RIGHT}</a>
  </div>
  {art}
</section>
{old}
<div class="below">
  <section class="outline"><h2>本篇目录</h2>{contents(p,p['url'])}{COURSES}</section>
  <section id="about"><h2>关于我</h2>{about}
    <a class="text-link" href="{GH}">@{GITHUB_USER} ↗</a>
  </section>
</div></main>''', '首页', cover)


def reading_assets():
    files = OUT/'assets'
    code = ['private.js', 'ink.js', 'ink-range.js', 'ink.css']
    version = sha256(b''.join((files/name).read_bytes() for name in code)).hexdigest()[:12]
    return (f'<link rel="stylesheet" href="/assets/ink.css?v={version}">\n'
            f'<script type="module" src="/assets/private.js?v={version}"></script>\n')


def post_body(html):
    # Keep every paragraph in place. A <details> would drop its contents from
    # the annotation index and renumber existing ink-* links throughout the post.
    def credit(match):
        lines = match[1].splitlines()
        if len(lines) < 4 or not all(line.startswith('<p>') and line.endswith('</p>') for line in lines):
            return match[0]
        books = '\n'.join(lines[2:-1])
        return (f'<blockquote class="post-credit">\n{lines[0]}\n'
                '<button hidden type="button" aria-controls="post-books" aria-expanded="false">参考书目</button>'
                f'\n{lines[1]}\n<div id="post-books">{books}</div>\n{lines[-1]}\n</blockquote>')

    return re.sub(r'<blockquote>\n(<p><strong>课程来源与致谢</strong></p>.*?)\n</blockquote>',
                  credit, html, count=1, flags=re.S)


def article(p, search_assets, tools):
    links = p.get('series_links') or contents(p)
    section = p.get('section', '')
    if 'series' in p:
        title = escape(p['title'])
        kind, credit = '合集', '奇衡DK · 奇衡涨知识'
        body, back = p['body'], p['back']
        version = sha256((OUT/'assets/wechat.css').read_bytes()).hexdigest()[:12]
        tools += f'<link rel="stylesheet" href="/assets/wechat.css?v={version}">\n'
        header = (f'<div class="source"><p>奇衡DK · 奇衡涨知识 · '
                  f'<time datetime="{p["date"]}T{p["time"]}:00+08:00">{p["date"]} {p["time"]}</time><br>'
                  f'<a href="/handouts/#course-{p["number"]}-wechat">《{escape(p["series"])}》公众号增补</a> · '
                  f'<a class="origin" href="{escape(p["origin"])}" target="_blank" '
                  'rel="noopener noreferrer">微信原文 ↗</a></p></div>')
    elif 'source' in p:
        body = p['body']
        title = ''.join(f'<span>{escape(part)}</span>' for part in p['parts'])
        kind = '讲义'
        header = f'<div class="source">{p["source"]}</div>'
        author, *guests = p['contributors'] or ['奇衡DK-CAPITAL']
        credit = ('主讲人：' if 'toutiao.com/' in p['video'] else 'B 站 UP 主：') + escape(author)
        if guests:
            credit += f' · 参演：{escape("、".join(guests))}'
        back = p['back']
    else:
        body = post_body(p['body'])
        title = escape(p['title'])
        kind = '文章'
        header = meta(p, author=True)
        credit = f'Hank · {p["day"]:%Y.%m.%d}'
        back = '<a href="/archive/">← 文章归档</a>'
    page(p['url'],p['title'],p['intro'], f'''<div class="progress" aria-hidden="true"></div>
<main class="wrap" id="main">
  <article class="{'handout' if section else 'post'}">
    <header class="headline">
      <h1>{title}</h1>
      {header}
    </header>
    <div class="reading">
      <aside><nav aria-label="正文目录"><b>{kind}目录</b>{links}<a href="#top">回到顶部 ↑</a></nav></aside>
      <div class="prose">
        <details id="reading-toc"><summary>{kind}目录</summary>{links}</details>
        {body}
        <div class="end"><img src="/assets/mark.svg" width="36" height="33" alt=""><span>{credit}</span></div>
        <div class="postnav">{back}<button type="button" id="copy" hidden aria-live="polite">复制{kind}链接</button></div>
      </div>
    </div>
  </article>
</main>''', active=section,
         cover='' if section else cover_for(p),
         assets=(search_assets if section else '') + tools, version_journal=True)


def catalogue_assets(lessons, filename, search_assets):
    index = {p['slug']: p['passages'] for p in lessons}
    data = json.dumps(index, ensure_ascii=False, separators=(',', ':'), sort_keys=True)
    (OUT/'assets'/filename).write_text('window.qhPassages=' + data + ';\n')
    return search_assets + asset_pair('qiheng', data)


def course_indexes(q_courses, search_assets):
    description = f'奇衡投资体系，收录投资日历、涨知识、{catalogue.layout} 系列课程和《国债的历史》，支持按标题和正文搜索讲义。'
    page('/handouts/', '奇衡', description, catalogue.qiheng(QIHENG, q_courses),
         '奇衡', assets=catalogue_assets(q_courses, 'passages.js', search_assets))

    # Keep credentials off Pages even if the login module fails to load.
    auth = OUT/'assets'
    version = sha256(b''.join(path.read_bytes() for path in sorted(auth.iterdir())
        if path.suffix in ('.js', '.css') and (path.name.startswith('private') or path.name == 'notebook.css'))).hexdigest()[:12]
    assets = f"""<meta name="robots" content="noindex">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self' blob:; base-uri 'none'; object-src 'none'; form-action 'none'; connect-src https://mscglxihnbwirvwhrcxn.supabase.co; img-src 'self' blob:; style-src 'self' 'unsafe-inline'">
<link rel="stylesheet" href="/assets/qiheng.css">
<link rel="stylesheet" href="/assets/search.css">
<link rel="stylesheet" href="/assets/private-reader.css?v={version}">
<link rel="stylesheet" href="/assets/private-access.css?v={version}">
<link rel="stylesheet" href="/assets/private-auth.css?v={version}">
<link rel="stylesheet" href="/assets/private-study.css?v={version}">
<link rel="stylesheet" href="/assets/private-series.css?v={version}">
<link rel="stylesheet" href="/assets/notebook.css?v={version}">
{reading_assets()}"""
    page('/private/', PRIVATE_LABEL, '私人学习笔记，仅限获授权的账号阅读。', f'''
<section class="wrap" id="account" aria-label="阅读账号" hidden>
  <span id="identity"></span>
  <button type="button" id="library">我的私藏</button>
  <button type="button" id="registrations" hidden>注册审批</button>
  <button type="button" id="approvals" hidden>阅读审批</button>
  <button type="button" id="users" hidden>用户管理</button>
  <button type="button" id="series-access" hidden>系列授权</button>
  <button type="button" id="manage">我的权限</button>
  <button type="button" id="password">修改密码</button>
  <button type="button" id="logout">退出登录</button>
</section>
<p class="wrap" id="notice" role="status" hidden></p>
<main class="wrap" id="main">
  <section class="feature">
    <div class="lead">
      <h1>{PRIVATE_LABEL}</h1>
      <p>私人学习笔记，仅限获授权的账号阅读。</p>
      <div id="restore-options" hidden>
        <button type="button" id="retry-login">重试自动登录</button>
        <button type="button" id="forget-login">清除此浏览器的登录记录</button>
      </div>
      <form class="private-auth" id="login" method="post">
        <label>邮箱<input type="email" name="email" autocomplete="username" autocapitalize="none" spellcheck="false" required></label>
        <label>密码<input type="password" name="password" autocomplete="current-password" required></label>
        <label class="remember"><input type="checkbox" name="remember" autocomplete="off" checked>记住登录状态（此浏览器 7 天）</label>
        <p hidden class="session-scope">仅当前页面有效，打开其他页面需重新登录。</p>
        <button class="read" type="submit" disabled>登录阅读 {RIGHT}</button>
        <noscript>请启用 JavaScript 后登录。</noscript>
      </form>
      <div id="signup-link">还没有账号？<button type="button" id="open-signup" disabled>申请注册</button></div>
    </div>
    <img class="engraving" src="/assets/private.webp" srcset="/assets/private-840.webp 840w, /assets/private.webp 2172w"
         sizes="(max-width:700px) min(89vw, 420px), 2172px" width="2172" height="724" alt="">
  </section>
</main>
<template id="registration-form">
  <h1>申请注册</h1>
  <p>由站主审核。提交后可用邮箱和密码登录查看进度。注册通过后，私藏原文还需按系列申请阅读权限。</p>
  <form class="private-auth" id="signup" method="post">
    <label>邮箱<input type="email" name="email" autocomplete="username" maxlength="254" autocapitalize="none" spellcheck="false" required></label>
    <label>设置密码<input type="password" name="password" placeholder="至少 12 个字符" autocomplete="new-password" minlength="12" maxlength="72" required></label>
    <label>确认密码<input type="password" name="confirm" autocomplete="new-password" minlength="12" maxlength="72" required></label>
    <label>申请理由<textarea name="reason" rows="3" maxlength="300" placeholder="简要说明来意，勿填写密码等敏感信息" required></textarea></label>
    <div class="gate-actions"><button class="read" type="submit">提交申请 {RIGHT}</button><button type="button" id="back-login">返回登录</button></div>
  </form>
</template>
<template id="registration-state">
  <section class="feature">
    <div class="lead">
      <h1></h1><p></p><p class="review-note" hidden></p>
      <form class="private-auth" id="reapply" hidden>
        <label>补充复核说明<textarea name="reason" rows="4" maxlength="300" required></textarea></label>
        <button type="submit" class="read">提交复核 {RIGHT}</button>
      </form>
      <div class="gate-actions">
        <button type="button" class="read" id="refresh-registration">刷新状态 {RIGHT}</button>
        <a href="/">返回首页</a>
      </div>
    </div>
    <img class="engraving" src="/assets/private.webp" srcset="/assets/private-840.webp 840w, /assets/private.webp 2172w"
         sizes="(max-width:700px) min(89vw, 420px), 2172px" width="2172" height="724" alt="">
  </section>
</template>
<template id="change-password">
  <form class="private-auth" id="change" method="post">
    <h1>修改密码</h1>
    <label>新密码（至少 12 个字符）<input type="password" name="password" autocomplete="new-password" minlength="12" required></label>
    <label>再次输入新密码<input type="password" name="confirm" autocomplete="new-password" minlength="12" required></label>
    <div>
      <button class="read" type="submit">保存密码</button>
      <button type="button" id="cancel">取消</button>
    </div>
  </form>
</template>''', PRIVATE_LABEL, assets=assets)


def archive(posts):
    years = sorted({p['day'].year for p in posts},reverse=True)
    archive = ''.join(f'<section><h2>{year}</h2>' +
                      ''.join(entry(p) for p in posts if p['day'].year == year) +
                      '</section>' for year in years)
    page('/archive/', '原创文章归档', BIO, f'<main class="wrap archive" id="main"><h1>原创文章</h1>{archive}{COURSES}</main>', '归档')


def feed(posts, articles):
    items = []
    for p in posts[:20]:
        when = datetime.combine(p['day'], datetime.min.time(), tzinfo=timezone(timedelta(hours=8)))
        url = BASE+p['url']
        items.append(f'''<item><title>{escape(p['title'])}</title><link>{url}</link>
<guid>{url}</guid><pubDate>{format_datetime(when)}</pubDate>
<description>{escape(p['intro'])}</description></item>''')
    (OUT/'feed.xml').write_text(f'''<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel>
<title>{NAME}</title><link>{BASE}/</link><description>{escape(BIO)}</description><language>zh-CN</language>
<atom:link href="{BASE}/feed.xml" rel="self" type="application/rss+xml"/>
{''.join(items)}
</channel></rss>''')
    paths = ['/', '/handouts/', '/archive/'] + [p['url'] for p in articles]
    (OUT/'sitemap.xml').write_text('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
        ''.join(f'<url><loc>{BASE}{path}</loc></url>' for path in paths) + '</urlset>')


def main():
    # Validate public sources by their layout. Never list private collections here.
    for root, allowed in [(ROOT, {'scripts','docs','handouts','posts','tests','__pycache__'}),
                          (OUT, {'assets','archive','handouts','posts','private'}),
                          (QIHENG.parent, {QIHENG.name}),
                          (QIHENG, {p.name for p in QIHENG.glob('[0-9][0-9].*')})]:
        for path in root.iterdir():
            if path.is_dir() and not path.name.startswith('.') and path.name not in allowed:
                raise ValueError(f'公开目录中存在未登记的目录：{path}')
    for pattern in ('private/*', 'assets/*-passages.js', 'assets/private-*.js'):
        for path in OUT.glob(pattern):
            if path != OUT/'private/index.html' and path.name != '.DS_Store':
                raise ValueError(f'公开目录中存在非公开资源：{path}')
    posts = [read_post(path) for path in POSTS]
    with read_courses(posts) as q_courses:
        articles = posts + q_courses
        public_slugs = {item['slug'] for item in q_courses}
        for folder in (OUT/'assets/handouts').iterdir():
            if folder.is_dir() and folder.name not in public_slugs:
                raise ValueError(f'发现没有对应公开讲义的附件：{folder}')
        if len({p['url'] for p in articles}) != len(articles):
            raise ValueError('文章或讲义网址重复')
        search_assets = asset_pair('search')
        home(posts)
        course_indexes(q_courses, search_assets)
        archive(posts)
        tools = ('<meta http-equiv="Content-Security-Policy" content="form-action \'none\'; base-uri \'none\'; object-src \'none\'; script-src \'self\'">\n'
                 '<meta name="referrer" content="no-referrer">\n' + reading_assets())
        for item in articles:
            article(item, search_assets, tools)
        # Only these public routes may have a guest-readable discussion.
        (OUT/'assets/documents.json').write_text(json.dumps(
            {p['url']:[p['title'],p.get('course')] for p in articles}, ensure_ascii=False, indent=2, sort_keys=True)+'\n')
        feed(posts, articles)
    print(f'构建完成。文章 {len(posts)} 篇，奇衡 {len(q_courses)} 篇。')


if __name__ == '__main__':
    main()
