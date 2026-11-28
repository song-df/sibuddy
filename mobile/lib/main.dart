import 'package:flutter/material.dart';
import 'widgets/phone_login.dart';
import 'account_client.dart';
import 'package:flutter_inappwebview/flutter_inappwebview.dart';

void main() => runApp(const SibuddyApp());

Uri? cloudOrigin(String text) {
  final uri = Uri.tryParse(text.trim());
  if (uri == null || uri.scheme != 'https' || uri.host.isEmpty ||
      uri.userInfo.isNotEmpty || uri.hasQuery || uri.hasFragment ||
      (uri.path.isNotEmpty && uri.path != '/')) return null;
  return Uri.parse(uri.origin);
}

class SibuddyApp extends StatelessWidget {
  const SibuddyApp({super.key});
  @override
  Widget build(BuildContext context) => MaterialApp(
    title: 'sibuddy',
    theme: ThemeData(colorSchemeSeed: const Color(0xff423d9d)),
    home: const Workspace(),
  );
}

class Workspace extends StatefulWidget {
  const Workspace({super.key});
  @override
  State<Workspace> createState() => _WorkspaceState();
}

class _WorkspaceState extends State<Workspace> {
  static const initial = String.fromEnvironment('SIBUDDY_CLOUD_ORIGIN');
  final address = TextEditingController(text: initial);
  Uri? origin = cloudOrigin(initial);
  String? error;
  final username = TextEditingController(), password = TextEditingController();
  AccountClient? client;
  bool busy=false, remember=false, signedIn=false;
  Future<void> login() async {
    if (busy) return;
    setState(() {busy=true; error=null;});
    try {
      await (client ??= AccountClient(origin!)).login(username.text.trim(),password.text,remember);
      password.clear();
      if (mounted) setState(() => signedIn=true);
    } catch (e) {
      if (mounted) setState(() => error=e is FormatException ? e.message : '连接失败，请检查云端地址。');
    } finally {if(mounted)setState(()=>busy=false);}
  }
  Future<void> register() async {
    final name=await Navigator.push<String>(context,MaterialPageRoute(builder:(_)=>
      PhoneRegistration(identity:client ??= AccountClient(origin!))));
    if (mounted && name!=null) username.text=name;
  }

  @override
  void dispose() { address.dispose(); username.dispose(); password.dispose(); client?.close(); super.dispose(); }

  @override
  Widget build(BuildContext context) {
    final server = origin;
    return Scaffold(
      appBar: AppBar(title: const Text('sibuddy'), actions: [
        if (server != null) IconButton(
          tooltip: '更换云端地址', icon: const Icon(Icons.settings_outlined),
          onPressed: () => setState(() { origin = null; signedIn=false; client?.close(); client=null; error = null; }),
        ),
      ]),
      body: SafeArea(child: server == null
        ? Padding(padding: const EdgeInsets.all(24), child: ListView(children: [
            TextField(controller: address, keyboardType: TextInputType.url,
              autocorrect: false, decoration: InputDecoration(labelText: '云端 HTTPS 地址',
                hintText: 'https://your-domain.example', errorText: error)),
            const SizedBox(height: 16),
            FilledButton(child: const Text('打开工作台'), onPressed: () {
              final next = cloudOrigin(address.text);
              setState(() { origin = next; error = next == null ? '请输入有效的 HTTPS 服务地址' : null; });
            }),
          ]))
        : !signedIn ? PhoneLogin(username:username,password:password,busy:busy,remember:remember,
            onRemember:(value)=>setState(()=>remember=value),onLogin:login,onRegister:register,error:error)
        : InAppWebView(
            key: ValueKey(server.origin),
            initialUrlRequest: URLRequest(url: WebUri(server.resolve('/account?client=phone').toString())),
            initialSettings: InAppWebViewSettings(useShouldOverrideUrlLoading: true,
              allowFileAccess: false, allowContentAccess: false),
            shouldOverrideUrlLoading: (controller, action) async {
              final uri = action.request.url;
              return uri != null && uri.scheme == 'https' && uri.origin == server.origin
                ? NavigationActionPolicy.ALLOW : NavigationActionPolicy.CANCEL;
            },
            onReceivedError: (controller, request, failure) {
              if (mounted && request.isForMainFrame == true) setState(() {
                origin = null; error = '无法连接云端，请检查地址、网络和 HTTPS 证书。';
              });
            },
          )),
    );
  }
}
