import 'dart:convert';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';

class ApiService {
  // 部署时修改为你的服务器地址
  // 示例: 'https://your-domain.com/api'（通过 nginx 代理）
  //      'http://localhost:9900/api'（直连后端调试）
  static String baseUrl = 'https://meet.yanyinghuaerp.top/api';

  static Future<String?> getToken() async {
    final prefs = await SharedPreferences.getInstance();
    return prefs.getString('token');
  }

  static Future<Map<String, String>> getHeaders() async {
    final token = await getToken();
    return {
      'Content-Type': 'application/json',
      if (token != null) 'Authorization': 'Bearer $token',
    };
  }

  /// 登录（首次自动注册）
  static Future<Map<String, dynamic>> login(
      String name, String password) async {
    final res = await http.post(
      Uri.parse('$baseUrl/login'),
      headers: {'Content-Type': 'application/json'},
      body: jsonEncode({'name': name, 'password': password}),
    );
    if (res.statusCode != 200) {
      final err = jsonDecode(res.body);
      throw Exception(err['error'] ?? '登录失败');
    }
    final data = jsonDecode(res.body);
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('token', data['token']);
    await prefs.setString('user_id', data['user_id']);
    await prefs.setString('user_name', data['user_name']);
    return data;
  }

  /// 创建会议室
  static Future<Map<String, dynamic>> createRoom(String name) async {
    final headers = await getHeaders();
    final res = await http.post(
      Uri.parse('$baseUrl/rooms'),
      headers: headers,
      body: jsonEncode({'name': name}),
    );
    if (res.statusCode != 200) {
      final err = jsonDecode(res.body);
      throw Exception(err['error'] ?? '创建失败');
    }
    return jsonDecode(res.body);
  }

  /// 会议室列表
  static Future<List<dynamic>> listRooms() async {
    final headers = await getHeaders();
    final res =
        await http.get(Uri.parse('$baseUrl/rooms'), headers: headers);
    if (res.statusCode != 200) {
      throw Exception('获取列表失败');
    }
    return jsonDecode(res.body)['rooms'] ?? [];
  }

  /// 加入会议室（通过编码）
  static Future<Map<String, dynamic>> joinRoom(String code) async {
    final headers = await getHeaders();
    final res = await http.post(
      Uri.parse('$baseUrl/rooms/join'),
      headers: headers,
      body: jsonEncode({'room_code': code}),
    );
    if (res.statusCode != 200) {
      final err = jsonDecode(res.body);
      throw Exception(err['error'] ?? '加入失败');
    }
    return jsonDecode(res.body);
  }

  /// 退出登录
  static Future<void> logout() async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove('token');
    await prefs.remove('user_id');
    await prefs.remove('user_name');
  }
}
