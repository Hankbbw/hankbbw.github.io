"""Import staged lecture screenshots once. Markdown and Pages share the WebP."""
from hashlib import sha256
from pathlib import Path
from subprocess import PIPE, run
from tempfile import NamedTemporaryFile
import re

PREFIX = '../../docs/assets/handouts/'
STAGED = re.compile(r'(?:(?<=\]\()|(?<=src=")|(?<=href="))'
                    r'(images/[-\w./]+\.(?:jpe?g|png))(?=[)"])', re.I)


def prepare(root, texts):
    """Resolve new slides before rendering. Keep the inputs until the build succeeds."""
    assets = root/'docs/assets/handouts'
    incoming = {p for p in (root/'handouts').glob('*/images/**/*')
                if p.is_file() and not p.name.startswith('.')}
    if not incoming:
        return {}, {}

    # Only index existing images on import. Ordinary builds never re-encode them.
    known = {sha256(p.read_bytes()).digest(): p for p in assets.rglob('*.webp')}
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
                dest = assets/path.stem/rel.with_suffix('.webp')
                dest.parent.mkdir(parents=True, exist_ok=True)
                with dest.open('xb') as f:
                    f.write(data)
                known[digest] = dest
            converted[src] = PREFIX + known[digest].relative_to(assets).as_posix()
        return converted[src]

    # Offline collections (such as the investment calendar) share the lecture's images.
    documents = dict(texts)
    for page in (root/'handouts').glob('*/*.html'):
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
