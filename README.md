# 远程语音会议系统 (VoiceMeet)

> 基于 LiveKit 的纯语音多人会议系统，支持 Web + 移动端，Docker 一键部署。

---

## 目录

- [1. 项目概述](#1-项目概述)
- [2. 系统架构](#2-系统架构)
- [3. 技术栈](#3-技术栈)
- [4. 目录结构](#4-目录结构)
- [5. 配置说明](#5-配置说明)
- [6. API 文档](#6-api-文档)
- [7. WebSocket 协议](#7-websocket-协议)
- [8. 数据模型](#8-数据模型)
- [9. 数据流](#9-数据流)
- [10. 部署手册](#10-部署手册)
- [11. 运维管理](#11-运维管理)
- [12. 安全性说明](#12-安全性说明)

---

## 1. 项目概述

VoiceMeet 是一个**纯音频会议系统**，支持多人实时语音通话、文字聊天和用户状态同步。项目包含三个客户端：

- **Web 前端**：React + TypeScript + LiveKit Client SDK
- **Android/iOS 客户端**：Flutter + livekit_client
- **Go 后端**：Gin 框架，提供 REST API + WebSocket 服务

### 核心功能

| 功能 | 说明 |
|------|------|
| 用户注册/登录 | 自动注册，JWT 认证（24h 过期） |
| 创建会议室 | 自动生成 6 位房间码 |
| 加入会议室 | 通过房间码加入 |
| 实时语音通话 | LiveKit WebRTC，回声消除/降噪 |
| 文字聊天 | WebSocket 实时消息 |
| 用户状态同步 | 加入/离开通知、发言者高亮 |
| 会议管理 | 主持人可结束会议 |

---

## 2. 系统架构

```
     ┌──────────────────────────────────────┐
     │  宝塔 Nginx (宿主机 :80/:443)         │
     │  SSL 终止 + 反向代理 → :8080          │
     └─────────────────────┬────────────────┘
                           │ proxy_pass http://127.0.0.1:8080
     HTTPS                  │
  ──────────────────────────┘

     ┌──────────────────────────────────────┐
     │          Docker 容器网络              │
     │                                      │
     │  ┌─────────────────────┐             │
     │  │   Nginx (conf-web)  │             │
     │  │   静态资源 + 代理    │             │
     │  │   :80 (内网)        │             │
     │  └─────────┬───────────┘             │
     │            │ /api → :9900            │
     │            │ /ws  → :9900            │
     │            │ /lk  → :7880            │
     │  ┌─────────▼───────────┐             │
     │  │  Go Server (Gin)    │             │
     │  │  JWT + WebSocket    │             │
     │  └──┬──────┬──────┬────┘             │
     │     │      │      │                  │
     │  ┌──▼──┐ ┌─▼──┐ ┌─▼──────────────┐  │
     │  │ PG  │ │RDS │ │ LiveKit Server │  │
     │  │5432 │ │6379│ │ :7880          │  │
     │  └─────┘ └────┘ └────────────────┘  │
     └──────────────────────────────────────┘
                           ▲
                           │ WebRTC (经 nginx /lk 代理)
              ┌────────────┘
              │
     ┌────────┴───────┐
     │ Web / Flutter  │
     │ livekit-client │
     │ Audio Only     │
     └────────────────┘
```

### 端口规划

| 端口 | 协议 | 对外 | 服务 | 用途 |
|------|------|------|------|------|
| 80 | TCP | ✅ | 宝塔 Nginx → Docker | HTTP 入口（自动跳转 HTTPS） |
| 443 | TCP | ✅ | 宝塔 Nginx → Docker | HTTPS 主入口 |
| 8080 | TCP | ❌ | Docker Nginx (web) | 容器前端（仅内网） |
| 9900 | TCP | ❌ | Go Server | REST API + WebSocket（仅内网） |
| 7880 | TCP+UDP | ❌ | LiveKit | WebRTC（经 nginx /lk 代理） |
| 7881-7882 | TCP | ❌ | LiveKit | fallback/管理（仅内网） |
| 50000-60000 | UDP | ✅ | LiveKit | WebRTC 媒体数据 |
| 5432 | TCP | ❌ | PostgreSQL | 数据库（内网） |
| 6379 | TCP | ❌ | Redis | 缓存（内网） |

---

## 3. 技术栈

### 后端

| 组件 | 技术选型 | 版本 |
|------|----------|------|
| 语言 | Go | 1.22 |
| HTTP 框架 | Gin | v1.9.1 |
| 认证 | JWT HS256 | v5.2.1 |
| 数据库驱动 | lib/pq | v1.10.9 |
| Redis 客户端 | go-redis | v9.7.0 |
| WebSocket | gorilla/websocket | v1.5.3 |
| LiveKit SDK | server-sdk-go | v2.4.1 |
| LiveKit Protocol | livekit/protocol | v1.24.0 |

### 前端 (Web)

| 组件 | 技术选型 | 版本 |
|------|----------|------|
| 框架 | React | 18 |
| 语言 | TypeScript | 5.6 |
| 构建工具 | Vite | 6 |
| LiveKit SDK | livekit-client | ^2.7.3 |
| Web 服务器 | Nginx | Alpine |

### 前端 (Mobile)

| 组件 | 技术选型 | 版本 |
|------|----------|------|
| 框架 | Flutter | 3.2+ |
| 媒体 SDK | livekit_client | ^2.4.0 |
| HTTP | http | ^1.2.1 |
| 存储 | shared_preferences | ^2.2.3 |

### 基础设施

| 组件 | 技术选型 | 版本 |
|------|----------|------|
| 数据库 | PostgreSQL | 16 Alpine |
| 缓存 | Redis | 7 Alpine |
| 媒体服务器 | LiveKit Server | v1.9.0 |
| 容器编排 | Docker Compose | v5+ |

---

## 4. 目录结构

```
远程开会语音视频系统/
├── docker-compose.yml          # 5 服务编排
├── livekit.yaml                # LiveKit 配置（audio-only）
├── DEPLOY.md                   # 部署快速指引
├── README.md                   # 本文档
│
├── server/                     # Go 后端
│   ├── Dockerfile
│   ├── go.mod
│   ├── main.go                 # 全部业务逻辑（681 行）
│   └── config/
│       └── config.go           # 环境变量加载
│
├── web/                        # React Web 前端
│   ├── Dockerfile
│   ├── nginx.conf              # Nginx 反向代理配置
│   ├── package.json
│   ├── vite.config.ts
│   ├── tsconfig.json
│   ├── index.html
│   └── src/
│       ├── main.tsx            # React 入口
│       ├── App.tsx             # 根组件（状态机）
│       ├── index.css           # 全局样式
│       ├── vite-env.d.ts       # TypeScript 类型声明
│       ├── api/
│       │   └── index.ts        # API 客户端封装
│       └── components/
│           ├── LoginForm.tsx   # 登录/注册页
│           ├── Lobby.tsx       # 大厅：创建/加入房间
│           └── MeetingRoom.tsx # 会议房间：LiveKit + 聊天
│
├── flutter_app/                # Flutter 移动端
│   ├── pubspec.yaml
│   └── lib/
│       ├── main.dart           # 入口 + 路由
│       ├── screens/
│       │   ├── login_screen.dart
│       │   ├── lobby_screen.dart
│       │   └── meeting_screen.dart
│       └── services/
│           └── api_service.dart # API + Token 持久化
│
└── scripts/
    └── deploy.sh               # 一键部署脚本
```

---

## 5. 配置说明

### 5.1 环境变量（server 服务）

在 `docker-compose.yml` 中配置：

| 变量 | 默认值 | 说明 |
|------|--------|------|
| `SERVER_PORT` | `9900` | Go 后端监听端口 |
| `LIVEKIT_HOST` | `http://livekit:7880` | LiveKit 服务地址 |
| `LIVEKIT_API_KEY` | `devkey` | LiveKit API 密钥 |
| `LIVEKIT_API_SECRET` | `secretsecretsecretsecret1234` | LiveKit API 密钥 |
| `REDIS_ADDR` | `redis:6379` | Redis 连接地址 |
| `PG_DSN` | `postgres://conf:conf_pass_2024@postgres:5432/conf_db?sslmode=disable` | PostgreSQL 连接串 |
| `JWT_SECRET` | `conf-jwt-secret-change-in-production` | JWT 签名密钥 |

### 5.2 数据库

| 参数 | 值 |
|------|-----|
| 数据库名 | `conf_db` |
| 用户名 | `conf` |
| 密码 | `conf_pass_2024` |

### 5.3 LiveKit 配置 (livekit.yaml)

```yaml
port: 7880
rtc:
  tcp_port: 7881
  udp_port: 7880
  port_range_start: 50000
  port_range_end: 60000
  use_external_ip: false
  allow_tcp_fallback: true
  packet_buffer_size: 100

redis:
  address: redis:6379

turn:
  enabled: false              # 纯音频无需 TURN

keys:
  devkey: secretsecretsecretsecret1234

logging:
  level: info

room:
  empty_timeout: 300          # 5 分钟无人自动关闭
```

### 5.4 Nginx 配置（web/nginx.conf）

容器内只监听 80 端口，HTTPS 交给宿主机宝塔 Nginx 处理：

```nginx
# 容器内部 nginx — HTTPS 由宝塔处理
map $http_upgrade $connection_upgrade {
    default upgrade;
    ''      close;
}

server {
    listen 80;
    server_name _;

    root /usr/share/nginx/html;
    index index.html;

    # 前端静态资源 (SPA)
    location / {
        try_files $uri $uri/ /index.html;
    }

    # API 代理到 Go 后端
    location /api/ {
        proxy_pass http://server:9900;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    # WebSocket 代理（业务信令）
    location /ws {
        proxy_pass http://server:9900;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection $connection_upgrade;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_read_timeout 86400;
    }

    # LiveKit WebRTC 代理
    location /lk {
        proxy_pass http://livekit:7880/;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection $connection_upgrade;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 86400;
        proxy_buffer_size 128k;
        proxy_buffers 4 256k;
        proxy_busy_buffers_size 256k;
    }
}
```

---

## 6. API 文档

### 基础路径

- **生产环境**：`https://meet.yanyinghuaerp.top/api`
- **开发环境**：`http://localhost:5173/api`（Vite 代理到 9900）

### 认证方式

```
Authorization: Bearer <JWT_TOKEN>
```

### 接口列表

#### 6.1 健康检查

```
GET /health
```

**响应：**
```json
{ "status": "ok", "time": 1234567890 }
```

---

#### 6.2 登录 / 自动注册

```
POST /api/login
Content-Type: application/json
```

**请求体：**
```json
{
  "name": "张三",
  "password": "123456"
}
```

**响应：**
```json
{
  "token": "eyJhbGciOi...",
  "user_id": "uuid-string",
  "user_name": "张三"
}
```

**说明**：用户不存在时自动注册，密码明文存储（生产环境需改用 bcrypt）。

---

#### 6.3 创建会议室

```
POST /api/rooms
Authorization: Bearer <token>
Content-Type: application/json
```

**请求体：**
```json
{
  "name": "周例会"
}
```

**响应：**
```json
{
  "room_id": "uuid-string",
  "room_name": "周例会",
  "code": "a1b2c3"
}
```

**说明**：自动生成 6 位唯一房间码，同时在 LiveKit 中创建对应房间。

---

#### 6.4 获取会议室列表

```
GET /api/rooms
Authorization: Bearer <token>
```

**响应：**
```json
{
  "rooms": [
    {
      "id": "uuid-string",
      "name": "周例会",
      "host_id": "uuid-string",
      "host_name": "张三",
      "code": "a1b2c3",
      "is_active": true,
      "created_at": "2026-07-27T10:00:00Z"
    }
  ]
}
```

---

#### 6.5 加入会议室

```
POST /api/rooms/join
Authorization: Bearer <token>
Content-Type: application/json
```

**请求体：**
```json
{
  "room_code": "a1b2c3"
}
```

**响应：**
```json
{
  "token": "eyJhbGciOi...",
  "room_id": "uuid-string",
  "room_name": "周例会",
  "user_id": "uuid-string",
  "user_name": "张三",
  "ws_url": "ws://host/ws?token=...&room_id=..."
}
```

**说明**：`token` 为 LiveKit AccessToken（有效期 24h），用于直连媒体服务器。

---

#### 6.6 结束会议

```
POST /api/rooms/:room_id/close
Authorization: Bearer <token>
```

**响应：**
```json
{ "message": "会议已结束" }
```

**说明**：仅主持人可操作，执行后房间 `is_active` 设为 false，同时删除 LiveKit 房间。

---

#### 6.7 获取房间在线用户

```
GET /api/rooms/:room_id/users
Authorization: Bearer <token>
```

**响应：**
```json
{
  "users": [
    { "user_id": "uuid", "user_name": "张三" }
  ]
}
```

**说明**：统计当前通过 WebSocket 连接该房间的用户。

---

### 错误响应格式

```json
{ "error": "错误描述" }
```

| 状态码 | 场景 |
|--------|------|
| 400 | 请求参数错误 |
| 401 | 未登录或 Token 过期 |
| 403 | 无权限（非主持人结束会议） |
| 404 | 会议室不存在或已结束 |
| 500 | 服务端内部错误 |

---

## 7. WebSocket 协议

### 连接方式

```
wss://meet.yanyinghuaerp.top/ws?token=<JWT_TOKEN>&room_id=<ROOM_ID>
```

前端会自动根据当前协议选择 `ws` 或 `wss`，无需手动指定。

### 消息格式

所有消息为 JSON 文本帧。

**客户端 → 服务端（聊天）：**
```json
{
  "type": "chat",
  "content": "大家好，欢迎参会！"
}
```

**服务端 → 客户端：**

用户加入：
```json
{
  "type": "user_joined",
  "user_id": "uuid",
  "user_name": "张三",
  "room_id": "uuid",
  "timestamp": 1234567890000
}
```

用户离开：
```json
{
  "type": "user_left",
  "user_id": "uuid",
  "user_name": "张三",
  "room_id": "uuid",
  "timestamp": 1234567890000
}
```

聊天消息：
```json
{
  "type": "chat",
  "user_id": "uuid",
  "user_name": "张三",
  "room_id": "uuid",
  "content": "大家好",
  "timestamp": 1234567890000
}
```

### 连接生命周期

```
客户端连接 WebSocket
  ↓
服务端验证 JWT token
  ↓
注册到 Hub → 房间内广播 "user_joined"
  ↓
双向消息传输
  ↓
连接断开 → 房间内广播 "user_left" → 清理资源
```

---

## 8. 数据模型

### 8.1 users 表

| 字段 | 类型 | 说明 |
|------|------|------|
| id | VARCHAR(64) | 主键，UUID |
| name | VARCHAR(100) | 用户名，唯一索引 |
| password | VARCHAR(256) | 明文密码（⚠️ 生产环境需加密） |
| created_at | TIMESTAMP | 创建时间 |

### 8.2 rooms 表

| 字段 | 类型 | 说明 |
|------|------|------|
| id | VARCHAR(64) | 主键，UUID |
| name | VARCHAR(200) | 会议室名称 |
| host_id | VARCHAR(64) | 主持人 ID，外键关联 users |
| host_name | VARCHAR(100) | 主持人名称 |
| code | VARCHAR(10) | 6 位房间码，唯一索引 |
| is_active | BOOLEAN | 是否活跃 |
| created_at | TIMESTAMP | 创建时间 |

### 8.3 Redis 使用

- **LiveKit 内部**：房间状态管理
- **后端预留**：可扩展用于在线用户状态缓存、房间限流等

---

## 9. 数据流

### 9.1 用户登录流程

```
浏览器 → POST /api/login {name, password}
  ↓
Go Server: 查询 users 表
  ├─ 存在 → 验证密码 → 签发 JWT
  └─ 不存在 → INSERT 新用户 → 签发 JWT
  ↓
返回 {token, user_id, user_name}
  ↓
前端存储 token 到 localStorage
```

### 9.2 创建并进入会议流程

```
用户 → POST /api/rooms {name}
  ↓
Go Server: INSERT rooms + LiveKit CreateRoom
  ↓
返回 room_id + 6 位 code
  ↓
其他用户 → POST /api/rooms/join {room_code}
  ↓
Go Server: 查询 rooms + 生成 LiveKit AccessToken
  ↓
返回 lkToken + room_id
  ↓
客户端 → livekit-client 直连 LiveKit(:7880)
  ↓
WebSocket → Go Server(:9900) 聊天通道
```

### 9.3 媒体流模型

```
音频输入（麦克风）
  ↓ AGC + 回声消除 + 降噪
  ↓ Opus 编码
  ↓ WebRTC (SRTP)
  ↓ LiveKit SFU 转发
  ↓ 分发到房间内其他参与者
  ↓ 解码 → 扬声器输出
```

---

## 10. 部署手册

### 10.1 环境要求

| 项目 | 最低配置 | 推荐配置 |
|------|----------|----------|
| CPU | 2 核 | 4 核 |
| 内存 | 4 GB | 8 GB |
| 磁盘 | 20 GB | 50 GB |
| 带宽 | 5 Mbps | 10 Mbps+ |
| 系统 | Ubuntu 20.04+ / Debian 11+ / OpenCloudOS |

### 10.2 防火墙规则

使用宝塔 Nginx 反向代理后，**只需对外开放 3 个端口**：

| 端口 | 协议 | 用途 |
|------|------|------|
| 80 | TCP | HTTP（自动跳转 HTTPS） |
| 443 | TCP | HTTPS 主入口 |
| 50000-60000 | UDP | LiveKit WebRTC 媒体数据 |

> 容器内部端口（8080/9900/7880）均走 Docker 内网，无需对外暴露。

### 10.3 首次部署

```bash
# 1. 上传项目到服务器
scp -r ./* root@124.223.184.190:/www/wwwroot/voicemeet/

# 2. SSH 登录服务器
ssh root@124.223.184.190
cd /www/wwwroot/voicemeet

# 3. 安装 Docker（如果未安装）
dnf install -y docker docker-compose
systemctl enable docker && systemctl start docker

# 4. 构建并启动所有容器
docker compose up -d --build

# 5. 检查状态
docker compose ps
docker compose logs -f
```

### 10.4 配置宝塔子域名 + HTTPS

如果服务器已安装宝塔面板，使用反向代理方式配置：

```bash
# 1. 在宝塔面板 → 网站 → 添加站点
#    域名：meet.yanyinghuaerp.top
#    PHP 版本：纯静态

# 2. 申请 SSL 证书
#    宝塔面板 → 网站设置 → SSL → Let's Encrypt
#    如文件验证失败，使用 DNS 手动验证：
#       - 勾选"手动解析"
#       - 在腾讯云 DNS 添加 _acme-challenge.meet 的 TXT 记录

# 3. 配置反向代理（网站设置 → 反向代理）
#    目标 URL：http://127.0.0.1:8080
#    发送域名：$host

# 4. 或者直接使用宝塔 nginx 配置（推荐）：
#    编辑 /www/server/panel/vhost/nginx/meet.yanyinghuaerp.top.conf
```

宝塔站点 nginx 配置（关键部分）：
```nginx
server {
    listen 443 ssl http2;
    server_name meet.yanyinghuaerp.top;
    ssl_certificate     /www/server/panel/vhost/cert/meet.yanyinghuaerp.top/fullchain.pem;
    ssl_certificate_key /www/server/panel/vhost/cert/meet.yanyinghuaerp.top/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}

server {
    listen 80;
    server_name meet.yanyinghuaerp.top;
    return 301 https://$host$request_uri;
}
```

### 10.5 访问系统

打开浏览器访问：**`https://meet.yanyinghuaerp.top`**

### 10.6 快速测试

```bash
# 健康检查
curl https://meet.yanyinghuaerp.top/api/health

# 注册/登录用户
curl -X POST https://meet.yanyinghuaerp.top/api/login \
  -H "Content-Type: application/json" \
  -d '{"name":"test","password":"123456"}'

# 创建房间（替换 TOKEN）
curl -X POST https://meet.yanyinghuaerp.top/api/rooms \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $TOKEN" \
  -d '{"name":"测试会议"}'
```

---

## 11. 运维管理

### 11.1 常用命令

| 操作 | 命令 |
|------|------|
| 查看服务状态 | `docker compose ps` |
| 查看全部日志 | `docker compose logs -f` |
| 查看特定服务日志 | `docker compose logs -f server` |
| 查看 LiveKit 日志 | `docker logs conf-livekit --tail 50` |
| 重启全部服务 | `docker compose restart` |
| 重启单个服务 | `docker compose restart server` |
| 停止服务 | `docker compose down` |
| 重新构建 | `docker compose up -d --build` |
| 查看资源占用 | `docker stats` |
| 进入容器调试 | `docker exec -it conf-server sh` |

### 11.2 数据库管理

```bash
# 进入 PostgreSQL 容器
docker exec -it conf-pg psql -U conf -d conf_db

# 常用查询
SELECT * FROM users;
SELECT * FROM rooms WHERE is_active = true;
```

### 11.3 故障排查

#### LiveKit 不断重启

```bash
docker logs conf-livekit --tail 50
```

常见原因：
- `livekit.yaml` 配置字段不兼容（检查版本对应关系）
- Redis 未就绪（等待 healthy 后重启 LiveKit）

#### 服务无法连接

```bash
# 检查网络连通性
docker exec conf-server ping livekit
docker exec conf-server ping redis
docker exec conf-server ping postgres

# 检查端口监听
docker exec conf-server netstat -tlnp | grep 9900
docker exec conf-livekit netstat -tlnp | grep 7880
```

#### 音频无声

1. 确认浏览器已授予麦克风权限
2. 检查 LiveKit 服务是否正常运行
3. 确认 UDP 端口（50000-60000）已在防火墙开放
4. 查看浏览器控制台是否有 WebRTC 相关错误

### 11.4 备份与恢复

```bash
# 备份数据库
docker exec conf-pg pg_dump -U conf conf_db > backup_$(date +%Y%m%d).sql

# 恢复数据库
docker exec -i conf-pg psql -U conf conf_db < backup_20260727.sql

# 备份整个数据卷
docker run --rm -v voicemeet_pg_data:/data -v $(pwd):/backup alpine tar czf /backup/pg_backup.tar.gz -C /data .
```

### 11.5 版本升级

```bash
# 1. 拉取最新代码
git pull  # 或手动上传新文件

# 2. 停止旧服务（保留数据卷）
docker compose down

# 3. 重新构建并启动
docker compose up -d --build

# 4. 验证
docker compose ps
curl http://localhost:9900/health
```

### 11.6 性能监控

```bash
# 实时资源占用
watch -n 2 'docker stats --no-stream'

# 查看磁盘使用
docker system df
docker system df -v
```

---

## 12. 安全性说明

### 12.1 已知风险

| 风险项 | 当前状态 | 建议 |
|--------|----------|------|
| 密码存储 | 明文保存 | 生产环境使用 bcrypt/argon2 |
| JWT Secret | 硬编码默认值 | 通过环境变量注入随机字符串 |
| CORS | 允许所有来源 (`*`) | 限制为实际域名 |
| HTTPS | ✅ 已启用 | Let's Encrypt 证书，宝塔自动续签 |
| 数据库密码 | 明文写在 docker-compose.yml | 使用 Docker secrets 或 .env |
| TURN | 未启用 | 对称 NAT 用户可能无法连接 |

### 12.2 加固建议

1. **更换默认密钥**
   修改 `docker-compose.yml` 中的环境变量：
   ```yaml
   JWT_SECRET=$(openssl rand -base64 32)
   LIVEKIT_API_SECRET=$(openssl rand -base64 32)
   ```

2. **限制 CORS**
   修改 `server/main.go` 中的 CORS 中间件，将 `*` 改为具体域名。

3. **使用 bcrypt 加密密码**
   ```go
   import "golang.org/x/crypto/bcrypt"
   // 注册时
   hashedPassword, _ := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
   // 登录时
   bcrypt.CompareHashAndPassword([]byte(hashedPassword), []byte(password))
   ```
