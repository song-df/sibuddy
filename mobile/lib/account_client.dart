import 'dart:convert';
import 'dart:io';
import 'package:cryptography/cryptography.dart';
import 'package:flutter_inappwebview/flutter_inappwebview.dart';
import 'services/account_registration.dart';

class AccountClient implements AccountRegistration {
  AccountClient(this.origin);
  final Uri origin;
  final _http = HttpClient()..connectionTimeout = const Duration(seconds: 10);
  String? domain;
  Future<Map<String, dynamic>> _request(String path, [Map<String, dynamic>? body]) async {
    final uri = origin.resolve('/api/v1/console/$path');
    final request = await _http.openUrl(body == null ? 'GET' : 'POST', uri);
    request.followRedirects = false;
    if (body != null) {
      request.headers.contentType = ContentType.json;
      request.write(jsonEncode(body));
    }
    final response = await request.close().timeout(const Duration(seconds: 20));
    final data = jsonDecode(await utf8.decoder.bind(response).join());
    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw FormatException(data['detail']?['message'] ?? '账号请求失败，请重试。');
    }
    if (path == 'login') {
      final cookie = response.cookies.singleWhere((item) => item.httpOnly && item.secure && item.path == '/');
      await CookieManager.instance().setCookie(url: WebUri(origin.toString()), name: cookie.name,
        value: cookie.value, path: '/', isHttpOnly: true, isSecure: true,
        sameSite: HTTPCookieSameSitePolicy.STRICT, maxAge: cookie.maxAge);
    }
    return Map<String, dynamic>.from(data);
  }
  Future<String> _proof(String username, String password) async {
    domain ??= (await _request('sibuddy/config'))['login_domain'] as String;
    final key = await Pbkdf2(macAlgorithm: Hmac.sha256(), iterations: 600000, bits: 256)
        .deriveKey(secretKey: SecretKey(utf8.encode(password)), nonce: utf8.encode('$domain\u0000$username'));
    return 'cloud-login-v1.${base64Url.encode(await key.extractBytes()).replaceAll('=', '')}';
  }
  Future<void> login(String name, String pass, bool remember) async {
    await _request('login', {'username':name, 'proof':await _proof(name,pass), 'remember_login':remember});
  }
  @override
  Future<String> sendSignupCode(String email) async => (await _request('registration/send', {'email':email}))['challenge'] as String;
  @override
  Future<void> registerAccount(String challenge,String code,String username,String password) async {
    await _request('registration/verify',{'challenge':challenge,'code':code,'username':username,'proof':await _proof(username,password)});
  }
  void close() => _http.close(force:true);
}
