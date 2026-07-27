import { useState } from "react";
import { login } from "../api";
import type { UserInfo } from "../App";

interface Props {
  onLogin: (info: UserInfo) => void;
}

export default function LoginForm({ onLogin }: Props) {
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !password.trim()) {
      setError("请输入姓名和密码");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const data = await login(name.trim(), password);
      onLogin({
        user_id: data.user_id,
        user_name: data.user_name,
        token: data.token,
      });
    } catch (err: any) {
      setError(err.message || "登录失败");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-page">
      <div className="login-card">
        <div className="login-icon">🎙️</div>
        <h1>远程语音会议系统</h1>
        <p className="subtitle">多地办公 · 实时语音 · 高效沟通</p>
        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label>姓名</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="请输入您的姓名"
              autoFocus
            />
          </div>
          <div className="form-group">
            <label>密码</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="输入密码（首次自动注册）"
            />
          </div>
          {error && <div className="error-text">{error}</div>}
          <button type="submit" className="btn-primary" disabled={loading}>
            {loading ? "登录中..." : "进入系统"}
          </button>
        </form>
      </div>
    </div>
  );
}
