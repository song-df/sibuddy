import 'package:flutter_test/flutter_test.dart';
import 'package:sibuddy/main.dart';

void main() {
  test('accepts only an HTTPS origin without credentials', () {
    expect(cloudOrigin('https://example.com:8443/').toString(), 'https://example.com:8443');
    for (final address in ['http://example.com', 'https://a@b.test', 'file:///tmp/a',
          'https://example.com/path', 'https://example.com?key=test']) {
      expect(cloudOrigin(address), isNull);
    }
  });
  testWidgets('unconfigured app asks where the cloud is hosted', (tester) async {
    await tester.pumpWidget(const SibuddyApp());
    expect(find.text('云端 HTTPS 地址'), findsOneWidget);
    await tester.tap(find.text('打开工作台'));
    await tester.pump();
    expect(find.text('请输入有效的 HTTPS 服务地址'), findsOneWidget);
  });
}
