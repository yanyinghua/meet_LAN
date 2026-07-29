import { useState, useEffect, useCallback } from "react";
import {
  Room,
  RoomEvent,
  RemoteParticipant,
  Track,
  ConnectionState,
  type RemoteTrack,
  type RemoteTrackPublication,
} from "livekit-client";

interface Props {
  meetingInfo: {
    token: string;
    roomId: string;
    roomName: string;
    userId: string;
    userName: string;
  };
  user: {
    user_id: string;
    user_name: string;
    token: string;
  };
  onLeave: () => void;
}

interface ParticipantInfo {
  id: string;
  name: string;
  isLocal: boolean;
  isMuted: boolean;
  isSpeaking: boolean;
}

// ══════════════════════════════════════════════════════
//  模块级变量：让 Room 存活在 React 生命周期之外
//  这样即使 React 卸载/重挂载组件，连接也不会断
// ══════════════════════════════════════════════════════
let globalRoom: Room | null = null;
const globalAudioElements = new Map<string, HTMLAudioElement>();
let globalConnecting = false;

/** 清理全局 Room */
function destroyGlobalRoom() {
  if (globalRoom) {
    globalRoom.disconnect(true).catch(() => {});
    globalRoom = null;
  }
  globalAudioElements.forEach((el) => el.remove());
  globalAudioElements.clear();
  globalConnecting = false;
}

export default function MeetingRoom({ meetingInfo, user, onLeave }: Props) {
  const [connectionState, setConnectionState] =
    useState<ConnectionState>(
      globalRoom?.state === ConnectionState.Connected
        ? ConnectionState.Connected
        : ConnectionState.Disconnected
    );
  const [participants, setParticipants] = useState<ParticipantInfo[]>([]);
  const [isMuted, setIsMuted] = useState(false);
  const [error, setError] = useState("");
  const [elapsed, setElapsed] = useState(0);

  // 连接计时器
  useEffect(() => {
    if (connectionState !== ConnectionState.Connected) return;
    const timer = setInterval(() => setElapsed((p) => p + 1), 1000);
    return () => clearInterval(timer);
  }, [connectionState]);

  // 收集参与者列表
  const collectParticipants = useCallback((): ParticipantInfo[] => {
    const room = globalRoom;
    if (!room || room.state !== ConnectionState.Connected) return [];

    const list: ParticipantInfo[] = [];
    const local = room.localParticipant;
    list.push({
      id: local.identity,
      name: local.name || local.identity,
      isLocal: true,
      isMuted: !local.isMicrophoneEnabled,
      isSpeaking: local.isSpeaking,
    });

    room.remoteParticipants.forEach((rp) => {
      list.push({
        id: rp.identity,
        name: rp.name || rp.identity,
        isLocal: false,
        isMuted: !rp.isMicrophoneEnabled,
        isSpeaking: rp.isSpeaking,
      });
    });

    return list;
  }, []);

  // ══════════════════════════════════════════════════════
  //  核心：连接管理 — 确保只连一次
  // ══════════════════════════════════════════════════════
  useEffect(() => {
    // 已经有全局房间并且已连接 → 直接同步状态
    if (globalRoom && globalRoom.state === ConnectionState.Connected) {
      setConnectionState(ConnectionState.Connected);
      setParticipants(collectParticipants());
      setIsMuted(!globalRoom.localParticipant.isMicrophoneEnabled);
      return;
    }

    // 正在连接中 → 跳过
    if (globalConnecting) return;

    // 开始新连接
    globalConnecting = true;
    console.log("[MeetingRoom] 开始创建 LiveKit 连接...");

    const room = new Room({
      adaptiveStream: true,
      dynacast: true,
      videoCaptureDefaults: {
        resolution: { width: 0, height: 0, frameRate: 0 },
      },
      audioCaptureDefaults: {
        autoGainControl: true,
        echoCancellation: true,
        noiseSuppression: true,
        channelCount: 1,
        sampleRate: 48000,
      },
    });
    globalRoom = room;

    const handleStateChange = (state: ConnectionState) => {
      setConnectionState(state);
      if (state === ConnectionState.Connected) {
        setError("");
        setParticipants(collectParticipants());
        setIsMuted(!room.localParticipant.isMicrophoneEnabled);
      } else if (state === ConnectionState.Disconnected) {
        setError("连接断开，请重新加入");
      }
    };

    const onTrackSubscribed = (
      track: RemoteTrack,
      _publication: RemoteTrackPublication,
      participant: RemoteParticipant
    ) => {
      if (track.kind === Track.Kind.Audio) {
        const audioEl = track.attach();
        audioEl.setAttribute("autoplay", "true");
        audioEl.setAttribute("playsinline", "true");
        globalAudioElements.set(participant.identity, audioEl);
        document.body.appendChild(audioEl);
      }
      setParticipants(collectParticipants());
    };

    const onTrackUnsubscribed = (
      _track: RemoteTrack,
      _publication: RemoteTrackPublication,
      participant: RemoteParticipant
    ) => {
      const el = globalAudioElements.get(participant.identity);
      if (el) {
        el.remove();
        globalAudioElements.delete(participant.identity);
      }
      setParticipants(collectParticipants());
    };

    const onParticipantChange = () => {
      setParticipants(collectParticipants());
    };

    const onActiveSpeakers = (speakers: any[]) => {
      setParticipants((prev) =>
        prev.map((p) => ({
          ...p,
          isSpeaking: speakers.some((s) => s.identity === p.id),
        }))
      );
    };

    room.on(RoomEvent.ConnectionStateChanged, handleStateChange);
    room.on(RoomEvent.TrackSubscribed, onTrackSubscribed);
    room.on(RoomEvent.TrackUnsubscribed, onTrackUnsubscribed);
    room.on(RoomEvent.ParticipantConnected, onParticipantChange);
    room.on(RoomEvent.ParticipantDisconnected, onParticipantChange);
    room.on(RoomEvent.ActiveSpeakersChanged, onActiveSpeakers);
    room.on(RoomEvent.TrackMuted, onParticipantChange);
    room.on(RoomEvent.TrackUnmuted, onParticipantChange);

    const connect = async () => {
      try {
        const url = getLiveKitURL();
        console.log("[MeetingRoom] 连接到:", url);
        if (!meetingInfo.token) {
          throw new Error("入会凭证为空，请重新加入会议");
        }
        await room.connect(url, meetingInfo.token);
        await room.localParticipant.setMicrophoneEnabled(true);
        globalConnecting = false;
        if (room.state === ConnectionState.Connected) {
          setConnectionState(ConnectionState.Connected);
          setParticipants(collectParticipants());
          setIsMuted(false);
        }
      } catch (err: any) {
        console.error("[MeetingRoom] 连接失败:", err);
        globalConnecting = false;
        setError("连接会议失败: " + (err.message || "未知错误"));
      }
    };
    connect();

    // 清理：只解绑事件监听，不断开连接！
    return () => {
      console.log("[MeetingRoom] 组件卸载，但保持全局 Room 连接");
      room.off(RoomEvent.ConnectionStateChanged, handleStateChange);
      room.off(RoomEvent.TrackSubscribed, onTrackSubscribed);
      room.off(RoomEvent.TrackUnsubscribed, onTrackUnsubscribed);
      room.off(RoomEvent.ParticipantConnected, onParticipantChange);
      room.off(RoomEvent.ParticipantDisconnected, onParticipantChange);
      room.off(RoomEvent.ActiveSpeakersChanged, onActiveSpeakers);
      room.off(RoomEvent.TrackMuted, onParticipantChange);
      room.off(RoomEvent.TrackUnmuted, onParticipantChange);
    };
  }, []);

  // 静音切换
  const toggleMute = async () => {
    const room = globalRoom;
    if (!room || room.state !== ConnectionState.Connected) return;

    const newMuted = !isMuted;
    try {
      await room.localParticipant.setMicrophoneEnabled(!newMuted);
      setIsMuted(newMuted);
    } catch {
      setError("麦克风操作失败");
    }
  };

  // 离开会议 — 真正断开
  const handleLeave = async () => {
    destroyGlobalRoom();
    onLeave();
  };

  const formatTime = (seconds: number) => {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;
    if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  };

  const connected = connectionState === ConnectionState.Connected;
  const connecting =
    connectionState === ConnectionState.Connecting ||
    connectionState === ConnectionState.Reconnecting;

  return (
    <div className="meeting-page">
      {/* 顶部标题栏 */}
      <div className="meeting-header">
        <div className="meeting-header-left">
          <h3>{meetingInfo.roomName}</h3>
          <span className={`status-dot ${connected ? "connected" : connecting ? "connecting" : "disconnected"}`} />
          <span className="status-text">
            {connected ? formatTime(elapsed) : connecting ? "连接中..." : "已断开"}
          </span>
        </div>
        <div className="meeting-header-right">
          <span className="user-count">👥 {participants.length}人</span>
        </div>
      </div>

      {error && <div className="error-banner">{error}</div>}

      {/* 主体区域 - 参与者列表 */}
      <div className="meeting-body">
        <div className="participant-grid">
          {participants.map((p) => (
            <div
              key={p.id}
              className={`participant-card ${p.isSpeaking ? "speaking" : ""} ${p.isLocal ? "local" : ""}`}
            >
              <div className="participant-avatar">
                {p.isSpeaking ? "🔊" : p.isMuted ? "🤐" : "🎤"}
              </div>
              <div className="participant-name" title={p.name}>
                {p.name} {p.isLocal ? "(我)" : ""}
              </div>
              <div className="participant-status">
                {p.isMuted ? "已静音" : p.isSpeaking ? "正在发言..." : "在线"}
              </div>
            </div>
          ))}
          {participants.length === 0 && connected && (
            <div className="empty-participants">等待其他人加入...</div>
          )}
          {!connected && !connecting && (
            <div className="empty-participants error-state">
              <p>连接失败</p>
              <button className="btn-outline" onClick={handleLeave}>
                返回大厅
              </button>
            </div>
          )}
        </div>
      </div>

      {/* 底部控制栏 */}
      <div className="meeting-controls">
        <button
          className={`control-btn ${isMuted ? "danger" : ""}`}
          onClick={toggleMute}
          disabled={!connected}
        >
          <span className="control-icon">{isMuted ? "🔇" : "🎤"}</span>
          <span className="control-label">{isMuted ? "取消静音" : "静音"}</span>
        </button>

        <button
          className="control-btn leave-btn"
          onClick={handleLeave}
        >
          <span className="control-icon">📞</span>
          <span className="control-label">离开</span>
        </button>
      </div>
    </div>
  );
}

/** 获取 LiveKit WebSocket URL */
function getLiveKitURL(): string {
  const host = window.location.hostname;
  const isLocal = host === "localhost" || host === "127.0.0.1";
  const isSecure = window.location.protocol === "https:";

  // HTTP + 本机：直连 LiveKit 7880 端口
  if (isLocal && !isSecure) {
    return "ws://localhost:7880";
  }

  // HTTPS 或非本机代理：通过 nginx /lk 路径（nginx 已配置 SSL）
  const proto = isSecure ? "wss" : "ws";
  const port = window.location.port;
  const portStr = port ? `:${port}` : "";
  return `${proto}://${host}${portStr}/lk`;
}
