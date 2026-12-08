# Tunesync

本地优先（Local-first / Self-hosted）的跨平台歌单智能同步工具，支持 **QQ 音乐、Spotify、Apple Music**，内置 **现场版（Live）与录音室版（Studio）偏好鉴别**、**Apple Music 跨区翻译纠偏** 以及 **本地 Web 管理界面**。

## 核心特性

- **三平台统一接入**：
  - **QQ 音乐**：支持公开歌单免登录只读，或粘贴 Cookie 读写私密歌单
  - **Apple Music**：支持浏览器 Web Token 导入（无需 $99 开发者账号），内置 `filter[isrc]` 25 条批量检索与 `l` 多语种参数跨区翻译还原
  - **Spotify**：支持 OAuth 2.0 PKCE 授权，适配 2026 Web API（`items` 结构、`limit <= 10` 分页、`snapshot_id` 轻量探测）
- **版本偏好引擎**：按歌单配置 `优先录音室版` / `优先现场版` / `保持原版本` / `严格录音室版` / `严格现场版`
- **可插拔 AI 引擎**：支持「关闭（纯规则） / 本地 Ollama 小模型（如 `qwen2.5:3b`） / 云端 OpenAI 兼容 API」自由切换
- **安全单向只增（`APPEND_ONLY`）**：写前自动去重、支持 **Dry Run 试运行预览**、审核工作台手动替换或忽略、所有凭证使用本地 AES-256-GCM 加密存入 SQLite

## 快速启动

### 方式一：Docker 快速部署（推荐）

```bash
# 一键构建并后台启动（数据持久化在当前目录 ./data 下）
docker compose up -d --build

# 查看日志
docker compose logs -f

# 停止服务
docker compose down
```

启动后浏览器访问 `http://127.0.0.1:3000` 即可使用。

> **提示**：
> - 如需在容器内连接宿主机运行的 **Ollama**，在「AI 与设置」页将 Base URL 设为 `http://host.docker.internal:11434/v1`。
> - 如需走宿主机代理访问 Spotify / Apple Music，可在 [docker-compose.yml](./docker-compose.yml) 中取消 `HTTP_PROXY` / `HTTPS_PROXY` 注释。

### 方式二：本地源码运行（Node.js 22+ & pnpm）

```bash
# 1. 安装依赖
pnpm install

# 2. 开发模式（同时启动 Fastify API :3000 和 Vite Web UI :5173）
pnpm dev

# 3. 生产构建并单端口运行（访问 http://127.0.0.1:3000）
pnpm build
pnpm start

# 4. 运行测试
pnpm test
```

## 目录结构

- `packages/shared`：前后端共享 TypeScript 类型与 Zod 校验 Schema
- `apps/server`：Node.js + Fastify + Drizzle/SQLite + 平台适配器 + 版本分类器 + 同步引擎
- `apps/web`：React + Vite + Tailwind 本地管理界面

## 开源协议

本项目基于 [GNU Affero General Public License v3.0 (AGPL-3.0)](./LICENSE) 开源。

Copyright © 2026 **listill**

## 免责声明

- 本项目为非官方的个人本地自托管工具，与 **Spotify**、**Apple Music (Apple Inc.)**、**QQ 音乐（腾讯音乐娱乐集团）** 及任何第三方音乐服务提供商均无任何隶属、合作或官方背书关系。
- 项目中涉及的所有平台名称、商标及品牌图标（SVG）均归各自版权方与商标所有者所有，仅用于界面识别与跨平台同步功能展示。
- 本项目仅提供歌单元数据读取与跨平台曲目匹配能力，不下载、缓存、转码或分发任何受版权保护的音频内容。
- 使用本工具产生的账号授权、API 调用、Cookie / Token 导入及同步行为均在用户本地设备执行，请遵守各音乐平台的服务条款（Terms of Service）及相关法律法规，使用风险由使用者自行承担。
