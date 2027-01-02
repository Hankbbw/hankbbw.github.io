"""Check slide metadata and reading anchors without writing generated pages."""
from io import BytesIO
from pathlib import Path
import re
import sys
import unittest
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
import handouts


class SlideTest(unittest.TestCase):
    def test_webp_headers(self):
        def size(chunk, data):
            image = Mock()
            image.open.return_value = BytesIO(b'RIFF....WEBP' + chunk + b'....' + data)
            return handouts.webp_size(image)

        self.assertEqual(size(b'VP8 ', b'...\x9d\x01\x2a\x80\x47\x09\x81'), (1920, 265))
        self.assertEqual(size(b'VP8L', b'\x2f' + (639 | (479 << 14)).to_bytes(4, 'little')), (640, 480))
        self.assertEqual(size(b'VP8X', b'....\xff\x04\0\xcf\x02\0'), (1280, 720))
        for chunk in (b'VP8 ', b'VP8X', b'VP8L', b'other'):
            with self.assertRaises(ValueError):
                size(chunk, b'')

    def test_outlines_use_titles_and_keep_replay_times_and_paragraph_ids(self):
        path = handouts.QIHENG / '11.国债的历史/bonds-116.md'
        page = handouts.read_qiheng(path, path.read_text(), [])
        times = ['00:04', '00:23', '02:07', '03:17', '04:26']
        expected = []
        for index, time in enumerate(times, 1):
            image = f'bonds-116/116-{index:02}.webp'
            title = handouts.SLIDE_TITLES[image]
            expected.append((f'section-{index}', f'{title}　{time}'))
            self.assertIn(f'alt="{title}"', page['body'])
            self.assertIn(f'回看 {time}</a>', page['body'])
        self.assertEqual(page['headings'], expected)
        self.assertEqual(re.findall(r'<figure class="slide" id="([^"]+)"', page['body']),
                         [ident for ident, _ in expected])
        self.assertEqual([ident for ident, _ in page['passages']], [f'p-{i}' for i in range(1, 16)])

    def test_size_loading_and_original_links(self):
        path = handouts.QIHENG / '06.林奇拾贝/lynch-12.md'
        page = handouts.read_qiheng(path, path.read_text(), [])
        url = '/assets/handouts/lynch-12/12/20.webp'
        self.assertIn(f'<a href="{url}"><img src="{url}" width="1920" height="265"', page['body'])
        self.assertEqual(re.findall('loading="([^"]+)"', page['body']), ['eager'] + ['lazy'] * 24)
        self.assertNotIn('alt="第 12 课图 20"', page['body'])

    def test_preserve_author_text_and_escape_reviewed_titles(self):
        path = handouts.QIHENG / '11.国债的历史/bonds-116.md'
        text = path.read_text().split('\n\n', 2)[2].replace('第 116 课图 02　原课件', '作者补充的图题')
        with patch.dict(handouts.SLIDE_TITLES, {'bonds-116/116-01.webp': 'A & B < C "图"',
                                                'bonds-116/116-02.webp': '旧标题'}, clear=True):
            body, headings = handouts.handout_body(path, text)
        self.assertIn('alt="A &amp; B &lt; C &quot;图&quot;"', body)
        self.assertIn('alt="作者补充的图题"', body)
        self.assertEqual(headings[:3], [('section-1', 'A &amp; B &lt; C &quot;图&quot;　00:04'),
                                        ('section-2', '作者补充的图题　00:23'),
                                        ('section-3', '图 03　02:07')])


if __name__ == '__main__':
    unittest.main()
