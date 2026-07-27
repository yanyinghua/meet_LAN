import 'package:flutter/material.dart';
import 'dart:async';
import 'package:livekit_client/livekit_client.dart';
import 'package:permission_handler/permission_handler.dart';

class MeetingScreen extends StatefulWidget {
  final String token;
  final String roomId;
  final String roomName;
  final String userId;
  final String userName;
  final String serverUrl;

  const MeetingScreen({
    super.key,
    required this.token,
    required this.roomId,
    required this.roomName,
    required this.userId,
    required this.userName,
    required this.serverUrl,
  });

  @override
  State<MeetingScreen> createState() => _MeetingScreenState();
}

class _MeetingScreenState extends State<MeetingScreen> {
  Room? _room;
  EventsListener<RoomEvent>? _listener;
  bool _muted = false;
  bool _connected = false;
  bool _connecting = true;
  String _statusText = '连接中...';
  int _elapsed = 0;
  Timer? _timer;
  List<ParticipantInfo> _participants = [];

  @override
  void initState() {
    super.initState();
    _joinRoom();
  }

  Future<void> _joinRoom() async {
    // 请求麦克风权限
    await Permission.microphone.request();

    // 创建房间实例（audio-only）
    final room = Room(
      audioCaptureOptions: const AudioCaptureOptions(
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      ),
    );
    _room = room;

    // 事件监听
    _listener = room.createListener();

    _listener!
      ..on<RoomConnectionStateChanged>((e) {
        setState(() {
          if (e.state == ConnectionState.connected) {
            _connected = true;
            _connecting = false;
            _statusText = '';
            _startTimer();
          } else if (e.state == ConnectionState.disconnected) {
            _connected = false;
            _connecting = false;
            _statusText = '连接断开';
          } else {
            _connecting = true;
            _statusText = '连接中...';
          }
        });
      })
      ..on<ParticipantConnected>((e) => _updateParticipants())
      ..on<ParticipantDisconnected>((e) => _updateParticipants())
      ..on<TrackMuted>((e) => _updateParticipants())
      ..on<TrackUnmuted>((e) => _updateParticipants())
      ..on<ActiveSpeakersChanged>((e) {
        setState(() {
          final ids = e.speakers.map((s) => s.identity).toSet();
          for (var p in _participants) {
            p.isSpeaking = ids.contains(p.id);
          }
        });
      });

    try {
      await room.connect(widget.serverUrl, widget.token);
      // 连接成功后开启麦克风
      await room.localParticipant?.setMicrophoneEnabled(true);
      _updateParticipants();
    } catch (e) {
      setState(() {
        _connecting = false;
        _statusText = '连接失败: $e';
      });
    }
  }

  void _startTimer() {
    _timer?.cancel();
    _timer = Timer.periodic(const Duration(seconds: 1), (t) {
      if (mounted) setState(() => _elapsed++);
    });
  }

  void _updateParticipants() {
    final room = _room;
    if (room == null) return;

    final list = <ParticipantInfo>[];

    // 本地参与者
    final local = room.localParticipant;
    if (local != null) {
      list.add(ParticipantInfo(
        id: local.identity,
        name: local.name ?? local.identity,
        isLocal: true,
        isMuted: !local.isMicrophoneEnabled,
        isSpeaking: local.isSpeaking,
      ));
    }

    // 远程参与者
    for (final rp in room.remoteParticipants.values) {
      list.add(ParticipantInfo(
        id: rp.identity,
        name: rp.name ?? rp.identity,
        isLocal: false,
        isMuted: !rp.isMicrophoneEnabled,
        isSpeaking: rp.isSpeaking,
      ));
    }

    setState(() => _participants = list);
  }

  Future<void> _toggleMute() async {
    final room = _room;
    if (room?.localParticipant == null) return;

    final newState = !_muted;
    await room!.localParticipant!.setMicrophoneEnabled(!newState);
    setState(() => _muted = newState);
    _updateParticipants();
  }

  Future<void> _leave() async {
    _timer?.cancel();
    final room = _room;
    if (room != null) {
      try {
        await room.disconnect();
      } catch (_) {}
    }
    if (mounted) Navigator.pop(context);
  }

  String _formatTime(int seconds) {
    final h = seconds ~/ 3600;
    final m = (seconds % 3600) ~/ 60;
    final s = seconds % 60;
    if (h > 0) return '$h:${m.toString().padLeft(2, '0')}:${s.toString().padLeft(2, '0')}';
    return '${m.toString().padLeft(2, '0')}:${s.toString().padLeft(2, '0')}';
  }

  @override
  void dispose() {
    _timer?.cancel();
    _listener?.dispose();
    _room?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) async {
        if (!didPop) await _leave();
      },
      child: Scaffold(
        backgroundColor: const Color(0xFF1A1A2E),
        appBar: AppBar(
          backgroundColor: Colors.black38,
          title: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(widget.roomName,
                  style: const TextStyle(fontSize: 16, color: Colors.white)),
              Text(
                _connected
                    ? '${_formatTime(_elapsed)} · ${_participants.length}人在线'
                    : _statusText,
                style: TextStyle(
                    fontSize: 12,
                    color: _connected ? Colors.white70 : Colors.redAccent),
              ),
            ],
          ),
          leading: IconButton(
            icon: const Icon(Icons.arrow_back, color: Colors.white),
            onPressed: _leave,
          ),
          actions: [
            Padding(
              padding: const EdgeInsets.only(right: 12),
              child: Container(
                padding:
                    const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                decoration: BoxDecoration(
                  color: _connected
                      ? Colors.green.withValues(alpha: 0.2)
                      : _connecting
                          ? Colors.orange.withValues(alpha: 0.2)
                          : Colors.red.withValues(alpha: 0.2),
                  borderRadius: BorderRadius.circular(20),
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icon(
                      _connected ? Icons.circle : Icons.error,
                      size: 10,
                      color: _connected
                          ? Colors.green
                          : _connecting
                              ? Colors.orange
                              : Colors.red,
                    ),
                    const SizedBox(width: 6),
                    Text(
                      '👥 ${_participants.length}',
                      style: const TextStyle(color: Colors.white70),
                    ),
                  ],
                ),
              ),
            ),
          ],
        ),
        body: _participants.isEmpty && !_connected
            ? Center(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    if (_connecting)
                      const CircularProgressIndicator(color: Colors.white70),
                    const SizedBox(height: 16),
                    Text(_statusText,
                        style: const TextStyle(color: Colors.white70)),
                    if (!_connecting && !_connected)
                      Padding(
                        padding: const EdgeInsets.only(top: 16),
                        child: FilledButton(
                          onPressed: _leave,
                          child: const Text('返回大厅'),
                        ),
                      ),
                  ],
                ),
              )
            : GridView.builder(
                padding: const EdgeInsets.all(16),
                gridDelegate:
                    const SliverGridDelegateWithFixedCrossAxisCount(
                  crossAxisCount: 3,
                  childAspectRatio: 1,
                  crossAxisSpacing: 12,
                  mainAxisSpacing: 12,
                ),
                itemCount:
                    _participants.isEmpty ? 1 : _participants.length,
                itemBuilder: (_, i) {
                  if (_participants.isEmpty) {
                    return const Center(
                      child: Text('等待其他人加入...',
                          style: TextStyle(color: Colors.white38)),
                    );
                  }
                  final p = _participants[i];
                  return Container(
                    decoration: BoxDecoration(
                      color: p.isSpeaking
                          ? Colors.green.withValues(alpha: 0.15)
                          : p.isLocal
                              ? const Color(0xFF4F46E5).withValues(alpha: 0.15)
                              : Colors.white.withValues(alpha: 0.08),
                      borderRadius: BorderRadius.circular(16),
                      border: p.isSpeaking
                          ? Border.all(color: Colors.green, width: 2)
                          : null,
                    ),
                    child: Column(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        Text(
                          p.isSpeaking ? '🔊' : p.isMuted ? '🤐' : '🎤',
                          style: const TextStyle(fontSize: 32),
                        ),
                        const SizedBox(height: 8),
                        Text(
                          '${p.name}${p.isLocal ? '(我)' : ''}',
                          style: const TextStyle(
                              color: Colors.white, fontSize: 13),
                          overflow: TextOverflow.ellipsis,
                        ),
                        const SizedBox(height: 4),
                        Text(
                          p.isMuted
                              ? '已静音'
                              : p.isSpeaking
                                  ? '正在发言'
                                  : '在线',
                          style: TextStyle(
                            fontSize: 11,
                            color: p.isSpeaking
                                ? Colors.green
                                : Colors.white38,
                          ),
                        ),
                      ],
                    ),
                  );
                },
              ),
        bottomNavigationBar: Container(
          color: Colors.black38,
          padding: const EdgeInsets.symmetric(vertical: 16, horizontal: 24),
          child: SafeArea(
            child: Row(
              mainAxisAlignment: MainAxisAlignment.spaceEvenly,
              children: [
                _ControlButton(
                  icon: _muted ? Icons.mic_off : Icons.mic,
                  label: _muted ? '取消静音' : '静音',
                  color: _muted ? Colors.red : null,
                  onTap: _connected ? _toggleMute : null,
                ),
                _ControlButton(
                  icon: Icons.call_end,
                  label: '离开',
                  color: Colors.red,
                  onTap: _leave,
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _ControlButton extends StatelessWidget {
  final IconData icon;
  final String label;
  final Color? color;
  final VoidCallback? onTap;

  const _ControlButton({
    required this.icon,
    required this.label,
    this.color,
    this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final isRed = color == Colors.red;
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        Material(
          color: isRed ? Colors.red : Colors.white.withValues(alpha: 0.1),
          shape: const CircleBorder(),
          child: InkWell(
            customBorder: const CircleBorder(),
            onTap: onTap,
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Icon(
                icon,
                color: isRed ? Colors.white : Colors.white,
                size: 28,
              ),
            ),
          ),
        ),
        const SizedBox(height: 6),
        Text(
          label,
          style: TextStyle(
            color: Colors.white70,
            fontSize: 12,
          ),
        ),
      ],
    );
  }
}

class ParticipantInfo {
  final String id;
  final String name;
  final bool isLocal;
  bool isMuted;
  bool isSpeaking;

  ParticipantInfo({
    required this.id,
    required this.name,
    required this.isLocal,
    required this.isMuted,
    required this.isSpeaking,
  });
}
