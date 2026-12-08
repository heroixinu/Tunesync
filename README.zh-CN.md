<p align="center">
  <img src="./docs/tunesync-lockup.svg" alt="Tunesync" height="60" />
</p>

<p align="center">
  <strong>本地优先（Local-first / Self-hosted）的跨平台歌单智能同步工具</strong><br/>
  QQ 音乐 · 网易云音乐 · Spotify · Apple Music — 内置现场版（Live）与录音室版（Studio）偏好鉴别、可插拔本地/云端 AI 与本地 Web 管理界面。
</p>

<p align="center">
  <a href="./README.md">English</a> | <strong>简体中文</strong>
</p>

---

## 核心特性

- **三平台统一接入**：
  - **QQ 音乐**：支持公开歌单免登录只读，或粘贴 Cookie 读写私密歌单与新建歌单。
  - **Spotify**：支持 OAuth 2.0 PKCE 授权，完整适配 2026 Web API（`/items`、`limit <= 10`、`snapshot_id`），支持网页版 Pathfinder 搜索加速及 Deezer/iTunes 免费 ISRC 预匹配。
  - **Apple Music**：支持浏览器 Web Token 导入（无需 $99 开发者账号），内置 25 条批量 `filter[isrc]` 检索与 `l` 多语种参数跨区翻译还原。
- **灵活的同步模式与防误删保护**：
  - **单向只增（`APPEND_ONLY`）**：写前自动去重，只追加新歌、绝不删除目标歌单已有曲目。
  - **主从镜像（`MIRROR`）**：源歌单删歌时同步移除目标歌单中由 Tunesync 写入的对应曲目（支持 Spotify、QQ 音乐及 Apple Music 仅从歌单移除，不误删资料库及手动收藏），内置 **30% 删除比例与空源歌单防清空熔断保护**。
  - **双向同步（`BIDIRECTIONAL`）**：基于三方快照差分，实现两端歌单新增与删除互相同步（`A ↔ B`），支持防重复防死循环、反向待审曲目写回源歌单以及双端独立 30% 防误删安全熔断。
  - **一对多联动同步（1 主 → N 从）**：单次创建可将同一源歌单同步到多个目标平台，批量同步时自动复用源歌单拉取；支持一键新建目标歌单、Dry Run 试运行预览、规则编辑与运行中随时停止。
- **版本偏好与跨语种匹配引擎**：
  - 按歌单独立配置：`优先录音室版` / `优先现场版` / `保持原版本` / `严格录音室版` / `严格现场版`。
  - 内置简繁体自动归一化（`opencc-js`）、中英双语标题切分与歌手中英文别名库。
  - **可插拔 AI 引擎**：支持「关闭（纯规则） / 本地 Ollama 小模型（如 `qwen2.5:3b`） / 任意 OpenAI 兼容 API」自由切换。
- **运维、导出与通知**：
  - 实时 SSE 同步终端日志、独立「同步记录」页支持 **CSV 明细** 与 **未匹配清单 Markdown** 一键导出、审核队列支持手动搜库替换。
  - 支持 **通用 Webhook（自动适配飞书 / 钉钉 / Discord / Slack）· Telegram Bot · Bark (iOS)** 消息通知推送（同步完成、失败或凭证过期自动提醒）。
  - 所有平台凭证与密钥均采用本地 **AES-256-GCM** 加密保存在 SQLite（WAL 模式）。

---

## 快速启动

### 方式一：Docker 快速部署（推荐）

```bash
# 一键构建并后台启动（本地 SQLite 数据库与密钥持久化在 ./data 目录）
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

---

## 目录结构

- `packages/shared`：前后端共享 TypeScript 类型与 Zod 校验 Schema
- `apps/server`：Node.js + Fastify + Drizzle/SQLite + 平台适配器 + 版本分类器 + 同步与通知引擎
- `apps/web`：React 19 + Vite + Tailwind CSS v4 本地管理界面

## 开源协议

本项目基于 [GNU Affero General Public License v3.0 (AGPL-3.0)](./LICENSE) 开源。

Copyright © 2026 **listill**

## 免责声明

- 本项目为非官方的个人本地自托管工具，与 **Spotify**、**Apple Music (Apple Inc.)**、**QQ 音乐（腾讯音乐娱乐集团）** 及任何第三方音乐服务提供商均无任何隶属、合作或官方背书关系。
- 项目中涉及的所有平台名称、商标及品牌图标（SVG）均归各自版权方与商标所有者所有，仅用于界面识别与跨平台同步功能展示。
- 本项目仅提供歌单元数据读取与跨平台曲目匹配能力，不下载、缓存、转码或分发任何受版权保护的音频内容。
- 使用本工具产生的账号授权、API 调用、Cookie / Token 导入及同步行为均在用户本地设备执行，请遵守各音乐平台的服务条款（Terms of Service）及相关法律法规，使用风险由使用者自行承担。
