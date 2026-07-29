import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";

// ===== polyfill: 修复老旧/定制 Chromium 浏览器 RTCPeerConnection 兼容性问题 =====
(function patchRTCPeerConnection() {
  const constructors: (typeof RTCPeerConnection)[] = [];
  if (typeof window.RTCPeerConnection !== "undefined") {
    constructors.push(window.RTCPeerConnection);
  }
  // 兼容带前缀的老版本
  const anyWindow = window as any;
  if (anyWindow.webkitRTCPeerConnection) constructors.push(anyWindow.webkitRTCPeerConnection);
  if (anyWindow.mozRTCPeerConnection) constructors.push(anyWindow.mozRTCPeerConnection);

  // 构造函数可接受但 setConfiguration 不能接受的字段
  const SET_CONFIG_UNSAFE_KEYS = new Set([
    "sdpSemantics",
    "continualGatheringPolicy",
    "encodedInsertableStreams",
    "forceEncodedAudioInsertableStreams",
    "forceEncodedVideoInsertableStreams",
  ]);

  // 部分旧浏览器完全不支持的字段
  const UNSAFE_KEYS = new Set([
    "iceTransportPolicy",
    ...SET_CONFIG_UNSAFE_KEYS,
  ]);

  function sanitizeConfig(config?: any, isSetConfig = false): any {
    if (!config || typeof config !== "object") return config;
    const forbidden = isSetConfig ? SET_CONFIG_UNSAFE_KEYS : UNSAFE_KEYS;
    const safe: any = {};
    for (const key of Object.keys(config)) {
      if (!forbidden.has(key)) {
        safe[key] = config[key];
      } else {
        console.warn(`[polyfill] 移除 RTCConfiguration 字段: ${key}`);
      }
    }
    return safe;
  }

  for (const PC of constructors) {
    if (!PC.prototype) continue;

    // 拦截构造函数
    const Original = PC;
    const Patched = function (this: any, config?: any) {
      const safe = sanitizeConfig(config, false);
      console.log("[polyfill] RTCPeerConnection 构造配置:", config, "->", safe);
      try {
        return new Original(safe);
      } catch (e) {
        console.warn("[polyfill] RTCPeerConnection 构造失败，尝试空配置:", e);
        try {
          return new Original();
        } catch (e2) {
          console.error("[polyfill] RTCPeerConnection 完全无法构造:", e2);
          throw e2;
        }
      }
    } as any;
    Patched.prototype = Original.prototype;
    if (Original === window.RTCPeerConnection) {
      window.RTCPeerConnection = Patched;
    }
    if (Original === anyWindow.webkitRTCPeerConnection) {
      anyWindow.webkitRTCPeerConnection = Patched;
    }
    if (Original === anyWindow.mozRTCPeerConnection) {
      anyWindow.mozRTCPeerConnection = Patched;
    }

    // 拦截 setConfiguration
    const originalSetConfig = PC.prototype.setConfiguration;
    if (!originalSetConfig) continue;

    PC.prototype.setConfiguration = function (config?: any) {
      const safe = sanitizeConfig(config, true);
      console.log("[polyfill] setConfiguration 配置:", config, "->", safe);
      try {
        return originalSetConfig.call(this, safe);
      } catch (e) {
        console.warn("[polyfill] setConfiguration 调用失败，忽略错误:", e);
        // 忽略错误，让 LiveKit 继续尝试连接
      }
    };
  }
})();

createRoot(document.getElementById("root")!).render(<App />);

