"""Shared Markdown, slide import, and passage indexing for public course notes."""
from contextlib import contextmanager
from datetime import datetime
from hashlib import sha256
from html import escape, unescape
from os.path import relpath
from pathlib import Path
from subprocess import PIPE, run
from tempfile import NamedTemporaryFile
import json
import re

import catalogue

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'docs'
ASSETS = OUT / 'assets/handouts'
QIHENG = ROOT / 'handouts' / '奇衡DK-Capital'
SLIDE_TITLES = {name: title for file in sorted(Path(__file__).with_name('slide-titles').glob('*.json'))
                for name, title in json.loads(file.read_text()).items()}
NUMBER_ONLY = re.compile(r'(?:第\s*\d+\s*课(?:（[上下]）)?图\s*\d+|\d{4}\s*年课件\s*\d+)(?:\s*原课件)?')


def webp_size(image):
    """Read the canvas from a WebP header without decoding the slide."""
    with image.open('rb') as stream:
        header = stream.read(30)
    if header[:4] == b'RIFF' and header[8:12] == b'WEBP':
        chunk = header[12:16]
        if chunk == b'VP8 ' and len(header) >= 30 and header[23:26] == b'\x9d\x01\x2a':
            width = int.from_bytes(header[26:28], 'little') & 0x3fff
            height = int.from_bytes(header[28:30], 'little') & 0x3fff
            if width and height:
                return width, height
        if chunk == b'VP8L' and len(header) >= 25 and header[20] == 0x2f:
            bits = int.from_bytes(header[21:25], 'little')
            return (bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1
        if chunk == b'VP8X' and len(header) >= 30:
            return int.from_bytes(header[24:27], 'little') + 1, int.from_bytes(header[27:30], 'little') + 1
    raise ValueError(f'Invalid WebP header: {image}')


def slide_prefix(path):
    return Path(relpath(ASSETS, path.parent)).as_posix() + '/'


STAGED = re.compile(r'(?:(?<=\]\()|(?<=src=")|(?<=href="))'
                    r'(images/[-\w./]+\.(?:jpe?g|png))(?=[)"])', re.I)


def prepare(texts):
    """Resolve new slides before rendering. Keep the inputs until the build succeeds."""
    folders = {path.parent for path in texts}
    incoming = {p for folder in folders for p in folder.glob('images/**/*')
                if p.is_file() and not p.name.startswith('.')}
    if not incoming:
        return {}, {}

    # Only index existing images on import. Ordinary builds never re-encode them.
    known = {sha256(p.read_bytes()).digest(): p for p in ASSETS.rglob('*.webp')}
    converted = {}
    sources = {}
    edits = {}

    def encode(match):
        rel = Path(match[1]).relative_to('images')
        src = path.parent/'images'/rel
        if ('..' in rel.parts or src not in incoming or src.is_symlink()
                or not src.resolve().is_relative_to(path.parent.resolve())):
            raise ValueError(f'Invalid slide in {path}: {src}')
        if path.suffix == '.html' and src not in converted:
            raise ValueError(f'Offline slide missing from the handout: {src}')
        if src not in converted:
            sources[src] = src.stat().st_mtime_ns
            data = run(['cwebp', '-quiet', '-m', '6', '-sharp_yuv', '-q', '85',
                        src, '-o', '-'], stdout=PIPE, check=True).stdout
            digest = sha256(data).digest()
            if digest not in known:
                dest = ASSETS/path.stem/rel.with_suffix('.webp')
                dest.parent.mkdir(parents=True, exist_ok=True)
                with dest.open('xb') as f:
                    f.write(data)
                known[digest] = dest
            converted[src] = slide_prefix(path) + known[digest].relative_to(ASSETS).as_posix()
        return converted[src]

    # Offline collections (such as the investment calendar) share the lecture's images.
    documents = dict(texts)
    for folder in folders:
        for page in folder.glob('*.html'):
            documents[page] = page.read_text()
    for path, text in documents.items():
        updated = STAGED.sub(encode, text)
        if updated != text:
            edits[path] = (text, updated)
            if path in texts:
                texts[path] = updated
    unused = incoming - converted.keys()
    if unused:
        raise ValueError(f'Unreferenced or unsupported staged slide: {min(unused)}')
    return edits, sources


def finish(edits, sources):
    for src, stamp in sources.items():
        if src.stat().st_mtime_ns != stamp:
            raise ValueError(f'Slide changed during build: {src}')
    for path, (original, _) in edits.items():
        if path.read_text() != original:
            raise ValueError(f'Handout changed during build: {path}')
    for path, (_, text) in edits.items():
        with NamedTemporaryFile('w', dir=path.parent, delete=False) as temp:
            temp.write(text)
        replacement = Path(temp.name)
        replacement.chmod(path.stat().st_mode)
        replacement.replace(path)
    for src in sources:
        src.unlink()


def render_text(text):
    html = run(['pandoc', '-f', 'gfm', '-t', 'html5', '--wrap=none'],
               input=text, capture_output=True, text=True, check=True).stdout
    headings = []

    def number(match):
        ident = 'section-' + str(len(headings)+1)
        headings.append((ident, match[1]))
        return f'<h2 id="{ident}">{match[1]}</h2>'

    return re.sub(r'<h2[^>]*>(.*?)</h2>', number, html), headings


def index_body(body, paragraph_start=None):
    """Number visible text blocks before adding the outline, credit and footer."""
    passages = []

    def anchor(match):
        nonlocal paragraph_start
        tag, existing, content = match.groups()
        text = unescape(re.sub(r'<[^>]+>', '', content))
        if not text.strip() or text == '回主线剧情':
            return match[0]
        if not existing and paragraph_start is not None:
            ident = f'p-{paragraph_start}'
            paragraph_start += 1
        else:
            ident = existing or f'p-{len(passages) + 1}'
        passages.append((ident, text))
        return f'<{tag} id="{ident}">{content}</{tag}>'

    body = re.sub(r'<(h2|p|li)(?: id="([^"]+)")?>(.*?)</\1>', anchor, body, flags=re.S)
    return body, passages


def handout_body(path, text):
    body, headings = render_text(text)
    body = body.replace(f'="{slide_prefix(path)}', '="/assets/handouts/')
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
        width, height = webp_size(image)
        tag = re.sub(r' (?:width|height)="[^"]*"', '', tag)
        attrs = f'width="{width}" height="{height}"'
        if ' loading=' not in tag:
            attrs += f' loading="{loading}"'
        # Prefer the author's own caption whenever one is supplied.
        alt = re.search(r' alt="([^"]*)"', tag)
        title = SLIDE_TITLES.get(image.relative_to(ASSETS).as_posix())
        if title and alt and NUMBER_ONLY.fullmatch(alt[1]):
            tag = tag[:alt.start(1)] + escape(title) + tag[alt.end(1):]
        return tag.replace(f'src="{url}"', f'src="{url}" {attrs}')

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
            alt = re.search(r' alt="([^"]+)"', match[0])
            title = alt[1] if alt and not NUMBER_ONLY.fullmatch(alt[1]) else f'图 {len(headings) + 1:02}'
            headings.append((ident, f'{title}　{match[1]}'))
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


def read_qiheng(path, markdown, posts):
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
    body, passages = index_body(body, paragraph_start=start)
    contributors = re.findall(r'\[([^\]]+)\]\(https://space\.bilibili\.com/\d+\)', source) if course == '奇衡涨知识' else []
    speakers = '、'.join(contributors) or '奇衡DK-CAPITAL'
    return dict(title=title, parts=parts, section='奇衡', source=render_text(source)[0].strip(),
                number=number, course=course, slug=path.stem, order=order, passages=passages,
                video=video[1], back=back, contributors=contributors,
                intro=f'{speakers}《{title}》图文讲义，按课程顺序整理口播与课件。',
                body=body, headings=headings, url=f'/handouts/{path.stem}/')


def read_wechat():
    """Keep each article in its parent course without assigning it a lesson number."""
    for number, collection in json.loads((QIHENG/'wechat.json').read_text()).items():
        folder, = QIHENG.glob(f'{number}.*')
        course = folder.name[3:]
        series = collection['series']
        articles = collection['articles']
        directory = f'/handouts/#course-{number}-wechat'
        for i, item in enumerate(articles):
            slug = item['slug']
            if not re.fullmatch('[a-z0-9-]+', slug) or not item['url'].startswith('https://mp.weixin.qq.com/s?'):
                raise ValueError(f'请核对公众号文章地址：{slug}')
            text = (folder/'wechat'/f'{slug}.html').read_text()
            for image in re.findall(r'<img src="([^"]+)"', text):
                if not image.startswith(f'/assets/handouts/{slug}/') or not (OUT/image[1:]).is_file():
                    raise ValueError(f'{slug} 配图缺失：{image}')
            body, passages = index_body(text)
            title = f'{i + 1}、{item["title"]}'
            links = []
            for j, entry in enumerate(articles):
                current = ' aria-current="page"' if i == j else ''
                links.append(f'<a href="/handouts/{entry["slug"]}/"{current}>'
                             f'{j + 1}、{escape(entry["title"])}</a>')
            back = f'<a href="{directory}">返回《{escape(series)}》增补目录</a>'
            if i:
                back = f'<a href="/handouts/{articles[i-1]["slug"]}/">← 上一篇</a>' + back
            if i + 1 < len(articles):
                back += f'<a href="/handouts/{articles[i+1]["slug"]}/">下一篇 →</a>'
            yield dict(section='奇衡', course=course, number=number, series=series,
                       title=title, slug=slug, url=f'/handouts/{slug}/', origin=item['url'],
                       date=item['date'], time=item['time'], back=back, body=body, passages=passages,
                       intro=f'奇衡DK · 奇衡涨知识《{series}》公众号增补 · {item["date"]}',
                       series_links='<div class="series-links">' + ''.join(links) + '</div>')


@contextmanager
def read_courses(posts):
    """Only finalize staged images after every page has been rendered."""
    if not QIHENG.is_dir():
        raise FileNotFoundError('讲义目录缺失，请检查 handouts 下的讲者和课程名称')
    q_files = [p for p in sorted(QIHENG.glob('[0-9][0-9].*/*.md')) if p.name != 'README.md']
    texts = {p: p.read_text() for p in q_files}
    edits, sources = prepare(texts)
    q_courses = [read_qiheng(path, texts[path], posts) for path in q_files]
    q_courses.extend(read_wechat())
    yield q_courses
    finish(edits, sources)
