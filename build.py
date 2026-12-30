"""Render a Markdown journal into the docs/ folder published by GitHub Pages."""
from datetime import date, datetime, timezone, timedelta
from email.utils import format_datetime
from hashlib import sha256
from html import escape
from pathlib import Path
from subprocess import run
import json
import re

import qiheng
import luming
import slides

ROOT = Path(__file__).resolve().parent
OUT = ROOT / 'docs'
GITHUB_USER = 'Hankbbw'
BASE = f'https://{GITHUB_USER.lower()}.github.io'
NAME = 'Hank 的投资笔记'
ABOUT = (
    '我是 Hank，一位金融、商业领域的学生和业余投资人。',
    '这里记录我对金融、商业和投资的思考，仅代表个人观点，不构成投资建议。',
    '投资有风险，入市需谨慎。',
)
BIO = ''.join(ABOUT)
GH = f'https://github.com/{GITHUB_USER}'
RIGHT = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12h19m-7-7 7 7-7 7"/></svg>'
RSS = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="19" r="1.3" fill="currentColor"/><path d="M4 11a9 9 0 0 1 9 9M4 4a16 16 0 0 1 16 16"/></svg>'


def render_text(text):
    html = run(['pandoc', '-f', 'gfm', '-t', 'html5', '--wrap=none'],
               input=text, capture_output=True, text=True, check=True).stdout
    headings = []

    def number(match):
        ident = 'section-' + str(len(headings)+1)
        headings.append((ident, match[1]))
        return f'<h2 id="{ident}">{match[1]}</h2>'

    return re.sub(r'<h2[^>]*>(.*?)</h2>', number, html), headings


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
        html = html.replace('<!-- reserves -->', (ROOT/'reserves.html').read_text())
    return dict(day=day, slug=slug, title=title[2:], intro=intro, tags=tags, body=html,
                minutes=minutes, headings=headings, url=f'/posts/{slug}/')


def handout_body(path, text):
    body, headings = render_text(text)
    prefix = '../docs/assets/handouts/' if path.parent == ROOT/'luming' else slides.PREFIX
    body = body.replace(f'="{prefix}', '="/assets/handouts/')
    for target, src in re.findall(r'<a href="([^"]+)"[^>]*>\s*<img [^>]*?src="([^"]+)"', body):
        if target != src:
            raise ValueError(f'Slide link mismatch in {path}: {target} != {src}')
    first = True

    def check_image(match):
        nonlocal first
        tag, url = match[0], match[1]
        image = OUT / url.lstrip('/')
        if (not url.startswith('/assets/handouts/') or image.suffix != '.webp'
                or '..' in image.parts or not image.is_file()):
            raise ValueError(f'Invalid or missing slide in {path}: {url}')
        loading = 'eager' if first else 'lazy'
        first = False
        if ' loading=' in tag:
            return tag
        return tag.replace(f'src="{url}"', f'src="{url}" loading="{loading}"')

    body = re.sub(r'<img\b[^>]*?\bsrc="([^"]+)"[^>]*>', check_image, body)

    # Linked slide and its replay caption form a single figure.
    body = re.sub(r'<p>(<a href="/assets/handouts/[^"]+"><img [^>]+></a>)</p>\s*'
                  r'<p><em>((?:图 |课件第 ).*?)</em></p>',
                  r'<figure class="slide">\1<figcaption>\2</figcaption></figure>', body)
    if path.parent.name == '10.奇衡涨知识':
        # Keep the original section-N anchors when adding topics within a slide.
        def topic(match):
            ident = f'section-{len(headings) + 1}'
            headings.append((ident, match[1]))
            return f'<h2 id="{ident}">{match[1]}</h2>\n<p id="replay-{ident}">'

        body = re.sub(r'<h3[^>]*>(.*?)</h3>\s*<p>(?=<em><a [^>]+>回看 )', topic, body)
        headings = re.findall(r'<h2 id="(section-\d+)">(.*?)</h2>', body)
        names = [name.strip() for _, name in headings]
        figures = body.count('<figure class="slide">')
        paired = re.findall(r'<h2 id="section-\d+">[^\n]+?</h2>\s*<figure class="slide">', body)
        if (not names or len(set(names)) != len(names) or '<h3' in body
                or any(not name or name.startswith('原课件') for name in names)
                or len(paired) != figures or figures != body.count('<img ')
                or len(names) != len(re.findall(r'>回看 \d+:\d\d</a>', body))):
            raise ValueError(f'{path} 的章节标题、课件与回看链接未逐一对应')
    # Other uninterrupted transcripts use original page changes as the outline.
    elif not headings:
        def page_mark(match):
            ident = f'section-{len(headings) + 1}'
            headings.append((ident, f'原课件　{match[1]}'))
            return match[0].replace('<figure class="slide">', f'<figure class="slide" id="{ident}">', 1)

        body = re.sub(r'<figure class="slide">[^\n]*?回看 (\d+:\d\d)</a></figcaption></figure>',
                      page_mark, body)
    body = re.sub(r'href="([a-z0-9-]+)\.md([#][^"]*)?"', r'href="/handouts/\1/\2"', body)
    return body.replace('href="README.md"', 'href="/handouts/"'), headings


def handout_order(course, title):
    if course == '投资日历':
        return datetime.strptime(title, '%Y 年投资日历').year
    prefix, _, name = title.partition(' · ')
    if not name.strip():
        raise ValueError(f'《{course}》标题缺少“ · 课名”：{title}')
    if course == '奇衡涨知识':
        return datetime.strptime(prefix, '%Y年%m月%d日').date()
    if course == 'AM2025' and re.fullmatch(r'[0-9]+(?:-[0-9]+)?', prefix):
        return tuple(map(int, prefix.split('-')))
    if not prefix.isdecimal():
        raise ValueError(f'《{course}》标题应为“序号 · 课名”：{title}')
    return int(prefix)


def read_handout(path, markdown):
    assert re.fullmatch('[a-z0-9-]+', path.stem), path
    number, course = path.parent.name.split('.', 1)
    title, source, text = markdown.strip().split('\n\n', 2)
    assert title.startswith('# ')
    parts = title[2:].split('<wbr>')
    title = ''.join(parts)
    order = handout_order(course, title)
    video = re.search(r'\((https://www\.(?:bilibili\.com/video/[^)]+|toutiao\.com/video/\d+/))\)', source)
    if not video:
        raise ValueError(f'{path} 的第二段缺少原视频链接')
    body, headings = handout_body(path, text)
    # Reuse the offline edition's previous/next links in the page footer.
    back = f'<a href="/handouts/#course-{number}">← {escape(course)}</a>'
    main, divider, tail = body.rpartition('<hr />')
    if divider and 'href="/handouts/"' in tail:
        body, back = main, tail.strip()
        back = back.replace('href="/handouts/">全部讲义',
                            f'href="/handouts/#course-{number}">{escape(course)}目录')
    for post in posts:
        if f'href="/handouts/{path.stem}/' in post['body']:
            back += f'<a href="{post["url"]}">{escape(post["title"])} ↗</a>'
    # The first published slide-only transcripts numbered paragraphs without headings.
    start = (1 if '<figure' in body else 2) if path.stem.startswith('zhangzhishi-') else None
    body, passages = qiheng.index_body(body, paragraph_start=start)
    contributors = re.findall(r'\[([^\]]+)\]\(https://space\.bilibili\.com/\d+\)', source) if course == '奇衡涨知识' else []
    speakers = '、'.join(contributors) or '奇衡DK-CAPITAL'
    return dict(title=title, parts=parts, source=render_text(source)[0].strip(),
                number=number, slug=path.stem, order=order, passages=passages,
                video=video[1], back=back, contributors=contributors,
                intro=f'{speakers}《{title}》图文讲义，按课程顺序整理口播与课件。',
                body=body, headings=headings, url=f'/handouts/{path.stem}/')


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
                  f'>{label}</a>' for label, url in [('首页','/'),('奇衡','/handouts/'),('陆铭','/luming/'),
                                                   ('归档','/archive/'),('关于','/#about')])
    image = f'<meta property="og:image" content="{BASE}{cover}">' if cover else ''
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
<meta property="og:type" content="{'article' if route.startswith(('/posts/', '/handouts/', '/luming/')) and route.count('/') > 2 else 'website'}">
<meta property="og:description" content="{escape(description)}">
<meta property="og:url" content="{BASE}{route}">
{image}
<link rel="stylesheet" href="/assets/journal.css">
<script src="{journal}" defer></script>
{assets}</head>
<body id="top">
<a class="skip" href="#main">跳到正文</a>
<header class="mast wrap">
  <a href="/" class="brand"><img width="43" height="40" src="/assets/mark.svg" alt="">{NAME}</a>
  <nav aria-label="主导航">{nav}<a class="feed" href="/feed.xml" aria-label="RSS 订阅" title="RSS 订阅">{RSS}</a></nav>
</header>
{content}
<footer class="wrap"><span>© {posts[0]['day'].year} Hank</span><a href="{GH}">GitHub ↗</a><a href="/feed.xml">RSS</a><a href="#top">回到顶部 ↑</a></footer>
</body></html>
''')


def meta(p):
    return (f'<div class="meta"><time datetime="{p["day"]}">{p["day"]:%Y.%m.%d}</time>'
            f'<span>{p["tags"].replace("、"," / ")}</span><span>约 {p["minutes"]} 分钟</span></div>')


def contents(p, base=''):
    return '<ol>' + ''.join(f'<li><a href="{base}#{id}">{title}</a></li>'
                            for id, title in p['headings']) + '</ol>'


def entry(p):
    return (f'<a class="entry" href="{p["url"]}"><time datetime="{p["day"]}">{p["day"]:%m.%d}</time>'
            f'<strong>{escape(p["title"])}</strong><span>{p["tags"]}</span>{RIGHT}</a>')


def cover_for(p):
    asset = f'/assets/{p["slug"]}.webp'
    return asset if (OUT / asset[1:]).exists() else ''


def home(p):
    headline = escape(p['title'])
    about = ''.join(f'<p>{escape(line)}</p>' for line in ABOUT)
    cover = cover_for(p)
    art = f'<img class="engraving" src="{cover}" alt="" width="1536" height="1024" fetchpriority="high">' if cover else ''
    old = ('<section class="previous"><h2>往期文章</h2>' +
           ''.join(map(entry, posts[1:5])) + '</section>') if len(posts)>1 else ''
    page('/', '', BIO, f'''<main class="wrap" id="main">
<section class="feature {'plain' if not cover else ''}">
  <div class="lead">
    <h1><a href="{p['url']}">{headline}</a></h1>
    {meta(p)}
    <p>{escape(p['intro'])}</p>
    <a class="read" href="{p['url']}">阅读全文 {RIGHT}</a>
  </div>
  {art}
</section>
{old}
<div class="below">
  <section class="outline"><h2>本篇目录</h2>{contents(p,p['url'])}</section>
  <section id="about"><h2>关于我</h2>{about}
    <a class="text-link" href="{GH}">@{GITHUB_USER} ↗</a>
  </section>
</div></main>''', '首页', cover)


def article(p):
    links = contents(p)
    section = p.get('section', '奇衡') if 'source' in p else ''
    if 'source' in p:
        title = ''.join(f'<span>{escape(part)}</span>' for part in p['parts'])
        kind = '讲义'
        header = f'<div class="source">{p["source"]}</div>'
        author, *guests = p['contributors'] or ['奇衡DK-CAPITAL']
        credit = ('主讲人：' if section == '陆铭' or 'toutiao.com/' in p['video'] else 'B 站 UP 主：') + escape(author)
        if guests:
            credit += f' · 参演：{escape("、".join(guests))}'
        back = p['back']
    else:
        title = escape(p['title'])
        kind = '文章'
        header = f'{meta(p)}\n      <p>{escape(p["intro"])}</p>'
        credit = f'Hank · {p["day"]:%Y.%m.%d}'
        back = '<a href="/archive/">← 文章归档</a>'
    page(p['url'],p['title'],p['intro'], f'''<div class="progress" aria-hidden="true"></div>
<main class="wrap" id="main">
  <article>
    <header class="headline">
      <h1>{title}</h1>
      {header}
    </header>
    <div class="reading">
      <aside><nav aria-label="正文目录"><b>{kind}目录</b>{links}<a href="#top">回到顶部 ↑</a></nav></aside>
      <div class="prose">
        <details><summary>{kind}目录</summary>{links}</details>
        {p['body']}
        <div class="end"><img src="/assets/mark.svg" width="36" height="33" alt=""><span>{credit}</span></div>
        <div class="postnav">{back}<button type="button" id="copy" hidden aria-live="polite">复制{kind}链接</button></div>
      </div>
    </div>
  </article>
</main>''', active=section,
         cover='/assets/luming.webp' if section == '陆铭' else ('' if section else cover_for(p)),
         assets=search_assets if section else '', version_journal=p.get('number') == '10' or section == '陆铭')


def catalogue_assets(lessons, filename):
    index = {p['slug']: p['passages'] for p in lessons}
    data = json.dumps(index, ensure_ascii=False, separators=(',', ':'), sort_keys=True)
    (OUT/'assets'/filename).write_text('window.qhPassages=' + data + ';\n')
    return search_assets + asset_pair('qiheng', data)


def handout_index():
    description = f'奇衡投资体系，收录投资日历、涨知识、{qiheng.layout} 系列课程和《国债的历史》，支持按标题和正文搜索讲义。'
    page('/handouts/', '奇衡', description, qiheng.overview(ROOT/'handouts', handouts),
         '奇衡', assets=catalogue_assets(handouts, 'passages.js'))


def luming_index():
    css = sha256((OUT/'assets/luming.css').read_bytes()).hexdigest()[:12]
    assets = catalogue_assets(lu_lessons, 'luming-passages.js')
    page('/luming/', '陆铭 · ' + luming.title, luming.description,
         luming.overview(lu_lessons), '陆铭', '/assets/luming.webp',
         assets + f'<link rel="stylesheet" href="/assets/luming.css?v={css}">\n')


def archive():
    years = sorted({p['day'].year for p in posts},reverse=True)
    archive = ''.join(f'<section><h2>{year}</h2>' +
                      ''.join(entry(p) for p in posts if p['day'].year == year) +
                      '</section>' for year in years)
    page('/archive/', '文章归档', BIO, f'<main class="wrap archive" id="main"><h1>文章归档</h1>{archive}</main>', '归档')


def feed():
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
    paths = ['/', '/handouts/', '/luming/', '/archive/'] + [p['url'] for p in posts + handouts + lu_lessons]
    (OUT/'sitemap.xml').write_text('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
        ''.join(f'<url><loc>{BASE}{path}</loc></url>' for path in paths) + '</urlset>')


posts = [read_post(f) for f in sorted((ROOT/'posts').glob('*.md'), reverse=True)]
lu_lessons = luming.read(ROOT/'luming', handout_body)
texts = {f: f.read_text() for f in sorted((ROOT/'handouts').glob('[0-9][0-9].*/*.md'))
         if f.name != 'README.md'}
edits, sources = slides.prepare(ROOT, texts)
handouts = [read_handout(path, text) for path, text in texts.items()]
assert len({p['slug'] for p in posts}) == len(posts), 'Duplicate post slug'
assert len({p['url'] for p in handouts}) == len(handouts), 'Duplicate handout slug'
search_assets = asset_pair('search')
home(posts[0])
handout_index()
luming_index()
archive()
for post in posts + handouts + lu_lessons:
    article(post)
feed()
slides.finish(edits, sources)
