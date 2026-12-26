# 2026-12-26 站点演进改造记录（第二轮）

## 变更概述

继续推进站点的内容组织、长文导航体验、日常写作效率与质量门禁建设：完成 2026 同义标签收口、标签索引分级、宽屏吸顶目录与滚动章节高亮、文末轻量讨论入口、打印/PDF 样式表、首页与 404 体验对齐、以及发帖脚手架与 frontmatter 质量门禁。

## 具体修改

### 1. 同义标签收口与标签索引页升级
- 合并 2026 新文中 3 组明确同义标签（不触碰历史迁移文章标签，确保迁移基线稳定）：
  - `src/content/blog/litellm-adapter-loss/index.md`：`AI 基础设施` → `AI Infra`
  - `src/content/blog/cann-power-numeric-kernel-postmortem/index.md`：`测量` → `性能测量`
  - `src/content/blog/autofocus-peak-search-retrospective/index.md`：`实验设计` → `实验方法`
  - 合并后 3 个主题标签均升级为多篇标签并自动进入 sitemap（sitemap URL 由 84 增至 87，独立标签由 50 精简至 47）。
- `src/pages/tags/index.astro` & `src/components/Link.astro`：
  - 将 `/tags/` 升级为「主要标签（≥2 篇）」与「其余标签（1 篇）」两层展示，采用紧凑标签芯片布局提升浏览效率；同步完善 `Link.astro` 支持外部 `class` 合并。

### 2. 宽屏吸顶目录、文末讨论入口与打印样式
- `src/pages/blog/[...slug].astro` & `src/styles/global.css` & `src/lib/article-enhance.ts`：
  - 在 `xl:`（≥1280px）宽屏视口右侧留白区新增吸顶目录 `.toc-sidebar`（移动端与窄屏保持页内折叠 `<details>`，互不重复、不遮挡正文），并基于滚动位置实时高亮当前阅读章节（`aria-current="location"`）。
  - 文末新增零 JS、零后端的 GitHub Issue 轻量讨论/勘误入口（自动预填文章标题与规范链接）。
  - 在 `src/styles/global.css` 新增 `@media print` 打印/PDF 导出样式，自动隐藏固定导航与交互按钮、消除入场动画透明度并优化代码块换行与分页。

### 3. 首页一致性、404 搜索入口与写作脚手架
- `src/pages/index.astro` & `src/pages/rss.xml.ts`：
  - 复用 `@lib/content` 统一排序与状态文案逻辑，首页 Selected Projects 同步展示项目维护状态徽标。
- `src/pages/404.astro`：
  - 新增「搜索站内内容」按钮（复用 `data-search-button`），帮助访问失效路径的访客直接检索站内文章与项目。
- `scripts/new-post.mjs` & `package.json` & `README.md`：
  - 新增 `pnpm new:post <slug> [--title] [--series] [--project] [--publish]` 发帖脚手架，校验 kebab-case slug 与关联项目有效性，默认生成带今日日期的草稿模板。

### 4. QA / Smoke 加固与字体同步
- `scripts/qa.mjs`：
  - 新增已发布文章/项目 frontmatter 质量门禁：强制 `title`/`description` 非空、`cover` 必须配 `coverAlt`、`updatedDate` 不得早于 `date`、禁止大小写/空白冲突标签，并检查项目 `order` 重复。
- `scripts/smoke.mjs`：
  - 暗黑模式 axe 审计与宽屏交互回归覆盖 1440×900 视口下的吸顶目录可见性、非重叠布局与章节高亮；新增 `/404` 搜索入口回归，并消除复制按钮异步状态断言竞态。
- `public/fonts/*`：
  - 运行 `python3 scripts/build-fonts.py` 同步新增界面字符（1902 regular / 1043 bold codepoints，总计 479.4 KiB）。

## 验证结果

- `python3 scripts/build-fonts.py`：PASS（479.4 KiB）
- `eslint .` & `bash -n scripts/deploy.sh`：PASS（0 errors, 0 warnings）
- `astro check`：PASS（51 files，0 errors, 0 warnings, 0 hints）
- `astro build` + `postbuild`：PASS（118 pages，2 CSP hashes，62 JSON-LD blocks）
- `node scripts/qa.mjs`：PASS（P0=0, P1=0, P2=0, P3=0，3181 条内链与锚点 0 断链）
- `node scripts/smoke.mjs`：PASS（`console.error=0 pageerror=0 failedLocalReq=0 functionalErr=0 axeViolations=0`）
