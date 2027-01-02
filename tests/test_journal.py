"""Exercise public templates in memory. No docs/ writes or network access."""
from pathlib import Path
import re
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
import build


class JournalTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.post = build.read_post(next(p for p in build.POSTS if p.stem.endswith('-bubbles-and-bonds')))

    def test_sources_preserve_all_paragraphs_and_anchors(self):
        original = self.post['body']
        body = build.post_body(original)
        self.assertIn('id="post-books"', body)
        self.assertNotIn('<details', body)
        for pattern in (r'<p\b.*?</p>', r' (?:href|id)="(?!post-books")[^"]+"'):
            self.assertEqual(re.findall(pattern, original, re.S), re.findall(pattern, body, re.S))
        books = body.split('<div id="post-books">')[1].split('</div>')[0]
        self.assertIn('《国债的历史》', books)
        self.assertNotIn('奇衡DK-CAPITAL', books)
        self.assertNotIn('下文仅是我的个人思考记录', books)
        self.assertEqual(build.post_body('<blockquote>其他引言</blockquote>'), '<blockquote>其他引言</blockquote>')

    @patch.object(build, 'page')
    def test_home_and_archive_lead_to_courses_and_article_opens_without_repeating_intro(self, page):
        build.home([self.post])
        home = page.call_args.args[3]
        self.assertIn('借<span>泡沫</span>重组', home)
        self.assertIn('《天才法案》……', home)
        self.assertIn('href="/handouts/#find"', home)
        build.archive([self.post])
        archive = page.call_args.args[3]
        self.assertIn('原创文章', archive)
        self.assertIn('href="/handouts/#find"', archive)
        build.article(self.post, '', '')
        article = page.call_args.args[3]
        self.assertNotIn(self.post['intro'], article)
        self.assertIn(self.post['title'], article)
        self.assertIn('Hank · 2026.12.28', article)
        self.assertIn('<details id="reading-toc">', article)


if __name__ == '__main__':
    unittest.main()
