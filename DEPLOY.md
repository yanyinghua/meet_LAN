# 远程语音会议系统 - 部署指引

## 一、服务器要求

- 系统：Ubuntu 20.04+ / Debian 11+
- 配置：2核4G 内存（最低），4核8G（推荐）
- 带宽：5Mbps 以上（纯语音 100 人无压力）
- 端口：开放 80, 7880, 7881, 9090, 50000-60000 (TCP+UDP)

## 二、部署步骤

### 方案A：一键部署（推荐）

```bash
# 1. 上传项目到服务器
scp -r ./* root@YOUR_SERVER_IP:/opt/voicemeet/

# 2. SSH 登录
ssh root@YOUR_SERVER_IP
cd /opt/voicemeet

# 3. 运行部署脚本
chmod +x scripts/deploy.sh
bash scripts/deploy.sh
```

### 方案B：手动部署

```bash
# 1. 安装 Docker
curl -fsSL https://get.docker.com | sh

# 2. 构建并启动
cd /opt/voicemeet
docker compose build
docker compose up -d

# 3. 查看状态
docker compose ps
docker compose logs -f server
```

## 三、腾讯云安全组配置

| 端口 | 协议 | 用途 |
|------|------|------|
| 80 | TCP | Web 前端 |
| 7880 | TCP+UDP | LiveKit WebRTC |
| 7881 | TCP | LiveKit TCP fallback |
| 9900 | TCP | API 服务 |
| 50000-60000 | UDP | WebRTC 媒体数据 |

## 四、快速测试

```bash
# 1. 健康检查
curl http://YOUR_SERVER_IP:9900/health

# 2. 注册用户
curl -X POST http://YOUR_SERVER_IP:9900/api/login \
  -H "Content-Type: application/json" \
  -d '{"name":"张三","password":"123456"}'

# 3. 创建会议室
TOKEN="<上一步返回的token>"
curl -X POST http://YOUR_SERVER_IP:9900/api/rooms \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $TOKEN" \
  -d '{"name":"测试会议"}'
```

## 五、访问地址

- **Web 端**：http://YOUR_SERVER_IP
- **API 文档**：http://YOUR_SERVER_IP:9900（可配合 Swagger）

## 六、运维命令

| 操作 | 命令 |
|------|------|
| 查看日志 | `docker compose logs -f` |
| 重启服务 | `docker compose restart` |
| 停止服务 | `docker compose down` |
| 重新构建 | `docker compose build --no-cache && docker compose up -d` |
| 查看资源占用 | `docker stats` |

## 七、配置域名（可选）

1. DNS 解析到服务器 IP
2. 修改 `web/nginx.conf` 中的 `server_name`
3. 配置 HTTPS（推荐用 Let's Encrypt）
