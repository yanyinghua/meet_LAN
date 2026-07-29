package main

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"conf-server/config"

	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"github.com/gorilla/websocket"
	"github.com/livekit/protocol/auth"
	"github.com/livekit/protocol/livekit"
	lksdk "github.com/livekit/server-sdk-go/v2"
	_ "github.com/lib/pq"
	"github.com/redis/go-redis/v9"
)

// ============================================================
// 数据模型
// ============================================================

type Room struct {
	ID          string    `json:"id"`
	Name        string    `json:"name"`
	HostID      string    `json:"host_id"`
	HostName    string    `json:"host_name"`
	Code        string    `json:"code"`
	Password    string    `json:"-"`           // 密码不暴露到 JSON
	HasPassword bool      `json:"has_password"` // 是否有密码保护
	IsActive    bool      `json:"is_active"`
	CreatedAt   time.Time `json:"created_at"`
}

type User struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Password string `json:"password,omitempty"`
}

type LoginReq struct {
	Name     string `json:"name" binding:"required"`
	Password string `json:"password" binding:"required"`
}

type CreateRoomReq struct {
	Name     string `json:"name" binding:"required"`
	Password string `json:"password"` // 可选：入会钥匙
}

type JoinRoomReq struct {
	RoomCode string `json:"room_code" binding:"required"`
	Password string `json:"password"` // 入会钥匙（有密码保护的房间必填）
}

type TokenResp struct {
	Token    string `json:"token"`
	RoomID   string `json:"room_id"`
	RoomName string `json:"room_name"`
	UserID   string `json:"user_id"`
	UserName string `json:"user_name"`
	WSUrl    string `json:"ws_url"`
}

// ============================================================
// 全局变量
// ============================================================

var (
	cfg    *config.Config
	db     *sql.DB
	rdb    *redis.Client
	lk     *lksdk.RoomServiceClient
)

// WebSocket 连接管理
var upgrader = websocket.Upgrader{
	CheckOrigin: func(r *http.Request) bool { return true },
}

type WSClient struct {
	Conn     *websocket.Conn
	UserID   string
	UserName string
	RoomID   string
	Send     chan []byte
}

type WSMessage struct {
	Type      string `json:"type"`
	UserID    string `json:"user_id,omitempty"`
	UserName  string `json:"user_name,omitempty"`
	RoomID    string `json:"room_id,omitempty"`
	Content   string `json:"content,omitempty"`
	Timestamp int64  `json:"timestamp"`
}

var hub = &WSHub{
	Clients:    make(map[*WSClient]bool),
	Broadcast:  make(chan WSMessage),
	Register:   make(chan *WSClient),
	Unregister: make(chan *WSClient),
	Rooms:      make(map[string]map[*WSClient]bool),
}

type WSHub struct {
	Clients    map[*WSClient]bool
	Broadcast  chan WSMessage
	Register   chan *WSClient
	Unregister chan *WSClient
	Rooms      map[string]map[*WSClient]bool
}

func (h *WSHub) Run() {
	for {
		select {
		case client := <-h.Register:
			h.Clients[client] = true
			if h.Rooms[client.RoomID] == nil {
				h.Rooms[client.RoomID] = make(map[*WSClient]bool)
			}
			h.Rooms[client.RoomID][client] = true

			// 广播用户加入
			msg := WSMessage{
				Type:      "user_joined",
				UserID:    client.UserID,
				UserName:  client.UserName,
				RoomID:    client.RoomID,
				Timestamp: time.Now().UnixMilli(),
			}
			h.broadcastToRoom(client.RoomID, msg)

		case client := <-h.Unregister:
			if _, ok := h.Clients[client]; ok {
				delete(h.Clients, client)
				if h.Rooms[client.RoomID] != nil {
					delete(h.Rooms[client.RoomID], client)
				}
				close(client.Send)

				// 广播用户离开
				msg := WSMessage{
					Type:      "user_left",
					UserID:    client.UserID,
					UserName:  client.UserName,
					RoomID:    client.RoomID,
					Timestamp: time.Now().UnixMilli(),
				}
				h.broadcastToRoom(client.RoomID, msg)
			}

		case msg := <-h.Broadcast:
			h.broadcastToRoom(msg.RoomID, msg)
		}
	}
}

func (h *WSHub) broadcastToRoom(roomID string, msg WSMessage) {
	data, _ := json.Marshal(msg)
	if clients, ok := h.Rooms[roomID]; ok {
		for client := range clients {
			select {
			case client.Send <- data:
			default:
				close(client.Send)
				delete(h.Clients, client)
				delete(h.Rooms[roomID], client)
			}
		}
	}
}

func (h *WSHub) getRoomUsers(roomID string) []map[string]string {
	var users []map[string]string
	if clients, ok := h.Rooms[roomID]; ok {
		for c := range clients {
			users = append(users, map[string]string{
				"user_id":   c.UserID,
				"user_name": c.UserName,
			})
		}
	}
	return users
}

// ============================================================
// JWT 辅助函数
// ============================================================

func generateJWT(userID, userName string) (string, error) {
	claims := jwt.MapClaims{
		"user_id":   userID,
		"user_name": userName,
		"exp":       time.Now().Add(24 * time.Hour).Unix(),
		"iat":       time.Now().Unix(),
	}
	token := jwt.NewWithClaims(jwt.SigningMethodHS256, claims)
	return token.SignedString([]byte(cfg.JWTSecret))
}

func parseJWT(tokenStr string) (jwt.MapClaims, error) {
	token, err := jwt.Parse(tokenStr, func(t *jwt.Token) (interface{}, error) {
		if _, ok := t.Method.(*jwt.SigningMethodHMAC); !ok {
			return nil, fmt.Errorf("unexpected signing method")
		}
		return []byte(cfg.JWTSecret), nil
	})
	if err != nil {
		return nil, err
	}
	if claims, ok := token.Claims.(jwt.MapClaims); ok && token.Valid {
		return claims, nil
	}
	return nil, fmt.Errorf("invalid token")
}

// ============================================================
// 中间件
// ============================================================

func authMiddleware() gin.HandlerFunc {
	return func(c *gin.Context) {
		tokenStr := c.GetHeader("Authorization")
		if tokenStr == "" || len(tokenStr) < 8 || tokenStr[:7] != "Bearer " {
			c.JSON(http.StatusUnauthorized, gin.H{"error": "请先登录"})
			c.Abort()
			return
		}
		claims, err := parseJWT(tokenStr[7:])
		if err != nil {
			c.JSON(http.StatusUnauthorized, gin.H{"error": "token 已过期，请重新登录"})
			c.Abort()
			return
		}
		c.Set("user_id", claims["user_id"])
		c.Set("user_name", claims["user_name"])
		c.Next()
	}
}

// ============================================================
// 数据库初始化
// ============================================================

func initDB() {
	var err error
	db, err = sql.Open("postgres", cfg.PgDSN)
	if err != nil {
		log.Fatalf("数据库连接失败: %v", err)
	}

	if err = db.Ping(); err != nil {
		log.Printf("警告：数据库未就绪，将在后台重试: %v", err)
		go func() {
			for {
				time.Sleep(3 * time.Second)
				if err := db.Ping(); err == nil {
					log.Println("数据库连接成功")
					createTables()
					return
				}
			}
		}()
	} else {
		createTables()
	}
}

func createTables() {
	queries := []string{
		`CREATE TABLE IF NOT EXISTS users (
			id VARCHAR(64) PRIMARY KEY,
			name VARCHAR(100) UNIQUE NOT NULL,
			password VARCHAR(256) NOT NULL,
			created_at TIMESTAMP DEFAULT NOW()
		)`,
		`CREATE TABLE IF NOT EXISTS rooms (
			id VARCHAR(64) PRIMARY KEY,
			name VARCHAR(200) NOT NULL,
			host_id VARCHAR(64) REFERENCES users(id),
			host_name VARCHAR(100),
			code VARCHAR(10) UNIQUE NOT NULL,
			password VARCHAR(256) DEFAULT '',
			is_active BOOLEAN DEFAULT TRUE,
			created_at TIMESTAMP DEFAULT NOW()
		)`,
	}

	for _, q := range queries {
		if _, err := db.Exec(q); err != nil {
			log.Printf("建表警告: %v", err)
		}
	}

	// 兼容旧表：为已存在的 rooms 表添加 password 列
	_, _ = db.Exec(`ALTER TABLE rooms ADD COLUMN IF NOT EXISTS password VARCHAR(256) DEFAULT ''`)
}

// ============================================================
// LiveKit 初始化
// ============================================================

func initLiveKit() {
	lk = lksdk.NewRoomServiceClient(cfg.LiveKitHost, cfg.LiveKitAPIKey, cfg.LiveKitSecret)
	// 简单测试连接
	log.Println("LiveKit 客户端初始化完成:", cfg.LiveKitHost)
}

func getLiveKitToken(roomName, userID, userName string) (string, error) {
	at := auth.NewAccessToken(cfg.LiveKitAPIKey, cfg.LiveKitSecret)
	grant := &auth.VideoGrant{
		RoomJoin:  true,
		Room:      roomName,
		CanPublish:    &[]bool{true}[0],
		CanSubscribe:  &[]bool{true}[0],
	}
	at.SetVideoGrant(grant).
		SetIdentity(userID).
		SetName(userName).
		SetValidFor(24 * time.Hour)

	return at.ToJWT()
}

// ============================================================
// API 路由处理
// ============================================================

func handleLogin(c *gin.Context) {
	var req LoginReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "请输入姓名和密码"})
		return
	}

	var user User
	err := db.QueryRow("SELECT id, name, password FROM users WHERE name = $1", req.Name).
		Scan(&user.ID, &user.Name, &user.Password)

	if err == sql.ErrNoRows {
		// 自动注册
		user.ID = uuid.New().String()
		user.Name = req.Name
		user.Password = req.Password // 生产环境需 bcrypt
		_, err = db.Exec("INSERT INTO users (id, name, password) VALUES ($1, $2, $3)",
			user.ID, user.Name, user.Password)
		if err != nil {
			log.Printf("注册用户失败: %v", err)
			c.JSON(http.StatusInternalServerError, gin.H{"error": "注册失败"})
			return
		}
	} else if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "登录失败"})
		return
	}

	if user.Password != req.Password {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "密码错误"})
		return
	}

	token, err := generateJWT(user.ID, user.Name)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "生成token失败"})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"token":     token,
		"user_id":   user.ID,
		"user_name": user.Name,
	})
}

func handleCreateRoom(c *gin.Context) {
	userID := c.GetString("user_id")
	userName := c.GetString("user_name")

	var req CreateRoomReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "请输入会议室名称"})
		return
	}

	roomID := uuid.New().String()
	code := generateRoomCode()

	_, err := db.Exec(
		"INSERT INTO rooms (id, name, host_id, host_name, code, password) VALUES ($1, $2, $3, $4, $5, $6)",
		roomID, req.Name, userID, userName, code, req.Password,
	)
	if err != nil {
		log.Printf("创建房间失败: %v", err)
		c.JSON(http.StatusInternalServerError, gin.H{"error": "创建失败"})
		return
	}

	// 同时创建 LiveKit 房间
	_, err = lk.CreateRoom(c.Request.Context(), &livekit.CreateRoomRequest{
		Name:       roomID,
		MaxParticipants: 100,
		EmptyTimeout:    300,
	})
	if err != nil {
		log.Printf("创建 LiveKit 房间失败（非致命）: %v", err)
	}

	c.JSON(http.StatusOK, gin.H{
		"room_id":      roomID,
		"room_name":    req.Name,
		"code":         code,
		"has_password": req.Password != "",
	})
}

func handleListRooms(c *gin.Context) {
	rows, err := db.Query(
		"SELECT id, name, host_id, host_name, code, COALESCE(password, '') as password, is_active, created_at FROM rooms WHERE is_active = TRUE ORDER BY created_at DESC",
	)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "查询失败"})
		return
	}
	defer rows.Close()

	var rooms []Room
	for rows.Next() {
		var r Room
		if err := rows.Scan(&r.ID, &r.Name, &r.HostID, &r.HostName, &r.Code, &r.Password, &r.IsActive, &r.CreatedAt); err != nil {
			continue
		}
		r.HasPassword = r.Password != ""
		rooms = append(rooms, r)
	}
	if rooms == nil {
		rooms = []Room{}
	}

	c.JSON(http.StatusOK, gin.H{"rooms": rooms})
}

func handleJoinRoom(c *gin.Context) {
	userID := c.GetString("user_id")
	userName := c.GetString("user_name")

	var req JoinRoomReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "请输入会议室编码"})
		return
	}

	// 统一转小写，避免用户输入大小写不一致导致查不到
	req.RoomCode = strings.ToLower(strings.TrimSpace(req.RoomCode))

	var room Room
	err := db.QueryRow(
		"SELECT id, name, host_id, host_name, code, COALESCE(password, '') as password, is_active, created_at FROM rooms WHERE code = $1 AND is_active = TRUE",
		req.RoomCode,
	).Scan(&room.ID, &room.Name, &room.HostID, &room.HostName, &room.Code, &room.Password, &room.IsActive, &room.CreatedAt)

	if err == sql.ErrNoRows {
		c.JSON(http.StatusNotFound, gin.H{"error": "会议室不存在或已结束"})
		return
	}
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "查询失败"})
		return
	}

	// 验证入会钥匙
	if room.Password != "" && room.Password != req.Password {
		c.JSON(http.StatusForbidden, gin.H{"error": "入会钥匙错误"})
		return
	}

	// 生成 LiveKit Token
	lkToken, err := getLiveKitToken(room.ID, userID, userName)
	if err != nil {
		log.Printf("生成 LiveKit Token 失败: %v", err)
		c.JSON(http.StatusInternalServerError, gin.H{"error": "生成入会凭证失败"})
		return
	}

	// 生成 App JWT（用于 WebSocket 信令）
	appToken, err := generateJWT(userID, userName)
	if err != nil {
		log.Printf("生成 App Token 失败: %v", err)
		c.JSON(http.StatusInternalServerError, gin.H{"error": "生成入会凭证失败"})
		return
	}

	c.JSON(http.StatusOK, TokenResp{
		Token:    lkToken,
		RoomID:   room.ID,
		RoomName: room.Name,
		UserID:   userID,
		UserName: userName,
		WSUrl:    fmt.Sprintf("ws://%s/ws?token=%s&room_id=%s", c.Request.Host, appToken, room.ID),
	})
}

func handleCloseRoom(c *gin.Context) {
	userID := c.GetString("user_id")
	roomID := c.Param("room_id")

	var hostID string
	err := db.QueryRow("SELECT host_id FROM rooms WHERE id = $1", roomID).Scan(&hostID)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "会议室不存在"})
		return
	}
	if hostID != userID {
		c.JSON(http.StatusForbidden, gin.H{"error": "只有主持人才能结束会议"})
		return
	}

	db.Exec("UPDATE rooms SET is_active = FALSE WHERE id = $1", roomID)
	lk.DeleteRoom(c.Request.Context(), &livekit.DeleteRoomRequest{Room: roomID})

	c.JSON(http.StatusOK, gin.H{"message": "会议已结束"})
}

func handleGetRoomUsers(c *gin.Context) {
	roomID := c.Param("room_id")
	users := hub.getRoomUsers(roomID)
	c.JSON(http.StatusOK, gin.H{"users": users})
}

// WebSocket 处理
func handleWebSocket(c *gin.Context) {
	conn, err := upgrader.Upgrade(c.Writer, c.Request, nil)
	if err != nil {
		log.Printf("WebSocket 升级失败: %v", err)
		return
	}

	tokenStr := c.Query("token")
	roomID := c.Query("room_id")

	claims, err := parseJWT(tokenStr)
	if err != nil {
		conn.Close()
		return
	}

	userID, ok := claims["user_id"].(string)
	if !ok {
		conn.Close()
		return
	}
	userName, ok := claims["user_name"].(string)
	if !ok {
		// 如果 JWT 中缺少 user_name，尝试用 user_id 作为名称
		userName = userID
	}

	client := &WSClient{
		Conn:     conn,
		UserID:   userID,
		UserName: userName,
		RoomID:   roomID,
		Send:     make(chan []byte, 256),
	}

	hub.Register <- client

	// 写 goroutine
	go func() {
		defer func() {
			hub.Unregister <- client
			conn.Close()
		}()
		for msg := range client.Send {
			if err := conn.WriteMessage(websocket.TextMessage, msg); err != nil {
				return
			}
		}
	}()

	// 读 goroutine - 接收聊天消息
	go func() {
		defer func() {
			hub.Unregister <- client
			conn.Close()
		}()
		for {
			_, data, err := conn.ReadMessage()
			if err != nil {
				return
			}
			var chatMsg map[string]string
			if err := json.Unmarshal(data, &chatMsg); err == nil {
				if chatMsg["type"] == "chat" {
					hub.Broadcast <- WSMessage{
						Type:      "chat",
						UserID:    userID,
						UserName:  userName,
						RoomID:    roomID,
						Content:   chatMsg["content"],
						Timestamp: time.Now().UnixMilli(),
					}
				}
			}
		}
	}()
}

// 跨域中间件
func corsMiddleware() gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Header("Access-Control-Allow-Origin", "*")
		c.Header("Access-Control-Allow-Methods", "GET,POST,PUT,DELETE,OPTIONS")
		c.Header("Access-Control-Allow-Headers", "Content-Type,Authorization")
		if c.Request.Method == "OPTIONS" {
			c.AbortWithStatus(204)
			return
		}
		c.Next()
	}
}

// ============================================================
// 工具函数
// ============================================================

func generateRoomCode() string {
	code := uuid.New().String()[:6]
	// 检查唯一性
	var count int
	db.QueryRow("SELECT COUNT(*) FROM rooms WHERE code = $1", code).Scan(&count)
	if count > 0 {
		return generateRoomCode()
	}
	return code
}

// ============================================================
// 主入口
// ============================================================

func main() {
	log.SetFlags(log.LstdFlags | log.Lshortfile)
	log.Println("会议系统后端启动中...")

	cfg = config.Load()

	// 初始化数据库
	initDB()

	// 初始化 Redis
	rdb = redis.NewClient(&redis.Options{
		Addr:     cfg.RedisAddr,
		Password: "",
		DB:       0,
	})

	// 初始化 LiveKit
	initLiveKit()

	// 启动 WebSocket Hub
	go hub.Run()

	// 设置 Gin 路由
	r := gin.Default()
	r.Use(corsMiddleware())

	// 公开接口
	r.POST("/api/login", handleLogin)

	// 需认证接口
	auth := r.Group("/api")
	auth.Use(authMiddleware())
	{
		auth.POST("/rooms", handleCreateRoom)
		auth.GET("/rooms", handleListRooms)
		auth.POST("/rooms/join", handleJoinRoom)
		auth.POST("/rooms/:room_id/close", handleCloseRoom)
		auth.GET("/rooms/:room_id/users", handleGetRoomUsers)
	}

	// WebSocket
	r.GET("/ws", handleWebSocket)

	// 健康检查
	r.GET("/health", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"status": "ok", "time": time.Now().Unix()})
	})

	// 优雅退出
	go func() {
		quit := make(chan os.Signal, 1)
		signal.Notify(quit, syscall.SIGINT, syscall.SIGTERM)
		<-quit
		log.Println("正在关闭服务...")
		if db != nil {
			db.Close()
		}
		os.Exit(0)
	}()

	addr := ":" + cfg.ServerPort
	log.Printf("服务已启动: http://0.0.0.0%s", addr)
	if err := r.Run(addr); err != nil {
		log.Fatalf("服务启动失败: %v", err)
	}
}
