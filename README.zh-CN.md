<p align="center">
  <img src="./docs/tunesync-lockup.svg" alt="Tunesync" height="62" />
</p>

<p align="center">
  <strong>本地优先（Local-first / Self-hosted）的跨平台歌单智能同步工具</strong><br/>
  QQ 音乐 · 网易云音乐 · Spotify · Apple Music · YouTube Music
</p>

<p align="center">
  <a href="https://github.com/listill/Tunesync/actions/workflows/ci.yml"><img src="https://github.com/listill/Tunesync/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="https://github.com/listill/Tunesync/actions/workflows/docker.yml"><img src="https://github.com/listill/Tunesync/actions/workflows/docker.yml/badge.svg" alt="Docker GHCR" /></a>
  <a href="https://github.com/listill/Tunesync/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-2563EB?style=flat-square" alt="License: AGPL-3.0" /></a>
  <img src="https://img.shields.io/badge/node-%3E%3D22-10B981?style=flat-square" alt="Node.js >= 22" />
  <img src="https://img.shields.io/badge/platforms-5%20%E4%B8%AA%E5%B9%B3%E5%8F%B0-0EA5E9?style=flat-square" alt="支持 5 个平台" />
  <img src="https://img.shields.io/badge/encryption-AES--256--GCM-0F172A?style=flat-square" alt="AES-256-GCM" />
</p>

<p align="center">
  <a href="./README.md">English</a> | <strong>简体中文</strong>
</p>

---

## 为什么做 Tunesync？

Tunesync 是一款完全自托管（支持 Mac / Linux / NAS / Docker / 公有云 VPS）的跨平台歌单持续同步引擎。相比一次性的在线歌单搬家工具，它专注于长期自动化同步：内置 **现场版（Live）与录音室版（Studio）版本偏好鉴别**、**中英日韩跨语种元数据对齐**、**防误删熔断保护** 与 **平台配额限流自适应**。

---

## 支持的音乐平台

| 平台 | 接入方式 | 读公开/私密歌单 | 写入/删歌/建单 | 特性说明 |
| --- | --- | :---: | :---: | --- |
| **QQ 音乐** | 公开免登 / 浏览器 Cookie | ✅ | ✅（Cookie） | 支持「我喜欢」与自建歌单，自动解析歌单分享链接与数字 ID |
| **网易云音乐** | 公开免登 / 浏览器 Cookie | ✅ | ✅（Cookie） | 纯 `node:crypto` 实现 `weapi` 签名（零额外依赖），支持多网关搜索容灾 |
| **Spotify** | OAuth 2.0 PKCE（可选网页加速 cURL） | ✅ | ✅ | 完整适配 2026 Web API（`/items`、`limit <= 10`），内置 `snapshot_id` 缓存、429 冷却熔断与免费 Deezer/iTunes ISRC 预匹配 |
| **Apple Music** | 浏览器 Web Token | ✅ | ✅ | 无需 $99 开发者账号；25 条批量 ISRC 检索、国区版权精准校验、仅从歌单移除不删资料库 |
| **YouTube Music** | 公开免登 / Cookie 或 Copy as cURL | ✅ | ✅（Cookie） | 直连网页端 InnerTube + `SAPISIDHASH`（避开 Data API 每日搜歌配额限制），支持官方 Songs 过滤与「喜欢的音乐 (`LM`)」 |

---

## 核心特性

### 1. 多种同步模式与防误删保护
- **单向只增（`APPEND_ONLY`）**：写前自动去重，仅追加新增曲目，永不删除目标歌单已有歌曲。
- **主从镜像（`MIRROR`）**：源歌单删歌时同步移除目标歌单中由 Tunesync 写入的对应曲目（绝不误删手动收藏或资料库原曲），内置可配置的 **防清空熔断保护**（默认 30% 比例阈值 + 空源歌单保护）。
- **双向同步（`BIDIRECTIONAL`）**：基于三方快照差分，实现两端歌单新增与删除互相同步（`A ↔ B`），杜绝死循环与重复写入，支持反向待审写回源歌单及双端独立防误删熔断。
- **一对多联动同步（1 主 → N 从）**：一次配置将同一源歌单同步至多个目标平台，批量同步自动复用源歌单拉取；支持一键新建目标歌单、Dry Run 试运行预览、跳过纯音乐/Remix/关键词过滤、定时轮询与运行中随时停止。
- **事务化批次落盘**：仅在目标平台写入确认成功后才落盘 `SYNCED` 映射，遇到 `HTTP 429` 限流时自动落盘已完成批次并在下次续传。

### 2. 版本偏好鉴别与跨语种匹配
- **按规则独立配置版本策略**：`优先录音室版` / `优先现场版` / `保持原版本` / `严格录音室版` / `严格现场版`。
- **智能双语与别名对齐**：内置简繁体归一化（`opencc-js`）、自动剥离日/韩/英文歌名附带的中文译名后缀，以及中英文艺名对照解析。
- **可插拔 AI 引擎**：
  - **关闭 AI**：纯规则 + ISRC + 别名库运行，零外部调用。
  - **本地 Ollama**：离线隐私免费，推荐 `qwen2.5:3b` / `qwen2.5:7b`。
  - **OpenAI 兼容 API**：支持 OpenAI、Gemini、DeepSeek 等任意兼容接口。

### 3. 实时差异对比、安全去重与高效审核
- **实时歌单差异对比**：一键比对源/目标歌单，清晰列出缺失曲目、目标独有曲目及 **重复/多版本副本**；支持一键 **安全去重**（自动保留本侧主版本、同 ID 重复项安全留 1 首）、跨歌单转存备份与一键补回重同步。
- **人工审核队列**：
  - 支持批量勾选与 **Shift + 点击** 区间连选、快捷筛选勾选（`≥80%` / 有候选 / 无候选）以及 **按匹配度阈值一键批准（默认 `≥ 80%`，支持 75%–90%）**。
  - 支持行内手动检索目标平台曲库替换，以及一键跳转各平台网页版或桌面客户端试听核对。
- **分页同步明细与导出**：实时 SSE 同步日志终端、服务端分页曲目映射查询，以及 **CSV 明细** 与 **未匹配曲目 Markdown** 一键导出。

### 4. 安全防护、公有云部署与一键备份
- **本地 AES-256-GCM 静态加密**：所有平台 Cookie、OAuth Token 与 API Key 均在本地加密后存入 SQLite（WAL 模式）。
- **访问密码安全与桌面锁屏界面（公有云 / VPS 友好）**：
  - 可在「系统设置 → 访问密码与公有云安全」中随时开启/修改/关闭，或启动时通过环境变量 `TUNESYNC_PASSWORD` 强制启用。
  - 采用 `scrypt` 随机加盐哈希、`HMAC-SHA256` 签名 `HttpOnly` 会话 Cookie（自动识别 HTTPS 反代开启 `Secure` 标记）、单 IP 防爆破限流（15 分钟 8 次锁定）及 **一键退出所有已登录设备**。
- **配置与映射数据一键备份 / 导入**：
  - 一键导出包含账号配置、同步规则、曲目映射、基准快照、待审队列、曲库缓存与系统设置的 JSON 备份（默认安全脱敏，可选含登录凭证用于整机/NAS 迁移），导入新设备时自动以目标设备的 `master.key` 重新加密落库，支持 **合并导入** 与 **原子覆盖恢复**。
- **消息通知推送**：支持 **通用 Webhook（自动适配飞书 / 钉钉 / Discord / Slack）· Telegram Bot · Bark (iOS)**，同步完成、失败或凭证过期即时提醒。

---

## 快速启动

### 方式一：Docker / GHCR 预构建镜像（推荐，支持 `amd64` 与 `arm64`）

无需克隆代码或本地编译，直接拉取多架构镜像（完美支持 x86 服务器、群晖 / 飞牛 NAS、Apple Silicon 与树莓派）：

```bash
docker run -d \
  --name tunesync \
  --restart unless-stopped \
  -p 3000:3000 \
  -v "$(pwd)/data:/app/data" \
  ghcr.io/listill/tunesync:latest
```

或使用 Docker Compose 编排启动：

```bash
git clone https://github.com/listill/Tunesync.git
cd Tunesync

# 拉取预构建 GHCR 镜像并后台启动（如需本地源码构建可加 --build）
docker compose pull && docker compose up -d

# 查看日志
docker compose logs -f

# 停止服务
docker compose down
```

启动后浏览器访问 `http://127.0.0.1:3000` 即可使用。

> **Docker 提示**
> - **连接宿主机 Ollama**：在「系统设置 → AI 引擎」中将 Base URL 设为 `http://host.docker.internal:11434/v1`。
> - **网络代理**：如需通过代理访问 Spotify / Apple Music / YouTube Music，可在 [docker-compose.yml](./docker-compose.yml) 中取消 `HTTP_PROXY` / `HTTPS_PROXY` 注释。

### 方式二：本地源码运行（Node.js 22+ & pnpm 9+）

```bash
# 1. 安装依赖
pnpm install

# 2. 开发模式（同时启动 Fastify API :3000 与 Vite Web UI :5173）
pnpm dev

# 3. 生产构建并单端口运行（http://127.0.0.1:3000）
pnpm build
pnpm start

# 4. 运行单元测试与端到端测试
pnpm test
```

### 公有云 / VPS 部署建议

如需部署在公网 VPS、云服务器或通过域名远程访问：

```bash
HOST=0.0.0.0 \
PORT=3000 \
TUNESYNC_PASSWORD="你的高强度密码" \
SPOTIFY_REDIRECT_URI="https://music.example.com/api/auth/spotify/callback" \
pnpm start
```

- 建议前置 **HTTPS 反向代理**（Caddy / Nginx / Cloudflare Tunnel），并透传 `X-Forwarded-Proto: https` 与 `X-Forwarded-For`，系统会自动为会话 Cookie 启用 `Secure` 标记并按真实客户端 IP 执行防爆破限流。
- 如忘记在界面中设置的密码，直接通过环境变量设置 `TUNESYNC_PASSWORD` 并重启服务即可接管重置。

---

## 环境变量说明

| 变量名 | 默认值 | 说明 |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | 监听地址（Docker / 公网访问设为 `0.0.0.0`） |
| `PORT` | `3000` | Web UI 与 API 统一端口 |
| `DATA_DIR` | `./data` | SQLite 数据库与 `.master.key` 持久化目录 |
| `TUNESYNC_MASTER_KEY` | *(首次自动生成)* | 可选 32 字节 Hex 或口令，用于本地 AES-256-GCM 凭证加密 |
| `TUNESYNC_PASSWORD` | *(默认关闭)* | 可选全局访问密码（配置后启动即强制开启锁屏验证） |
| `SPOTIFY_REDIRECT_URI` | `http://127.0.0.1:3000/api/auth/spotify/callback` | Spotify OAuth 2.0 PKCE 回调地址 |
| `HTTP_PROXY` / `HTTPS_PROXY` | *(未设置)* | 可选出站代理地址 |

---

## 目录结构

```text
Tunesync/
├── packages/shared      # 前后端共享 TypeScript 类型与 Zod 校验 Schema
├── apps/server          # Node.js + Fastify + Drizzle/SQLite + 5 平台适配器
│   ├── src/adapters/    # QQ 音乐、网易云音乐、Spotify、Apple Music、YouTube Music
│   ├── src/core/        # 同步引擎、匹配器、版本分类器、密码鉴权、备份恢复、通知推送
│   └── src/routes/      # REST API 与 SSE 实时进度流
├── apps/web             # React 19 + Vite + Tailwind CSS v4 Web 管理界面
├── Dockerfile           # 多阶段生产容器镜像构建文件
└── docker-compose.yml   # 一键自托管部署编排文件
```

---

## 技术栈

- **后端**：TypeScript、Node.js 22+、Fastify、Drizzle ORM、`better-sqlite3`、Zod、`croner`、`opencc-js`
- **前端**：React 19、Vite 6、Tailwind CSS v4、Lucide Icons
- **测试**：Vitest（23 项单元与端到端集成测试）

---

## 开源协议

本项目基于 [GNU Affero General Public License v3.0 (AGPL-3.0)](./LICENSE) 开源。

Copyright © 2026 **listill**

## 免责声明

- 本项目为非官方的个人本地自托管开源工具，与 **QQ 音乐（腾讯音乐娱乐集团）**、**网易云音乐**、**Spotify**、**Apple Music (Apple Inc.)**、**YouTube Music (Google LLC)** 及任何第三方音乐服务提供商均无任何隶属、合作或官方背书关系。
- 项目中涉及的所有平台名称、商标及品牌图标（SVG）均归各自版权方与商标所有者所有，仅用于界面识别与跨平台同步功能展示。
- 本项目仅提供歌单元数据读取与跨平台曲目匹配能力，不下载、缓存、转码或分发任何受版权保护的音频内容。
- 使用本工具产生的账号授权、API 调用、Cookie / Token 导入及同步行为均在用户自有设备执行，请遵守各音乐平台的服务条款（Terms of Service）及相关法律法规，使用风险由使用者自行承担。
