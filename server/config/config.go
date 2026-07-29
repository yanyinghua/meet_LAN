package config

import "os"

type Config struct {
	ServerPort     string
	LiveKitHost    string
	LiveKitAPIKey  string
	LiveKitSecret  string
	RedisAddr      string
	PgDSN          string
	JWTSecret      string
}

func Load() *Config {
	return &Config{
		ServerPort:    getEnv("SERVER_PORT", "9900"),
		LiveKitHost:   getEnv("LIVEKIT_HOST", "http://localhost:7880"),
		LiveKitAPIKey: getEnv("LIVEKIT_API_KEY", "devkey"),
		LiveKitSecret: getEnv("LIVEKIT_API_SECRET", "secretsecretsecretsecret12345678"),
		RedisAddr:     getEnv("REDIS_ADDR", "localhost:6379"),
		PgDSN:         getEnv("PG_DSN", "postgres://conf:conf_pass_2024@localhost:5432/conf_db?sslmode=disable"),
		JWTSecret:     getEnv("JWT_SECRET", "conf-jwt-secret-change-in-production"),
	}
}

func getEnv(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}
