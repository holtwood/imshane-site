# 2026-12-26 站点演进改造记录

## 变更概述

围绕深度技术长文阅读体验、内容体系联通、纯静态检索与分发、以及字体与质量工程加固，完成了本轮站点演进改造（保持纯静态零后端、强 CSP 与 WCAG 2.1 AA 无障碍基线）。

## 具体修改

### 1. Markdown 渲染与长文阅读体验
- `astro.config.mjs`：
  - 合并博客元数据扫描逻辑为单次 `loadBlogMetadata()`。
  - 配置 Shiki 双主题（`github-light-default` / `github-dark-default`，`defaultColor: false`）。
  - 新增 `rehypeHeadingIdsAndAnchors`（保留旧 slug 兼容逻辑，为 `h2`–`h4` 追加零文本 `#` 锚点自链接，不污染目录文本）与 `rehypeWrapTables`（为所有 Markdown 表格自动包裹横向滚动容器 `.table-wrap`）。
- `src/styles/global.css`：
  - 补充 Shiki 明暗双主题样式、表格横向滚动样式、标题锚点悬停/聚焦样式、代码块复制按钮样式，以及原生 `<dialog>` 图片预览与站内搜索弹窗样式。
- `src/lib/article-enhance.ts` & `src/components/Head.astro`：
  - 以 Astro 打包模块方式（遵循 `script-src 'self'`，不增加内联脚本 CSP 哈希）实现代码块一键复制与正文图片原生 `<dialog>` 点击放大预览，兼容 `ClientRouter` 视图切换与键盘无障碍操作。

### 2. 内容架构与作品集闭环
- `src/content.config.ts`：
  - 为 `blog` schema 新增 `projects: string[]` 可选字段；为 `projects` schema 新增 `status`（`active` / `maintained` / `archived`）可选字段。
- `src/lib/content.ts`：
  - 抽取统一排序、状态文案映射与构建期相关文章推荐（`getRelatedPosts`）。
- `src/pages/blog/index.astro`：
  - 在年份归档上方新增「精选代表作」区块，展示 `featured: true` 文章。
- `src/pages/blog/[...slug].astro`：
  - 在文章元信息区展示关联项目链接；在文末增加构建期「相关文章」推荐（自动去重同系列已展示文章）。
- `src/pages/projects/index.astro` & `src/pages/projects/[...slug].astro`：
  - 展示项目维护状态徽标；为项目详情页补充 `SoftwareSourceCode` JSON-LD 结构化数据，并自动聚合展示关联的博客文章。
- 内容元数据更新：
  - 为 5 篇 2026 核心复盘标记 `featured: true`，为 8 篇 `holtwood-arena` 相关复盘建立 `projects: ["arena"]` 双向关联。
  - 为正文已明确状态的项目补充 `status` 字段，并更新 `src/content/projects/site/index.md` 中过时的文章数量表述。

### 3. 纯静态站内搜索、`/llms.txt` 与 RSS 体验
- `src/pages/search-index.json.ts` & `src/lib/site-search.ts` & `src/components/Header.astro`：
  - 构建期生成 `/search-index.json`（覆盖全部已发布文章与项目及小节标题，31.4 KB），导航栏新增搜索入口并支持 `⌘K` / `Ctrl+K` / `/` 快捷键，首次打开时按需懒加载索引，零第三方依赖。
- `src/pages/llms.txt.ts`：
  - 新增静态 `/llms.txt`，汇总核心入口、精选代表作、项目与全部博文规范链接。
- `public/rss.xsl` & `src/pages/rss.xml.ts`：
  - 为 `/rss.xml` 增加自适应明暗模式的纯 CSS XSL 样式表，改善浏览器直访阅读体验。

### 4. 字体瘦身、代码清理与 QA / Smoke / 运维加固
- `scripts/build-fonts.py` & `public/fonts/*`：
  - `rhr-bold.woff2` 改为仅按标题、加粗、表头、frontmatter 关键字段与 UI 文本独立子集化（`fonts-manifest.json` 升级至 v2），文件体积由 284 KiB 降至 149 KiB（-47.5%），全站 5 个字体文件总计由 ~617 KiB 降至 478.7 KiB。
- `scripts/qa.mjs`：
  - 补齐 `index.mdx` 扫描支持；新增 `blog.projects` 引用完整性校验、项目页 `SoftwareSourceCode` JSON-LD 校验、`/search-index.json`、`/llms.txt` 与 `/rss.xsl` 产物校验。
- `scripts/smoke.mjs`：
  - 拦截并 stub 自托管统计域名请求以保证离线/CI 确定性且不污染线上统计；新增暗黑模式 WCAG 2.1 AA axe 检查、375px 移动端横向溢出检查，以及表格包裹、标题锚点、代码复制、图片放大与站内搜索交互回归测试。
- `scripts/prod-smoke.mjs`：
  - 将 `/series/`、`/rss.xsl`、`/llms.txt`、`/search-index.json` 纳入核心验收端点；新增线上 `Content-Security-Policy` 响应头与本地 `deploy/csp-header.txt` 的一致性比对。
- `deploy/csp-header.txt` & `deploy/imshane.caddy.example`：
  - 由 `postbuild` 自动刷新，内联脚本哈希由 3 条收敛为 2 条。
- 清理无用遗留文件：删除未被引用的 `src/components/ArrowCard.astro` 与已由 `scripts/shots.mjs` 替代的 `scripts/screenshots.cjs`；同步更新 `README.md`。

## 验证结果

- `python3 scripts/build-fonts.py`：PASS（1902 regular / 1041 bold codepoints，总计 478.7 KiB）
- `eslint .`：PASS（0 errors, 0 warnings）
- `astro check`：PASS（50 files，0 errors, 0 warnings, 0 hints）
- `astro build` + `postbuild`：PASS（121 pages，CSP 2 hashes，62 JSON-LD blocks）
- `node scripts/qa.mjs`：PASS（P0=0, P1=0, P2=0, P3=0，2944 条内链与锚点 0 断链）
- `node scripts/smoke.mjs`：PASS（亮色 18 页 + 暗黑 8 页 + 移动端 6 页 + 弹窗/交互回归，`console.error=0 pageerror=0 failedLocalReq=0 functionalErr=0 axeViolations=0`）
