import 'dart:async';
import 'dart:io';

import 'package:elinkbook/remote/opds_client.dart';
import 'package:elinkbook/remote/opds_types.dart';
import 'package:elinkbook/remote/remote_server_profile.dart';

/// 供 widget test 使用的 [OpdsClient] 假實作（比照
/// `FakeCloudStorageClient`／`FakeLibraryRepository` 命名與設計慣例）。
class FakeOpdsClient implements OpdsClient {
  FakeOpdsClient({
    this.testConnectionResult = true,
    Map<String, OpdsFeed> feeds = const {},
    Map<String, OpdsSearchTemplate> searchTemplates = const {},
    this.downloadError,
  })  : _feeds = Map.of(feeds),
        _searchTemplates = Map.of(searchTemplates);

  /// [testConnection] 的固定回傳值，測試可依情境覆寫為 `false` 模擬
  /// 連線失敗。
  bool testConnectionResult;

  /// key 為 `fetchFeed` 的 `feedUrl` 參數（`null` 代表根目錄，以
  /// `server.baseUrl` 為 key）。
  final Map<String, OpdsFeed> _feeds;

  /// key 為 OpenSearch 描述文件網址。
  final Map<String, OpdsSearchTemplate> _searchTemplates;

  /// 非 `null` 時 [fetchSearchTemplate] 拋出這個例外。
  Object? searchTemplateError;

  /// 非 `null` 時 [fetchSearchTemplate] 等待此 completer 完成再繼續。
  Completer<void>? searchTemplatePendingCompleter;

  /// 非 `null` 時 [fetchFeed] 等待此 completer 完成再回應，模擬換頁請求進行中。
  Completer<void>? fetchFeedPendingCompleter;

  /// 非 `null` 時 [fetchFeed] 記錄呼叫後拋出這個例外，模擬抓頁失敗。
  Object? fetchFeedError;

  /// 非 `null` 時 [downloadBook] 拋出這個例外，模擬下載失敗。
  Object? downloadError;

  /// 供測試控制下載完成時機（比照 `FakeBookImportService.pendingCompleter`
  /// 既有模式）：非 `null` 時 [downloadBook] 改為等待這個 completer 完成，
  /// 讓測試能在下載「進行中」時呼叫 `cancellationToken.cancel()` 並斷言
  /// 正確反應為取消而非直接成功。
  Completer<void>? downloadPendingCompleter;

  final List<String> testConnectionCalls = [];
  // 〔審查 review-plan-issue-1.md Finding 1 採納〕與 testConnectionCalls
  // 同索引對應，供 Task 8 的測試驗證「編輯模式密碼欄位留空時，測試連線
  // 是否正確沿用既有密碼」。
  final List<String?> testConnectionPasswords = [];
  final List<String?> fetchFeedCalls = [];
  // 與 fetchFeedCalls 同索引對應，供測試驗證畫面層是否依介面語言傳入後備標題
  // （epic-45-interface-i18n Issue 10）。
  final List<OpdsFallbackTitles> fetchFeedFallbackTitles = [];
  final List<String> fetchSearchTemplateCalls = [];
  final List<String> downloadBookCalls = [];
  // 〔審查 review-plan-issue-6.md Finding 2 採納〕與 downloadBookCalls
  // 同索引對應，供 remote_book_downloader_test.dart 驗證
  // downloadToTempFile() 是否正確透傳 password／cancellationToken 給
  // client.downloadBook()（比照既有 testConnectionPasswords 的記錄模式）。
  final List<String?> downloadBookPasswords = [];
  final List<OpdsDownloadCancellationToken?> downloadBookCancellationTokens = [];

  @override
  Future<bool> testConnection(RemoteServerProfile server, {String? password}) async {
    testConnectionCalls.add(server.id);
    testConnectionPasswords.add(password);
    return testConnectionResult;
  }

  @override
  Future<OpdsFeed> fetchFeed(
    RemoteServerProfile server, {
    String? password,
    String? feedUrl,
    required OpdsFallbackTitles fallbackTitles,
  }) async {
    fetchFeedCalls.add(feedUrl);
    fetchFeedFallbackTitles.add(fallbackTitles);
    final completer = fetchFeedPendingCompleter;
    if (completer != null) {
      await completer.future;
    }
    if (fetchFeedError != null) throw fetchFeedError!;
    final key = feedUrl ?? server.baseUrl;
    final feed = _feeds[key];
    if (feed == null) {
      throw StateError('FakeOpdsClient: 沒有預先設定 $key 的 OpdsFeed');
    }
    return feed;
  }

  @override
  Future<OpdsSearchTemplate> fetchSearchTemplate(
    RemoteServerProfile server, {
    String? password,
    required String descriptionUrl,
  }) async {
    fetchSearchTemplateCalls.add(descriptionUrl);
    final completer = searchTemplatePendingCompleter;
    if (completer != null) {
      await completer.future;
    }
    if (searchTemplateError != null) throw searchTemplateError!;
    final template = _searchTemplates[descriptionUrl];
    if (template == null) {
      throw StateError('FakeOpdsClient: 沒有預先設定 $descriptionUrl 的 OpdsSearchTemplate');
    }
    return template;
  }

  @override
  Future<File> downloadBook(
    RemoteServerProfile server,
    OpdsAcquisition acquisition,
    String destinationPath, {
    String? password,
    void Function(int received, int total)? onProgress,
    OpdsDownloadCancellationToken? cancellationToken,
  }) async {
    downloadBookCalls.add(acquisition.href);
    downloadBookPasswords.add(password);
    downloadBookCancellationTokens.add(cancellationToken);
    final completer = downloadPendingCompleter;
    if (completer != null) {
      await completer.future;
    }
    if (cancellationToken?.isCancelled ?? false) {
      throw StateError('下載已取消');
    }
    if (downloadError != null) throw downloadError!;
    onProgress?.call(100, 100);
    final file = File(destinationPath);
    await file.create(recursive: true);
    await file.writeAsBytes([1, 2, 3]);
    return file;
  }
}
