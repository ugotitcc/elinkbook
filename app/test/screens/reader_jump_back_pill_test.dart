import 'package:elinkbook/l10n/app_localizations.dart';
import 'package:elinkbook/screens/reader_jump_back_pill.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  Widget buildPill({
    int backCount = 1,
    VoidCallback? onBack,
    VoidCallback? onClose,
    Color backgroundColor = const Color(0xFFFFFFFF),
    Color foregroundColor = const Color(0xFF000000),
    bool isEinkMode = false,
    Locale locale = const Locale('zh', 'TW'),
  }) {
    return MaterialApp(
      locale: locale,
      localizationsDelegates: AppLocalizations.localizationsDelegates,
      supportedLocales: AppLocalizations.supportedLocales,
      home: Scaffold(
        body: Center(
          child: ReaderJumpBackPill(
            backCount: backCount,
            onBack: onBack ?? () {},
            onClose: onClose ?? () {},
            backgroundColor: backgroundColor,
            foregroundColor: foregroundColor,
            isEinkMode: isEinkMode,
          ),
        ),
      ),
    );
  }

  testWidgets('backCount 為 1 時只顯示「返回」，不顯示層數', (tester) async {
    await tester.pumpWidget(buildPill(backCount: 1));
    expect(find.text('返回'), findsOneWidget);
    expect(find.text('返回 (1)'), findsNothing);
  });

  testWidgets('backCount 大於 1 時顯示層數', (tester) async {
    await tester.pumpWidget(buildPill(backCount: 2));
    expect(find.text('返回 (2)'), findsOneWidget);
  });

  testWidgets('backCount 為 0 時仍只顯示「返回」（(true, 0) 合法組合）', (tester) async {
    await tester.pumpWidget(buildPill(backCount: 0));
    expect(find.text('返回'), findsOneWidget);
    expect(find.text('返回 (0)'), findsNothing);
  });

  testWidgets('點擊返回與關閉區分別觸發對應回呼', (tester) async {
    var backCalls = 0;
    var closeCalls = 0;
    await tester.pumpWidget(
      buildPill(
        onBack: () => backCalls++,
        onClose: () => closeCalls++,
      ),
    );

    await tester.tap(find.byKey(const Key('reader_jump_back_button')));
    expect(backCalls, 1);
    expect(closeCalls, 0);

    await tester.tap(find.byKey(const Key('reader_jump_back_close')));
    expect(backCalls, 1);
    expect(closeCalls, 1);
  });

  testWidgets('一般模式兩個觸控熱區皆不小於 48dp', (tester) async {
    await tester.pumpWidget(buildPill(isEinkMode: false));

    final backSize = tester.getSize(
      find.byKey(const Key('reader_jump_back_button')),
    );
    final closeSize = tester.getSize(
      find.byKey(const Key('reader_jump_back_close')),
    );

    expect(backSize.width, greaterThanOrEqualTo(48));
    expect(backSize.height, greaterThanOrEqualTo(48));
    expect(closeSize.width, greaterThanOrEqualTo(48));
    expect(closeSize.height, greaterThanOrEqualTo(48));
  });

  testWidgets('E-Ink 模式兩個觸控熱區皆不小於 56dp', (tester) async {
    await tester.pumpWidget(buildPill(isEinkMode: true));

    final backSize = tester.getSize(
      find.byKey(const Key('reader_jump_back_button')),
    );
    final closeSize = tester.getSize(
      find.byKey(const Key('reader_jump_back_close')),
    );

    expect(backSize.width, greaterThanOrEqualTo(56));
    expect(backSize.height, greaterThanOrEqualTo(56));
    expect(closeSize.width, greaterThanOrEqualTo(56));
    expect(closeSize.height, greaterThanOrEqualTo(56));
  });

  testWidgets('提供返回與關閉的無障礙 tooltip', (tester) async {
    await tester.pumpWidget(buildPill());
    expect(find.byTooltip('返回跳轉前的位置'), findsOneWidget);
    expect(find.byTooltip('關閉並清除跳轉紀錄'), findsOneWidget);
  });

  testWidgets('E-Ink 模式為純色不透明、無陰影、2dp 高對比邊框且無水波紋動畫', (tester) async {
    const bg = Color(0xFF000000);
    const fg = Color(0xFFFFFFFF);
    await tester.pumpWidget(
      buildPill(
        isEinkMode: true,
        backgroundColor: bg,
        foregroundColor: fg,
      ),
    );

    final material = tester.widget<Material>(
      find.byKey(const Key('reader_jump_back_pill')),
    );
    expect(material.elevation, 0);
    expect(material.color, bg);
    expect(material.color!.a, 1.0);

    final shape = material.shape as RoundedRectangleBorder;
    expect(shape.side.width, 2);
    expect(shape.side.color, fg);
    // 邊框色必須與背景不同，否則黑底黑框看不見。
    expect(shape.side.color, isNot(material.color));

    final inkWells = tester.widgetList<InkWell>(
      find.descendant(
        of: find.byKey(const Key('reader_jump_back_pill')),
        matching: find.byType(InkWell),
      ),
    );
    expect(inkWells, isNotEmpty);
    for (final inkWell in inkWells) {
      expect(inkWell.splashFactory, NoSplash.splashFactory);
    }
  });

  testWidgets('一般模式使用不透明傳入色與 1dp 邊框', (tester) async {
    const bg = Color(0xFF1F2937);
    const fg = Color(0xFFF9FAFB);
    await tester.pumpWidget(
      buildPill(
        isEinkMode: false,
        backgroundColor: bg,
        foregroundColor: fg,
      ),
    );

    final material = tester.widget<Material>(
      find.byKey(const Key('reader_jump_back_pill')),
    );
    expect(material.color, bg);
    expect(material.color!.a, 1.0);
    expect(material.elevation, greaterThan(0));

    final shape = material.shape as RoundedRectangleBorder;
    expect(shape.side.width, 1);
    // 一般模式邊框色取主題的 colorScheme.outline。
    final context = tester.element(
      find.byKey(const Key('reader_jump_back_pill')),
    );
    expect(shape.side.color, Theme.of(context).colorScheme.outline);
  });

  testWidgets('英文介面 backCount 為 3 時顯示 Back (3)', (tester) async {
    await tester.pumpWidget(
      buildPill(backCount: 3, locale: const Locale('en')),
    );
    expect(find.text('Back (3)'), findsOneWidget);
  });
}
