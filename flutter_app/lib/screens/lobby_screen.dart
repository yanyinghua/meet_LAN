import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../services/api_service.dart';
import 'login_screen.dart';
import 'meeting_screen.dart';

class LobbyScreen extends StatefulWidget {
  const LobbyScreen({super.key});

  @override
  State<LobbyScreen> createState() => _LobbyScreenState();
}

class _LobbyScreenState extends State<LobbyScreen> {
  List<dynamic> _rooms = [];
  String _userName = '';
  bool _loading = false;
  String? _message;

  @override
  void initState() {
    super.initState();
    _loadUser();
    _fetchRooms();
  }

  Future<void> _loadUser() async {
    final prefs = await SharedPreferences.getInstance();
    setState(() => _userName = prefs.getString('user_name') ?? '');
  }

  Future<void> _fetchRooms() async {
    try {
      final rooms = await ApiService.listRooms();
      if (mounted) setState(() => _rooms = rooms);
    } catch (_) {}
  }

  Future<void> _logout() async {
    await ApiService.logout();
    if (!mounted) return;
    Navigator.pushReplacement(
      context,
      MaterialPageRoute(builder: (_) => const LoginScreen()),
    );
  }

  Future<void> _joinRoom(String code) async {
    setState(() {
      _loading = true;
      _message = null;
    });
    try {
      final data = await ApiService.joinRoom(code);
      if (!mounted) return;
      Navigator.push(
        context,
        MaterialPageRoute(
          builder: (_) => MeetingScreen(
            token: data['token'] as String,
            roomId: data['room_id'] as String,
            roomName: data['room_name'] as String,
            userId: data['user_id'] as String,
            userName: data['user_name'] as String,
            serverUrl: '${Uri.parse(ApiService.baseUrl).scheme == 'https' ? 'wss' : 'ws'}://${Uri.parse(ApiService.baseUrl).host}/lk',
          ),
        ),
      ).then((_) => _fetchRooms());
    } catch (e) {
      setState(() => _message = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  void _showCreateDialog() {
    final ctrl = TextEditingController();
    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('创建会议'),
        content: TextField(
          controller: ctrl,
          decoration: const InputDecoration(
            hintText: '例如：周例会',
            border: OutlineInputBorder(),
          ),
          autofocus: true,
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('取消'),
          ),
          FilledButton(
            onPressed: () async {
              Navigator.pop(ctx);
              try {
                final data = await ApiService.createRoom(ctrl.text.trim());
                if (mounted) {
                  _fetchRooms();
                  final code = data['code'] as String;
                  setState(() => _message = '房间号: $code （发送给同事加入）');
                  ScaffoldMessenger.of(context).showSnackBar(
                    SnackBar(content: Text('会议室编码: $code')),
                  );
                }
              } catch (e) {
                if (mounted) {
                  setState(() =>
                      _message = e.toString().replaceFirst('Exception: ', ''));
                }
              }
            },
            child: const Text('创建'),
          ),
        ],
      ),
    );
  }

  void _showJoinDialog() {
    final ctrl = TextEditingController();
    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('加入会议'),
        content: TextField(
          controller: ctrl,
          decoration: const InputDecoration(
            hintText: '输入6位会议室编码',
            border: OutlineInputBorder(),
          ),
          maxLength: 6,
          textCapitalization: TextCapitalization.characters,
          autofocus: true,
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('取消'),
          ),
          FilledButton(
            onPressed: () {
              Navigator.pop(ctx);
              _joinRoom(ctrl.text.trim().toUpperCase());
            },
            child: const Text('加入'),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('🎙️ 语音会议'),
        actions: [
          Padding(
            padding: const EdgeInsets.only(right: 8),
            child: Chip(
              avatar: const Icon(Icons.person, size: 18),
              label: Text(_userName),
            ),
          ),
          IconButton(
            icon: const Icon(Icons.logout),
            tooltip: '退出',
            onPressed: _logout,
          ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: _fetchRooms,
        child: Column(
          children: [
            if (_message != null)
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(12),
                color: _message!.contains('失败')
                    ? Colors.red.shade50
                    : Colors.green.shade50,
                child: Text(
                  _message!,
                  style: TextStyle(
                    color: _message!.contains('失败')
                        ? Colors.red
                        : Colors.green.shade800,
                  ),
                ),
              ),
            Expanded(
              child: _rooms.isEmpty
                  ? Center(
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          const Text('📭', style: TextStyle(fontSize: 48)),
                          const SizedBox(height: 12),
                          const Text('暂无进行中的会议',
                              style: TextStyle(color: Colors.grey)),
                          const SizedBox(height: 16),
                          FilledButton(
                            onPressed: _showCreateDialog,
                            child: const Text('创建新会议'),
                          ),
                        ],
                      ),
                    )
                  : ListView.builder(
                      padding: const EdgeInsets.all(16),
                      itemCount: _rooms.length,
                      itemBuilder: (_, i) {
                        final r = _rooms[i];
                        return Card(
                          margin: const EdgeInsets.only(bottom: 12),
                          child: ListTile(
                            title: Text(r['name'] ?? '会议室',
                                style: const TextStyle(
                                    fontWeight: FontWeight.w600)),
                            subtitle: Text(
                                '主持人: ${r['host_name'] ?? ''} · ${r['code'] ?? ''}'),
                            trailing: FilledButton(
                              onPressed: _loading
                                  ? null
                                  : () => _joinRoom(r['code'] ?? ''),
                              child: const Text('加入'),
                            ),
                          ),
                        );
                      },
                    ),
            ),
          ],
        ),
      ),
      floatingActionButton: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          FloatingActionButton.small(
            heroTag: 'join',
            tooltip: '加入会议',
            onPressed: _loading ? null : _showJoinDialog,
            child: const Icon(Icons.login),
          ),
          const SizedBox(height: 12),
          FloatingActionButton(
            heroTag: 'create',
            tooltip: '创建会议',
            onPressed: _loading ? null : _showCreateDialog,
            child: const Icon(Icons.add),
          ),
        ],
      ),
    );
  }
}
