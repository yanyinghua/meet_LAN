const BASE = "/api";

function getToken(): string {
  return localStorage.getItem("token") || "";
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...((options.headers as Record<string, string>) || {}),
  };
  const token = getToken();
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }
  const res = await fetch(`${BASE}${path}`, { ...options, headers });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || "请求失败");
  }
  return data;
}

// 登录（自动注册）
export function login(name: string, password: string) {
  return request<{ token: string; user_id: string; user_name: string }>(
    "/login",
    { method: "POST", body: JSON.stringify({ name, password }) }
  );
}

// 创建会议室
export function createRoom(name: string, password: string = "") {
  return request<{ room_id: string; room_name: string; code: string; has_password: boolean }>(
    "/rooms",
    { method: "POST", body: JSON.stringify({ name, password }) }
  );
}

// 会议室列表
export function listRooms() {
  return request<{ rooms: RoomInfo[] }>("/rooms");
}

// 加入会议室
export function joinRoom(roomCode: string, password: string = "") {
  return request<{
    token: string;
    room_id: string;
    room_name: string;
    user_id: string;
    user_name: string;
    ws_url: string;
  }>("/rooms/join", {
    method: "POST",
    body: JSON.stringify({ room_code: roomCode, password }),
  });
}

// 结束会议
export function closeRoom(roomId: string) {
  return request<{ message: string }>(`/rooms/${roomId}/close`, {
    method: "POST",
  });
}

// 获取房间在线用户
export function getRoomUsers(roomId: string) {
  return request<{ users: { user_id: string; user_name: string }[] }>(
    `/rooms/${roomId}/users`
  );
}

export interface RoomInfo {
  id: string;
  name: string;
  host_id: string;
  host_name: string;
  code: string;
  has_password: boolean;
  is_active: boolean;
  created_at: string;
}
