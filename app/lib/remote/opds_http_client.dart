import 'dart:convert';
import 'dart:io';

import 'package:http/http.dart' as http;

import 'opds_client.dart';
import 'opds_feed_parser.dart';
import 'opds_types.dart';
import 'opensearch_description_parser.dart';
import 'remote_server_profile.dart';

/// [OpdsClient] 的真實 HTTP 實作（epic-30-calibre-remote-library
/// Issue 1，spec.md「OPDS 瀏覽與下載：OpdsClient」）。
class OpdsHttpClient implements OpdsClient {
  OpdsHttpClient({OpdsFeedParser? parser}) : _parser = parser ?? const OpdsFeedParser();

  final OpdsFeedParser _parser;

  static const _timeout = Duration(seconds: 10);

  @override
  Future<bool> testConnection(RemoteServerProfile server, {String? password}) async {
    try {
      // 只關心「能否成功取得並解析」，標題內容不會被使用，後備標題給空字串即可
      await fetchFeed(
        server,
        password: password,
        fallbackTitles: const OpdsFallbackTitles(unknownBook: '', unnamedCategory: ''),
      );
      return true;
    } catch (_) {
      return false;
    }
  }

  @override
  Future<OpdsFeed> fetchFeed(
    RemoteServerProfile server, {
    String? password,
    String? feedUrl,
    required OpdsFallbackTitles fallbackTitles,
  }) async {
    final url = feedUrl ?? server.baseUrl;
    final client = createOpdsHttpClient(server);
    try {
      final response = await client
          .get(Uri.parse(url), headers: buildOpdsAuthHeaders(server, password))
          .timeout(_timeout);
      if (response.statusCode < 200 || response.statusCode >= 300) {
        throw HttpException('OPDS 伺服器回應 ${response.statusCode}', uri: Uri.parse(url));
      }
      return _parser.parse(
        response.body,
        Uri.parse(url),
        fallbackTitles: fallbackTitles,
      );
    } finally {
      client.close();
    }
  }

  @override
  Future<OpdsSearchTemplate> fetchSearchTemplate(
    RemoteServerProfile server, {
    String? password,
    required String descriptionUrl,
  }) async {
    final uri = Uri.parse(descriptionUrl);
    if (uri.scheme != 'http' && uri.scheme != 'https') {
      throw FormatException('搜尋描述文件網址必須為 http 或 https', descriptionUrl);
    }
    final client = createOpdsHttpClient(server);
    try {
      final response = await client
          .get(uri, headers: buildOpdsAuthHeaders(server, password))
          .timeout(_timeout);
      if (response.statusCode < 200 || response.statusCode >= 300) {
        throw HttpException(
          'OPDS 搜尋描述文件回應 ${response.statusCode}',
          uri: uri,
        );
      }
      final body = utf8.decode(response.bodyBytes, allowMalformed: true);
      return parseOpenSearchDescription(body, uri);
    } finally {
      client.close();
    }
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
    final client = createOpdsHttpClient(server);
    try {
      final request = http.Request('GET', Uri.parse(acquisition.href))
        ..headers.addAll(buildOpdsAuthHeaders(server, password));
      final streamedResponse = await client.send(request).timeout(_timeout);
      if (streamedResponse.statusCode < 200 || streamedResponse.statusCode >= 300) {
        throw HttpException(
          '下載失敗，伺服器回應 ${streamedResponse.statusCode}',
          uri: Uri.parse(acquisition.href),
        );
      }
      final total = streamedResponse.contentLength ?? acquisition.sizeBytes ?? 0;
      final file = File(destinationPath);
      await file.create(recursive: true);
      final sink = file.openWrite();
      var received = 0;
      var cancelled = false;
      // 〔審查 review-plan-issue-1.md Finding 3 採納〕內層 try/finally
      // 確保 sink 在正常完成／使用者取消（break，非例外）／串流中途拋出
      // 例外（例如網路中斷 SocketException）三種情況下都會被關閉；外層
      // try/catch 專門處理「例外」這條路徑——串流寫入中途失敗時，內層
      // finally 已關閉 sink，這裡刪除殘留的不完整暫存檔後原樣重拋，避免
      // 留下孤兒檔案（spec.md「OPDS 瀏覽與下載」：「使用者取消...或下載
      // 失敗時立即清除暫存檔，不留孤兒檔案」，原設計僅涵蓋取消，未涵蓋
      // 網路中斷等真實下載失敗情境）。
      try {
        try {
          await for (final chunk in streamedResponse.stream) {
            if (cancellationToken?.isCancelled ?? false) {
              cancelled = true;
              break;
            }
            sink.add(chunk);
            received += chunk.length;
            onProgress?.call(received, total);
          }
        } finally {
          await sink.close();
        }
      } catch (_) {
        if (await file.exists()) await file.delete();
        rethrow;
      }
      if (cancelled) {
        if (await file.exists()) await file.delete();
        throw const _DownloadCancelledException();
      }
      return file;
    } finally {
      client.close();
    }
  }
}

class _DownloadCancelledException implements Exception {
  const _DownloadCancelledException();
  @override
  String toString() => '下載已取消';
}
