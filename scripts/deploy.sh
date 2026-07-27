#!/bin/bash
# ============================================================
# 远程语音会议系统 - 一键部署脚本
# 适用环境: 腾讯云轻量服务器 / 任意云服务器
# 系统要求: Ubuntu 20.04+ / Debian 11+
# ============================================================

set -e

echo "============================================"
echo "  远程语音会议系统 - 部署开始"
echo "============================================"

# ---- 1. 检查依赖 ----
check_deps() {
    echo "[1/5] 检查依赖..."
    if ! command -v docker &>/dev/null; then
        echo "安装 Docker..."
        curl -fsSL https://get.docker.com | sh
    fi
    if ! command -v docker-compose &>/dev/null && ! docker compose version &>/dev/null; then
        echo "安装 Docker Compose..."
        apt-get update && apt-get install -y docker-compose-plugin
    fi
    echo "  ✓ Docker 和 Compose 已就绪"
}

# ---- 2. 开放防火墙端口 ----
open_ports() {
    echo "[2/5] 配置防火墙..."

    # 核心端口
    PORTS=(80 7880 7881 9900 50000-60000)

    # UFW
    if command -v ufw &>/dev/null; then
        for p in "${PORTS[@]}"; do
            ufw allow $p/tcp 2>/dev/null || true
            ufw allow $p/udp 2>/dev/null || true
        done
    fi

    # 腾讯云安全组提示
    echo "  ⚠ 请确保腾讯云安全组已开放端口: 80, 7880, 7881, 9900 (TCP)"
    echo "  ⚠ 以及 UDP 端口: 7880, 50000-60000"
    echo "  ✓ 本地防火墙已配置"
}

# ---- 3. 生成密钥 ----
gen_keys() {
    echo "[3/5] 生成密钥..."

    # 如果 livekit.yaml 中还是默认密钥，自动替换
    if grep -q "secretsecretsecretsecret1234" livekit.yaml 2>/dev/null; then
        NEW_SECRET=$(head -c 24 /dev/urandom | base64 | tr -d '=+/')
        sed -i "s/secretsecretsecretsecret1234/$NEW_SECRET/g" livekit.yaml
        sed -i "s/secretsecretsecretsecret1234/$NEW_SECRET/g" server/.env 2>/dev/null || true
        echo "  ✓ 已生成新的 LiveKit 密钥"
    fi

    if grep -q "conf-jwt-secret-change-in-production" docker-compose.yml 2>/dev/null; then
        NEW_JWT=$(head -c 32 /dev/urandom | base64 | tr -d '=+/')
        sed -i "s/conf-jwt-secret-change-in-production/$NEW_JWT/g" docker-compose.yml
        echo "  ✓ 已生成新的 JWT 密钥"
    fi
}

# ---- 4. 构建并启动 ----
deploy() {
    echo "[4/5] 构建并启动服务..."

    # 关闭旧服务
    docker compose down 2>/dev/null || true

    # 构建
    docker compose build --no-cache 2>&1 | tail -5

    # 启动
    docker compose up -d

    # 等待就绪
    echo "  等待服务启动..."
    sleep 15

    # 健康检查
    for i in 1 2 3 4 5; do
        if curl -s http://localhost/health > /dev/null 2>&1; then
            echo "  ✓ 服务已启动"
            return 0
        fi
        sleep 3
    done
    echo "  ⚠ 服务可能未完全启动，请检查: docker compose logs"
}

# ---- 5. 显示信息 ----
show_info() {
    IP=$(curl -s ifconfig.me 2>/dev/null || echo "YOUR_SERVER_IP")
    echo ""
    echo "============================================"
    echo "  ✓ 部署完成！"
    echo "============================================"
    echo "  Web 入口:     http://$IP"
    echo "  API 地址:     http://$IP:9900"
    echo "  健康检查:     http://$IP:9900/health"
    echo ""
    echo "  管理命令:"
    echo "    查看日志:    docker compose logs -f"
    echo "    重启服务:    docker compose restart"
    echo "    停止服务:    docker compose down"
    echo "    查看状态:    docker compose ps"
    echo "============================================"
}

# ---- Run ----
check_deps
open_ports
gen_keys
deploy
show_info
