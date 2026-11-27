# sibuddy

AI拍档基础版包含可自建的云端工作台和 Android、iOS 手机 App。登录后填入自己的模型 API 地址、模型名称和 API Key，就能进行多轮文字对话。使用手机时无需给电脑开机或绑定私人节点。

## 运行云端

需要 Python 3.12 和支持 HTTPS、兼容 Chat Completions 的模型服务。以下命令在仓库根目录执行。

```sh
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python -m cloud.sibuddy --username demo
python -m uvicorn cloud.sibuddy:create_app --factory --host 127.0.0.1 --port 8000
```

创建账号时在终端输入密码。用本机浏览器打开 `http://localhost:8000`，登录后展开「模型设置」。API 地址应填写提供方给出的公网 HTTPS 基础地址，例如 `https://api.example.com/v1`。服务会自动附加 `/chat/completions`。调用费用由对应 Key 的持有人承担。

手机接入需要可达且受设备信任的 HTTPS 域名。用反向代理将该域名转发至上述服务，保留原始 Host，设置 `X-Forwarded-Proto: https`，仅信任实际代理的转发头。代理读取超时建议至少 110 秒，聊天请求体允许 128 KiB。App 内填写该 HTTPS 地址。

| 可选环境变量 | 用途 |
| --- | --- |
| `SIBUDDY_CLOUD_DATA` | 账号和会话数据库目录，默认 `.runtime/sibuddy`。创建账号和启动服务需使用相同目录。 |
| `SIBUDDY_MODEL_BASE_URL`、`SIBUDDY_MODEL_NAME` | 为客户端预填模型地址和模型名，用户输入自己的 Key。 |
| `SIBUDDY_REGISTRATION_ENABLED=1` | 启用邮箱验证码注册。 |
| `SIBUDDY_REGISTRATION_MAIL_CONFIG` | 指向 SMTP 配置。复制 `registration-mail.example.ini` 后填入发件账号和授权码，将文件限制为服务用户可读。 |

模型 Key、本轮输入和当前对话上下文经过所连接的云端转发给所选模型服务。请连接自己信任的部署。应用不把 Key 或聊天正文写入数据库。对话保存在打开的页面中，刷新、关闭或新建对话会清空当前消息。

## 运行手机 App

使用 Flutter 3.44.2，Android 需要 Android SDK、JDK 17，iOS 需要 macOS、Xcode 及 CocoaPods。应用标识为 `cc.aiotedu.sibuddy`。

```sh
cd mobile
flutter pub get
flutter test
flutter run --dart-define=SIBUDDY_CLOUD_ORIGIN=https://your-cloud.example
```

也可以直接执行 `flutter run`，在启动页填写地址。开发用 Android 包执行 `flutter build apk --debug`。iOS 本地编译可执行 `flutter build ios --no-codesign`，真机分发需要配置自己的开发团队和签名。

## 验证与许可

在根目录执行 `python -m unittest discover -s tests`。测试使用临时账号和模拟模型，无需提供真实 Key。

本仓库的项目源码按 Apache-2.0 发布。Flutter 生成的原生工程模板保留其 BSD 许可。见 [LICENSE](LICENSE)、[NOTICE](NOTICE) 和 [FLUTTER-LICENSE](FLUTTER-LICENSE)。
