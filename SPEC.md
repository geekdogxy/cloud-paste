# Cloud Paste — 产品与技术规格 (Spec)

> 基于 Cloudflare 的在线剪贴板：粘贴 / 上传文字、文件、图片，通过一个 path 分享。
> 线上地址：**https://cp.dog0.fun**

---

## 1. 目标与范围

### 1.1 核心功能

| #   | 功能       | 说明                                                                   |
| --- | ---------- | ---------------------------------------------------------------------- |
| F1  | 创建 Paste | 一次提交 = 一个 **Paste**，可同时包含 **一段文字 + 多个文件/图片**     |
| F2  | Path       | 每个 Paste 绑定一个唯一 path，访问 `cp.dog0.fun/<path>` 查看           |
| F3  | 自动 Path  | path 选填，留空自动生成 **8 位随机串，仅 `[0-9a-z]`**                  |
| F4  | 不可变     | path 已被占用 → 拒绝提交并提示更换；Paste 创建后**不可修改**           |
| F5  | 密码保护   | 可选。设了密码的 Paste，查看文字和下载文件都必须先输入密码             |
| F6  | 过期时间   | 可选：1 天 / 3 天 / 7 天 / 30 天 / 永久（默认永久）                    |
| F7  | 粘贴图片   | 在输入区直接 `Ctrl/⌘+V` 粘贴截图，自动加为附件；支持拖拽上传           |
| F8  | Admin      | 单一管理员密码登录；查看所有记录（含加密的内容）、搜索、删除、批量删除 |

### 1.2 不做（Non-goals）

- 用户注册 / 账号体系
- 编辑已有 Paste、阅后即焚
- 人机验证（Turnstile）、上传口令 —— **任何人都可上传**
- 大文件分片上传（单文件上限 20MB）

---

## 2. 技术栈

| 层          | 选型                                                                     |
| ----------- | ------------------------------------------------------------------------ |
| 运行时      | Cloudflare Workers（单个 Worker 同时提供 API + 静态资源）                |
| 后端框架    | **Hono**                                                                 |
| 前端        | **React + Vite**（SPA），`react-router` 做路由                           |
| 样式        | **Tailwind CSS v4**（`@tailwindcss/vite`），苹果风 + 轻毛玻璃            |
| 数据库      | **Cloudflare D1**（元数据 + 文字内容）                                   |
| 对象存储    | **Cloudflare R2**（文件 / 图片）                                         |
| 定时任务    | Workers Cron Trigger（清理过期内容）                                     |
| 工具链      | `cf` CLI（`cloudflare.config.ts`）、`@cloudflare/vite-plugin`、**pnpm**  |
| 语言        | JavaScript（ES6+ / ESM）；仅 `cloudflare.config.ts` 为 TS（cf CLI 要求） |
| 唯一 ID     | `uuid`（v4）用于 Paste / 文件 ID                                         |
| HTTP Client | 前端统一用 `fetch`                                                       |

> ⚠️ 与通用开发规范的差异：Workers 运行时没有文件系统，**无法使用 Winston + 文件轮转**。日志改为 `console.log(JSON)` 结构化输出，在 Cloudflare Dashboard 的 **Workers Logs** 中查看（开启 `observability`）。

---

## 3. 存储设计

### 3.1 什么放哪里

| 数据                   | 存储 | 理由                                       |
| ---------------------- | ---- | ------------------------------------------ |
| Paste 元数据、文字内容 | D1   | 文字 ≤ 1MB，D1 单行上限 2MB，查询/搜索方便 |
| 文件、图片             | R2   | 二进制大对象                               |

### 3.2 D1 表结构（`migrations/0001_init.sql`）

```sql
CREATE TABLE pastes (
  id            TEXT PRIMARY KEY,          -- uuid v4
  path          TEXT NOT NULL UNIQUE,      -- 小写，访问路径
  content       TEXT,                      -- 文字内容，可为空
  password_hash TEXT,                      -- PBKDF2 结果 (base64)，NULL = 无密码
  password_salt TEXT,
  file_count    INTEGER NOT NULL DEFAULT 0,
  total_size    INTEGER NOT NULL DEFAULT 0, -- 字节
  expires_at    INTEGER,                    -- unix ms，NULL = 永久
  created_at    INTEGER NOT NULL,           -- unix ms
  creator_ip    TEXT,                       -- CF-Connecting-IP，供 admin 排查滥用
  user_agent    TEXT
);
CREATE INDEX idx_pastes_created ON pastes(created_at DESC);
CREATE INDEX idx_pastes_expires ON pastes(expires_at) WHERE expires_at IS NOT NULL;

CREATE TABLE files (
  id          TEXT PRIMARY KEY,             -- uuid v4
  paste_id    TEXT NOT NULL REFERENCES pastes(id) ON DELETE CASCADE,
  r2_key      TEXT NOT NULL,                -- "<paste_id>/<file_id>"
  filename    TEXT NOT NULL,
  mime_type   TEXT NOT NULL,
  size        INTEGER NOT NULL,
  created_at  INTEGER NOT NULL
);
CREATE INDEX idx_files_paste ON files(paste_id);
```

### 3.3 R2 对象

- Key：`<paste_id>/<file_id>`（不用原始文件名，避免特殊字符问题）
- `httpMetadata.contentType` = 文件 MIME
- `customMetadata.filename` = 原始文件名
- **桶不公开**，所有文件经 Worker 读取（才能做密码 / 过期校验）

---

## 4. 业务规则

### 4.1 Path

- 自动生成：8 位 `[0-9a-z]`，用 `crypto.getRandomValues` 生成；与已有冲突则重试（最多 5 次）
- 自定义：**1–64 位，`[0-9a-z_-]`**，输入时自动转小写，不支持 `/`
- 保留字（不可用）：`api`、`admin`、`assets`、`raw`、`favicon.ico`、`robots.txt`
- 已过期但尚未被 Cron 清理的 path：视为**已释放**，提交时先删除旧记录再创建

### 4.2 限额

| 项                | 上限                         |
| ----------------- | ---------------------------- |
| 文字              | 1 MB                         |
| 单个文件          | **20 MB**                    |
| 每个 Paste 文件数 | 10 个                        |
| 每个 Paste 总大小 | 100 MB（Workers 请求体上限） |
| 至少包含          | 文字或文件其一               |

前端提交前先校验，后端再次校验，超限返回 `413`。

### 4.3 密码

- 哈希：WebCrypto **PBKDF2-SHA256**，100,000 次迭代，16 字节随机 salt
- 解锁：`POST /api/p/:path/unlock` 验证通过后，下发 **HttpOnly Cookie** `pt_<path>`，内容为 HMAC 签名的 `{path, exp}`，有效期 1 小时
- 之后读取内容 / 下载文件都校验该 Cookie
- 比较哈希使用常量时间比较

### 4.4 过期

- 读取时：`expires_at < now` → 按 `404` 处理
- Cron 每小时执行：查出过期 Paste → 删除 R2 对象 → 删除 D1 记录

### 4.5 Admin

- 密码存于 Worker Secret `ADMIN_PASSWORD`
- 登录成功下发 HttpOnly + Secure + SameSite=Strict Cookie `admin_session`（HMAC 签名，7 天有效）
- 签名密钥：Worker Secret `SESSION_SECRET`（随机 32 字节）
- 登录接口做简单防爆破：同一 IP 连续失败 5 次后 15 分钟内拒绝（计数存 D1 或内存均可，存 D1 更可靠）
- Admin 可直接查看加密 Paste 的内容和文件，无需输入 Paste 密码

---

## 5. API 设计

统一前缀 `/api`，JSON 响应格式：成功 `{ ok: true, data }`，失败 `{ ok: false, error: { code, message } }`。

### 5.1 公开接口

| Method | Path                         | 说明                                                |
| ------ | ---------------------------- | --------------------------------------------------- |
| `GET`  | `/api/paths/:path/check`     | 检查 path 是否可用 → `{ available }`                |
| `POST` | `/api/pastes`                | 创建 Paste（`multipart/form-data`）                 |
| `GET`  | `/api/p/:path`               | 获取 Paste；加密且未解锁 → `401 { locked: true }`   |
| `POST` | `/api/p/:path/unlock`        | body `{ password }`，成功写 Cookie                  |
| `GET`  | `/api/p/:path/files/:fileId` | 读取文件流；`?dl=1` 时以附件下载                    |
| `GET`  | `/api/p/:path/raw`           | 纯文本返回 `content`（方便 `curl`）；加密的返回 401 |

**`POST /api/pastes` 表单字段**

| 字段        | 类型                                     | 必填 | 说明         |
| ----------- | ---------------------------------------- | ---- | ------------ |
| `path`      | string                                   | 否   | 留空自动生成 |
| `content`   | string                                   | 否\* | 文字         |
| `files`     | File[]                                   | 否\* | 可多个       |
| `password`  | string                                   | 否   | 留空不加密   |
| `expiresIn` | `1h` \| `1d` \| `7d` \| `30d` \| `never` | 否   | 默认 `never` |

\* `content` 与 `files` 至少一个。

返回：`201 { path, url, expiresAt }`；path 冲突返回 `409 PATH_TAKEN`。

**写入顺序（保证一致性）**：校验 → 上传所有文件到 R2 → D1 `batch` 插入 paste + files；任一步失败则删除已上传的 R2 对象。

**`GET /api/p/:path` 响应**

```json
{
  "path": "a1b2c3d4",
  "content": "hello",
  "files": [{ "id": "…", "filename": "shot.png", "mimeType": "image/png", "size": 12345 }],
  "hasPassword": true,
  "expiresAt": 1765500000000,
  "createdAt": 1765400000000
}
```

### 5.2 Admin 接口（需 `admin_session`）

| Method   | Path                                 | 说明                               |
| -------- | ------------------------------------ | ---------------------------------- |
| `POST`   | `/api/admin/login`                   | `{ password }`                     |
| `POST`   | `/api/admin/logout`                  | 清 Cookie                          |
| `GET`    | `/api/admin/me`                      | 检查登录状态                       |
| `GET`    | `/api/admin/stats`                   | 总数、文件总大小、今日新增         |
| `GET`    | `/api/admin/pastes?q=&page=&size=20` | 分页列表，`q` 模糊匹配 path / 内容 |
| `GET`    | `/api/admin/pastes/:id`              | 详情（含加密内容）                 |
| `GET`    | `/api/admin/files/:fileId`           | 读取任意文件                       |
| `DELETE` | `/api/admin/pastes/:id`              | 删除（R2 + D1）                    |
| `POST`   | `/api/admin/pastes/batch-delete`     | `{ ids: [] }`                      |

---

## 6. 前端页面

### 6.1 路由

| 路由     | 页面                     |
| -------- | ------------------------ |
| `/`      | 创建页                   |
| `/:path` | 查看页                   |
| `/admin` | 后台（未登录显示登录框） |

Worker 对 `/api/*` 走 Hono，其余请求返回静态资源，未命中时回退 `index.html`（SPA fallback）。

### 6.2 创建页 `/`

- 顶部：Logo「Cloud Paste」
- 大号 textarea（自动增高），placeholder：「粘贴文字，或直接 ⌘V 粘贴图片」
- 拖拽区：拖入文件或点击选择；附件以卡片列表显示（图片显示缩略图），可移除
- 选项行（折叠成一行）：
  - Path 输入框，前缀显示 `cp.dog0.fun/`，失焦时调用 check 接口显示 ✓ / ✗
  - 密码输入框（可选）
  - 过期时间分段控件（Segmented Control）：1小时 / 1天 / 7天 / 30天 / 永久
- 主按钮「保存」→ 显示上传进度（用 `XMLHttpRequest` 获取进度，其余请求均用 `fetch`）
- 成功后弹出卡片：完整链接 + 「复制链接」按钮 + 「查看」

### 6.3 查看页 `/:path`

- 加密：居中毛玻璃卡片 + 密码框 + 「解锁」
- 文字：等宽字体代码块，右上角「复制」按钮
- 图片：网格预览，点击放大（lightbox）
- 其他文件：列表（图标 / 文件名 / 大小 / 下载按钮）
- 底部元信息：创建时间、过期时间
- 不存在或已过期：友好的 404 卡片 + 「新建」按钮

### 6.4 Admin `/admin`

- 登录：毛玻璃卡片 + 密码框
- 顶部统计卡片：Paste 总数 / 存储占用 / 今日新增
- 表格列：Path、内容摘要（前 50 字）、文件数、大小、🔒、过期时间、创建时间、IP、操作（查看 / 删除）
- 搜索框、分页、勾选批量删除（删除前二次确认）
- 点击行 → 侧边抽屉显示完整内容和附件

### 6.5 视觉风格（苹果风 + 轻毛玻璃）

- 背景：浅色柔和渐变（如 `from-slate-50 via-blue-50 to-indigo-50`），上面放 1–2 个大面积模糊色块
- 卡片：`bg-white/60 backdrop-blur-xl border border-white/40 shadow-sm rounded-2xl`
- 字体：`-apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", sans-serif`
- 主色：iOS 蓝 `#007AFF`；危险操作：`#FF3B30`
- 按钮：圆角 `rounded-xl`，高度 44px，按下时 `active:scale-[0.98]`
- 动效克制：`transition` 150–200ms；Toast 从顶部滑入
- **支持深色模式**（跟随系统 `prefers-color-scheme`）：卡片 `dark:bg-neutral-900/60`
- 移动端优先，最大宽度 `max-w-3xl` 居中

---

## 7. 项目结构

```
cloud-paste/
├── cloudflare.config.ts        # Worker / D1 / R2 / Cron / 域名配置
├── vite.config.js
├── package.json                # "type": "module"
├── index.html
├── migrations/
│   └── 0001_init.sql
├── src/
│   ├── worker/
│   │   ├── index.js            # Hono app 入口 + scheduled() 清理任务
│   │   ├── routes/
│   │   │   ├── pastes.js
│   │   │   └── admin.js
│   │   ├── lib/
│   │   │   ├── crypto.js       # PBKDF2、HMAC 签名 Cookie
│   │   │   ├── path.js         # 生成 / 校验 path
│   │   │   ├── storage.js      # D1 + R2 读写封装
│   │   │   └── logger.js       # 结构化 JSON 日志
│   │   └── middleware/
│   │       └── adminAuth.js
│   └── client/
│       ├── main.jsx
│       ├── App.jsx
│       ├── index.css           # @import "tailwindcss";
│       ├── api.js              # fetch 封装
│       ├── pages/
│       │   ├── Create.jsx
│       │   ├── View.jsx
│       │   └── Admin.jsx
│       └── components/
│           ├── GlassCard.jsx
│           ├── Dropzone.jsx
│           ├── FileList.jsx
│           ├── SegmentedControl.jsx
│           └── Toast.jsx
└── .env.production             # 本地 secret 文件，加入 .gitignore
```

### 7.1 `cloudflare.config.ts`（草图）

```ts
import { bindings, defineConfig, triggers } from 'cf/config';
import * as entrypoint from './src/worker/index.js' with { type: 'cf-worker' };

export default defineConfig({
  worker: {
    name: 'cloud-paste',
    entrypoint,
    compatibilityDate: '2026-12-01',
    domains: ['cp.dog0.fun'],
    bindings: {
      DB: bindings.d1({ id: '<D1_DATABASE_ID>' }),
      BUCKET: bindings.r2({ name: 'cloud-paste-files' }),
      ADMIN_PASSWORD: bindings.secret(),
      SESSION_SECRET: bindings.secret(),
    },
    triggers: [triggers.scheduled({ schedule: '0 * * * *' })],
  },
});
```

> 实现阶段需确认：静态资源 SPA fallback（`not_found_handling: single-page-application`）及 `/api/*` 优先走 Worker 在 cf 配置中的写法，以及 observability 开关。

---

## 8. 开发与部署（全部用 `cf` CLI）

### 8.1 前置

```bash
npm install --global cf        # 需要 Node.js ≥ 22.18
cf auth login
cf zones list                  # 确认 dog0.fun 已在当前账号下
```

### 8.2 初始化资源

```bash
pnpm install

# D1：显式创建，拿到 ID 填入 cloudflare.config.ts（migrations 必须用 ID）
cf d1 create --name cloud-paste-db

# R2：显式创建私有桶
cf r2 buckets create --name cloud-paste-files
```

### 8.3 数据库迁移

```bash
cf d1 migrations apply <D1_DATABASE_ID> --local   # 本地
cf d1 migrations apply <D1_DATABASE_ID>           # 线上
```

### 8.4 本地开发

```bash
cf dev          # Vite + Worker，本地模拟 D1/R2
```

本地 secret 放 `.dev.vars`（gitignore）。

### 8.5 部署

```bash
# .env.production 内容：
# ADMIN_PASSWORD=xxxx
# SESSION_SECRET=<openssl rand -hex 32>
cf deploy --secrets-file .env.production
```

`domains: ["cp.dog0.fun"]` 会在部署时自动创建 Custom Domain 及 DNS 记录与证书，无需手动添加 DNS。

### 8.6 查看日志

```bash
npx wrangler tail cloud-paste      # cf 暂不支持 tail
```

---

## 9. 安全要点

- 所有用户输入严格校验（path 正则、文件数 / 大小、`expiresIn` 枚举）
- 文件下载：非图片类型一律 `Content-Disposition: attachment`；设置 `X-Content-Type-Options: nosniff`，**HTML / SVG 强制下载**，防止 XSS
- 文字渲染使用纯文本（React 默认转义），不渲染 HTML / Markdown
- Cookie：`HttpOnly; Secure; SameSite=Strict`
- 所有 D1 查询使用参数绑定（`prepare().bind()`）
- 记录创建者 IP，方便 admin 排查滥用
- ⚠️ 已知风险：上传完全开放，可能被滥用（存放违规文件 / 刷存储）。后续如需要，可加 Cloudflare **Rate Limiting** 绑定或 Turnstile

---

## 10. 里程碑

1. **M1 后端**：D1 迁移、创建 / 读取 / 解锁 / 文件下载 API、Cron 清理
2. **M2 前端**：创建页、查看页（含粘贴图片、拖拽、进度）
3. **M3 Admin**：登录、列表、搜索、详情、删除
4. **M4 上线**：资源创建、secret、部署、绑定 `cp.dog0.fun`、冒烟测试

---

## 11. 待确认（默认值已写入上文，如需调整请告知）

1. 自定义 path 字符集 `[0-9a-z_-]`、长度 1–64、不支持 `/` 多级路径 —— 可以吗？
2. 每个 Paste 最多 10 个文件、总计 ≤ 100MB、文字 ≤ 1MB —— 可以吗？
3. 过期选项 1小时 / 1天 / 7天 / 30天 / 永久，默认「永久」—— 可以吗？
4. 是否需要深色模式（默认：跟随系统）？
5. 是否需要 `/api/p/:path/raw` 这种纯文本接口，方便命令行 `curl` 使用？
