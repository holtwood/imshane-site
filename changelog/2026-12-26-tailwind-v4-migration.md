# 2026-12-26 Tailwind CSS v3 → v4 专项迁移记录

## 变更概述

完成 Tailwind CSS v3 → v4 与 `tailwind-merge` v2 → v3 专项升级，切换至 Vite 原生插件 `@tailwindcss/vite` 与 CSS-first 配置，移除 PostCSS / Autoprefixer 链路，并解除 Dependabot 中对应的 major 版本忽略规则。

## 具体修改

### 1. 依赖与构建配置迁移
- `package.json` & `pnpm-lock.yaml`：
  - 新增 `@tailwindcss/vite@4.3.5`，升级 `tailwindcss`（`3.4.19` → `4.3.5`）与 `tailwind-merge`（`2.6.1` → `3.7.3`）。
  - 移除不再需要的 `postcss` 与 `autoprefixer`（依赖树净减少 41 个包）。
- `astro.config.mjs`：
  - 在 `vite.plugins` 中注册 `@tailwindcss/vite`。
- 删除旧配置：`postcss.config.mjs` 与 `tailwind.config.mjs`。

### 2. CSS-first 样式与暗黑变体迁移
- `src/styles/global.css`：
  - 替换为 `@import "tailwindcss";`、`@plugin "@tailwindcss/typography";` 与 `@custom-variant dark (&:where(.dark, .dark *));`（保持基于 `html.dark` class 的明暗切换机制）。
  - 将原 `tailwind.config.mjs` 中的 `font-sans`、`font-serif`、`font-mono` 迁移至 `@theme` 字体变量。
  - 将基础规则整理至 `@layer base`（含 `button:not(:disabled) { cursor: pointer; }` 保留 v3 按钮指针交互），将 `article` / `article a` 整理至 `@layer components` 以契合 Tailwind v4 层叠规则。
  - 规范变体顺序（`prose-headings:dark:text-white` → `dark:prose-headings:text-white`），并将 `backdrop-blur-sm` 调整为与 v3 等效的 `backdrop-blur-xs`。
- `src/components/Header.astro` & `src/components/Link.astro`：
  - 规范暗黑交互变体写法（`dark:group-hover:stroke-white`、`dark:hover:text-white`、`dark:hover:decoration-white/50`）。

### 3. Dependabot 规则更新
- `.github/dependabot.yml`：
  - 解除 `tailwindcss` 与 `tailwind-merge` 的 `semver-major` ignore 规则（保留 `typescript` major 观察期）。
  - 从 `astro-tailwind` 分组中移除已卸载的 `postcss`/`autoprefixer`，补充 `tailwind-merge`。

## 验证结果

- `eslint .`：PASS（0 errors, 0 warnings）
- `astro check`：PASS（49 files，0 errors, 0 warnings, 0 hints）
- `astro build` + `postbuild`：PASS（Vite CSS 编译由 2.46s 降至 929ms，全站构建由 6.27s 降至 3.38s，118 pages，2 CSP hashes）
- `node scripts/qa.mjs`：PASS（P0=0, P1=0, P2=0, P3=0）
- `node scripts/smoke.mjs`：PASS（`console.error=0 pageerror=0 failedLocalReq=0 functionalErr=0 axeViolations=0`）
- Playwright 明/暗模式计算样式核验：PASS（自定义字体、`max-w-screen-sm` 640px、`stone-100`/`stone-900`、`prose-invert`、Shiki 双主题、按钮指针、锚点无下划线全部验证一致）
