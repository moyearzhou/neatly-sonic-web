# Neatly Sonic Web

Neatly 设备云的浏览器管理与远控界面，基于 Sonic 前端 Fork 维护。提供设备中心、Android / iOS / 原生鸿蒙远控、多设备同屏、安装包与 Jenkins 产物管理、操作审计和会话重放。

前端使用 Vue 3、Vite 2 和 Element Plus。中心业务请求经过 Gateway；设备画面与控制连接按 Agent 路由，不由静态 Web 服务直接连接 USB 设备。

## 关联项目与请求链路

| 项目 | 职责 |
| --- | --- |
| [neatly-sonic-server](https://github.com/moyearzhou/neatly-sonic-server) | 登录、权限、设备管理、任务、文件和审计 |
| [neatly-sonic-agent](https://github.com/moyearzhou/neatly-sonic-agent) | 部署在连接真机的电脑上，提供设备控制和画面 |
| [nealty-mst-client](https://github.com/moyearzhou/nealty-mst-client) | 复用相同后端的独立原生客户端 |

```text
浏览器 ── Web Nginx ── /server/ ── Gateway:3000 ── Controller / Folder
   └──── 按 Agent 地址建立 WebSocket ── 设备主机 Agent ── 真机
```

Web 页面可访问、登录成功和 Agent 在线，都不能单独证明客户端到设备的远控链路可用。

## 功能与目录

- 设备发现、手机 / 平板分组、设备截图封面和占用状态。
- Android、iOS、原生鸿蒙画面、触控、键盘输入、画质及帧率设置。
- 单设备与多设备同屏、全屏、操作轨迹与显示设置。
- 项目安装包库、逐设备安装反馈、Jenkins 产物按需下载。
- 用户 / 角色 / 资源管理、操作日志、审计采样和会话时间轴重放。

| 路径 | 用途 |
| --- | --- |
| `src/views/` | 业务页面、设备中心、项目及设置 |
| `src/views/RemoteEmulator/` | 三平台远控、Agent 地址解析与视频渲染 |
| `src/components/` | 共用界面和包库 / 审计组件 |
| `src/http/axios.js` | API 地址与 SonicToken 请求头 |
| `src/router/index.js` | History 路由配置 |
| `test/` | 使用 Node test runner 的回归测试 |
| `public/`、`index.html` | 静态资源与入口 |
| `nginx.conf` | 生产静态服务、API / WebSocket 代理及入口缓存策略 |
| `Dockerfile`、`replace.sh` | Web 运行镜像及启动入口 |

多设备同屏提供并排操作界面，不代表所有动作均具有跨设备原子同步保证。平台能力受设备、驱动和浏览器限制，见 Agent README。

## 开发环境

- 推荐使用已有构建验证的 Node.js 18 和配套 npm。仓库当前使用 Vite 2，不要直接假定最新 Node.js 与现有配置兼容。
- 安装依赖使用已提交的 `package-lock.json`。
- 开发前启动中心服务，Gateway 默认监听本机 3000。
- 浏览器优先使用支持所需 WebCodecs / MediaSource 能力的 Chromium 系浏览器。原生鸿蒙 WebCodecs 需要 HTTPS 或 localhost 安全上下文。

### 安装、启动和构建

```sh
npm ci
npm run dev
```

开发服务默认位于 `http://localhost:3002`，端口在 [vite.config.js](vite.config.js) 中配置。

```sh
npm run build
npm run serve -- --host 127.0.0.1
```

构建产物在 `dist/`。preview 仅用于预览静态产物，不会自动提供 `/server/` API 代理；完整联调应使用下面的 Nginx / Compose 部署。

`package.json` 中的 `eslint` 和 `eslint:quiet` 含 `--fix`，运行会修改源码。只检查时可使用：

```sh
npx eslint src/ --ext .js,.vue
node --test test/*.test.mjs
```

## 地址和配置

当前代码没有统一的 `VITE_API_URL` 运行时变量，修改镜像环境变量不会自动更改 API 地址。

| 项目 | 当前行为 / 配置位置 |
| --- | --- |
| 开发 API | [src/http/axios.js](src/http/axios.js) 中固定为 `http://localhost:3000/server/api` |
| 生产 API | 同源 `/server/api`，由部署代理转发到 Gateway |
| 开发端口 | `vite.config.js` 中为 3002 |
| 页面路由 | History 模式，服务器需回退到 `index.html` |
| 登录凭据 | 浏览器保存 SonicToken，API 请求通过同名请求头发送 |
| Agent 局域网地址 | 由 Server 返回的 Agent host/port 生成 |
| Agent 跨网络地址 | 在设备中心的 Agent 管理中配置 `remoteUrl` |
| HTTPS 远控 | HTTPS 页面仅接受可用的 `wss://` Agent 地址 |

开发后端不在本机时，调整 `src/http/axios.js` 的开发地址，或在本机提供指向实际后端的 3000 端口入口；从另一台电脑访问 3002 时，浏览器中的 localhost 指向那台访问电脑。

Agent 远程地址示例为 `wss://agent.example.com`。地址必须是 origin，不带业务路径、账号、查询参数或令牌；程序会追加 `/websockets/…` 路径。证书和 DNS 都要对访问浏览器有效。

## 部署方式一：与 Server 使用 Docker Compose

推荐使用 Server 仓库的 Compose 统一部署；其 Web 服务名为 `sonic-client-web`，Gateway 服务名为 `sonic-server-gateway`。

在本仓库根目录构建本 Fork 镜像：

```sh
npm ci
npm run build
docker build -t neatly/sonic-client-web:local .
```

按 [Server README](https://github.com/moyearzhou/neatly-sonic-server#docker-compose-部署) 构建后端并生成本地镜像 Compose，确保 Web 镜像指向 `neatly/sonic-client-web:local`，再启动整套服务。

镜像的 Nginx 在 80 端口提供页面，将 `/server/` 前缀去掉后转发至 `sonic-server-gateway:3000`，并支持 WebSocket Upgrade。该配置使用 Docker 内置 DNS `127.0.0.11`；Gateway 必须位于同一可解析的 Docker 网络中。

Dockerfile 基于 `sonicorg/sonic-client-web-base:v1.0.0`，启动脚本还会启动供现有功能使用的 headless Chrome。单独只部署静态文件时，不会自动包含该运行环境。

也可以将本仓库镜像加入已有后端网络，实际网络名以 `docker network ls` 为准：

```sh
export SONIC_DOCKER_NETWORK=yourproject_sonic-network
docker run -d --name neatly-web --restart unless-stopped \
  --network "$SONIC_DOCKER_NETWORK" -p 8080:80 \
  neatly/sonic-client-web:local
```

此时访问 `http://<主机>:8080`。不要直接运行没有 Gateway 网络的孤立 Web 容器后，把页面能打开当作部署完成。

## 部署方式二：静态文件与自有 Nginx

先执行 `npm run build`，将 `dist/` 内容复制到部署主机的静态目录。下面是后端 Gateway 位于同机 3000 端口时的 HTTP 内网示例：

```nginx
server {
    listen 8080;
    server_name _;
    root /srv/neatly/web;
    include /etc/nginx/mime.types;
    client_max_body_size 513m;

    location = /index.html {
        add_header Cache-Control "no-store, no-cache, must-revalidate" always;
    }

    location / {
        try_files $uri $uri/ /index.html;
    }

    location /server/ {
        proxy_pass http://127.0.0.1:3000/;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
    }
}
```

根据实际环境替换静态目录、Gateway 地址、端口和上传限制，先执行 `nginx -t` 再 reload。根路径部署与现有资源 / 路由配置一致；部署到子路径需要同时调整 Vite base 和 Router history base。

此示例覆盖页面与业务 API。若需要仓库镜像内的 Chrome 调试等附加功能，另行配置对应服务及代理。公网部署在外层入口配置 HTTPS，并为各 Agent 提供对应的 WSS 入口；只给 Web 域名配置 HTTPS 不能解决 Agent 的混合内容问题。

仓库自带 Nginx 还包含 Swagger 聚合配置和 `/chrome/` 代理。独立部署需要这些功能时，参考 [nginx.conf](nginx.conf)，将 Docker 服务名和 DNS 改成实际环境。

## 部署检查

1. 能访问登录页；刷新 `/Index/Devices` 等深层路由不会出现 Nginx 404。
2. 浏览器 Network 中 `/server/api/controller/users/loginConfig` 等请求能到达后端，API 返回 JSON 而不是 `index.html`。
3. 登录后设备列表正常，权限与账号匹配。
4. 分别连接实际使用的平台设备，核对画面、输入、释放和重连。
5. 跨网络或 HTTPS 场景检查浏览器到 Agent 的 DNS、证书及 WebSocket 连接。
6. 使用审计功能时，核对采样、读取和重放权限；新增后端功能需要 Controller 和 Web 配套更新。

升级时替换完整 `dist/`，保证入口与带哈希资源属于同一构建。仓库 Nginx 已对 `index.html` 设置重新校验策略；外层 CDN / 代理也应遵循该策略。

## 常见问题

| 现象 | 排查方向 |
| --- | --- |
| 页面能打开，但登录 / 列表失败 | `/server/` 是否代理到正确 Gateway；是否误将 API 请求回退到 index.html |
| 开发页面访问了错误后端 | 开发 API 固定为 localhost:3000；访问端与开发机是否为同一台电脑 |
| 生产预览报 API 404 | Vite preview 没有部署代理；使用 Nginx / Compose 联调 |
| HTTPS 页面没有可用 Agent | 配置浏览器可达的 WSS origin，检查证书和反向代理 Upgrade |
| 远控一直等待画面 | 浏览器到 Agent 的通道、设备预检和采集驱动；Agent 在线仅说明注册链路可用 |
| 鸿蒙 HTTP 页面不能用 WebCodecs | 改用 HTTPS 或 localhost，并检查浏览器编解码能力 |
| 刷新页面 404 | Nginx 缺少 History 路由回退 |
| 更新后仍加载旧页面 | 入口缓存、CDN 规则、dist 是否完整替换 |
| 最新 Node 构建出现配置兼容错误 | 使用已验证的 Node 18 环境；当前 Vite 配置依赖 `__dirname` |
| 审计归档不可用 | 检查 Controller 版本、私有持久目录及 ffmpeg / ffprobe |

延迟徽标是软件链路估计；Android / iOS 与鸿蒙的起始时间边界不同，不能解读为统一的物理触控延迟。具体范围见 Agent README。

## 许可证与上游

本项目基于 [SonicCloudOrg/sonic-client-web](https://github.com/SonicCloudOrg/sonic-client-web) 修改。许可证见 [LICENSE](LICENSE)（AGPL-3.0）。后端审计和 Jenkins 配置细节见 Server 仓库的 [docs](https://github.com/moyearzhou/neatly-sonic-server/tree/main/docs)。
