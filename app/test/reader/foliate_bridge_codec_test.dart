import 'package:elinkbook/reader/epub_decoration.dart';
import 'package:elinkbook/reader/epub_position_info.dart';
import 'package:elinkbook/reader/foliate_bridge_codec.dart';
import 'package:elinkbook/reader/tts_segment_cfi.dart';
import 'package:elinkbook/reader/writing_mode.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  group('extractCfi', () {
    test('新格式 JSON 正確取出 cfi 欄位', () {
      const json =
          '{"cfi":"epubcfi(/6/8!/4[story-2-2],/60/3:32,/70/1:32)","index":3,"fraction":0.042091}';
      expect(extractCfi(json), 'epubcfi(/6/8!/4[story-2-2],/60/3:32,/70/1:32)');
    });

    test('舊格式 Readium Locator JSON 沒有 cfi 欄位，回傳 null（優雅退回）', () {
      const readiumLocatorJson =
          '{"href":"/OEBPS/chapter1.xhtml","type":"application/xhtml+xml",'
          '"title":"Chapter 1","locations":{"progression":0.42,"totalProgression":0.1}}';
      expect(extractCfi(readiumLocatorJson), isNull);
    });

    test('格式錯誤的字串回傳 null，不拋出例外', () {
      expect(extractCfi('not a json string'), isNull);
    });

    test('null 輸入回傳 null', () {
      expect(extractCfi(null), isNull);
    });

    test('cfi 欄位為 null 值時回傳 null', () {
      expect(extractCfi('{"cfi":null,"index":0,"fraction":0}'), isNull);
    });

    test('cfi 欄位為非字串型別時回傳 null', () {
      expect(extractCfi('{"cfi":12345,"index":0,"fraction":0}'), isNull);
    });

    test('輸入本身即為 raw CFI 字串（epubcfi(...)）時直接回傳', () {
      const rawCfi = 'epubcfi(/6/8!/4[story-2-2],/60/3:32,/70/1:32)';
      expect(extractCfi(rawCfi), rawCfi);
    });

    test('輸入帶前後空白的 raw CFI 字串時正確去除空白並回傳', () {
      expect(extractCfi('  epubcfi(/6/2)  '), 'epubcfi(/6/2)');
    });

    test('未以 ) 結尾的畸形 epubcfi 字串回傳 null', () {
      expect(extractCfi('epubcfi(/6/2'), isNull);
    });
  });

  group('parseTableOfContents', () {
    test('含 tocId 的目錄 JSON：巢狀節點的 tocId（含 0）皆被解析', () {
      final entries = parseTableOfContents(
        '[{"title":"單檔範例","locatorJson":"","progression":null,"tocId":0,'
        '"children":[{"title":"第一節","locatorJson":"","progression":null,'
        '"tocId":1,"children":[]}]}]',
      );
      expect(entries.single.tocId, 0);
      expect(entries.single.children.single.tocId, 1);
    });

    test('解析扁平（無巢狀子項目）目錄陣列', () {
      const json = '['
          '{"title":"第一章","locatorJson":"{\\"cfi\\":\\"epubcfi(/6/4)\\",\\"index\\":0,\\"fraction\\":0.0}",'
          '"progression":0.0,"children":[]},'
          '{"title":"第二章","locatorJson":"{\\"cfi\\":\\"epubcfi(/6/6)\\",\\"index\\":1,\\"fraction\\":0.5}",'
          '"progression":0.5,"children":[]}'
          ']';
      final entries = parseTableOfContents(json);
      expect(entries.length, 2);
      expect(entries[0].title, '第一章');
      expect(entries[1].progression, 0.5);
    });

    test('解析含巢狀子項目的目錄陣列（round-trip 驗證巢狀結構保留）', () {
      const json = '['
          '{"title":"第一部","locatorJson":"","progression":null,'
          '"children":[{"title":"第一章",'
          '"locatorJson":"{\\"cfi\\":\\"epubcfi(/6/4)\\",\\"index\\":0,\\"fraction\\":0.0}",'
          '"progression":0.0,"children":[]}]}'
          ']';
      final entries = parseTableOfContents(json);
      expect(entries.length, 1);
      expect(entries[0].progression, isNull);
      expect(entries[0].children.length, 1);
      expect(entries[0].children[0].title, '第一章');
    });

    test('格式錯誤的 JSON 陣列字串回傳空清單，不拋出例外', () {
      expect(parseTableOfContents('not a json array'), isEmpty);
    });

    test('空陣列回傳空清單', () {
      expect(parseTableOfContents('[]'), isEmpty);
    });
  });

  group('argbToCssColor', () {
    test('完全不透明色值換算 alpha 為 1.0', () {
      expect(argbToCssColor(0xFFFF0000), 'rgba(255, 0, 0, 1.0)');
    });

    test('完全透明色值換算 alpha 為 0.0', () {
      expect(argbToCssColor(0x0000FF00), 'rgba(0, 255, 0, 0.0)');
    });

    test('半透明色值正確拆解 RGB 並換算 alpha 為 0-1 浮點數', () {
      // highlighterYellowTint = Color(0x73FDE047)，見 highlight_style.dart。
      expect(
        argbToCssColor(0x73FDE047),
        'rgba(253, 224, 71, ${0x73 / 255.0})',
      );
    });
  });

  group('buildDecorationEntries', () {
    test('新格式 locatorJson 正確轉換為 cfi／color／isUnderline', () {
      final entries = buildDecorationEntries([
        EpubDecoration.forHighlight(
          highlightId: 'h5',
          locatorJson: '{"cfi":"epubcfi(/6/8!/4[story-2-2])","index":3,"fraction":0.04}',
          tint: 0xFFFF0000,
          isUnderline: false,
        ),
      ]);
      expect(entries.length, 1);
      expect(entries[0]['id'], 'highlight:h5');
      expect(entries[0]['cfi'], 'epubcfi(/6/8!/4[story-2-2])');
      expect(entries[0]['color'], 'rgba(255, 0, 0, 1.0)');
      expect(entries[0]['isUnderline'], false);
    });

    test('isUnderline 預設為 false（forNote 不接受 isUnderline 參數）', () {
      final entries = buildDecorationEntries([
        EpubDecoration.forNote(
          noteId: 'n1',
          locatorJson: '{"cfi":"epubcfi(/6/4)","index":0,"fraction":0.0}',
          tint: 0x73D1D5DB,
        ),
      ]);
      expect(entries[0]['isUnderline'], false);
    });

    test('舊格式（Readium Locator JSON）locatorJson 該筆略過', () {
      final entries = buildDecorationEntries([
        EpubDecoration(
          id: 'highlight:1',
          locatorJson: '{"href":"/OEBPS/chapter1.xhtml","locations":{"progression":0.1}}',
          tint: 0xFFFF0000,
        ),
      ]);
      expect(entries, isEmpty);
    });

    test('多筆項目保留順序，單筆失敗不影響其餘', () {
      final entries = buildDecorationEntries([
        EpubDecoration.forHighlight(
          highlightId: 'h1',
          locatorJson: '{"cfi":"epubcfi(/6/4)","index":0,"fraction":0.0}',
          tint: 0xFFFF0000,
          isUnderline: false,
        ),
        EpubDecoration(
          id: 'highlight:h2',
          locatorJson: '{"href":"/OEBPS/chapter1.xhtml"}',
          tint: 0xFF00FF00,
        ),
        EpubDecoration.forNote(
          noteId: 'n1',
          locatorJson: '{"cfi":"epubcfi(/6/6)","index":1,"fraction":0.5}',
          tint: 0x73D1D5DB,
        ),
      ]);
      expect(entries.length, 2);
      expect(entries[0]['id'], 'highlight:h1');
      expect(entries[1]['id'], 'note:n1');
    });

    test('空清單回傳空清單', () {
      expect(buildDecorationEntries(const []), isEmpty);
    });

    test('重複 cfi 的兩筆項目皆原樣保留，本函式不去重（已知限制，記錄於 main.js window.setDecorations 註解）', () {
      const sameCfi = '{"cfi":"epubcfi(/6/4)","index":0,"fraction":0.0}';
      final entries = buildDecorationEntries([
        EpubDecoration.forHighlight(
          highlightId: 'h1', locatorJson: sameCfi, tint: 0xFFFF0000, isUnderline: false,
        ),
        EpubDecoration.forHighlight(
          highlightId: 'h2', locatorJson: sameCfi, tint: 0xFF0000FF, isUnderline: false,
        ),
      ]);
      expect(entries.length, 2);
      expect(entries[0]['cfi'], 'epubcfi(/6/4)');
      expect(entries[1]['cfi'], 'epubcfi(/6/4)');
    });
  });

  group('isPathWithinRoot', () {
    const allowedRoot = '/data/user/0/cc.ugotit.elinkbook/files';

    test('合法路徑——請求路徑就是允許根目錄本身', () {
      expect(isPathWithinRoot(allowedRoot, allowedRoot), isTrue);
    });

    test('合法路徑——請求路徑是允許根目錄底下的子路徑', () {
      expect(
        isPathWithinRoot('$allowedRoot/books/novel.epub', allowedRoot),
        isTrue,
      );
    });

    test('不合法——已正規化解析後的路徑落在允許根目錄之外', () {
      expect(
        isPathWithinRoot(
          '/data/user/0/cc.ugotit.elinkbook/other/secret.txt',
          allowedRoot,
        ),
        isFalse,
      );
    });

    test('不合法——同前綴但其實是完全不同的目錄（純 startsWith 會誤判的邊界情況）', () {
      expect(
        isPathWithinRoot('${allowedRoot}_evil/secret.txt', allowedRoot),
        isFalse,
      );
    });

    test('不合法——符號連結指向允許目錄外，模擬解析後的絕對路徑', () {
      expect(
        isPathWithinRoot(
          '/data/user/0/other_app/databases/secrets.db',
          allowedRoot,
        ),
        isFalse,
      );
    });

    test('審查修正——Windows 反斜線路徑正規化後仍正確判斷（開發機平台相容性）', () {
      const windowsRoot = r'C:\Users\dev\AppData\Local\Temp\app\files';
      expect(
        isPathWithinRoot(
          r'C:\Users\dev\AppData\Local\Temp\app\files\sample.epub',
          windowsRoot,
        ),
        isTrue,
      );
      expect(
        isPathWithinRoot(
          r'C:\Users\dev\AppData\Local\Temp\app\files_evil\secret.txt',
          windowsRoot,
        ),
        isFalse,
      );
    });
  });

  group('handleLocatorChangedBridgeCall', () {
    // Windows／WebView2 回歸：呼叫端若寫 (info) => pos = info（箭頭函式賦值），
    // 賦值結果會成為 closure 的實際回傳值；橋接 handler 若把它傳回 inappwebview，
    // jsonEncode 會失敗並在 JS 端變成 Unhandled Promise Rejection → onError。
    test('呼叫端是賦值式箭頭函式（會回傳 EpubPositionInfo）：handler 仍回傳 null，且位置已送達', () {
      EpubPositionInfo? captured;
      final result = handleLocatorChangedBridgeCall(
        const [
          '{"cfi":"epubcfi(/6/4)"}',
          '{"fraction":0.25,"locationIndex":3,"locationTotal":12}',
        ],
        (info) => captured = info,
      );
      expect(result, isNull, reason: '回傳非 null 會被 inappwebview 嘗試 jsonEncode');
      expect(captured, isNotNull);
      expect(captured!.progression, 0.25);
      expect(captured!.locationIndex, 3);
    });

    test('沒有 onLocatorChanged 回呼：回傳 null，不拋例外', () {
      expect(handleLocatorChangedBridgeCall(const [], null), isNull);
    });
  });

  group('parseLocatorChanged', () {
    test('position 帶 tocItemId：解析為整數，locatorJson 原樣不變（不含 tocItemId）', () {
      const locator = '{"cfi":"epubcfi(/6/4)","index":0,"fraction":0.1}';
      final info = parseLocatorChanged([
        locator,
        '{"fraction":0.1,"locationIndex":9,"locationTotal":100,'
            '"visualPageIndex":null,"visualTotalPages":null,"tocItemId":2}',
      ]);
      expect(info.tocItemId, 2);
      expect(info.locatorJson, locator);
      expect(info.locatorJson, isNot(contains('tocItemId')));
    });

    test('tocItemId 為 0（第一個目錄項）要保留為 0，不得變成 null', () {
      final info = parseLocatorChanged([
        '{"cfi":"epubcfi(/6/4)"}',
        '{"fraction":0.0,"locationIndex":1,"locationTotal":10,'
            '"visualPageIndex":null,"visualTotalPages":null,"tocItemId":0}',
      ]);
      expect(info.tocItemId, 0);
    });

    test('tocItemId 缺席或為 null（無目錄／位置在第一個目錄項之前）：為 null，不拋例外', () {
      final absent = parseLocatorChanged([
        '{"cfi":"epubcfi(/6/4)"}',
        '{"fraction":0.1,"locationIndex":9,"locationTotal":100,'
            '"visualPageIndex":null,"visualTotalPages":null}',
      ]);
      final explicitNull = parseLocatorChanged([
        '{"cfi":"epubcfi(/6/4)"}',
        '{"fraction":0.1,"locationIndex":9,"locationTotal":100,'
            '"visualPageIndex":null,"visualTotalPages":null,"tocItemId":null}',
      ]);
      expect(absent.tocItemId, isNull);
      expect(explicitNull.tocItemId, isNull);
      expect(parseLocatorChanged(const []).tocItemId, isNull);
    });

    test('流式格式：position 帶 locationIndex/locationTotal，'
        'visualPageIndex/visualTotalPages 為 null', () {
      final info = parseLocatorChanged([
        '{"cfi":"epubcfi(/6/4)","index":0,"fraction":0.1}',
        '{"fraction":0.1,"locationIndex":9,"locationTotal":100,'
            '"visualPageIndex":null,"visualTotalPages":null}',
      ]);
      expect(info.locatorJson, '{"cfi":"epubcfi(/6/4)","index":0,"fraction":0.1}');
      expect(info.progression, 0.1);
      expect(info.locationIndex, 9);
      expect(info.locationTotal, 100);
      expect(info.visualPageIndex, isNull);
      expect(info.visualTotalPages, isNull);
    });

    test('FXL/CBZ 格式：position 帶 visualPageIndex/visualTotalPages，'
        'locationIndex/locationTotal 為 null', () {
      final info = parseLocatorChanged([
        '{"cfi":"epubcfi(/6/4)","index":0,"fraction":0.5}',
        '{"fraction":0.5,"locationIndex":null,"locationTotal":null,'
            '"visualPageIndex":3,"visualTotalPages":20}',
      ]);
      expect(info.locationIndex, isNull);
      expect(info.locationTotal, isNull);
      expect(info.visualPageIndex, 3);
      expect(info.visualTotalPages, 20);
    });

    test('args 只有 1 個元素（第二參數缺席）：位置欄位皆為 null，'
        'progression 退回 0.0，locatorJson 仍取自 args[0]', () {
      final info = parseLocatorChanged(['{"cfi":"epubcfi(/6/4)"}']);
      expect(info.locatorJson, '{"cfi":"epubcfi(/6/4)"}');
      expect(info.progression, 0.0);
      expect(info.locationIndex, isNull);
      expect(info.locationTotal, isNull);
      expect(info.visualPageIndex, isNull);
      expect(info.visualTotalPages, isNull);
    });

    test('args 為空清單：locatorJson 為空字串，位置欄位皆為 null', () {
      final info = parseLocatorChanged(const []);
      expect(info.locatorJson, '');
      expect(info.progression, 0.0);
      expect(info.locationIndex, isNull);
    });

    test('args[1] 格式錯誤（非合法 JSON）：位置欄位皆為 null，不拋出例外', () {
      final info = parseLocatorChanged([
        '{"cfi":"epubcfi(/6/4)"}',
        'not a json string',
      ]);
      expect(info.locationIndex, isNull);
      expect(info.locationTotal, isNull);
      expect(info.visualPageIndex, isNull);
      expect(info.visualTotalPages, isNull);
    });

    test('args[1] 違反互斥不變式（locationIndex/locationTotal 與 '
        'visualPageIndex/visualTotalPages 同時給值）：拋出 AssertionError', () {
      expect(
        () => parseLocatorChanged([
          '{"cfi":"epubcfi(/6/4)","index":0,"fraction":0.1}',
          '{"fraction":0.1,"locationIndex":9,"locationTotal":100,'
              '"visualPageIndex":3,"visualTotalPages":20}',
        ]),
        throwsA(isA<AssertionError>()),
      );
    });
  });

  group('EpubPositionInfo.displayPageIndex / displayTotalPages', () {
    test('流式格式（只有 locationIndex/locationTotal 有值）：'
        'display getter 退回採用 location 值', () {
      const info = EpubPositionInfo(
        locatorJson: '{}',
        locationIndex: 9,
        locationTotal: 100,
      );
      expect(info.displayPageIndex, 9);
      expect(info.displayTotalPages, 100);
    });

    test('FXL 格式（只有 visualPageIndex/visualTotalPages 有值）：'
        'display getter 優先採用 visual 值', () {
      const info = EpubPositionInfo(
        locatorJson: '{}',
        visualPageIndex: 3,
        visualTotalPages: 20,
      );
      expect(info.displayPageIndex, 3);
      expect(info.displayTotalPages, 20);
    });

    test('兩組皆為 null（尚未收到任何 relocate 事件）：display getter 回傳 null',
        () {
      const info = EpubPositionInfo(locatorJson: '{}');
      expect(info.displayPageIndex, isNull);
      expect(info.displayTotalPages, isNull);
    });
  });

  group('EpubPositionInfo 建構子互斥不變式', () {
    test('locationIndex/locationTotal 與 visualPageIndex/visualTotalPages '
        '同時非 null：拋出 AssertionError', () {
      expect(
        () => EpubPositionInfo(
          locatorJson: '{}',
          locationIndex: 1,
          locationTotal: 10,
          visualPageIndex: 2,
          visualTotalPages: 20,
        ),
        throwsA(isA<AssertionError>()),
      );
    });

    test('只有 locationIndex 非 null（另一組完全 null）：正常建構', () {
      expect(
        () => EpubPositionInfo(
          locatorJson: '{}',
          locationIndex: 1,
          visualPageIndex: null,
        ),
        returnsNormally,
      );
    });

    test('只有 visualPageIndex 非 null（另一組完全 null）：正常建構', () {
      expect(
        () => EpubPositionInfo(
          locatorJson: '{}',
          locationIndex: null,
          visualPageIndex: 2,
        ),
        returnsNormally,
      );
    });

    test('兩組皆為 null：正常建構', () {
      expect(
        () => const EpubPositionInfo(locatorJson: '{}'),
        returnsNormally,
      );
    });
  });

  group('extractChapterIndex', () {
    test('正確取出 index 整數值', () {
      const json = '{"cfi":"epubcfi(/6/4)","index":3,"fraction":0.1}';
      expect(extractChapterIndex(json), 3);
    });

    test('index 為 0 時正確回傳 0', () {
      const json = '{"cfi":"epubcfi(/6/2)","index":0,"fraction":0.0}';
      expect(extractChapterIndex(json), 0);
    });

    test('index 為浮點數 num 時轉換為 int', () {
      const json = '{"cfi":"epubcfi(/6/4)","index":5.0,"fraction":0.5}';
      expect(extractChapterIndex(json), 5);
    });

    test('缺少 index 欄位時回傳 null', () {
      const json = '{"cfi":"epubcfi(/6/4)","fraction":0.1}';
      expect(extractChapterIndex(json), isNull);
    });

    test('index 為 null 時回傳 null', () {
      const json = '{"cfi":"epubcfi(/6/4)","index":null,"fraction":0.1}';
      expect(extractChapterIndex(json), isNull);
    });

    test('index 為非數字型別時回傳 null', () {
      const json = '{"cfi":"epubcfi(/6/4)","index":"3","fraction":0.1}';
      expect(extractChapterIndex(json), isNull);
    });

    test('格式錯誤字串回傳 null，不拋出例外', () {
      expect(extractChapterIndex('not a json string'), isNull);
    });

    test('null 輸入回傳 null', () {
      expect(extractChapterIndex(null), isNull);
    });
  });

  group('parseTtsSegments', () {
    test('解析合法 JSON 陣列為 TtsSegmentCfi 清單', () {
      const json = '['
          '{"segmentId":"0","cfi":"epubcfi(/6/4!/4/2/1:0,/4/2/1:10)","text":"這是第一句話。"},'
          '{"segmentId":"1","cfi":"epubcfi(/6/4!/4/2/1:10,/4/2/1:20)","text":"這是第二句話！"}'
          ']';
      final segments = parseTtsSegments(json);
      expect(segments.length, 2);
      expect(segments[0].segmentId, '0');
      expect(segments[0].cfi, 'epubcfi(/6/4!/4/2/1:0,/4/2/1:10)');
      expect(segments[0].text, '這是第一句話。');
      expect(segments[1].segmentId, '1');
      expect(segments[1].cfi, 'epubcfi(/6/4!/4/2/1:10,/4/2/1:20)');
      expect(segments[1].text, '這是第二句話！');
    });

    test('缺失欄位時以空字串防呆（寬容解析）', () {
      const json = '[{"segmentId":null,"cfi":null,"text":null}]';
      final segments = parseTtsSegments(json);
      expect(segments.length, 1);
      expect(segments[0].segmentId, '');
      expect(segments[0].cfi, '');
      expect(segments[0].text, '');
    });

    test('空陣列回傳空清單', () {
      expect(parseTtsSegments('[]'), isEmpty);
    });

    test('格式錯誤字串回傳空清單，不拋出例外', () {
      expect(parseTtsSegments('not a json array'), isEmpty);
    });

    test('非陣列 JSON 物件回傳空清單，不拋出例外', () {
      expect(parseTtsSegments('{"segmentId":"0"}'), isEmpty);
    });
  });

  group('TtsSegmentCfi', () {
    test('建構子與欄位正常賦值', () {
      const seg = TtsSegmentCfi(
        segmentId: '0',
        cfi: 'epubcfi(/6/4)',
        text: '測試內文',
      );
      expect(seg.segmentId, '0');
      expect(seg.cfi, 'epubcfi(/6/4)');
      expect(seg.text, '測試內文');
    });

    test('fromWire 正常解析 map', () {
      final seg = TtsSegmentCfi.fromWire({
        'segmentId': '1',
        'cfi': 'epubcfi(/6/6)',
        'text': '另一段',
      });
      expect(seg.segmentId, '1');
      expect(seg.cfi, 'epubcfi(/6/6)');
      expect(seg.text, '另一段');
    });

    test('fromWire 缺欄位或型別不符時以空字串防呆', () {
      final seg = TtsSegmentCfi.fromWire({});
      expect(seg.segmentId, '');
      expect(seg.cfi, '');
      expect(seg.text, '');
    });
  });

  group('parseFoliateLayoutResolved（epic-54 Issue 18）', () {
    test('JS 回報 true 時 isFixedLayout 為 true（FXL 書）', () {
      final info = parseFoliateLayoutResolved(['horizontal', true]);
      expect(info.isFixedLayout, isTrue);
      expect(info.writingMode, WritingMode.horizontal);
    });

    test('JS 回報 false 時 isFixedLayout 為 false（流式書）', () {
      final info = parseFoliateLayoutResolved(['vertical', false]);
      expect(info.isFixedLayout, isFalse);
      expect(info.writingMode, WritingMode.vertical);
    });

    test('舊版參數（無第二個元素）時退回 hint：hint 為 true 即為 true', () {
      final info = parseFoliateLayoutResolved(
        ['horizontal'],
        isFixedLayoutHint: true,
      );
      expect(info.isFixedLayout, isTrue);
      expect(info.writingMode, WritingMode.horizontal);
    });

    test('舊版參數且 hint 為 null 時退回 false（不拋出例外）', () {
      final info = parseFoliateLayoutResolved([]);
      expect(info.isFixedLayout, isFalse);
      expect(info.writingMode, WritingMode.horizontal);
    });

    test('JS 回報 false 優先於 hint 為 true（真實回報優先於開書當下的提示）', () {
      final info = parseFoliateLayoutResolved(
        ['horizontal', false],
        isFixedLayoutHint: true,
      );
      expect(info.isFixedLayout, isFalse);
    });

    test('JS 回報 true 優先於 hint 為 false（真實回報優先於開書當下的提示）', () {
      final info = parseFoliateLayoutResolved(
        ['horizontal', true],
        isFixedLayoutHint: false,
      );
      expect(info.isFixedLayout, isTrue);
    });

    test('第二個元素非布林時退回 hint（不拋出例外）', () {
      final info = parseFoliateLayoutResolved(
        ['horizontal', 'yes'],
        isFixedLayoutHint: true,
      );
      expect(info.isFixedLayout, isTrue);
    });
  });

  group('buildJumpToLocatorScript', () {
    test('帶進度比例：第二個參數為數字', () {
      expect(
        buildJumpToLocatorScript('epubcfi(/6/4!/4/2)', fallbackProgression: 0.5),
        'window.jumpToLocator("epubcfi(/6/4!/4/2)", 0.5)',
      );
    });

    test('沒有進度比例：第二個參數為 null（舊資料沒有 progression）', () {
      expect(
        buildJumpToLocatorScript('epubcfi(/6/4!/4/2)'),
        'window.jumpToLocator("epubcfi(/6/4!/4/2)", null)',
      );
    });

    test('NaN 與無限大視為沒有比例，避免產生無效的 JS 字面值', () {
      expect(
        buildJumpToLocatorScript('epubcfi(/6/4)', fallbackProgression: double.nan),
        'window.jumpToLocator("epubcfi(/6/4)", null)',
      );
      expect(
        buildJumpToLocatorScript('epubcfi(/6/4)',
            fallbackProgression: double.infinity),
        'window.jumpToLocator("epubcfi(/6/4)", null)',
      );
    });

    test('CFI 內的特殊字元由 JSON 編碼處理，不會破壞腳本', () {
      expect(
        buildJumpToLocatorScript('epubcfi(/6/4"x)'),
        'window.jumpToLocator("epubcfi(/6/4\\"x)", null)',
      );
    });
  });

  group('extractCfiOrRaw', () {
    test('可解析的 CFI（含 raw CFI 與新格式 JSON）回傳 CFI', () {
      expect(extractCfiOrRaw('epubcfi(/6/4!/4/2)'), 'epubcfi(/6/4!/4/2)');
      expect(
        extractCfiOrRaw('{"cfi":"epubcfi(/6/4!/4/2)","index":1,"fraction":0.3}'),
        'epubcfi(/6/4!/4/2)',
      );
    });

    test('無法解析但非空：回傳去空白後的原字串（舊格式 JSON、損壞 CFI）', () {
      const legacy = '{"href":"c2.xhtml","locations":{"progression":0.3}}';
      expect(extractCfiOrRaw(legacy), legacy);
      expect(extractCfiOrRaw('  epubcfi(/6/4!/4/  '), 'epubcfi(/6/4!/4/');
    });

    test('null 或空白回傳 null', () {
      expect(extractCfiOrRaw(null), isNull);
      expect(extractCfiOrRaw('   '), isNull);
    });
  });

  group('buildInitialLocationParams', () {
    test('CFI 與有限比例都有：兩個參數都帶', () {
      expect(
        buildInitialLocationParams(
            initialLocatorJson: 'epubcfi(/6/4!/4/2)', initialProgression: 0.42),
        {'initialCfi': 'epubcfi(/6/4!/4/2)', 'initialProgression': '0.42'},
      );
    });

    test('只有 CFI：不帶比例', () {
      expect(
        buildInitialLocationParams(initialLocatorJson: 'epubcfi(/6/4!/4/2)'),
        {'initialCfi': 'epubcfi(/6/4!/4/2)'},
      );
    });

    test('沒有任何儲存位置（null 或空白）：回傳空 map（單獨的比例沒有意義）', () {
      expect(buildInitialLocationParams(initialProgression: 0.42), isEmpty);
      expect(
        buildInitialLocationParams(initialLocatorJson: '   ', initialProgression: 0.42),
        isEmpty,
      );
    });

    test('舊格式或損壞的定位字串：原字串仍交給 JS，連同比例讓 JS 走降級', () {
      const legacy = '{"href":"c2.xhtml","locations":{"progression":0.3}}';
      expect(
        buildInitialLocationParams(
            initialLocatorJson: legacy, initialProgression: 0.42),
        {'initialCfi': legacy, 'initialProgression': '0.42'},
      );
      expect(
        buildInitialLocationParams(initialLocatorJson: ' epubcfi(/6/4!/4/ '),
        {'initialCfi': 'epubcfi(/6/4!/4/'},
      );
    });

    test('比例為 NaN 或無限大：不帶比例', () {
      expect(
        buildInitialLocationParams(
            initialLocatorJson: 'epubcfi(/6/4)', initialProgression: double.nan),
        {'initialCfi': 'epubcfi(/6/4)'},
      );
    });
  });

  group('buildJumpToLocatorScript silent', () {
    test('silent: true 且帶進度比例時附加第三參數', () {
      expect(
        buildJumpToLocatorScript(
          'epubcfi(/6/4!/4/2)',
          fallbackProgression: 0.5,
          silent: true,
        ),
        'window.jumpToLocator("epubcfi(/6/4!/4/2)", 0.5, { silent: true })',
      );
    });

    test('silent: true 且無進度比例時第二參數仍為 null 並附加第三參數', () {
      expect(
        buildJumpToLocatorScript('epubcfi(/6/4!/4/2)', silent: true),
        'window.jumpToLocator("epubcfi(/6/4!/4/2)", null, { silent: true })',
      );
    });
  });

  group('buildJumpToFractionScript', () {
    test('預設輸出與現況行內字串逐字相同', () {
      expect(buildJumpToFractionScript(0.5), 'window.jumpToFraction(0.5)');
    });

    test('silent: true 時附加 { silent: true }', () {
      expect(
        buildJumpToFractionScript(0.5, silent: true),
        'window.jumpToFraction(0.5, { silent: true })',
      );
    });
  });

  group('parseHistoryChanged', () {
    test('正常回報可退回與層數', () {
      expect(
        parseHistoryChanged([
          {'canGoBack': true, 'backCount': 2},
        ]),
        (canGoBack: true, backCount: 2),
      );
    });

    test('正常回報不可退回且層數為 0', () {
      expect(
        parseHistoryChanged([
          {'canGoBack': false, 'backCount': 0},
        ]),
        (canGoBack: false, backCount: 0),
      );
    });

    test('canGoBack 為 false 時，即使 backCount 為正數也歸零', () {
      expect(
        parseHistoryChanged([
          {'canGoBack': false, 'backCount': 3},
        ]),
        (canGoBack: false, backCount: 0),
      );
    });

    test('args 為空、null 或非 Map 時 fallback 為 (false, 0)', () {
      expect(parseHistoryChanged(const []), (canGoBack: false, backCount: 0));
      expect(parseHistoryChanged([null]), (canGoBack: false, backCount: 0));
      expect(parseHistoryChanged(['bad']), (canGoBack: false, backCount: 0));
    });

    test('缺欄位時 fallback', () {
      expect(parseHistoryChanged([{}]), (canGoBack: false, backCount: 0));
      expect(
        parseHistoryChanged([
          {'canGoBack': true},
        ]),
        (canGoBack: true, backCount: 0),
      );
      expect(
        parseHistoryChanged([
          {'backCount': 2},
        ]),
        (canGoBack: false, backCount: 0),
      );
    });

    test('欄位型別錯誤、負數、非整數、非有限數字時安全 fallback', () {
      expect(
        parseHistoryChanged([
          {'canGoBack': 'yes', 'backCount': 2},
        ]),
        (canGoBack: false, backCount: 0),
      );
      expect(
        parseHistoryChanged([
          {'canGoBack': true, 'backCount': '2'},
        ]),
        (canGoBack: true, backCount: 0),
      );
      expect(
        parseHistoryChanged([
          {'canGoBack': true, 'backCount': -1},
        ]),
        (canGoBack: true, backCount: 0),
      );
      expect(
        parseHistoryChanged([
          {'canGoBack': true, 'backCount': 2.7},
        ]),
        (canGoBack: true, backCount: 0),
      );
      expect(
        parseHistoryChanged([
          {'canGoBack': true, 'backCount': 2.0},
        ]),
        (canGoBack: true, backCount: 2),
      );
      expect(
        parseHistoryChanged([
          {'canGoBack': true, 'backCount': double.nan},
        ]),
        (canGoBack: true, backCount: 0),
      );
      expect(
        parseHistoryChanged([
          {'canGoBack': true, 'backCount': double.infinity},
        ]),
        (canGoBack: true, backCount: 0),
      );
    });

    test('handleHistoryChangedBridgeCall 呼叫 callback 並恆回傳 null', () {
      bool? gotCanGoBack;
      int? gotBackCount;
      final ret = handleHistoryChangedBridgeCall(
        [
          {'canGoBack': true, 'backCount': 2},
        ],
        (canGoBack, backCount) {
          gotCanGoBack = canGoBack;
          gotBackCount = backCount;
        },
      );
      expect(ret, isNull);
      expect(gotCanGoBack, isTrue);
      expect(gotBackCount, 2);
    });

    test('handleHistoryChangedBridgeCall 在 callback 為 null 時不拋例外', () {
      expect(
        handleHistoryChangedBridgeCall([
          {'canGoBack': true, 'backCount': 1},
        ], null),
        isNull,
      );
    });
  });
}
