# Hank 的投资笔记

Hank 的个人投资博客，写金融史、货币政策和企业估值。

[博客首页](https://hankbbw.github.io/) · [奇衡](https://hankbbw.github.io/handouts/) · [归档](https://hankbbw.github.io/archive/) · [RSS](https://hankbbw.github.io/feed.xml)

文章原稿在 `posts/`，GitHub Pages 从 `main` 的 `/docs` 发布静态页面。

## 写一篇文章

1. 在 `posts/` 新建 `YYYY-MM-DD-english-slug.md`。第一段为一级标题，第二段为摘要，两段之间和摘要之后均需留空行。可在摘要后添加 `<!-- 分类：金融史、货币政策 -->`。二级标题自动进入阅读目录。
2. 如需封面，把横向插图保存到 `docs/assets/english-slug.webp`。图片文件名和文章文件名去掉日期后的部分一致。
3. 在仓库根目录运行以下命令。生成器使用 Python 3 和 Pandoc，无需前端构建工具。

```sh
python3 build.py
python3 -m http.server 8080 --bind 127.0.0.1 --directory docs
```

打开 [本地预览](http://127.0.0.1:8080/)，检查首页、目录和正文。将原稿和生成的 `docs/` 一起提交到 `main` 后，GitHub Pages 会发布更新。

文章中出现的 `<!-- reserves -->` 会嵌入稳定币储备算例，模板位于 `reserves.html`。其他文章不需要这个标记。

## 添加奇衡讲义

把讲义放在 `handouts/两位编号.课程名/` 下。每篇用全站唯一的英文小写文件名，可含数字和连字符。文件名决定网址，移动到其他课程目录不会改变原有链接。

第一段用一级标题，第二段写主讲人和原视频链接，正文用二级标题分节。可参考 `handouts/00.投资日历/calendar-2021.md`，图片使用课程目录下的 `images/` 相对路径。

运行 `python3 build.py` 后，`/handouts/` 先展示投资日历和涨知识，再按 4 + 1 + 4 展示课程。暂无讲义的系列从 `handouts/videos.json` 读取 B 站原课目录，仅支持标题搜索。文章归档和 RSS 仍只收录博客文章。

构建时会给讲义正文添加段落锚点，并同步生成 `docs/assets/passages.js`。搜索时才加载正文索引，点击结果可定位并高亮原文。更新讲义后请一并提交生成的页面和索引。

- 投资日历按年份倒序，文件名用 `calendar-2026.md`，标题用“2026 年投资日历”。
- 奇衡涨知识按原视频发布日期倒序，标题统一为“2026年12月26日 · 假如你穿越成为1720年的牛顿”这样的格式。
- 其他课程的标题统一为“序号 · 课名”，例如“15 · 纪念约翰罗：一课读懂经济、金融和财政”。每门课按标题中的数字序号从小到大排列。
