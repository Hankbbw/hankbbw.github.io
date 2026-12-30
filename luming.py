"""陆铭《穿越周期》的分讲目录，与奇衡共用页眉、刊头、搜索框和课程行。"""
from html import escape
import json
import re

import qiheng

title = '穿越周期：中国经济的治理、结构与增长'
description = f'陆铭《{title}》，按宏观经济与治理、结构转型、城市与就业三个主题收录导语和 20 讲。'
groups = [('宏观经济与治理', 1, 5), ('结构转型', 6, 15), ('城市与就业', 16, 20)]


def lesson(row):
    n = row['number']
    name = escape(row['name'])
    label = '导语' if n == '00' else n
    minutes, seconds = divmod(row['duration'], 60)
    source = f'href="{row["video"]}" target="_blank" rel="noopener"'
    return f'''<div class="lesson" id="lesson-{n}">
      <i>{label}</i><a class="lesson-title" href="{row['url']}">{name}</a>
      <div class="lesson-links"><time datetime="PT{minutes}M{seconds}S">{minutes:02}:{seconds:02}</time>
        <a class="video" {source} aria-label="B站视频 · {name}">{qiheng.play}B站视频</a>
        <a class="handout" href="{row['url']}" aria-label="图文讲义 · {name}">{qiheng.book}图文讲义</a>
      </div></div>'''


def read(folder, render):
    rows = json.loads((folder/'lessons.json').read_text())
    if ([r['number'] for r in rows] != [f'{i:02}' for i in range(groups[-1][2]+1)]
            or len({r['url'] for r in rows}) != len(rows)
            or not all(re.fullmatch(r'https://www\.bilibili\.com/cheese/play/ep\d+', r['url']) for r in rows)):
        raise ValueError('陆铭课程编号或原课地址有误')
    for i, row in enumerate(rows):
        n = row['number']
        path = folder/f'{n}.md'
        heading, source, markdown = path.read_text().strip().split('\n\n', 2)
        name = ('导语' if n == '00' else n) + ' · ' + row['title']
        if heading != '# ' + name or row['url'] not in source:
            raise ValueError(f'{path} 的标题或来源与目录不一致')
        body, headings = render(path, markdown)
        body = re.sub(r'<p><a href="(https://www\.bilibili\.com/cheese/play/ep\d+\?t=\d+)">(\d+:\d+)</a>',
                      r'<p><a class="lm-clock" href="\1">\2</a>', body)
        links = re.findall(r'href="(https?://[^"]+)"', body)
        if not all(url.startswith(row['url']+'?t=') and 0 <= int(url.split('=')[-1]) < row['duration']
                   for url in links) or len(links) != body.count('<p>') + body.count('<figure'):
            raise ValueError(f'{path} 的段落或课件缺少正确的回看链接')
        body = body.replace('<a ', '<a target="_blank" rel="noopener" ')
        body, passages = qiheng.index_body(body)
        back = [f'<a href="/luming/#lesson-{n}">课程目录</a>']
        if i:
            previous = '导语' if i == 1 else '上一讲'
            back.insert(0, f'<a href="/luming/{i-1:02}/">← {previous}</a>')
        if i+1 < len(rows):
            back.append(f'<a href="/luming/{i+1:02}/">下一讲 →</a>')
        m, s = divmod(row['duration'], 60)
        credit = (f'<p>陆铭 · <a href="/luming/">穿越周期</a> · '
                  f'<a href="{row["url"]}" target="_blank" rel="noopener">B 站原课 {m:02}:{s:02}</a></p>')
        row.update(slug=n, url=f'/luming/{n}/', video=row['url'], name=row['title'], title=name,
                   parts=re.split(r'(?<=，)', name), contributors=['陆铭'], section='陆铭',
                   intro=f'陆铭《{title}》图文讲义，{name}', body=body, headings=headings,
                   passages=passages, back=''.join(back), source=credit)
    return rows


def overview(rows):
    minutes = sum(r['duration'] for r in rows) // 60
    menu, chapters = [], []
    for part, first, last in groups:
        key = f'part-{first:02}'
        menu.append(f'<a href="#{key}">{part}<span>{first:02} – {last:02}</span></a>')
        items = ''.join(lesson(r) for r in rows[first:last+1])
        chapters.append(f'<section id="{key}" class="lm-group"><h2>{part}</h2>{items}</section>')
    return f'''<main class="wrap qh lm" id="main">
  <header class="front">
    <div class="opening">
      <h1>穿越周期</h1>
      <p>中国经济的治理、结构与增长</p>
      <label class="finder" hidden>{qiheng.search}<input type="search" id="find" aria-label="搜索标题或讲义正文" placeholder="搜索标题或讲义正文" autocomplete="off" enterkeyhint="search"><kbd>/</kbd></label>
    </div>
    <img src="/assets/luming.webp" width="2172" height="724" alt="摊开的书页上，高铁从江南水乡驶向上海" fetchpriority="high">
  </header>
  <div class="shelves lm-body" data-index="luming-passages.js" data-name="穿越周期" data-part="陆铭">
    <section class="intro">
      <h2>课程目录</h2>
      <p>陆铭 主讲　·　导语及 {len(rows)-1} 讲</p>
      <p class="lm-time">{minutes//60} 小时 {minutes%60} 分</p>
      <nav class="year-index" aria-label="课程分组">{''.join(menu)}</nav>
    </section>
    <div class="lm-list">
      {lesson(rows[0])}
      {''.join(chapters)}
    </div>
  </div>
  <template id="result-icon">{qiheng.arrow}</template>
  {qiheng.search_results}
</main>'''
