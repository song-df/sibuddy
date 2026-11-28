import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../services/account_registration.dart';

const _actionSize = ButtonStyle(
  minimumSize: WidgetStatePropertyAll(Size(0, 48)),
);

const _inputBorder = OutlineInputBorder();

class PhoneLogin extends StatelessWidget {
  const PhoneLogin({
    super.key,
    required this.username,
    required this.password,
    required this.busy,
    required this.remember,
    required this.onRemember,
    required this.onLogin,
    required this.onRegister,
    this.onConnect,
    this.error,
  });

  final TextEditingController username, password;
  final bool busy, remember;
  final ValueChanged<bool> onRemember;
  final VoidCallback onLogin, onRegister;
  final VoidCallback? onConnect;
  final String? error;

  @override
  Widget build(BuildContext context) {
    return _PhoneAccountLayout(
      child: AutofillGroup(
        onDisposeAction: AutofillContextAction.cancel,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            TextField(
              controller: username,
              enabled: !busy,
              autocorrect: false,
              textInputAction: TextInputAction.next,
              autofillHints: const [AutofillHints.username],
              decoration: const InputDecoration(
                labelText: '用户名',
                border: _inputBorder,
              ),
            ),
            const SizedBox(height: 16),
            _PasswordField(
              controller: password,
              enabled: !busy,
              onSubmit: onLogin,
            ),
            CheckboxListTile(
              contentPadding: EdgeInsets.zero,
              controlAffinity: ListTileControlAffinity.leading,
              title: const Text('7 天内记住登录'),
              value: remember,
              onChanged: busy ? null : (value) => onRemember(value ?? false),
            ),
            if (error != null) _AccountMessage(error!, error: true),
            FilledButton(
              style: _actionSize,
              onPressed: busy ? null : onLogin,
              child: Text(busy ? '正在登录…' : '登录'),
            ),
            const SizedBox(height: 12),
            Wrap(
              alignment: WrapAlignment.center,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                const Text('还没有账号？'),
                TextButton(
                  onPressed: busy ? null : onRegister,
                  child: const Text('邮箱注册'),
                ),
              ],
            ),
            if (onConnect != null) const Divider(height: 20),
            if (onConnect != null) Center(
              child: TextButton(
                onPressed: busy ? null : onConnect,
                child: const Text('连接电脑'),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class PhoneRegistration extends StatefulWidget {
  const PhoneRegistration({super.key, required this.identity});
  final AccountRegistration identity;

  @override
  State<PhoneRegistration> createState() => _PhoneRegistrationState();
}

class _PhoneRegistrationState extends State<PhoneRegistration> {
  final _email = TextEditingController();
  final _code = TextEditingController();
  final _username = TextEditingController();
  final _password = TextEditingController();
  final _codeFocus = FocusNode();
  String? _challenge, _error;
  bool _busy = false;

  @override
  void dispose() {
    _email.dispose();
    _code.dispose();
    _username.dispose();
    _password.dispose();
    _codeFocus.dispose();
    super.dispose();
  }

  Future<void> _sendCode() async {
    if (_busy) return;
    final address = _email.text.trim();
    if (!RegExp(r'^[^@\s]+@[^@\s]+$').hasMatch(address)) {
      setState(() => _error = '请输入有效的邮箱地址。');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final challenge = await widget.identity.sendSignupCode(address);
      if (!mounted) return;
      _code.clear();
      setState(() => _challenge = challenge);
      _codeFocus.requestFocus();
    } catch (error) {
      if (mounted) setState(() => _error = _errorText(error));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _register() async {
    if (_busy || _challenge == null) return;
    final code = _code.text;
    final username = _username.text.trim();
    final password = _password.text;
    final String? problem;
    if (code.length != 6) {
      problem = '请输入六位验证码。';
    } else if (username.length < 3 || username.length > 64) {
      problem = '用户名需为 3 至 64 个字符。';
    } else if (password.length < 8 || password.length > 128) {
      problem = '密码需为 8 至 128 个字符。';
    } else {
      problem = null;
    }
    if (problem != null) {
      setState(() => _error = problem);
      return;
    }
    FocusScope.of(context).unfocus();
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await widget.identity.registerAccount(
        _challenge!,
        code,
        username,
        password,
      );
      if (mounted) Navigator.pop(context, username);
    } catch (error) {
      if (mounted) setState(() => _error = _errorText(error));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  String _errorText(Object error) =>
      error is FormatException ? error.message : '注册暂未完成，请稍后重试。';

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('邮箱注册')),
      body: SafeArea(
        child: _PhoneAccountLayout(
          showBrand: false,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              TextField(
                controller: _email,
                enabled: !_busy,
                keyboardType: TextInputType.emailAddress,
                textInputAction: TextInputAction.go,
                onSubmitted: (_) => _sendCode(),
                autofillHints: const [AutofillHints.email],
                autocorrect: false,
                decoration: const InputDecoration(
                  labelText: '邮箱地址',
                  border: _inputBorder,
                ),
                onChanged: (_) {
                  _code.clear();
                  setState(() {
                    _challenge = null;
                    _error = null;
                  });
                },
              ),
              const SizedBox(height: 16),
              if (_challenge == null)
                FilledButton(
                  onPressed: _busy ? null : _sendCode,
                  style: _actionSize,
                  child: Text(_busy ? '正在发送…' : '发送验证码'),
                )
              else ...[
                const _AccountMessage('验证码已发送，10 分钟内有效。'),
                TextField(
                  controller: _code,
                  focusNode: _codeFocus,
                  enabled: !_busy,
                  keyboardType: TextInputType.number,
                  textInputAction: TextInputAction.next,
                  autofillHints: const [AutofillHints.oneTimeCode],
                  inputFormatters: [
                    FilteringTextInputFormatter.digitsOnly,
                    LengthLimitingTextInputFormatter(6),
                  ],
                  decoration: const InputDecoration(
                    labelText: '邮箱验证码',
                    border: _inputBorder,
                  ),
                ),
                Align(
                  alignment: Alignment.centerRight,
                  child: TextButton(
                    onPressed: _busy ? null : _sendCode,
                    child: const Text('重新发送验证码'),
                  ),
                ),
                TextField(
                  controller: _username,
                  enabled: !_busy,
                  autocorrect: false,
                  textInputAction: TextInputAction.next,
                  autofillHints: const [AutofillHints.newUsername],
                  decoration: const InputDecoration(
                    labelText: '用户名',
                    border: _inputBorder,
                  ),
                ),
                const SizedBox(height: 16),
                _PasswordField(
                  controller: _password,
                  enabled: !_busy,
                  create: true,
                  onSubmit: _register,
                ),
                const SizedBox(height: 16),
                FilledButton(
                  onPressed: _busy ? null : _register,
                  style: _actionSize,
                  child: const Text('验证并注册'),
                ),
              ],
              if (_error != null) _AccountMessage(_error!, error: true),
            ],
          ),
        ),
      ),
    );
  }
}

class _PhoneAccountLayout extends StatelessWidget {
  const _PhoneAccountLayout({required this.child, this.showBrand = true});
  final Widget child;
  final bool showBrand;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return LayoutBuilder(
      builder: (context, viewport) => SingleChildScrollView(
        padding: EdgeInsets.fromLTRB(
          24,
          showBrand ? (viewport.maxHeight * .08).clamp(16.0, 64.0) : 24,
          24,
          24,
        ),
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 400),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (showBrand) ...[
                  Row(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      Image.asset(
                        'assets/chat/shared/logo.png',
                        width: 56,
                        height: 48,
                        fit: BoxFit.contain,
                        excludeFromSemantics: true,
                      ),
                      const SizedBox(width: 8),
                      Text(
                        'AI拍档',
                        style: theme.textTheme.titleLarge?.copyWith(
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 32),
                ],
                child,
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _AccountMessage extends StatelessWidget {
  const _AccountMessage(this.message, {this.error = false});
  final String message;
  final bool error;

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 8),
      child: Semantics(
        liveRegion: true,
        child: Text(
          message,
          style: TextStyle(
            color: error ? colors.error : colors.onSurfaceVariant,
          ),
        ),
      ),
    );
  }
}

class _PasswordField extends StatefulWidget {
  const _PasswordField({
    required this.controller,
    required this.enabled,
    required this.onSubmit,
    this.create = false,
  });

  final TextEditingController controller;
  final bool enabled, create;
  final VoidCallback onSubmit;

  @override
  State<_PasswordField> createState() => _PasswordFieldState();
}

class _PasswordFieldState extends State<_PasswordField> {
  bool _obscured = true;

  @override
  Widget build(BuildContext context) => TextField(
    controller: widget.controller,
    enabled: widget.enabled,
    obscureText: _obscured,
    enableSuggestions: false,
    autocorrect: false,
    textInputAction: TextInputAction.done,
    onSubmitted: (_) => widget.onSubmit(),
    autofillHints: [
      widget.create ? AutofillHints.newPassword : AutofillHints.password,
    ],
    decoration: InputDecoration(
      border: _inputBorder,
      labelText: widget.create ? '设置密码（至少 8 位）' : '密码',
      suffixIcon: IconButton(
        tooltip: _obscured ? '显示密码' : '隐藏密码',
        onPressed: widget.enabled
            ? () => setState(() => _obscured = !_obscured)
            : null,
        icon: Icon(
          _obscured ? Icons.visibility_outlined : Icons.visibility_off_outlined,
        ),
      ),
    ),
  );
}
