"""奇衡和陆铭的课程目录，共用检索控件、图标和视频与讲义链接。"""
from html import escape
import json


QIHENG_GROUPS = [('交易方法', ['01', '02', '03', '04']), ('金融史', ['05']), ('进阶专题', ['06', '07', '08', '09'])]
layout = ' + '.join(str(len(keys)) for _, keys in QIHENG_GROUPS)
QIHENG_DESCRIPTIONS = {
    '01': '跟着利弗莫尔找领头羊，判断在哪个关键点进场。',
    '02': '从美元周期到趋势线，辨别行情里的信号与干扰。',
    '03': '把一笔短线交易拆开，逐一看方向、位置和仓位。',
    '04': '买入时能承受多少损失？有了盈利，又该怎样退出？',
    '05': '从华尔街早期的证券交易讲起，沿着铁路、银行和股市危机读美国金融史。',
    '06': '跟着彼得·林奇逛商店、看工厂，追问一家生意靠什么长大。',
    '07': '从约翰·聂夫的选股经历，看怎样在冷门行业里辨别价值。',
    '08': '从索普的赌桌到塔勒布的非对称风险，讨论连续选择中的得与失。',
    '09': '从一台便士秤出发，看生意人去哪里找顾客，如何把货卖出去。',
    '00': '从元旦翻到年末，看看奇衡每年都在日历上圈出了哪些日子。',
    '10': '一天在涨知识，一辈子都在涨知识。',
    '11': '奇衡 DK 读书会，每课学点金融史。',
}

LUMING_SPEAKER = '陆铭教授'
LUMING_TITLE = '穿越周期：中国经济的治理、结构与增长'
LUMING_DESCRIPTION = f'陆铭《{LUMING_TITLE}》，按宏观经济与治理、结构转型、城市与就业三个主题收录导语和 20 讲。'
LUMING_GROUPS = [('宏观经济与治理', 1, 5), ('结构转型', 6, 15), ('城市与就业', 16, 20)]


def svg(path, cls=''):
    return f'<svg class="{cls}" viewBox="0 0 24 24" aria-hidden="true">{path}</svg>'


arrow = svg('<path d="M3 12h17m-6-6 6 6-6 6"/>', 'arrow')
external = svg('<path d="M5 19 19 5M6 5h13v13"/>', 'arrow')
book = svg('<path d="M2 5q5-2 10 1 5-3 10-1v14q-5-2-10 1-5-3-10-1zM12 6v14"/>')
play = svg('<circle cx="12" cy="12" r="9.5"/><path d="m10 8 6 4-6 4z" fill="currentColor" stroke-width=".7"/>')
search = svg('<circle cx="10.5" cy="10.5" r="7.5"/><path d="m16 16 5 5"/>')
calendar = '''<svg viewBox="0 0 54 54" aria-hidden="true" class="symbol">
  <rect x="5" y="10" width="43" height="38" rx="4"/><path d="M5 21h43M15 5v10M38 5v10"/>
  <path class="tint" d="M13 29h3m9 0h3m9 0h3m-27 9h3m9 0h3m9 0h3" stroke-width="3.6"/>
</svg>'''
light = '''<svg viewBox="0 0 54 54" aria-hidden="true" class="symbol">
  <path d="M21 40c0-7-7-8-7-17a13 13 0 0 1 26 0c0 9-7 10-7 17Zm0 5h12m-9 5h6M27 39V27m-5-5 5 5 5-5"/>
  <path class="tint" d="M27 1v4M11 7l3 3m-12 9 5 1m-3 14 5-2M43 7l-3 3m12 9-5 1m3 14-5-2" stroke-width="2.6"/>
</svg>'''


search_results = '''    <section class="results" hidden aria-label="搜索结果">
      <div class="result-summary">
        <div class="filters" role="group" aria-label="筛选搜索结果">
          <button type="button" data-scope="all" aria-pressed="true">全部</button>
          <button type="button" data-scope="titles" aria-pressed="false">标题 <span></span></button>
          <button type="button" data-scope="body" aria-pressed="false">正文 <span></span></button>
        </div>
        <button type="button" id="clear">清除搜索</button>
      </div>
      <p role="status"></p>
      <div id="matches"></div>
      <button type="button" id="more" hidden>显示更多结果</button>
    </section>'''


def _finder(prompt):
    return (f'<label class="finder" hidden>{search}<input type="search" id="find" '
            f'aria-label="{prompt}" placeholder="{prompt}" autocomplete="off" '
            'enterkeyhint="search"><kbd>/</kbd></label>')


def _lesson(number, name, handout, video, *, grouped=False, duration=None):
    name = escape(name)
    source = f'href="{escape(video)}" target="_blank" rel="noopener"'
    title = f'href="{escape(handout)}"' if handout else source
    platform = '头条视频' if 'toutiao.com/' in video else 'B站视频'
    watch = f'<a class="video" {source} aria-label="{platform} · {name}">{play}{platform}</a>'
    read = f'<a class="handout" {title} aria-label="图文讲义 · {name}">{book}图文讲义</a>' if handout else ''
    label = escape(number)
    if duration is not None:
        minutes, seconds = divmod(duration, 60)
        label = '导语' if number == '00' else label
        return f'''<div class="lesson" id="lesson-{number}">
      <i>{label}</i><a class="lesson-title" {title}>{name}</a>
      <div class="lesson-links"><time datetime="PT{minutes}M{seconds}S">{minutes:02}:{seconds:02}</time>
        {watch}
        {read}
      </div></div>'''
    if grouped:
        year, day = label.split('年', 1)
        label = f'<span class="date-year">{year}年</span>{day}'
    return f'''<div class="lesson">
              <i>{label}</i><a class="lesson-title" {title}>{name}</a>
              <div class="lesson-links">{watch}{read}</div></div>'''


def qiheng(folder, handouts):
    names = {d.name[:2]: d.name[3:] for d in folder.glob('[0-9][0-9].*') if d.is_dir()}
    names['10'] = '涨知识'
    names = {key: escape(name) for key, name in names.items()}
    lessons = {}
    courses = {}
    for item in handouts:
        courses.setdefault(item['number'], []).append(item)
    for key, items in courses.items():
        rows = []
        for item in sorted(items, key=lambda p: p['order'], reverse=key in ('00', '10')):
            number, _, title = item['title'].partition(' · ')
            if key == '00':
                number, title = number[:4], number
            rows.append((number, title, item['url'], item['video']))
        lessons[key] = rows

    # Series with no handouts can still be browsed by original video number.
    videos = json.loads((folder/'videos.json').read_text())
    for key, items in videos.items():
        if key not in lessons:
            lessons[key] = [(v['number'], v['title'], None, f'https://www.bilibili.com/video/{v["bvid"]}/')
                            for v in items]

    def lesson_count(key):
        # The two perspectives of a split lesson share a course number.
        return len({row[0].split()[0] for row in lessons[key]})

    def count(key):
        n = lesson_count(key)
        return f'{n} ' + {'00':'期', '10':'篇'}.get(key, '课')

    def tile(key):
        title = f'<i>{key}</i><strong>{names[key]}</strong>'
        media = key not in courses
        kind = '原课视频' if media else '图文讲义'
        meta = f'<span class="length" title="{kind}">{play if media else book}{count(key)}</span>'
        if key == '05':
            title = f'<img src="/assets/exchange.webp" alt="" width="1008" height="336"><span>{title}</span>'
        return f'''<a class="volume" href="#course-{key}" aria-label="{key} {names[key]}，{count(key)}，{kind}">
            {title}<span class="trail">{meta}{arrow}</span></a>'''

    def group(name, keys):
        return f'''<section class="part" id="part-{keys[0]}">
          <h2><em>{len(keys)}</em>{name}</h2>
          <div>{''.join(map(tile, keys))}</div>
        </section>'''

    def by_year(items):
        years = {}
        for row in items:
            years.setdefault(row[0].split('年', 1)[0], []).append(row)
        links, sections = [], []
        for year, entries in years.items():
            anchor = f'course-10-{year}'
            size = f'{len(entries)} 篇'
            links.append(f'<a href="#{anchor}" aria-label="{year} 年，{size}">{year}<span>{size}</span></a>')
            content = ''.join(_lesson(*row, grouped=True) for row in entries)
            sections.append(f'''<section class="lesson-year" id="{anchor}" aria-labelledby="{anchor}-title">
              <h2 id="{anchor}-title" tabindex="-1">{year} 年<span>{size}</span></h2>
              {content}</section>''')
        return f'<nav class="year-index" aria-label="按年份浏览">{"".join(links)}</nav>', ''.join(sections)

    def detail(key, group_name):
        media = key not in courses
        kind = 'B 站原课' if media else '图文讲义'
        if len(lessons[key]) != lesson_count(key):
            kind = str(len(lessons[key])) + (' 个原视频' if media else ' 篇图文讲义')
        note = {'08':'7 节正课，4 节补充课', '09':'沿用原片编号，从 01 跳至 03',
                '11':'若头条从头播放，请按课件下方的分秒定位。'}.get(key, '')
        year_index = ''
        if key == '10':
            year_index, rows = by_year(lessons[key])
        else:
            rows = ''.join(_lesson(*row) for row in lessons[key])
        hint = f'<p class="note">{note}</p>' if note else ''
        return f'''<section class="directory" id="course-{key}" data-name="{names[key]}" data-part="{group_name}">
          <div class="breadcrumb"><a href="#top">{arrow}奇衡总览</a><span>{group_name}</span></div>
          <div class="intro">
            <h1 tabindex="-1">{names[key]}</h1>
            <div class="format">{play if media else book}{count(key)} · {kind}</div>
            <p>{QIHENG_DESCRIPTIONS[key]}</p>{hint}{year_index}
          </div>
          <div class="lessons">{rows}</div>
        </section>'''

    jumps = '<b aria-hidden="true">+</b>'.join(f'<a href="#part-{keys[0]}"><em>{len(keys)}</em>{name}</a>' for name, keys in QIHENG_GROUPS)
    years = ''.join(f'<a href="{url}" aria-label="{escape(name)}">{number}</a>' for number, name, url, _ in lessons['00'])
    day, title, url, _ = lessons['10'][0]
    day = day.replace('年','.').replace('月','.').strip('日')
    directories = ''.join(detail(key, name) for name, keys in QIHENG_GROUPS for key in keys)
    return f'''<main class="wrap qh" id="main">
  <div class="overview">
    <header class="front">
      <div class="opening">
        <h1>奇衡投资体系</h1>
        <p>B 站 UP 主：<a href="https://space.bilibili.com/473168952" target="_blank" rel="noopener">奇衡DK-CAPITAL {external}</a></p>
        {_finder('搜索课程、标题或讲义正文')}
      </div>
      <img src="/assets/qiheng.webp" width="2172" height="724" alt="" fetchpriority="high">
    </header>
    <div class="shelves">
      <div class="extras">
        <section>{calendar}<div><h2><a href="#course-00">投资日历{arrow}</a></h2><div class="years">{years}</div></div></section>
        <section>{light}<div><h2><a href="#course-10">涨知识{arrow}</a></h2><a class="newest" href="{url}"><time>{day}</time>{escape(title)}</a></div></section>
      </div>
      <nav class="jump" aria-label="{layout} 课程导航">{jumps}</nav>
      <section class="series" id="series" aria-label="{layout} 课程体系">
        {''.join(group(*g) for g in QIHENG_GROUPS)}
      </section>
      <section class="supplement">
        <h2>{names['11']}</h2>
        <img src="/assets/bonds.webp" width="1008" height="336" alt="">
        <div class="trail">
          <a class="length video" href="https://www.toutiao.com/c/user/token/MS4wLjABAAAAHnbnLNumeQOXryF7x5TLBiVJf5RJAQvzGqWzFi1qKjo/?tab=video" target="_blank" rel="noopener"
             aria-label="课程视频，{names['11']}，在今日头条打开" title="奇衡的头条视频">{play}课程视频</a>
          <a class="length handout" href="#course-11" aria-label="{count('11')}，{names['11']}图文讲义" title="图文讲义">{book}{count('11')}{arrow}</a>
        </div>
      </section>
    </div>
{search_results}
  </div>
  {detail('00', '年度专题')}{detail('10', '专题讲义')}{directories}{detail('11', '金融史')}
</main>'''


def luming(rows):
    def lesson(row):
        return _lesson(row['number'], row['name'], row['url'], row['video'], duration=row['duration'])

    minutes = sum(r['duration'] for r in rows) // 60
    menu, chapters = [], []
    for part, first, last in LUMING_GROUPS:
        key = f'part-{first:02}'
        menu.append(f'<a href="#{key}">{part}<span>{first:02} – {last:02}</span></a>')
        items = ''.join(lesson(r) for r in rows[first:last+1])
        chapters.append(f'<section id="{key}" class="lm-group"><h2>{part}</h2>{items}</section>')
    return f'''<main class="wrap qh lm" id="main">
  <header class="front">
    <div class="opening">
      <h1>穿越周期</h1>
      <p>中国经济的治理、结构与增长</p>
      {_finder('搜索标题或讲义正文')}
    </div>
    <img src="/assets/luming.webp" width="2172" height="724" alt="摊开的书页上，高铁从江南水乡驶向上海" fetchpriority="high">
  </header>
  <div class="shelves lm-body" data-index="luming-passages.js" data-name="穿越周期" data-part="陆铭">
    <section class="intro">
      <h2>课程目录</h2>
      <p>{LUMING_SPEAKER} 主讲　·　导语及 {len(rows)-1} 讲</p>
      <p class="lm-time">{minutes//60} 小时 {minutes%60} 分</p>
      <nav class="year-index" aria-label="课程分组">{''.join(menu)}</nav>
    </section>
    <div class="lm-list">
      {lesson(rows[0])}
      {''.join(chapters)}
    </div>
  </div>
  <template id="result-icon">{arrow}</template>
  {search_results}
</main>'''
