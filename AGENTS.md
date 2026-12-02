# BBPlayer

BBPlayer 是一个基于 React Native 开发的 BiliBili 流媒体音乐软件，整个仓库为 monorepo

## 命令

注意，所有命令都应当在项目根目录运行

```bash
pnpm install                   # Only pnpm — npm/yarn breaks workspace resolution
pnpm lint                      # oxlint
pnpm lint:fix                  # Auto-fix
pnpm format                    # oxfmt
pnpm type-check             # TypeScript type checking
```

## 最佳实践

### 运行检查和构建

如果任务涉及 TypeScript / JavaScript，你应当在每个任务完成后都**在项目根目录**运行一次 `pnpm type-check` 与 `pnpm lint`，检查是否引入了新的错误。

如果任务涉及原生代码，你应当在每个任务完成后**只对那个包**运行一次 `gradlew build`，并检查是否有构建错误。

### 搜索文件和 symbol

我们推荐使用 `codedb` mcp 搜索，而非使用 grep 手动搜索

### 本机打包构建并发布 Release

当用户说“推送并构建”“推动并构建”“本机打包并上传 release”“打包发布”或含义相同的话时，视为用户明确授权完成以下整套**本机打包构建并上传 GitHub Release** 流程（不再触发 GitHub Actions 的 `nightly.yml` 工作流）：

1. 按本文件要求完成当前任务适用的检查（TypeScript / lint / 单元测试；涉及原生代码时构建并测试对应原生包）。只暂存并提交属于当前任务的文件；保留用户已有的无关改动。若当前任务已经提交，则不要创建空提交。
2. 确认当前分支是 `dev`，运行 `git fetch origin dev` 并检查远端是否有新提交。不得对分支 force push；若无法安全 fast-forward，停止并报告分歧。
3. 使用合适的 Conventional Commit 信息提交，然后用标准 `git` 推送到 `origin/dev`。不要使用或推荐 GitHub CLI。
4. 在本机执行 Android Release APK 构建与发布归档（所有临时产物放在 `.tmp/`，不得纳入 git）：
   - 环境变量：`APP_VARIANT=production`、`BBPLAYER_DISABLE_OTA=1`、`ABI_FILTERS=arm64-v8a`、`SENTRY_DISABLE_AUTO_UPLOAD=true`、`COMMIT_SHA=$(git rev-parse HEAD)`、`VERSION_CODE=$(node scripts/version-code.mjs)`。
   - 在 `apps/mobile` 执行 `expo prebuild --clean --platform android` 生成与当前依赖版本匹配的原生工程。
   - 在 `apps/mobile/android` 执行 `./gradlew :app:assembleRelease --no-daemon`（若本次改动涉及 `packages/orpheus` 等原生模块，同时执行对应模块 `:bbplayer-orpheus:build`）。
   - 将构建出的 release APK 复制为 `bbplayer-nightly-arm64-v8a.apk`，通过 `node scripts/write-nightly-manifest.mjs` 生成 `nightly-update.json`，并通过 `git archive --format=tar.gz --prefix=BBPlayer/ --output=... "$COMMIT_SHA"` 生成对应源码归档 `bbplayer-nightly-source.tar.gz`（满足第三方 GPL 许可要求）。
5. 更新远端 `nightly` tag 指向刚推送的完整 commit SHA（`git tag -f nightly "$COMMIT_SHA" && git push -f origin nightly`），并调用 GitHub 官方 REST API 发布到 `xjz6626/BBPlayer` 的 `nightly` Release：
   - 使用现有 HTTPS git credential（通过 `git credential fill` 获取）进行 Bearer 认证。凭据只允许保存在进程内存中；不得输出、记录、写入仓库或出现在最终回复里。通过 stdin 向 `curl --config -` 传入认证 header，避免令牌出现在命令行参数中。
   - 查询 `GET https://api.github.com/repos/xjz6626/BBPlayer/releases/tags/nightly`；不存在时通过 `POST https://api.github.com/repos/xjz6626/BBPlayer/releases` 创建（`tag_name: "nightly"`, `prerelease: true`, `draft: false`）。
   - 删除该 Release 上旧的 `.apk`、同名 `nightly-update.json` 与 `bbplayer-nightly-source.tar.gz` 附件。
   - 通过 `https://uploads.github.com/repos/xjz6626/BBPlayer/releases/{release_id}/assets?name=...` 上传 `bbplayer-nightly-arm64-v8a.apk`、`nightly-update.json`、`bbplayer-nightly-source.tar.gz`。
   - 调用 `PATCH https://api.github.com/repos/xjz6626/BBPlayer/releases/{release_id}` 更新 Release 标题、说明（包含 commit、构建时间、架构与变更摘要）并保持 `draft: false`、`prerelease: true`。
6. 查询 Release 确认三个附件均已上传完成。最终回复提供 commit 链接、Release 链接、APK 下载链接与包体大小。

构建或上传失败时，应报告实际构建或 API/权限错误并停止。

## 仓库结构

### /apps

- mobile - React Native 移动应用（技术栈：Expo + Drizzle ORM + Material Design 3 + Zustand + TanStack Query）
- backend - 后端服务，主要提供歌单共享与软件更新查询（技术栈：Hono + ArkType + Drizzle ORM + CloudFlare Worker）
- docs - Starlight 文档网站
- update-publisher - 用于发布 App 版本更新信息的 TUI 工具
- update-server - 自托管的 Expo Updates（热更新）服务（技术栈：Go + PostgreSQL + Cloudflare R2）
- hot-update-cli - 发布与管理热更新的命令行工具

### /packages

- eslint-plugin — 项目自定义 lint 规则（经 oxlint jsPlugins 运行）
- expo-wavy-slider — Android 原生波形滑动条（Jetpack Compose）的 Expo 模块封装
- heatmap — 基于 SVG 的日期热力图组件
- image-theme-colors — 从图片中提取主题色的 Expo 原生模块
- logs — React Native 日志库
- lyrics-view — Apple Music 风格歌词视图（Jetpack Compose）的 Expo 模块封装，仅 Android
- native — BBPlayer 原生能力集成模块
- orpheus — BBPlayer 核心音频播放引擎
- splash — 歌词转换与解析库

## 导航与平板适配

- 底部标签栏使用 `expo-router/native-tabs`。它在 Android 上只有底部导航栏，没有 Navigation Rail，所以平板宽度（≥600dp）下隐藏原生标签栏，改用手写的 `apps/mobile/src/components/navigation/NavigationRail.tsx` 覆盖在根布局左侧
- 断点与布局尺寸统一定义在 `apps/mobile/src/hooks/ui/useResponsiveLayout.ts`（`BREAKPOINTS`、`MAX_WIDTH`），页面里不要自己比较宽高：
  - `useResponsiveLayout()` 返回 `isCompact`（宽 <360 或可用高度 <600）、`isTablet`（宽 ≥600）、`isExpanded`（宽 ≥840）、`isTwoPane`（宽 ≥840 且高 ≥600）
  - 页面内拿到的是 `ResponsiveContent` 测量的内容区尺寸，已扣除左右安全区和侧边导航栏；组件需要按自身尺寸判断时用 `isCompactSize()`
