# imshane-site

[imshane.site](https://imshane.site) 的源码：Shane 的个人网站，包括主页、技术博客和项目展示。

站点基于 [Astro Nano](https://github.com/markhorn-dev/astro-nano)（MIT），使用 Astro + Tailwind CSS + MDX，输出纯静态文件。历史博文迁移自已归档的 [holtwood/hugo-blog](https://github.com/holtwood/hugo-blog)。

## 本地开发

要求 Node.js 20.11+，仓库通过 `packageManager` 固定 pnpm 版本。

```bash
corepack enable
pnpm install --frozen-lockfile
pnpm dev        # 本地开发
pnpm build      # astro check && astro build
pnpm lint
pnpm qa         # 静态产物 QA
pnpm smoke      # Playwright smoke
pnpm shots      # Playwright 截图
```

首次运行 Playwright 检查前需要：

```bash
pnpm exec playwright install chromium
```

如果要校验 Hugo 迁移完整性，需要把 `holtwood/hugo-blog` 检出到本仓库同级的 `../hugo-blog`，再运行：

```bash
pnpm verify:migration
```

## 内容结构

- `src/content/blog/`：博客文章
- `src/content/projects/`：项目页，`featured` 和 `order` 控制首页展示与排序
- `src/pages/`：路由页面
- `scripts/`：迁移、QA、smoke 和截图脚本
- `old-url-map.csv`：旧博客 URL 到新 URL 的映射

## 部署

`pnpm build` 生成 `dist/`，交给任意静态托管、Nginx 或 Caddy 即可。没有服务端运行时和数据库；字体自托管，统计使用自托管 GoatCounter。

旧博客链接有两层承接：`deploy/legacy-redirects.caddy` 提供真实 301，`public/_redirects` 适配静态托管，Astro 还会生成 meta-refresh 兜底页。修改 `old-url-map.csv` 后重新运行 `pnpm redirects` 或 `pnpm build`。
