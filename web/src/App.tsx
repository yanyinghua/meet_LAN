import { useState, useEffect, useCallback } from "react";
import LoginForm from "./components/LoginForm";
import Lobby from "./components/Lobby";
import MeetingRoom from "./components/MeetingRoom";

export interface UserInfo {
  user_id: string;
  user_name: string;
  token: string;
}

export default function App() {
  const [page, setPage] = useState<"login" | "lobby" | "meeting">("login");
  const [user, setUser] = useState<UserInfo | null>(null);
  const [meetingInfo, setMeetingInfo] = useState<{
    token: string;
    roomId: string;
    roomName: string;
    userId: string;
    userName: string;
    wsUrl: string;
  } | null>(null);

  // 恢复登录状态
  useEffect(() => {
    const saved = localStorage.getItem("user_info");
    if (saved) {
      try {
        const parsed = JSON.parse(saved) as UserInfo;
        if (parsed.token) {
          setUser(parsed);
          localStorage.setItem("token", parsed.token);
          setPage("lobby");
        }
      } catch {}
    }
  }, []);

  const handleLogin = useCallback((info: UserInfo) => {
    setUser(info);
    localStorage.setItem("user_info", JSON.stringify(info));
    localStorage.setItem("token", info.token);
    setPage("lobby");
  }, []);

  const handleLogout = useCallback(() => {
    setUser(null);
    setMeetingInfo(null);
    localStorage.removeItem("user_info");
    localStorage.removeItem("token");
    setPage("login");
  }, []);

  const handleJoinMeeting = useCallback(
    (info: {
      token: string;
      roomId: string;
      roomName: string;
      userId: string;
      userName: string;
      wsUrl: string;
    }) => {
      setMeetingInfo(info);
      setPage("meeting");
    },
    []
  );

  const handleLeaveMeeting = useCallback(() => {
    setMeetingInfo(null);
    setPage("lobby");
  }, []);

  if (page === "login") {
    return <LoginForm onLogin={handleLogin} />;
  }

  if (page === "lobby" && user) {
    return (
      <Lobby
        user={user}
        onLogout={handleLogout}
        onJoinMeeting={handleJoinMeeting}
      />
    );
  }

  if (page === "meeting" && meetingInfo && user) {
    return (
      <MeetingRoom
        meetingInfo={meetingInfo}
        user={user}
        onLeave={handleLeaveMeeting}
      />
    );
  }

  return null;
}
