import { useState, useEffect, useCallback } from "react";
import { listRooms, createRoom, joinRoom } from "../api";
import type { RoomInfo } from "../api";
import type { UserInfo } from "../App";

interface Props {
  user: UserInfo;
  onLogout: () => void;
  onJoinMeeting: (info: {
    token: string;
    roomId: string;
    roomName: string;
    userId: string;
    userName: string;
    wsUrl: string;
  }) => void;
}

export default function Lobby({ user, onLogout, onJoinMeeting }: Props) {
  const [rooms, setRooms] = useState<RoomInfo[]>([]);
  const [tabActive, setTabActive] = useState<"list" | "create" | "join">("list");
  const [roomName, setRoomName] = useState("");
  const [joinCode, setJoinCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [copyRoom, setCopyRoom] = useState<string | null>(null);

  const fetchRooms = useCallback(async () => {
    try {
      const data = await listRooms();
      setRooms(data.rooms);
    } catch (err: any) {
      console.error("获取会议室列表失败:", err);
    }
  }, []);

  useEffect(() => {
    fetchRooms();
    const timer = setInterval(fetchRooms, 5000);
    return () => clearInterval(timer);
  }, [fetchRooms]);

  const handleCreate = async () => {
    if (!roomName.trim()) {
      setMessage("请输入会议室名称");
      return;
    }
    setLoading(true);
    setMessage("");
    try {
      const data = await createRoom(roomName.trim());
      setMessage("");
      setCopyRoom(data.code);
      setRoomName("");
      fetchRooms();
    } catch (err: any) {
      setMessage(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleJoinByCode = async () => {
    if (!joinCode.trim()) {
      setMessage("请输入会议室编码");
      return;
    }
    setLoading(true);
    setMessage("");
    try {
      const data = await joinRoom(joinCode.trim());
      onJoinMeeting({
        token: data.token,
        roomId: data.room_id,
        roomName: data.room_name,
        userId: data.user_id,
        userName: data.user_name,
        wsUrl: `${window.location.protocol === "https:" ? "wss" : "ws"}://${window.location.host}/ws?room_id=${data.room_id}`,
      });
    } catch (err: any) {
      setMessage(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleQuickJoin = async (room: RoomInfo) => {
    try {
      const data = await joinRoom(room.code);
      onJoinMeeting({
        token: data.token,
        roomId: data.room_id,
        roomName: data.room_name,
        userId: data.user_id,
        userName: data.user_name,
        wsUrl: `${window.location.protocol === "https:" ? "wss" : "ws"}://${window.location.host}/ws?room_id=${data.room_id}`,
      });
    } catch (err: any) {
      setMessage(err.message);
    }
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text).then(() => {
      setMessage("房间号已复制！发送给同事即可加入");
      setTimeout(() => {
        setMessage("");
        setCopyRoom(null);
      }, 3000);
    });
  };

  return (
    <div className="lobby-page">
      <header className="lobby-header">
        <div className="header-left">
          <h2>🎙️ 语音会议</h2>
        </div>
        <div className="header-right">
          <span className="user-badge">👤 {user.user_name}</span>
          <button className="btn-outline" onClick={onLogout}>
            退出
          </button>
        </div>
      </header>

      <div className="lobby-content">
        <div className="tabs">
          <button
            className={tabActive === "list" ? "tab active" : "tab"}
            onClick={() => setTabActive("list")}
          >
            会议列表
          </button>
          <button
            className={tabActive === "create" ? "tab active" : "tab"}
            onClick={() => setTabActive("create")}
          >
            创建会议
          </button>
          <button
            className={tabActive === "join" ? "tab active" : "tab"}
            onClick={() => setTabActive("join")}
          >
            加入会议
          </button>
        </div>

        {message && (
          <div className={message.includes("失败") || message.includes("错误") ? "error-text" : "success-text"}>
            {message}
          </div>
        )}

        {tabActive === "list" && (
          <div className="room-list">
            {rooms.length === 0 ? (
              <div className="empty-state">
                <div className="empty-icon">📭</div>
                <p>暂无进行中的会议</p>
                <button className="btn-link" onClick={() => setTabActive("create")}>
                  创建一个新会议
                </button>
              </div>
            ) : (
              rooms.map((room) => (
                <div key={room.id} className="room-card">
                  <div className="room-card-info">
                    <div className="room-card-name">{room.name}</div>
                    <div className="room-card-meta">
                      <span>主持人: {room.host_name}</span>
                      <span>房间号: {room.code}</span>
                    </div>
                  </div>
                  <button
                    className="btn-primary btn-sm"
                    onClick={() => handleQuickJoin(room)}
                  >
                    加入
                  </button>
                </div>
              ))
            )}
          </div>
        )}

        {tabActive === "create" && (
          <div className="form-card">
            <h3>创建新会议</h3>
            <div className="form-group">
              <label>会议室名称</label>
              <input
                type="text"
                value={roomName}
                onChange={(e) => setRoomName(e.target.value)}
                placeholder="例如：周例会、项目评审..."
              />
            </div>
            <button
              className="btn-primary"
              onClick={handleCreate}
              disabled={loading}
            >
              {loading ? "创建中..." : "创建会议"}
            </button>

            {copyRoom && (
              <div className="room-code-card">
                <div className="code-label">会议室编码（点击复制发送给同事）</div>
                <div className="code-value" onClick={() => copyToClipboard(copyRoom)}>
                  {copyRoom}
                  <span className="copy-hint">点击复制</span>
                </div>
              </div>
            )}
          </div>
        )}

        {tabActive === "join" && (
          <div className="form-card">
            <h3>加入会议</h3>
            <div className="form-group">
              <label>会议室编码</label>
              <input
                type="text"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder="输入6位会议室编码"
                maxLength={6}
              />
            </div>
            <button
              className="btn-primary"
              onClick={handleJoinByCode}
              disabled={loading}
            >
              {loading ? "加入中..." : "加入会议"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
