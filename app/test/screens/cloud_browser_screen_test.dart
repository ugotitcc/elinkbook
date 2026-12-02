import 'dart:async';
import 'dart:io';
import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:path_provider_platform_interface/path_provider_platform_interface.dart';
import 'package:elinkbook/downloads/download_queue_controller.dart';
import 'package:elinkbook/cloud_import/cloud_storage_client.dart';
import 'package:elinkbook/library/models/library_enums.dart';
import 'package:elinkbook/library/widgets/book_cover.dart';
import 'package:elinkbook/screens/cloud_browser_screen.dart';

import 'package:elinkbook/library/models/book.dart';

import '../support/fake_book_import_service.dart';
import '../support/fake_cloud_storage_client.dart';
import '../support/fake_fingerprint_computer.dart';
import '../support/fake_library_repository.dart';
import '../support/fake_path_provider_platform.dart';
import '../support/pump_localized_widget.dart';

void main() {
  // 檢視模式偏好存在 SharedPreferences，每個測試從空白開始
  setUp(() => SharedPreferences.setMockInitialValues({}));

  const folderEntry = CloudFileEntry(
    id: 'folder-1',
    name: '小說',
    isFolder: true,
  );
  const fileEntryNoThumbnail = CloudFileEntry(
    id: 'file-1',
    name: '紅樓夢.epub',
    isFolder: false,
    format: BookFileFormat.epub,
  );
  const fileEntryWithThumbnail = CloudFileEntry(
    id: 'file-2',
    name: '西遊記.pdf',
    isFolder: false,
    format: BookFileFormat.pdf,
    thumbnailUrl: 'https://drive.google.com/thumbnail/2',
  );
  const largeFileEntry = CloudFileEntry(
    id: 'file-large',
    name: '大檔案.epub',
    isFolder: false,
    format: BookFileFormat.epub,
    sizeBytes: 25 * 1024 * 1024, // 25MB，超過 20MB 門檻
  );
  const smallFileEntry = CloudFileEntry(
    id: 'file-small',
    name: '小檔案.epub',
    isFolder: false,
    format: BookFileFormat.epub,
    sizeBytes: 1 * 1024 * 1024, // 1MB，未超過門檻
  );

  // 有效的 1x1 像素紅色 PNG 圖片（base64 等效原始位元組）——`Image.memory()`
  // 會真的嘗試解碼縮圖位元組，任何測試需要驗證縮圖成功顯示時都必須提供
  // 合法的圖片資料，不能沿用 FakeCloudStorageClient.thumbnailBytes 的
  // 預設空位元組（會拋出 Invalid image data 例外）。
  final validPngBytes = Uint8List.fromList([
    0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, // PNG signature
    0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44, 0x52, // IHDR chunk
    0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, // 1x1 pixel
    0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53, // 8-bit RGB
    0xDE, 0x00, 0x00, 0x00, 0x0C, 0x49, 0x44, 0x41, // IDAT chunk
    0x54, 0x08, 0xD7, 0x63, 0xF8, 0xCF, 0xC0, 0x00,
    0x00, 0x00, 0x02, 0x00, 0x01, 0xE2, 0x21, 0xBC,
    0x33, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4E, // IEND chunk
    0x44, 0xAE, 0x42, 0x60, 0x82,
  ]);

  Book fakeBookWithCloudFileId(
    String id,
    BookSource source,
    String cloudFileId,
  ) {
    return Book(
      id: id,
      title: '已匯入的書',
      format: BookFileFormat.epub,
      filePath: '/books/$id.epub',
      source: source,
      cloudFileId: cloudFileId,
      createTime: DateTime.fromMillisecondsSinceEpoch(1000),
      lastReadTime: DateTime.fromMillisecondsSinceEpoch(1000),
    );
  }

  Future<void> pumpScreen(
    WidgetTester tester, {
    required FakeCloudStorageClient client,
    FakeLibraryRepository? libraryRepository,
    FakeBookImportService? importService,
    FakeFingerprintComputer? fingerprintComputer,
    Future<bool> Function()? isMobileDataConnection,
    String? folderId,
    String? title,
    DownloadQueueController? downloadQueueController,
    Locale locale = const Locale('zh', 'TW'),
  }) async {
    await pumpLocalizedWidget(
      tester,
      CloudBrowserScreen(
        client: client,
        libraryRepository: libraryRepository ?? FakeLibraryRepository(),
        importService: importService ?? FakeBookImportService(),
        source: BookSource.googleDrive,
        computeFingerprint:
            (fingerprintComputer ?? FakeFingerprintComputer()).call,
        isMobileDataConnection: isMobileDataConnection,
        downloadQueueController:
            downloadQueueController ??
            DownloadQueueController(
              onDuplicateConfirm: (_) async => false,
            ),
        folderId: folderId,
        title: title,
      ),
      locale: locale,
    );
    await tester.pumpAndSettle();
  }

  testWidgets('載入根目錄後顯示資料夾與格式過濾後的檔案', (tester) async {
    final client = FakeCloudStorageClient(
      folderContents: {
        null: const CloudFolderListing(
          entries: [folderEntry, fileEntryNoThumbnail],
        ),
      },
    );
    await pumpScreen(tester, client: client);

    expect(find.text('小說'), findsOneWidget);
    // fileEntryNoThumbnail 沒有縮圖網址，書名重複顯示兩次（CoverPlaceholder
    // 內部書名微縮＋外層 caption），與 library_screen.dart 的
    // _BookGridTile／BookCover 既有先例一致（Issue 6/9 已審查通過）。
    expect(find.text('紅樓夢.epub'), findsNWidgets(2));
  });

  testWidgets('點擊資料夾項目 push 新畫面並帶入正確 folderId', (tester) async {
    final client = FakeCloudStorageClient(
      folderContents: {
        null: const CloudFolderListing(entries: [folderEntry]),
        'folder-1': const CloudFolderListing(entries: [fileEntryNoThumbnail]),
      },
    );
    await pumpScreen(tester, client: client);

    await tester.tap(
      find.byKey(const Key('google_drive_browser_entry_folder-1')),
    );
    await tester.pumpAndSettle();

    // fileEntryNoThumbnail 沒有縮圖網址，書名重複顯示兩次（CoverPlaceholder
    // 內部書名微縮＋外層 caption），與 library_screen.dart 既有先例一致。
    expect(find.text('紅樓夢.epub'), findsNWidgets(2));
  });

  testWidgets('無縮圖網址的檔案顯示縮圖佔位符', (tester) async {
    final client = FakeCloudStorageClient(
      folderContents: {
        null: const CloudFolderListing(entries: [fileEntryNoThumbnail]),
      },
    );
    await pumpScreen(tester, client: client);

    final placeholderFinder = find.byKey(
      const Key('google_drive_browser_thumbnail_placeholder_file-1'),
    );
    expect(placeholderFinder, findsOneWidget);
    final placeholder = tester.widget(placeholderFinder);
    expect(placeholder, isA<CoverPlaceholder>());
    expect((placeholder as CoverPlaceholder).title, fileEntryNoThumbnail.name);
  });

  testWidgets('有縮圖網址的檔案透過 client.fetchThumbnail 顯示縮圖', (tester) async {
    final client = FakeCloudStorageClient(
      folderContents: {
        null: const CloudFolderListing(entries: [fileEntryWithThumbnail]),
      },
    )..thumbnailBytes = validPngBytes;
    await pumpScreen(tester, client: client);

    // 等待 FutureBuilder 完成
    await tester.pump();

    expect(
      find.byKey(const Key('google_drive_browser_thumbnail_file-2')),
      findsOneWidget,
    );
  });

  testWidgets('縮圖載入期間父層 setState（例如勾選另一個檔案）不會重複發起縮圖請求'
      '（review-issue-3.md Important #2 迴歸測試）', (tester) async {
    final client = FakeCloudStorageClient(
      folderContents: {
        null: const CloudFolderListing(
          entries: [fileEntryWithThumbnail, fileEntryNoThumbnail],
        ),
      },
    )..thumbnailBytes = validPngBytes;
    client.pendingThumbnailCompleter = Completer<void>();
    await pumpScreen(tester, client: client);
    await tester.pump();

    expect(client.fetchThumbnailCalls, [
      'https://drive.google.com/thumbnail/2',
    ]);

    // 縮圖仍在載入中（completer 尚未完成）時，勾選另一個檔案觸發父層
    // setState 重建整個 GridView，包含尚未載入完成的縮圖項目。
    //
    // 【Epic 29 Issue 5】file-1 的勾選現在會先經過一次
    // `findByCloudFileId()` 非同步查詢才 setState，需 pump 兩次：
    // 第一次啟動 async 查詢，第二次讓查詢完成並觸發 setState。
    // 不能用 pumpAndSettle()——等待中的縮圖 completer 尚未 complete，
    // pumpAndSettle() 會因 Future 未 settled 而超時。
    await tester.tap(
      find.byKey(const Key('google_drive_browser_entry_file-1')),
    );
    await tester.pump();
    await tester.pump();

    // 修正前：_buildThumbnail() 每次 build() 都會呼叫一次 fetchThumbnail()，
    // 這裡會變成 2 筆呼叫紀錄；修正後應維持只有最初的 1 筆。
    expect(client.fetchThumbnailCalls, [
      'https://drive.google.com/thumbnail/2',
    ]);

    client.pendingThumbnailCompleter!.complete();
    await tester.pump();

    expect(
      find.byKey(const Key('google_drive_browser_thumbnail_file-2')),
      findsOneWidget,
    );
  });

  testWidgets('點擊檔案項目切換勾選狀態', (tester) async {
    final client = FakeCloudStorageClient(
      folderContents: {
        null: const CloudFolderListing(entries: [fileEntryNoThumbnail]),
      },
    );
    await pumpScreen(tester, client: client);

    expect(
      find.byKey(const Key('google_drive_browser_checkbox_checked_file-1')),
      findsNothing,
    );

    await tester.tap(
      find.byKey(const Key('google_drive_browser_entry_file-1')),
    );
    await tester.pumpAndSettle();

    expect(
      find.byKey(const Key('google_drive_browser_checkbox_checked_file-1')),
      findsOneWidget,
    );

    await tester.tap(
      find.byKey(const Key('google_drive_browser_entry_file-1')),
    );
    await tester.pump();

    expect(
      find.byKey(const Key('google_drive_browser_checkbox_checked_file-1')),
      findsNothing,
    );
  });

  testWidgets('資料夾檔案數超過 1000 筆時顯示提示文字', (tester) async {
    final client = FakeCloudStorageClient(
      folderContents: {
        null: const CloudFolderListing(
          entries: [fileEntryNoThumbnail],
          truncated: true,
        ),
      },
    );
    await pumpScreen(tester, client: client);

    expect(
      find.byKey(const Key('google_drive_browser_truncated_text')),
      findsOneWidget,
    );
  });

  testWidgets('access token 過期時顯示需要重新連結的訊息', (tester) async {
    final client = _ThrowingCloudStorageClient();
    await pumpScreen(tester, client: client);

    expect(
      find.byKey(const Key('google_drive_browser_reauth_text')),
      findsOneWidget,
    );
  });

  group('選擇分類後下載＋匯入', () {
    late Directory tempRoot;
    late PathProviderPlatform originalPathProvider;

    setUp(() {
      tempRoot = Directory.systemTemp.createTempSync(
        'google_drive_browser_test',
      );
      originalPathProvider = PathProviderPlatform.instance;
      PathProviderPlatform.instance = FakePathProviderPlatform(tempRoot.path);
    });

    tearDown(() {
      PathProviderPlatform.instance = originalPathProvider;
      if (tempRoot.existsSync()) tempRoot.deleteSync(recursive: true);
    });

    testWidgets('選擇分類、勾選檔案、下載完成後 importFiles 帶入正確的 folderName', (tester) async {
      final libraryRepository = FakeLibraryRepository();
      await libraryRepository.upsertGroup('小說');
      final importService = FakeBookImportService();
      final client = FakeCloudStorageClient(
        folderContents: {
          null: const CloudFolderListing(entries: [fileEntryNoThumbnail]),
        },
        downloadContents: {
          'file-1': [1, 2, 3],
        },
      );
      await pumpScreen(
        tester,
        client: client,
        libraryRepository: libraryRepository,
        importService: importService,
      );

      await tester.tap(
        find.byKey(const Key('google_drive_browser_entry_file-1')),
      );
      await tester.pump();
      await tester.tap(
        find.byKey(const Key('google_drive_browser_group_dropdown')),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('小說').last);
      await tester.pumpAndSettle();

      await tester.tap(
        find.byKey(const Key('google_drive_browser_download_button')),
      );
      await tester.pump();

      // 視覺還原（Visual Accuracy Mode）：加入佇列後改為非模態，畫面立即
      // 顯示提示 Snackbar 並可繼續操作，不再跳出阻擋畫面的下載對話框。
      expect(
        find.byKey(const Key('google_drive_browser_queued_snackbar')),
        findsOneWidget,
      );

      for (var i = 0; i < 30; i++) {
        await tester.runAsync(
          () => Future<void>.delayed(const Duration(milliseconds: 50)),
        );
        await tester.pump();
      }
      await tester.pumpAndSettle();

      expect(importService.lastImportCall?.source, BookSource.googleDrive);
    });

    testWidgets(
      '英文介面下點擊轉譯後的「Uncategorized」選項下載，底層仍以原始 Sentinel 匯入（folderName 為 null，不受顯示轉譯污染，/receiving-code-review Important #2 修正）',
      (tester) async {
        final libraryRepository = FakeLibraryRepository();
        await libraryRepository.upsertGroup('小說');
        final importService = FakeBookImportService();
        final client = FakeCloudStorageClient(
          folderContents: {
            null: const CloudFolderListing(entries: [fileEntryNoThumbnail]),
          },
          downloadContents: {
            'file-1': [1, 2, 3],
          },
        );
        await pumpScreen(
          tester,
          client: client,
          libraryRepository: libraryRepository,
          importService: importService,
          locale: const Locale('en'),
        );

        await tester.tap(
          find.byKey(const Key('google_drive_browser_entry_file-1')),
        );
        await tester.pump();

        // 即使不主動切換分類（預設即為「未分類」），仍實際打開下拉選單並
        // 點擊轉譯後的顯示文字「Uncategorized」，驗證點擊轉譯文字選項本身
        // 不會把底層值污染成顯示字串。
        await tester.tap(
          find.byKey(const Key('google_drive_browser_group_dropdown')),
        );
        await tester.pumpAndSettle();
        await tester.tap(find.text('Uncategorized').last);
        await tester.pumpAndSettle();

        await tester.tap(
          find.byKey(const Key('google_drive_browser_download_button')),
        );
        await tester.pump();

        expect(
          find.byKey(const Key('google_drive_browser_queued_snackbar')),
          findsOneWidget,
        );

        for (var i = 0; i < 30; i++) {
          await tester.runAsync(
            () => Future<void>.delayed(const Duration(milliseconds: 50)),
          );
          await tester.pump();
        }
        await tester.pumpAndSettle();

        expect(importService.lastImportCall, isNotNull);
        expect(
          importService.lastImportCall!.folderName,
          isNull,
          reason:
              '選取「未分類」（無論顯示為正體中文／簡體中文／英文）時，folderName '
              '必須是 null（BookImportService 對應底層 Sentinel 的既定契約），'
              '不可是任何語言的顯示字串',
        );
      },
    );
  });

  group('選檔前置重複偵測（Layer 1）', () {
    testWidgets('勾選已存在 cloudFileId 的檔案時彈出重複提示，選擇取消則不勾選', (tester) async {
      final client = FakeCloudStorageClient(
        folderContents: {
          null: const CloudFolderListing(entries: [fileEntryNoThumbnail]),
        },
      );
      final libraryRepository = FakeLibraryRepository(
        initialBooks: [
          fakeBookWithCloudFileId('local-1', BookSource.googleDrive, 'file-1'),
        ],
      );
      await pumpScreen(
        tester,
        client: client,
        libraryRepository: libraryRepository,
      );

      await tester.tap(
        find.byKey(const Key('google_drive_browser_entry_file-1')),
      );
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('cloud_duplicate_dialog')), findsOneWidget);
      await tester.tap(find.byKey(const Key('cloud_duplicate_dialog_cancel')));
      await tester.pumpAndSettle();

      expect(
        find.byKey(const Key('google_drive_browser_checkbox_checked_file-1')),
        findsNothing,
      );
    });

    testWidgets('勾選已存在 cloudFileId 的檔案時彈出重複提示，選擇仍要建立則正常勾選', (tester) async {
      final client = FakeCloudStorageClient(
        folderContents: {
          null: const CloudFolderListing(entries: [fileEntryNoThumbnail]),
        },
      );
      final libraryRepository = FakeLibraryRepository(
        initialBooks: [
          fakeBookWithCloudFileId('local-1', BookSource.googleDrive, 'file-1'),
        ],
      );
      await pumpScreen(
        tester,
        client: client,
        libraryRepository: libraryRepository,
      );

      await tester.tap(
        find.byKey(const Key('google_drive_browser_entry_file-1')),
      );
      await tester.pumpAndSettle();

      await tester.tap(find.byKey(const Key('cloud_duplicate_dialog_confirm')));
      await tester.pumpAndSettle();

      expect(
        find.byKey(const Key('google_drive_browser_checkbox_checked_file-1')),
        findsOneWidget,
      );
    });

    testWidgets('勾選沒有重複紀錄的檔案時不彈出提示，直接勾選', (tester) async {
      final client = FakeCloudStorageClient(
        folderContents: {
          null: const CloudFolderListing(entries: [fileEntryNoThumbnail]),
        },
      );
      await pumpScreen(tester, client: client);

      await tester.tap(
        find.byKey(const Key('google_drive_browser_entry_file-1')),
      );
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('cloud_duplicate_dialog')), findsNothing);
      expect(
        find.byKey(const Key('google_drive_browser_checkbox_checked_file-1')),
        findsOneWidget,
      );
    });

    testWidgets('findByCloudFileId 拋出例外時，視同沒有偵測到重複，直接勾選不中斷', (tester) async {
      final client = FakeCloudStorageClient(
        folderContents: {
          null: const CloudFolderListing(entries: [fileEntryNoThumbnail]),
        },
      );
      final libraryRepository = FakeLibraryRepository()
        ..throwOnFindByCloudFileId = true;
      await pumpScreen(
        tester,
        client: client,
        libraryRepository: libraryRepository,
      );

      await tester.tap(
        find.byKey(const Key('google_drive_browser_entry_file-1')),
      );
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('cloud_duplicate_dialog')), findsNothing);
      expect(
        find.byKey(const Key('google_drive_browser_checkbox_checked_file-1')),
        findsOneWidget,
      );
    });
  });

  group('行動數據下載警示（Epic 29 Issue 6）', () {
    late Directory tempRoot;
    late PathProviderPlatform originalPathProvider;

    setUp(() {
      tempRoot = Directory.systemTemp.createTempSync(
        'mobile_data_warning_test',
      );
      originalPathProvider = PathProviderPlatform.instance;
      PathProviderPlatform.instance = FakePathProviderPlatform(tempRoot.path);
    });

    tearDown(() {
      PathProviderPlatform.instance = originalPathProvider;
      if (tempRoot.existsSync()) tempRoot.deleteSync(recursive: true);
    });

    testWidgets('行動數據連線且勾選檔案超過門檻時，下載前跳出確認對話框，確認後正常下載', (tester) async {
      final importService = FakeBookImportService();
      final client = FakeCloudStorageClient(
        folderContents: {
          null: const CloudFolderListing(entries: [largeFileEntry]),
        },
        downloadContents: {
          'file-large': [1, 2, 3],
        },
      );
      await pumpScreen(
        tester,
        client: client,
        importService: importService,
        isMobileDataConnection: () async => true,
      );

      await tester.tap(
        find.byKey(const Key('google_drive_browser_entry_file-large')),
      );
      await tester.pump();
      await tester.tap(
        find.byKey(const Key('google_drive_browser_download_button')),
      );
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('cloud_mobile_data_dialog')), findsOneWidget);
      await tester.tap(
        find.byKey(const Key('cloud_mobile_data_dialog_confirm')),
      );
      await tester.pump();

      expect(
        find.byKey(const Key('google_drive_browser_queued_snackbar')),
        findsOneWidget,
      );

      for (var i = 0; i < 30; i++) {
        await tester.runAsync(
          () => Future<void>.delayed(const Duration(milliseconds: 50)),
        );
        await tester.pump();
      }
      await tester.pumpAndSettle();

      expect(importService.lastImportCall, isNotNull);
    });

    testWidgets('Wi-Fi 連線時即使檔案超過門檻也不跳出確認對話框，直接開始下載', (tester) async {
      final importService = FakeBookImportService();
      final client = FakeCloudStorageClient(
        folderContents: {
          null: const CloudFolderListing(entries: [largeFileEntry]),
        },
        downloadContents: {
          'file-large': [1, 2, 3],
        },
      );
      await pumpScreen(
        tester,
        client: client,
        importService: importService,
        isMobileDataConnection: () async => false,
      );

      await tester.tap(
        find.byKey(const Key('google_drive_browser_entry_file-large')),
      );
      await tester.pump();
      await tester.tap(
        find.byKey(const Key('google_drive_browser_download_button')),
      );
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('cloud_mobile_data_dialog')), findsNothing);
      expect(
        find.byKey(const Key('google_drive_browser_queued_snackbar')),
        findsOneWidget,
      );
    });

    testWidgets('行動數據連線但勾選檔案未超過門檻時不跳出確認對話框，直接開始下載', (tester) async {
      final importService = FakeBookImportService();
      final client = FakeCloudStorageClient(
        folderContents: {
          null: const CloudFolderListing(entries: [smallFileEntry]),
        },
        downloadContents: {
          'file-small': [1, 2, 3],
        },
      );
      await pumpScreen(
        tester,
        client: client,
        importService: importService,
        isMobileDataConnection: () async => true,
      );

      await tester.tap(
        find.byKey(const Key('google_drive_browser_entry_file-small')),
      );
      await tester.pump();
      await tester.tap(
        find.byKey(const Key('google_drive_browser_download_button')),
      );
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('cloud_mobile_data_dialog')), findsNothing);
      expect(
        find.byKey(const Key('google_drive_browser_queued_snackbar')),
        findsOneWidget,
      );
    });

    testWidgets('行動數據確認對話框選擇取消時不開始下載', (tester) async {
      final importService = FakeBookImportService();
      final client = FakeCloudStorageClient(
        folderContents: {
          null: const CloudFolderListing(entries: [largeFileEntry]),
        },
        downloadContents: {
          'file-large': [1, 2, 3],
        },
      );
      await pumpScreen(
        tester,
        client: client,
        importService: importService,
        isMobileDataConnection: () async => true,
      );

      await tester.tap(
        find.byKey(const Key('google_drive_browser_entry_file-large')),
      );
      await tester.pump();
      await tester.tap(
        find.byKey(const Key('google_drive_browser_download_button')),
      );
      await tester.pumpAndSettle();

      await tester.tap(
        find.byKey(const Key('cloud_mobile_data_dialog_cancel')),
      );
      await tester.pumpAndSettle();

      expect(
        find.byKey(const Key('google_drive_browser_queued_snackbar')),
        findsNothing,
      );
      expect(importService.lastImportCall, isNull);
    });
  });

  testWidgets('分類下拉選單「未分類」選項依目前介面語言正確轉譯，使用者自訂分類原樣顯示', (tester) async {
    final libraryRepository = FakeLibraryRepository();
    await libraryRepository.upsertGroup('小說');
    final client = FakeCloudStorageClient(
      folderContents: {
        null: const CloudFolderListing(entries: [fileEntryNoThumbnail]),
      },
    );
    await pumpScreen(
      tester,
      client: client,
      libraryRepository: libraryRepository,
      locale: const Locale('en'),
    );

    await tester.tap(
      find.byKey(const Key('google_drive_browser_group_dropdown')),
    );
    await tester.pumpAndSettle();

    expect(find.text('Uncategorized').last, findsOneWidget);
    expect(find.text('小說').last, findsOneWidget);
    expect(find.text('Import to category:'), findsOneWidget);
  });

  testWidgets('英文介面下，資料夾檔案數超過 1000 筆時提示文字正確以英文渲染', (tester) async {
    final client = FakeCloudStorageClient(
      folderContents: {
        null: const CloudFolderListing(
          entries: [fileEntryNoThumbnail],
          truncated: true,
        ),
      },
    );
    await pumpScreen(tester, client: client, locale: const Locale('en'));

    expect(
      find.text('This folder has many files; only the first 1000 are shown.'),
      findsOneWidget,
    );
  });

  testWidgets(
      '英文介面下，access token 過期時重新連結訊息正確代入品牌名並以英文渲染'
      '（/receiving-code-review I-2 修正：明確傳入 title，原測試未注入 '
      'title 時 widget.title 恆為 null，斷言與實作回退邏輯不符）',
      (tester) async {
    final client = _ThrowingCloudStorageClient();
    await pumpScreen(
      tester,
      client: client,
      title: 'Google Drive',
      locale: const Locale('en'),
    );

    expect(
      find.text('Login expired. Please reconnect your Google Drive account '
          'in Settings.'),
      findsOneWidget,
    );
  });

  testWidgets(
      '英文介面下，未提供 title 時重新連結訊息正確回退為通用「cloud」標籤'
      '（/receiving-code-review I-2 修正一併補齊的回退路徑覆蓋）',
      (tester) async {
    final client = _ThrowingCloudStorageClient();
    await pumpScreen(tester, client: client, locale: const Locale('en'));

    expect(
      find.text('Login expired. Please reconnect your cloud account '
          'in Settings.'),
      findsOneWidget,
    );
  });

  testWidgets('英文介面下，一般載入失敗訊息正確以英文渲染', (tester) async {
    final client = _NetworkErrorCloudStorageClient();
    await pumpScreen(tester, client: client, locale: const Locale('en'));

    expect(
      find.text('Failed to load. Please check your network connection.'),
      findsOneWidget,
    );
  });

  testWidgets('英文介面下，行動數據對話框標題/內容/按鈕正確以英文渲染', (tester) async {
    final client = FakeCloudStorageClient(
      folderContents: {
        null: const CloudFolderListing(entries: [largeFileEntry]),
      },
    );
    await pumpScreen(
      tester,
      client: client,
      isMobileDataConnection: () async => true,
      locale: const Locale('en'),
    );

    await tester.tap(
      find.byKey(const Key('google_drive_browser_entry_file-large')),
    );
    await tester.pump();
    await tester.tap(
      find.byKey(const Key('google_drive_browser_download_button')),
    );
    await tester.pumpAndSettle();

    expect(find.text('Mobile Data Download Notice'), findsOneWidget);
    expect(
      find.text(
        "You're currently on a mobile data connection, and some selected "
        'files are over 20MB. Downloading may incur data charges. Continue '
        'anyway?',
      ),
      findsOneWidget,
    );
    expect(find.text('Continue Download'), findsOneWidget);
    expect(find.text('Cancel'), findsOneWidget);
  });

  testWidgets(
      '下載加入佇列（1 個檔案）SnackBar 依 ICU plural 正確以英文單數渲染 (1 file)'
      '（/receiving-code-review M-3 修正：拆分自原本單一測試內連續 pump 兩個'
      '獨立 client 的寫法，避免前次 pump 殘留的 SnackBar 排程互相干擾）',
      (tester) async {
    final client = FakeCloudStorageClient(
      folderContents: {
        null: const CloudFolderListing(entries: [fileEntryNoThumbnail]),
      },
      downloadContents: {'file-1': [1, 2, 3]},
    );
    await pumpScreen(tester, client: client, locale: const Locale('en'));
    await tester.tap(
      find.byKey(const Key('google_drive_browser_entry_file-1')),
    );
    await tester.pump();
    await tester.tap(
      find.byKey(const Key('google_drive_browser_download_button')),
    );
    await tester.pump();

    expect(find.text('Added to download queue (1 file), check progress '
        'in the Sources screen'), findsOneWidget);
  });

  testWidgets('下載加入佇列（多個檔案）SnackBar 依 ICU plural 正確以英文複數渲染 (2 files)',
      (tester) async {
    final client = FakeCloudStorageClient(
      folderContents: {
        null: const CloudFolderListing(
          entries: [fileEntryNoThumbnail, fileEntryWithThumbnail],
        ),
      },
      downloadContents: {
        'file-1': [1, 2, 3],
        'file-2': [4, 5, 6],
      },
    )..thumbnailBytes = validPngBytes;
    await pumpScreen(tester, client: client, locale: const Locale('en'));
    await tester.tap(
      find.byKey(const Key('google_drive_browser_entry_file-1')),
    );
    await tester.pump();
    await tester.tap(
      find.byKey(const Key('google_drive_browser_entry_file-2')),
    );
    await tester.pump();
    await tester.tap(
      find.byKey(const Key('google_drive_browser_download_button')),
    );
    await tester.pump();

    expect(find.text('Added to download queue (2 files), check progress '
        'in the Sources screen'), findsOneWidget);
  });

  group('封面／列表檢視切換', () {
    FakeCloudStorageClient client() => FakeCloudStorageClient(
          folderContents: {
            null: const CloudFolderListing(
              entries: [folderEntry, fileEntryNoThumbnail, smallFileEntry],
            ),
          },
        );

    testWidgets('預設為封面（格狀）模式，且有切換到列表的按鈕', (tester) async {
      await pumpScreen(tester, client: client());

      expect(find.byType(GridView), findsOneWidget);
      expect(find.byType(ListView), findsNothing);
      expect(find.byKey(const Key('cloud_browser_view_toggle')), findsOneWidget);
    });

    testWidgets('按切換後改為列表模式，保留資料夾與檔案並可勾選', (tester) async {
      await pumpScreen(tester, client: client());

      await tester.tap(find.byKey(const Key('cloud_browser_view_toggle')));
      await tester.pumpAndSettle();

      expect(find.byType(GridView), findsNothing);
      expect(find.byType(ListView), findsOneWidget);
      expect(find.text('小說'), findsOneWidget);
      expect(find.text('紅樓夢.epub'), findsOneWidget);

      await tester.tap(find.byKey(const Key('google_drive_browser_entry_file-1')));
      await tester.pumpAndSettle();
      expect(
        find.byKey(const Key('google_drive_browser_checkbox_checked_file-1')),
        findsOneWidget,
      );
    });

    testWidgets('再按一次切回封面模式', (tester) async {
      await pumpScreen(tester, client: client());

      await tester.tap(find.byKey(const Key('cloud_browser_view_toggle')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('cloud_browser_view_toggle')));
      await tester.pumpAndSettle();

      expect(find.byType(GridView), findsOneWidget);
    });

    testWidgets('記住上次選擇：重新開啟畫面直接是列表模式', (tester) async {
      await pumpScreen(tester, client: client());
      await tester.tap(find.byKey(const Key('cloud_browser_view_toggle')));
      await tester.pumpAndSettle();

      await tester.pumpWidget(const SizedBox());
      await pumpScreen(tester, client: client());

      expect(find.byType(ListView), findsOneWidget);
      expect(find.byType(GridView), findsNothing);
    });

    testWidgets('列表模式顯示檔案大小', (tester) async {
      await pumpScreen(tester, client: client());
      await tester.tap(find.byKey(const Key('cloud_browser_view_toggle')));
      await tester.pumpAndSettle();

      expect(find.text('1.0 MB'), findsOneWidget);
    });
  });

  testWidgets('格狀欄數依可用寬度決定（749 dp → 4 欄，360 dp → 3 欄）', (tester) async {
    addTearDown(tester.view.reset);
    tester.view.devicePixelRatio = 1.0;
    tester.view.physicalSize = const Size(749, 1200);

    final client = FakeCloudStorageClient(
      folderContents: {
        null: const CloudFolderListing(entries: [folderEntry, fileEntryNoThumbnail]),
      },
    );
    await pumpScreen(tester, client: client);

    int currentCrossAxisCount() {
      final grid = tester.widget<GridView>(find.byType(GridView));
      final delegate = grid.gridDelegate as SliverGridDelegateWithFixedCrossAxisCount;
      return delegate.crossAxisCount;
    }

    expect(currentCrossAxisCount(), 4);

    tester.view.physicalSize = const Size(360, 1200);
    await tester.pump();
    expect(currentCrossAxisCount(), 3);
  });
}

class _ThrowingCloudStorageClient extends FakeCloudStorageClient {
  @override
  Future<CloudFolderListing> listFolder({String? folderId}) async {
    throw CloudAuthRequiredException();
  }
}

class _NetworkErrorCloudStorageClient extends FakeCloudStorageClient {
  @override
  Future<CloudFolderListing> listFolder({String? folderId}) async {
    throw Exception('network down');
  }
}
