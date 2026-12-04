<div align="center">

<img src="./apps/mobile/assets/images/icon.png" alt="VVPlayer 图标" width="128" />

<h1>VVPlayer</h1>

**专为中术力口、日术力口与动漫歌曲打造的双源流媒体音乐播放器（Bilibili × YouTube Music）。**

<sub>基于开源项目 <a href="https://github.com/bbplayer-app/BBPlayer">BBPlayer</a> 深度定制与二次开发</sub>

[![Nightly Release](https://img.shields.io/github/v/release/xjz6626/BBPlayer?include_prereleases&style=flat-square&label=Nightly&color=7ecdf5)](https://github.com/xjz6626/BBPlayer/releases/tag/nightly)
[![Android](https://img.shields.io/badge/Android-8.0%2B-3ddc84?style=flat-square&logo=android&logoColor=white)](#下载与更新)
[![License](https://img.shields.io/github/license/xjz6626/BBPlayer?style=flat-square&label=%E8%AE%B8%E5%8F%AF&color=lightgrey)](./LICENSE)
[![Stars](https://img.shields.io/github/stars/xjz6626/BBPlayer?style=flat-square&label=Stars&color=ffcb47)](https://github.com/xjz6626/BBPlayer/stargazers)

[![下载 Nightly APK](https://img.shields.io/badge/%E4%B8%8B%E8%BD%BD%20Nightly%20APK-GitHub%20Releases-24292f?style=for-the-badge&logo=github&logoColor=white)](https://github.com/xjz6626/BBPlayer/releases/tag/nightly)

[Nightly 下载](https://github.com/xjz6626/BBPlayer/releases/tag/nightly) · [问题反馈](https://github.com/xjz6626/BBPlayer/issues) · [上游项目 BBPlayer](https://github.com/bbplayer-app/BBPlayer)

</div>

## 简介

**VVPlayer** 基于 [BBPlayer](https://github.com/bbplayer-app/BBPlayer) 构建，在保留其优秀的 Media3 音频播放引擎、逐字歌词、播客模式、B 站装扮与 Material Design 3 设计的基础上，将应用重构为面向 **中V（中文虚拟歌手）/ 日V（日文虚拟歌手）/ 动漫歌曲** 听歌场景的 **Bilibili × YouTube Music 双源播放器**。

## 核心特性

### 双源融合体验（Bilibili × YouTube Music）

- **统一浏览与搜索**：首页发现流、全局搜索、动态关注流、音乐库与播放历史全面整合 B 站与 YouTube Music，条目与队列统一展示 `[B站]` / `[YTM]` 来源徽章。
- **中V / 日V / 动漫场景聚合**：支持按「全部 / 中V / 日V / 动漫」与「全部来源 / B站 / YT Music」组合筛选，内置周刊中V榜、歌姬 / 流派直达与相似漫游 Radio。
- **自动歌姬标签识别**：自动解析标题、作者、YouTube Music 合作音乐人后缀与 Topic 曲目说明，提取并展示洛天依、星尘、乐正绫、诗岸、言和、初音未来、可不（KAFU）、重音テト、GUMI、IA、星街彗星等虚拟歌手 / 歌姬徽章。
- **双源混合播放队列与智能收藏**：支持 B 站与 YouTube Music 曲目混排播放、断点恢复与队列一键收藏：
  - B 站曲目自动加入默认收藏夹；
  - YouTube Music 曲目按分类自动归入可编辑的 `vocaloid`（中V / 日V）或 `anime`（动漫）歌单（缺失时自动创建私密歌单），其余曲目归入「喜欢的歌曲」。

### 歌词与评论区双源适配

- **双源歌词匹配与回退**：自动清理 YouTube Music 标题中的英文双语副标题与 `（合作音乐人：…）` 后缀，优先匹配网易云音乐、QQ 音乐、酷狗等逐字歌词与中文翻译；当外部词库未命中时，自动回退拉取 YouTube Music 原生时间戳 / 纯文本歌词。支持手动搜词、编辑、时间轴微调与 [SPL](https://bbplayer.roitium.com/SPL/) 格式。
- **系统级歌词**：支持桌面悬浮歌词、状态栏歌词（词幕 Lyricon、SuperLyric、魅族 Flyme）与车载歌词。
- **双源评论区**：播放页（含平板侧边分栏）与动态卡片统一提供评论入口；B 站曲目进入 B 站评论区，YouTube Music 曲目直接加载 YouTube 评论列表与二级回复展开。

### 音乐库、播放与离线

- **完整媒体库管理**：同时浏览管理本地歌单、B 站收藏夹 / 订阅合集 / 稍后再看 / 分 P，以及 YouTube Music 喜欢的歌曲 / 歌单 / 专辑 / 关注歌手；支持新建与编辑 YouTube Music 歌单、从网易云 / QQ 音乐导入歌单，以及单曲分享与本地缓存。
- **自研音频引擎（`@bbplayer/orpheus`）**：基于 Android Media3（ExoPlayer），支持响度均衡、音频分片流式缓存（含 YouTube 音频分片缓存与防断流）、高清封面解析、定时关闭与启动恢复进度。
- **播客与长内容支持**：保留断点续播、章节列表、15 秒快进快退、倍速播放与 B 站字幕跟读 / 导出 LRC。
- **数据与备份**：本地听歌热力图、每日历史与播放排行，支持导出 `.bbplayer` 备份或同步至 WebDAV。

### 视觉与个性化

- **全新天依 × 初音双人图标**：应用主图标、Android 自适应前/背景分层图标、Android 13+ Material You 单色主题图标、浅/深色启动页、`V V ♪` 通知栏小图标与 Android TV 横幅全套统一适配。
- **动态取色与 B 站装扮**：根据专辑封面提取动态渐变主题色，支持实时音频频谱、波浪进度条、B 站装扮主题（标题栏、进度滑块、头像框、开屏动画）与平板侧边栏双栏布局。

## 下载与更新

前往本仓库的 [Nightly Release](https://github.com/xjz6626/BBPlayer/releases/tag/nightly) 下载最新构建（需要 **Android 8.0** 及以上）：

| 发布附件                         | 说明                                                                       |
| -------------------------------- | -------------------------------------------------------------------------- |
| `bbplayer-nightly-arm64-v8a.apk` | Android `arm64-v8a` 正式签名安装包含内嵌 JS Bundle（绝大多数现代手机适用） |
| `nightly-update.json`            | 应用内「设置 → 通用 → 检查更新」使用的 Nightly 更新清单                    |
| `bbplayer-nightly-source.tar.gz` | 对应提交的完整源码归档                                                     |

## 常见问题

<details>
<summary><b>这是 B 站或 YouTube Music 官方应用吗？</b></summary>
<br />

不是。VVPlayer 是基于 BBPlayer 二次开发的第三方开源项目，与哔哩哔哩、Google / YouTube Music 没有任何关联。

</details>

<details>
<summary><b>需要同时登录 B 站和 YouTube Music 吗？</b></summary>
<br />

不必。你可以只登录其中任意一个平台，或以游客模式浏览搜索与管理本地歌单。登录后的账号凭据 / Cookie 仅保存在设备本地，仅用于直接请求对应平台接口。

</details>

<details>
<summary><b>支持 iOS 吗？</b></summary>
<br />

当前仅面向 Android（`arm64-v8a`）构建与测试。仓库中保留了部分上游 iOS 配置，但双源原生播放与歌词能力未在 iOS 端同步维护。

</details>

<details>
<summary><b>换手机或重装前如何保留数据？</b></summary>
<br />

本地歌单、设置与听歌统计都存储在设备本地。迁移前请在「设置 → 数据与备份」中导出 `.bbplayer` 备份文件，或配置 WebDAV 云端备份。

</details>

## 开发与本地构建

本仓库为 `pnpm` monorepo，移动端使用 React Native + Expo，原生音频引擎 [`@bbplayer/orpheus`](./packages/orpheus) 基于 Media3（ExoPlayer）。

```bash
pnpm install                                  # 请仅使用 pnpm
pnpm type-check                               # TypeScript 类型检查
pnpm lint                                     # oxlint 代码检查
pnpm --filter @bbplayer/mobile android        # 运行 Android 开发版
```

本地构建 Android Release APK（`arm64-v8a`）：

```bash
cd apps/mobile
APP_VARIANT=production BBPLAYER_DISABLE_OTA=1 ABI_FILTERS=arm64-v8a SENTRY_DISABLE_AUTO_UPLOAD=true \
  npx expo prebuild --clean --platform android
cd android
./gradlew :bbplayer-orpheus:testDebugUnitTest :bbplayer-orpheus:build :app:assembleRelease --no-daemon
```

<details>
<summary><b>项目结构</b></summary>
<br />

| 目录                                                         | 说明                                                                                 |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| [apps/mobile](./apps/mobile)                                 | VVPlayer 移动端应用（Expo、Drizzle ORM、Zustand、TanStack Query、Material Design 3） |
| [apps/backend](./apps/backend)                               | 歌单共享与更新查询服务（Hono、Cloudflare Workers）                                   |
| [apps/docs](./apps/docs)                                     | 上游文档站点（Astro、Starlight）                                                     |
| [apps/update-server](./apps/update-server)                   | 自托管 Expo Updates 服务                                                             |
| [apps/update-publisher](./apps/update-publisher)             | 版本更新发布 TUI 工具                                                                |
| [apps/hot-update-cli](./apps/hot-update-cli)                 | 热更新管理命令行工具                                                                 |
| [packages/orpheus](./packages/orpheus)                       | 基于 Media3 的音频播放与 YouTube Music 客户端 / 分片缓存原生模块                     |
| [packages/splash](./packages/splash)                         | LRC / SPL 歌词解析与转换                                                             |
| [packages/lyrics-view](./packages/lyrics-view)               | Jetpack Compose 逐字歌词视图（Android）                                              |
| [packages/image-theme-colors](./packages/image-theme-colors) | 封面主题色提取模块                                                                   |
| [packages/expo-wavy-slider](./packages/expo-wavy-slider)     | Jetpack Compose 波浪进度条封装                                                       |
| [packages/heatmap](./packages/heatmap)                       | SVG 听歌日期热力图组件                                                               |
| [packages/native](./packages/native)                         | 原生系统能力集成                                                                     |
| [packages/logs](./packages/logs)                             | React Native 日志库                                                                  |
| [packages/eslint-plugin](./packages/eslint-plugin)           | 自定义 lint 规则（经 oxlint 运行）                                                   |

</details>

## 致谢

- 核心架构与绝大部分基础能力来自上游开源项目 [BBPlayer](https://github.com/bbplayer-app/BBPlayer)（[@Roitium](https://github.com/Roitium)）。
- 同时致谢 [AzusaPlayer](https://github.com/lovegaoshi/azusa-player-mobile)、[BiliSound](https://github.com/bilisound/client-mobile)、[Salt Player](https://github.com/Moriafly/SaltPlayerSource)，以及 [Bilibili](https://www.bilibili.com/) 与 [YouTube Music](https://music.youtube.com/)。

## 免责声明

VVPlayer 是第三方开源项目，与哔哩哔哩（Bilibili）、YouTube / Google 及任何虚拟歌手版权方均无官方关联。本应用本身不提供、不托管任何音视频或歌词内容，所有媒体内容均来自对应平台，版权归原作者及版权方所有；内置图标素材仅用于个人开源学习与非商业分发展示。

## 许可

[MIT](./LICENSE) © Roitium & contributors
