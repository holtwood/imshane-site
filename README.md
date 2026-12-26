# imshane-site

[imshane.site](https://imshane.site) 的源码：Shane 的个人网站，包括主页、技术博客和项目展示。

站点基于 [Astro Nano](https://github.com/markhorn-dev/astro-nano)（MIT），使用 Astro + Tailwind CSS + MDX，输出纯静态文件。历史博文迁移自已归档的 [holtwood/hugo-blog](https://github.com/holtwood/hugo-blog)。

## 本地开发

要求 Node.js 22.23.4+，仓库通过 `packageManager` 固定 pnpm 版本。

```bash
corepack enable
pnpm install --frozen-lockfile
pnpm dev        # 本地开发
pnpm build      # astro check && astro build
pnpm lint
pnpm qa         # 静态产物 QA
pnpm smoke      # Playwright smoke
pnpm prod:smoke # 生产环境 HTTP/重定向/内容一致性检查
pnpm links:external # 按需检查 dist 中的外部链接（report-only）
pnpm og         # 重新生成默认社交分享图
pnpm fonts      # 重新生成自托管字体子集
pnpm fonts:check # 校验字体 manifest 与内容字符覆盖
pnpm new:post   # 脚手架创建新文章草稿（src/content/blog/<slug>/index.md）
pnpm shots      # Playwright 截图
```

首次运行 Playwright 检查前需要：

```bash
pnpm exec playwright install chromium
```

如果要校验 Hugo 迁移完整性，需要把 `holtwood/hugo-blog` 检出到本仓库同级的 `../hugo-blog`，再运行：

```bash
pnpm verify:migration  # 只读校验，不修改工作树
```

`old-url-map.csv` 只在明确需要重算时显式重新生成：

```bash
pnpm generate:url-map
```

## 内容结构

- `src/content/blog/`：博客文章；`date` 是首次发布日期，发布后不再改动。实质修订（更正事实、补证据、改结论）时把 `updatedDate` 设为修订日期，页面会显示「更新于」并写入 sitemap `lastmod`；错字、标点等无实质变化的修订不需要更新。`featured` 标记代表作，`projects` 可按 slug 双向关联项目页
- `src/content/projects/`：项目页，`featured` 和 `order` 控制首页展示与排序，`status` 标示维护状态（`active` / `maintained` / `archived`）
- `src/pages/`：路由页面（含静态 `/search-index.json`、`/llms.txt` 与 `/rss.xml`）
- `scripts/`：迁移、QA、smoke 和截图脚本
- `old-url-map.csv`：旧博客 URL 到新 URL 的映射


## 字体

`public/fonts/fonts.css` 当前使用 5 个按站内文本生成的自托管 woff2 子集（Code New Roman regular/bold/italic，Resource Han Rounded CN regular/bold，其中中文 bold 仅按标题、加粗、表头与界面文本独立子集化）。生成结果、字符覆盖和 hash 记录在 `public/fonts/fonts-manifest.json`，许可证与来源在 `public/fonts/FONT-LICENSES.txt`。

原始字体文件体积较大，不直接提交到仓库。`pnpm fonts` 依赖 Python 的 `fonttools`/`brotli`，并按以下顺序查找源字体：`FONT_SOURCE_DIR`、`scripts/font-sources/`、`~/.local/share/fonts/`。Resource Han Rounded CN 0.990 可从上游 release 的 CN/TTF 包取得；Code New Roman 需要 regular/bold/italic 三个原始 OTF。新增文章或界面文字后 `pnpm qa` 会校验字符覆盖；如果 manifest 过期，先运行 `pnpm fonts`。

## 外部链接检查

`pnpm links:external` 是按需的季度检查，不进 CI：先运行 `pnpm build`，再执行该命令。它汇总 dist 中所有外部 `<a>` 链接的状态、最终 URL 和来源页面；DNS/TCP/timeout/404/5xx 视为明确失败，401/403/429 只视为可能的反爬拦截。该检查始终 report-only，退出码为 0。

## 部署

`pnpm build` 生成 `dist/`，没有服务端运行时和数据库；字体自托管，统计使用自托管 GoatCounter。

生产部署脚本默认只做干跑预览：

```bash
scripts/deploy.sh --dry-run
scripts/deploy.sh --apply --with-smoke
```

`--apply` 会上传 `dist/`、原子切换远端 `current` symlink、保留最近若干 release，并在切换后运行 `scripts/prod-smoke.mjs` 做生产验收。它也会把 `legacy-redirects.caddy` 和 `imshane.caddy.example` 上传到站点公共根目录之外，作为运维合并 Caddy 配置的参照，但不会自动修改或 reload Caddy。脚本默认拒绝从 dirty worktree 部署；确需例外时显式传 `--allow-dirty`。

旧博客链接有三层承接：`deploy/legacy-redirects.caddy` 提供真实 301，`public/_redirects` 适配静态托管，Astro 还会生成 meta-refresh 兜底页。修改 `old-url-map.csv` 后重新运行 `pnpm redirects` 或 `pnpm build`。`pnpm build` 的 postbuild 阶段会扫描 dist 内联脚本，生成 `deploy/csp-header.txt` 并刷新 `deploy/imshane.caddy.example`；后者是包含重定向、缓存头、安全头、CSP 和自定义 404 的参考站点块。生产 Caddy 必须实际合并/加载对应配置，仅仅构建出这些文件不会自动改变线上行为。

百度 URL 推送默认关闭；只有显式传 `--with-baidu-push` 且设置 `BAIDU_PUSH_TOKEN` 时才会执行。该接口当前只能通过明文 HTTP 使用且 token 在 URL 中，开启前需要自行接受这一暴露面。
