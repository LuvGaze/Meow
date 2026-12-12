# 喵唔喵图床（Meow）

基于 **SvelteKit + adapter-node** 的开源单人图床：图片与元数据都存放在你自己的 GitHub 仓库，站点只负责鉴权、上传代理与访问加速。

- 技术栈：SvelteKit 2（Svelte 4）+ TypeScript + Vite，`@sveltejs/adapter-node` 输出 Node 服务
- 定位：单人使用、开源、预留 V2 扩展能力
- 交付内容：完整源码、内置开发/构建命令、`.env.example`、本构建&部署文档

---

## 一、功能清单（V1）

| 模块 | 说明 |
| --- | --- |
| 初始化向导 `/setup` | 四步引导：连接仓库（可用 Token 直接读取仓库列表选择）→ 账号与安全 → 上传与 CDN → 完成；支持上一步/下一步，每步实时校验；完成后 `installed=true`，向导永久关闭。若检测不到可用 Token，全站自动拦回向导的「修复模式」（校验管理员密码后重新绑定） |
| 登录 `/login` | 管理员账号 + 密码登录，密码 bcrypt 校验，签发 `HttpOnly + Secure + SameSite=Lax` 会话 Cookie；同 IP 10 分钟内失败 5 次锁定 |
| 上传 `/upload` | 拖拽 / 剪贴板粘贴、自定义存储路径、MD5 秒传查重、大小双重校验（前端 + 服务端）；实时进度 / 速度 / 剩余时间，队列为全局单例，切换页面不中断、不丢状态 |
| 画廊 `/gallery` | 瀑布流 / 网格 / 列表三种排版（选择会被记住）；默认加载缩略图，可一键切换原图；多选后支持批量删除、批量添加/移除标签；顶部统计卡展示图片数量、仓库体积（2 GB 参考上限）与最大图片，可展开标签、按月分布；按标题/描述/文件名/标签检索、标签筛选、异常标红；滚动分批渲染 |
| 图片详情 | 大图预览、编辑标题/描述/标签、一键复制 Markdown / HTML / 外链、二次确认删除 |
| 设置 `/settings` | 在线修改非敏感配置（上限、路由、站点地址、CDN、会话有效期），保存后自动 commit 回仓库 `config.json` |
| 图片访问 | `/{file_path}` 或自定义路由 → 遍历 CDN 列表（HEAD 800ms 超时、成功缓存 60s）→ 302 跳转第一个可用节点 |

V2 预留（未实现）：相册分组、访问统计、PicGo API、前端压缩转 WebP、分片上传。

---

## 二、目录结构

```
图床/
├─ .github/workflows/          # CI：推送到 main 自动构建镜像并推送 GHCR
├─ config.json                 # 站点配置（提交到仓库；Vercel 运行时从这里读取）
├─ .env.example                # 环境变量模板（不含真实密钥）
├─ Dockerfile                  # 多阶段构建，仅供 GitHub Actions 构建镜像使用
├─ .dockerignore
├─ start.mjs                   # 容器启动入口（放宽请求体大小限制后加载 build/）
├─ svelte.config.js            # 适配器选择：Docker/本机用 adapter-node，Vercel 用 adapter-vercel
├─ vite.config.ts
├─ package.json
├─ static/
│  └─ favicon.svg
├─ src/
│  ├─ app.html / app.css / app.d.ts
│  ├─ hooks.server.ts          # 初始化保护、会话校验、同源(CORS)校验、安全响应头
│  ├─ lib/
│  │  ├─ types.ts              # 前后端共享类型
│  │  ├─ client/               # 浏览器端工具（MD5、复制、格式化、Toast）
│  │  ├─ components/           # Modal / Toast / ImageDetail
│  │  └─ server/
│  │     ├─ config.ts          # config.json 读写与规范化
│  │     ├─ crypto.ts          # 主密钥、AES-256-CBC、Token 加解密
│  │     ├─ session.ts         # HMAC 签名会话 Cookie
│  │     ├─ ratelimit.ts       # 登录失败限流
│  │     ├─ github.ts          # GitHub Contents API 封装与错误翻译
│  │     ├─ meta.ts            # meta/images.json 读写、备份、回滚
│  │     ├─ images.ts           # 上传/编辑/删除事务与校验
│  │     ├─ stats.ts            # 画廊统计（数量/体积/标签/按月）
│  │     ├─ cdn.ts             # CDN 探测与 302 解析
│  │     ├─ paths.ts           # 路径校验、重名后缀、外链拼接
│  │     ├─ tags.ts / setup.ts / errors.ts
│  └─ routes/
│     ├─ +layout.svelte / +layout.server.ts / +page.server.ts / +error.svelte
│     ├─ setup/                # 初始化向导（四步）
│     ├─ login/                # 登录页
│     ├─ upload/               # 上传页
│     ├─ gallery/              # 画廊页
│     ├─ settings/             # 设置页
│     ├─ [...path]/+server.ts  # 图片 302 CDN 路由
│     └─ api/                  # 后台接口（auth / setup / upload / images / settings / cdn / meta）
└─ data/                       # 运行时生成，已加入 .gitignore（不提交；Docker 下对应宿主机 ./data）
   ├─ config.json              # 运行时配置（首次启动由应用默认值生成，设置页修改写这里）
   ├─ master.key               # 加密主密钥（0600），首次启动自动生成
   ├─ secret.json              # AES-256-CBC 加密后的 GitHub Token（0600）
   └─ cache/meta.json          # 元数据快照：加速画廊、网络异常时兜底（可随时删除）
```

> 图片与元数据本身存放在 GitHub 仓库：图片落在自定义路径，元数据在 `meta/images.json`，备份在 `meta/backup/`。

---

## 三、环境要求

- Node.js **18+**（推荐 20 LTS 及以上，内置 `fetch`）
- 一个 GitHub 仓库（公开/私有均可）
- GitHub Token：**Fine-grained** 或 **Classic**，需具备该仓库 **Contents 读写** 权限

---

## 四、本地开发

```bash
npm install
npm run dev        # http://localhost:5173
```

首次访问任意页面会自动跳转 `/setup`，按四步向导完成初始化后跳转登录页。
开发环境使用 `http://localhost`，会话 Cookie 的 `Secure` 标记仅在 HTTPS 下自动启用，便于本地调试。

其他命令：

```bash
npm run check      # svelte-check 类型检查
npm run build      # 验证生产构建（Docker 场景产出 build/；Vercel 上由平台自动构建）
```

---

## 五、部署方式总览

两种官方部署方式，代码完全一致，构建时按环境自动选择适配器（`svelte.config.js`）：

| 方式 | 适用场景 | 交付方式 | 数据持久化 |
| --- | --- | --- | --- |
| Docker（推荐） | 自有服务器 / NAS | GitHub Actions 构建镜像推送到 GHCR，服务器只拉取运行 | 宿主机 `./data` 数据卷，功能完整 |
| Vercel | 无服务器、想要免运维公网地址 | 平台自行构建，`adapter-vercel`（`VERCEL=1` 时启用） | 无本地磁盘，配置以仓库 `config.json` 为准 |

---

## 六、Docker 部署（推荐）

镜像由 GitHub Actions 自动构建并推送到 GHCR，服务器上**只拉取现成镜像运行**，不需要在服务器上构建、不需要装 Node、也不需要拉取源码。

### 1. 环境变量

| 变量 | 必填 | 说明 |
| --- | --- | --- |
| `PORT` | 否 | 监听端口，默认 `3000` |
| `ORIGIN` | 生产建议 | 对外访问地址（如 `https://img.example.com`），用于正确生成绝对地址与 Cookie |
| `SETUP_TOKEN` | 否 | 一次性初始化令牌，设置后 `/setup` 需输入该令牌才能继续；初始化完成后可移除 |
| `GITHUB_TOKEN` | 否 | 配置后优先于 `data/secret.json`，适合在 `.env` 中固定；也可留空，在初始化向导中填写 |
| `MASTER_KEY` | 否 | 32 字节（64 位 hex），用于加密 Token 与签名会话；留空则首次启动自动生成 `data/master.key` |
| `BODY_SIZE_LIMIT` | 否 | 请求体上限，默认由 `start.mjs` 设为 `128M` |
| `DATA_DIR` | 否 | 数据目录，容器内固定为 `/app/data`（对应宿主机 `./data`） |
| `CONFIG_PATH` | 否 | 配置文件路径，容器内固定为 `/app/data/config.json` |

### 2. 拉取并启动

服务器上不需要源码，也不需要 compose，一条 `docker run` 即可：

```bash
docker pull ghcr.io/luvgaze/meow:latest

docker run -d --name meow --restart unless-stopped \
  -p 3000:3000 \
  -e ORIGIN=https://你的域名 \
  -e GITHUB_TOKEN=ghp_xxx \
  -v "$(pwd)/data:/app/data" \
  ghcr.io/luvgaze/meow:latest
```

- 访问 `http://服务器IP:3000`，未初始化会自动跳转 `/setup`
- 数据全部落在执行命令所在目录的 `data/`（`master.key`、`secret.json`、`config.json`、元数据缓存），**必须备份**
- 不传 `GITHUB_TOKEN` 也可，在首次向导里填写；`MASTER_KEY` 留空则自动生成到 `data/master.key`
- 升级：`docker rm -f meow`，重新执行上面的 `docker pull` + `docker run`，`data/` 保持不变
- 容器以非 root 用户运行；设置页修改写的是 `data/config.json`，不会被重建镜像覆盖
- 镜像包设为 Private 时，拉取前需 `docker login ghcr.io -u <账号> -p <Token>`；国内服务器拉取慢可配置镜像加速
- 查看日志：`docker logs -f meow`

### 3. 镜像从哪来（GitHub Actions + GHCR）

仓库内置 `.github/workflows/docker-image.yml`：**每次推送到 `main`（或打 `v*` 标签）都会自动构建镜像并推送到 GitHub Container Registry**，无需配置任何密钥（使用仓库自带的 `GITHUB_TOKEN`）。

- 镜像地址：`ghcr.io/luvgaze/meow:latest`，同时生成 `sha-xxxxxxx`（每次提交）与 `v1.0.0`（打标签时）
- 首次构建后到仓库 **Packages** 页面把该包的可见性设为 `Public`，服务器才能免登录拉取
- 若构建失败并报 `permission_denied`，检查 Settings → Actions → General → Workflow permissions 是否为「Read and write permissions」
- 需要 ARM 架构（树莓派、部分 NAS）时，把工作流里的 `platforms: linux/amd64` 改成 `linux/amd64,linux/arm64`，构建时间会翻倍
- 仓库里的 `Dockerfile`、`.dockerignore` 只服务于 CI 构建，服务器部署时用不到

### 4. 反向代理（Nginx 示例）

```nginx
location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    client_max_body_size 128m;
}
```

启动时设置 `ORIGIN=https://img.example.com`，保证 Cookie 的 `Secure` 与 302 外链地址正确。

---

## 七、Vercel 部署（免服务器）

> 功能与 Docker 一致，但受 Vercel 平台限制（见本节末尾）。图片本身仍然存在你的 GitHub 仓库、通过 CDN 直出，Vercel 只承担页面渲染与接口转发。

### 部署步骤

1. 把本仓库推送到 GitHub（`config.json` 一并提交，首次部署可以为 `installed: false`）。
2. 在 Vercel 新建项目并导入该仓库，构建配置保持默认：
   - **Framework Preset**：`SvelteKit`
   - **Root Directory**：仓库根目录
   - **Build Command / Output Directory**：留空或使用默认值，**不要把 Output Directory 填成 `build`**（会报 `No entrypoint found in "/vercel/build"`）
   - **Node.js Version**：选当前受支持的版本（如 `22.x` / `24.x` / `26.x`）。函数运行时会自动跟随这里的选择，代码里不写死版本，避免某个版本停产后报「自定义运行时已停产」
3. 在 Settings → Environment Variables 添加变量（Production + Preview）：

| 变量 | 必填 | 说明 |
| --- | --- | --- |
| `GITHUB_TOKEN` | **是** | Serverless 无 `data/secret.json`，Token 只能来自环境变量；需 Contents 读写权限 |
| `MASTER_KEY` | **是** | 32 字节密钥（64 位 hex）。不配置则每次冷启动都会换密钥，登录态失效、Token 无法解密 |
| `GITHUB_REPO` | 建议 | `owner/repo`，Serverless 下用它定位仓库并读取其中的 `config.json` |
| `GITHUB_BRANCH` | 否 | 配合 `GITHUB_REPO`，默认 `main` |
| `ORIGIN` | 建议 | 站点地址，如 `https://img.vercel.app` |
| `SETUP_TOKEN` | 否 | 初始化令牌，设置后 `/setup` 需先输入 |

4. Deploy。首次访问会自动进入 `/setup` 完成初始化；配置提交到仓库 `config.json` 后，各实例按 60 秒缓存从仓库读取，多实例保持一致。

### 与 Docker 的差异

| 项目 | Docker | Vercel |
| --- | --- | --- |
| 配置来源 | `./data/config.json`（本地文件） | 仓库 `config.json`（运行时读取，60 秒缓存） |
| 设置页保存 | 写本地 + 提交仓库 | 仅提交仓库，下一次读取生效 |
| Token 存储 | `data/secret.json` 加密 或 环境变量 | 只能用环境变量 |
| 数据目录 | `./data` 持久卷 | `/tmp`（冷启动清空，仅作临时缓存） |

### Vercel 平台限制

- **请求体上限 4.5 MB**：单张图片超过该大小会被平台直接拒绝，建议把设置页的 `maxSizeKB` 调到 4096 以下。
- **函数执行时间**：Hobby 计划默认 10 秒，超大图片上传、批量删除大量图片可能超时。
- **文件系统只读**：元数据缓存写在 `/tmp`，冷启动后重建；不影响仓库里的真实数据。
- **API 频率**：每次读取配置、画廊、上传都会调用 GitHub API，个人使用足够，切勿公开给多人高频使用。

---

## 八、数据与安全说明

1. **config.json**（提交到仓库）：仓库信息、`maxSizeKB`、CDN 列表、`imageRoute`、`siteUrl`、`installed`、管理员账号 `adminUsername`、管理员密码 bcrypt 哈希 `adminPasswordHash`。Docker 下修改会同时写入本地并自动 commit 回仓库；Vercel 下无本地磁盘，直接以仓库中的 `config.json` 为准。
2. **data/secret.json + data/master.key**（不提交）：GitHub Token 使用 AES-256-CBC 加密存储，主密钥首次启动自动生成，权限 0600（Windows 上 chmod 会被忽略）。
3. Token 仅在服务端内存中解密，**不落盘明文、不写日志、不返回前端**；前端所有仓库读写都走后端代理。
4. 会话 Cookie 为 HMAC 签名（密钥来自主密钥），`HttpOnly + Secure + SameSite=Lax`，默认有效期 7 天，可在向导/设置页调整。
5. 同源校验：`hooks.server.ts` 中拒绝 `Origin` 与本站不同的请求；后台接口全部校验会话。
6. 删除 `data/` 目录即可重置 Token 与主密钥，此时需要重新走一次 `/setup`（把 `config.json` 的 `installed` 改回 `false`）。

### Token 的持久化方式（三选一）

| 方式 | 存放位置 | 适用场景 | 说明 |
| --- | --- | --- | --- |
| 初始化向导保存（默认） | `data/secret.json` + `data/master.key` | 本机/单机部署 | AES-256-CBC 加密，权限 0600；**代码更新不会动 `data/`**，但手动清空目录或换机器会丢失 |
| `.env` 环境变量（推荐个人自用） | 项目根 `.env`（已被 `.gitignore` 忽略） | 本地开发、长期使用 | 填写 `GITHUB_TOKEN`；服务端启动时自动加载，优先级高于 `data/secret.json`，与仓库代码完全解耦 |
| `.env` 环境变量（推荐） | 项目根 `.env`（已被 `.gitignore` 忽略） | Docker 部署、长期使用 | 填写 `GITHUB_TOKEN`；容器启动时自动加载，优先级高于 `data/secret.json`，与仓库代码完全解耦 |
| 平台环境变量（Vercel 必填） | Vercel 项目 Settings → Environment Variables | Vercel 部署 | Serverless 文件系统只读，没有 `data/secret.json`，只能通过环境变量提供 `GITHUB_TOKEN` 与 `MASTER_KEY` |

补充：

- `DATA_DIR` 可把 `data/` 指到仓库外的固定路径（如 `/var/lib/meow`），升级、重新部署、`git clean` 都不会影响。
- `data/master.key` 与 `data/secret.json` 必须成对备份；只丢其中一个都会导致 Token 无法解密。
- Token 丢失不必重新初始化：登录后到「设置 → GitHub 访问令牌」重新绑定即可；若连登录都进不去（Token 完全缺失时全站会被拦回 `/setup`），引导页会自动切换为「修复模式」，校验管理员密码后重新绑定 Token，账号与仓库配置保持不变。

---

## 九、常见问题

- **提示 401 / 403**：Token 无效、过期或缺少该仓库 Contents 读写权限。Fine-grained Token 需在 Repository permissions 中开启 `Contents: Read and write`。
- **提示 429 / 触发限流**：GitHub API 频控或登录锁定。GitHub 侧请稍后重试，登录锁定 10 分钟后自动解除。
- **409 元数据冲突**：多标签页同时编辑所致。页面会提示刷新，系统不会静默覆盖数据。
- **图片 404（所有 CDN 探测失败）**：检查 CDN 地址模板（`{owner}/{repo}/{branch}` 会被替换）与仓库可见性；私有仓库的 jsDelivr 不可用，可改用带 Token 的自建代理或 `raw.githubusercontent.com` 直链。
- **上传体积受限**：确认 `maxSizeKB` 配置与 `BODY_SIZE_LIMIT`（反向代理的 `client_max_body_size` 也需放宽）。
- **CDN 地址模板**：支持 `{owner}`、`{repo}`、`{branch}` 占位符；也可以直接使用 `{filePath}` 或 `{path}` 占位符（例如 `https://ghproxy.net/https://raw.githubusercontent.com/{owner}/{repo}/{branch}/{filePath}`），两种写法可混用。
- **data/ 目录丢失或 Token 过期**：登录后进入「设置 → GitHub 访问令牌」重新绑定即可，无需重新初始化；容器部署下直接在 `.env` 里配置 `GITHUB_TOKEN` 会更省事。
- **元数据 JSON 损坏**：画廊页会提示错误并提供「回滚最近备份」，备份位于仓库 `meta/backup/`。
- **画廊缩略图不显示**：缩略图通过 `images.weserv.nl` 按宽度转 WebP，仅能读取公开仓库；私有仓库请改为 Public。该服务不可达时会自动回退原图（可在工具栏「显示 → 原图」强制使用原图）。
- **画廊加载慢或整页卡住**：元数据内存缓存 60 秒，并落盘到 `data/cache/meta.json`；若仍卡顿，多为一次性加载原图过大，切换为缩略图或改用「列表 / 网格」排版。
- **Vercel 报 `No entrypoint found in "/vercel/build"`**：项目设置里的 Output Directory 被填成了 `build`。改回默认（留空）后重新部署即可，构建产物由 `adapter-vercel` 输出到 `.vercel/output`。
- **Vercel 上登录后立刻掉线 / 提示会话过期**：未配置 `MASTER_KEY`，每次冷启动主密钥都会变。配置固定密钥后重新部署。
- **Vercel 上图片上传失败（413 等）**：Vercel 请求体上限 4.5 MB，请把 `maxSizeKB` 调到 4096 以下，或改用 Docker 部署。
