import 'package:elinkbook/l10n/app_localizations.dart';
import 'package:elinkbook/reader/foliate_native_bridge.dart';
import 'package:elinkbook/reader/foliate_reader_view.dart';
import 'package:elinkbook/screens/reader_chrome_bottom_bar.dart';
import 'package:elinkbook/screens/reader_jump_back_pill.dart';
import 'package:elinkbook/screens/reader_screen.dart';
import 'package:elinkbook/theme/app_theme.dart';
import 'package:elinkbook/theme/app_theme_data.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_inappwebview_platform_interface/flutter_inappwebview_platform_interface.dart';
import 'package:flutter_test/flutter_test.dart';

import '../support/fake_inappwebview_platform.dart';
import '../support/fake_reader_feature_dependencies.dart';
import '../support/fake_reader_prefs_manager.dart';
import '../support/fake_reader_surface.dart';

void main() {
  late FakeReaderPrefsManager prefs;
  late FakeReaderSurface surface;
  late Future<String?> Function(String, String) originalCache;

  setUpAll(() {
    TestWidgetsFlutterBinding.ensureInitialized();
    InAppWebViewPlatform.instance = FakeInAppWebViewPlatform();
    originalCache = cacheBookForServing;
    cacheBookForServing = (filePath, instanceId) async =>
        '/fake/cache/dir/current.epub';
  });

  tearDownAll(() {
    cacheBookForServing = originalCache;
  });

  setUp(() {
    prefs = FakeReaderPrefsManager();
    surface = FakeReaderSurface.foliate();
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(
      const MethodChannel('elinkbook/volume_key'),
      (_) async => null,
    );
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(
      const MethodChannel('elinkbook/fullscreen'),
      (_) async => null,
    );
  });

  tearDown(() {
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(
      const MethodChannel('elinkbook/volume_key'),
      null,
    );
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(
      const MethodChannel('elinkbook/fullscreen'),
      null,
    );
  });

  Future<void> openReader(
    WidgetTester tester, {
    String filePath = 'test/fixtures/sample.epub',
    bool isFixedLayout = false,
    bool isEinkMode = false,
    FakeReaderSurface? customSurface,
  }) async {
    final targetSurface = customSurface ?? surface;
    await tester.pumpWidget(
      MaterialApp(
        locale: const Locale('zh', 'TW'),
        localizationsDelegates: AppLocalizations.localizationsDelegates,
        supportedLocales: AppLocalizations.supportedLocales,
        theme: resolveThemeData(
          theme: AppTheme.light,
          isEinkMode: isEinkMode,
        ),
        home: ReaderScreen(
          filePath: filePath,
          bookId: 'b_jump_back',
          isFixedLayout: isFixedLayout,
          isEinkMode: isEinkMode,
          dependencies: fakeReaderFeatureDependencies(
            prefsManager: prefs,
            readerSurfaceFactory: (_) => targetSurface,
          ),
        ),
      ),
    );
    await tester.pump();
    await tester.runAsync(() => Future.delayed(Duration.zero));
    await tester.pump();
  }

  FoliateReaderView foliateView(WidgetTester tester) =>
      tester.widget<FoliateReaderView>(find.byType(FoliateReaderView));

  testWidgets('1. 初始狀態不顯示返回膠囊', (tester) async {
    await openReader(tester);
    expect(find.byKey(const Key('reader_jump_back_pill')), findsNothing);
  });

  testWidgets('2. onHistoryChanged 更新顯示與層數', (tester) async {
    await openReader(tester);
    final view = foliateView(tester);
    expect(view.onHistoryChanged, isNotNull);

    view.onHistoryChanged!(true, 1);
    await tester.pump();
    expect(find.byKey(const Key('reader_jump_back_pill')), findsOneWidget);
    expect(find.text('返回'), findsOneWidget);
    expect(find.text('返回 (1)'), findsNothing);

    view.onHistoryChanged!(true, 2);
    await tester.pump();
    expect(find.text('返回 (2)'), findsOneWidget);
  });

  testWidgets('3. 點擊返回區呼叫 goBackHistory', (tester) async {
    await openReader(tester);
    foliateView(tester).onHistoryChanged!(true, 1);
    await tester.pump();

    await tester.tap(find.byKey(const Key('reader_jump_back_button')));
    await tester.pump();

    expect(
      surface.calls.where((c) => c == 'foliate.goBackHistory'),
      hasLength(1),
    );
  });

  testWidgets('4. 點擊關閉區立刻隱藏膠囊並呼叫 resetHistory，之後可再出現', (tester) async {
    await openReader(tester);
    final view = foliateView(tester);
    view.onHistoryChanged!(true, 2);
    await tester.pump();

    await tester.tap(find.byKey(const Key('reader_jump_back_close')));
    await tester.pump();

    expect(find.byKey(const Key('reader_jump_back_pill')), findsNothing);
    expect(
      surface.calls.where((c) => c == 'foliate.resetHistory'),
      hasLength(1),
    );

    // JS 回傳的重複 (false, 0) 不應拋例外或重新顯示。
    view.onHistoryChanged!(false, 0);
    await tester.pump();
    expect(find.byKey(const Key('reader_jump_back_pill')), findsNothing);

    // 之後再跳轉，膠囊仍能重新出現。
    view.onHistoryChanged!(true, 1);
    await tester.pump();
    expect(find.byKey(const Key('reader_jump_back_pill')), findsOneWidget);
  });

  testWidgets('5. 收到 (false, 0) 後膠囊消失', (tester) async {
    await openReader(tester);
    final view = foliateView(tester);
    view.onHistoryChanged!(true, 1);
    await tester.pump();
    expect(find.byKey(const Key('reader_jump_back_pill')), findsOneWidget);

    view.onHistoryChanged!(false, 0);
    await tester.pump();
    expect(find.byKey(const Key('reader_jump_back_pill')), findsNothing);
  });

  testWidgets('6. HUD 展開時膠囊位於 HUD 上方；收合後下移並維持在螢幕內', (tester) async {
    await openReader(tester);
    foliateView(tester).onHistoryChanged!(true, 1);
    await tester.pump();

    final pillFinder = find.byKey(const Key('reader_jump_back_pill'));
    final hudFinder = find.byType(ReaderChromeBottomBar);
    expect(pillFinder, findsOneWidget);
    expect(hudFinder, findsOneWidget);

    final pillRectExpanded = tester.getRect(pillFinder);
    final hudRect = tester.getRect(hudFinder);
    expect(pillRectExpanded.bottom, lessThanOrEqualTo(hudRect.top));

    await tester.tap(find.byTooltip('隱藏工具列'));
    await tester.pump();

    expect(pillFinder, findsOneWidget);
    final pillRectCollapsed = tester.getRect(pillFinder);
    // 以 MaterialApp 的版面高度當螢幕高度，不依賴 tester.view 的 DPR。
    final screenHeight = tester.getSize(find.byType(MaterialApp)).height;
    expect(pillRectCollapsed.bottom, greaterThan(pillRectExpanded.bottom));
    expect(pillRectCollapsed.bottom, lessThanOrEqualTo(screenHeight));
  });

  testWidgets('7. 連送相同 (canGoBack, backCount) 不重複重建膠囊', (tester) async {
    await openReader(tester);
    final view = foliateView(tester);
    view.onHistoryChanged!(true, 1);
    await tester.pump();

    final pillBefore = tester.widget<ReaderJumpBackPill>(
      find.byType(ReaderJumpBackPill),
    );
    view.onHistoryChanged!(true, 1);
    await tester.pump();

    final pillAfter = tester.widget<ReaderJumpBackPill>(
      find.byType(ReaderJumpBackPill),
    );
    expect(identical(pillBefore, pillAfter), isTrue);
  });

  testWidgets('8. view 重新載入觸發 onPageRendered 後狀態歸零並隱藏膠囊', (tester) async {
    await openReader(tester);
    final view = foliateView(tester);
    view.onHistoryChanged!(true, 2);
    await tester.pump();
    expect(find.byKey(const Key('reader_jump_back_pill')), findsOneWidget);

    view.onPageRendered();
    await tester.pump();
    expect(find.byKey(const Key('reader_jump_back_pill')), findsNothing);
  });

  testWidgets('9. ReaderScreen 卸載後收到晚到事件不拋例外', (tester) async {
    await openReader(tester);
    final callback = foliateView(tester).onHistoryChanged!;

    await tester.pumpWidget(const SizedBox.shrink());
    await tester.pump();

    expect(() => callback(true, 1), returnsNormally);
  });

  testWidgets('10. PDF 路徑不建構返回膠囊', (tester) async {
    final pdfSurface = FakeReaderSurface.pdf();
    await openReader(
      tester,
      filePath: 'test/fixtures/sample.pdf',
      customSurface: pdfSurface,
    );
    expect(find.byKey(const Key('reader_jump_back_pill')), findsNothing);
    expect(find.byType(FoliateReaderView), findsNothing);
  });

  testWidgets('11. 固定版面仍可顯示返回膠囊', (tester) async {
    await openReader(tester, isFixedLayout: true);
    foliateView(tester).onHistoryChanged!(true, 1);
    await tester.pump();

    expect(find.byKey(const Key('reader_jump_back_pill')), findsOneWidget);
    expect(find.text('返回'), findsOneWidget);
  });

  /// E-Ink 膠囊的共同斷言：黑底（onSurface）白字（surface）、不透明、
  /// 無陰影、2dp 邊框色等於前景色（且不等於背景）、兩個熱區寬高 ≥ 56dp。
  void expectEinkPill(WidgetTester tester) {
    final pillFinder = find.byKey(const Key('reader_jump_back_pill'));
    final colorScheme = Theme.of(tester.element(pillFinder)).colorScheme;
    final material = tester.widget<Material>(pillFinder);
    expect(material.color, colorScheme.onSurface);
    expect(material.color!.a, 1.0);
    expect(material.elevation, 0);
    final shape = material.shape as RoundedRectangleBorder;
    expect(shape.side.width, 2);
    expect(shape.side.color, colorScheme.surface);
    expect(shape.side.color, isNot(material.color));

    for (final key in const [
      'reader_jump_back_button',
      'reader_jump_back_close',
    ]) {
      final size = tester.getSize(find.byKey(Key(key)));
      expect(size.width, greaterThanOrEqualTo(56));
      expect(size.height, greaterThanOrEqualTo(56));
    }
  }

  testWidgets('12. 流式 EPUB＋E-Ink 模式：黑底白字、不透明、邊框色等於前景色、熱區 ≥ 56dp',
      (tester) async {
    await openReader(tester, isEinkMode: true);
    foliateView(tester).onHistoryChanged!(true, 1);
    await tester.pump();

    expectEinkPill(tester);
  });

  testWidgets('13. 固定版面＋E-Ink 模式不得沿用半透明 black54，仍為黑底白字不透明', (tester) async {
    await openReader(tester, isFixedLayout: true, isEinkMode: true);
    foliateView(tester).onHistoryChanged!(true, 1);
    await tester.pump();

    expectEinkPill(tester);
  });

  testWidgets('14. 膠囊旁的空白區不攔截命中，底下的閱讀區照常收到觸控', (tester) async {
    await openReader(tester);
    foliateView(tester).onHistoryChanged!(true, 1);
    await tester.pump();

    final pillFinder = find.byKey(const Key('reader_jump_back_pill'));
    final pillRect = tester.getRect(pillFinder);
    // 膠囊同一列、左側的空白點（仍在 Column／Center 的範圍內）。
    final blankPoint = Offset(pillRect.left / 2, pillRect.center.dy);
    expect(blankPoint.dx, greaterThan(0));

    final hit = tester.hitTestOnBinding(blankPoint);
    final hitTargets = hit.path.map((e) => e.target).toSet();

    // 膠囊的兩個祖先容器（Center、Column）不能出現在命中路徑上。
    final centerRender = tester.renderObject(
      find.ancestor(of: pillFinder, matching: find.byType(Center)).first,
    );
    final columnRender = tester.renderObject(
      find.ancestor(of: pillFinder, matching: find.byType(Column)).first,
    );
    expect(hitTargets.contains(centerRender), isFalse);
    expect(hitTargets.contains(columnRender), isFalse);
    // 對照組：點在膠囊本身必定命中膠囊。
    final pillHit = tester.hitTestOnBinding(pillRect.center);
    expect(
      pillHit.path.map((e) => e.target).contains(tester.renderObject(pillFinder)),
      isTrue,
    );
  });
}
