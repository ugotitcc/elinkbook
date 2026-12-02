import 'package:xml/xml.dart';

import '../library/book_file_format.dart';
import '../library/models/library_enums.dart';
import 'opds_types.dart';

/// 純 Dart、無網路依賴的 OPDS Atom XML 解析器（epic-30-calibre-remote-library
/// Issue 1，spec.md「OPDS 瀏覽與下載：OpdsClient」）。所有 `href`
/// （Acquisition／縮圖／導覽／分頁／搜尋描述文件）皆以 [feedUri] 為基準呼叫
/// `Uri.resolve()` 轉為絕對 URL，`review-spec.md` Important #1 已核實
/// 採納——標準 OPDS Feed 的 `href` 常為相對路徑，呼叫端拿到的 [OpdsFeed]
/// 除 [OpdsFeed.searchTemplate] 外保證不含相對路徑；`searchTemplate` 保留
/// 原始樣板（含大括號），由 [OpdsSearchTemplate.expand] 展開時再解析。
///
/// 解析失敗容錯：缺失 `<title>` 時退回呼叫端傳入的 [OpdsFallbackTitles]（依介面語言），
/// 缺失作者時 `author` 為 `null`，格式不規範的欄位跳過不拋例外——維持
/// 既有匯入流程「降級但不中斷」的一貫風格（比照
/// `book_import_service_impl.dart` 對外部詮釋資料缺失的既有處理慣例）。
/// 書目既無 `<id>` 也無 `<title>` 時的固定識別字。這是**識別字**（持久化的去重鍵），
/// 不是顯示文字：沿用舊版的值以維持既有紀錄的去重行為，不可本地化、也不可隨語言改變。
const _kUnidentifiedBookId = '未知書名';

class OpdsFeedParser {
  static const _openSearchNamespace = 'http://a9.com/-/spec/opensearch/1.1/';

  const OpdsFeedParser();

  OpdsFeed parse(
    String xmlString,
    Uri feedUri, {
    required OpdsFallbackTitles fallbackTitles,
  }) {
    final document = XmlDocument.parse(xmlString);
    final feed = document.rootElement;

    final title = _firstText(feed, 'title') ?? feedUri.toString();

    String? nextUrl;
    String? prevUrl;
    OpdsSearchTemplate? searchTemplate;
    String? searchDescriptionUrl;
    final navigationLinks = <OpdsNavigationLink>[];
    for (final link in feed.findElements('link')) {
      final rel = link.getAttribute('rel');
      final href = link.getAttribute('href');
      if (href == null) continue;
      if (rel == 'next') nextUrl = _resolve(feedUri, href);
      if (rel == 'previous' || rel == 'prev') prevUrl = _resolve(feedUri, href);
      // Calibre 等伺服器的根 OPDS feed 會把分類導覽連結直接放在
      // <feed> 根層級的 <link rel="subsection"> 裡（而非 <entry> 內）。
      if (rel == 'subsection') {
        final title = link.getAttribute('title') ?? fallbackTitles.unnamedCategory;
        navigationLinks.add(OpdsNavigationLink(
          title: title,
          href: _resolve(feedUri, href),
        ));
      }
      if (rel == 'search') {
        final trimmedHref = href.trim();
        if (trimmedHref.isEmpty) continue;
        final lowerType = (link.getAttribute('type') ?? '').trim().toLowerCase();
        if (lowerType.contains('application/opensearchdescription+xml')) {
          if (searchDescriptionUrl == null) {
            try {
              searchDescriptionUrl = _resolve(feedUri, trimmedHref);
            } on FormatException {
              // 描述文件 href 無法解析時略過，不中斷整頁 feed 解析。
            }
          }
        } else if (lowerType.isEmpty || lowerType.contains('application/atom+xml')) {
          if (searchTemplate == null && OpdsSearchTemplate.isUsable(trimmedHref)) {
            searchTemplate = OpdsSearchTemplate(trimmedHref, feedUri);
          }
        }
      }
    }

    final entries = <OpdsEntry>[];

    for (final entry in feed.findElements('entry')) {
      final entryLinks = entry.findElements('link').toList();
      final acquisitionLinks = entryLinks
          .where((l) =>
              (l.getAttribute('rel') ?? '').startsWith('http://opds-spec.org/acquisition'))
          .toList();

      if (acquisitionLinks.isNotEmpty) {
        entries.add(_parseBookEntry(entry, entryLinks, acquisitionLinks, feedUri, fallbackTitles));
        continue;
      }

      // 導覽分類連結：優先找 rel="subsection"；其次找 type 屬性含
      // kind=navigation（Calibre 分類 entry 實際採用的型別字串，見真機
      // 驗證樣本 `reviews/review-issue-5.md`）；最後才退回「第一個有
      // href、且 rel 不是已知非導覽用途」的 link——`review-issue-5-code.md`
      // Important #1 指出，原本不分 rel 一律取第一個有 href 的 link，
      // 會誤把 rel="self"／"alternate"／"search" 或縮圖連結當成導覽分類。
      const nonNavigationRels = {
        'self',
        'alternate',
        'search',
        'http://opds-spec.org/image',
        'http://opds-spec.org/image/thumbnail',
      };
      final subsectionLink =
          _firstWhereOrNull(entryLinks, (l) => l.getAttribute('rel') == 'subsection');
      final navigationTypeLink = subsectionLink ??
          _firstWhereOrNull(entryLinks,
              (l) => (l.getAttribute('type') ?? '').contains('kind=navigation'));
      final navLink = navigationTypeLink ??
          _firstWhereOrNull(
              entryLinks,
              (l) =>
                  l.getAttribute('href') != null &&
                  !nonNavigationRels.contains(l.getAttribute('rel') ?? ''));
      final navHref = navLink?.getAttribute('href');
      if (navHref != null) {
        navigationLinks.add(OpdsNavigationLink(
          title: _firstText(entry, 'title') ?? fallbackTitles.unnamedCategory,
          href: _resolve(feedUri, navHref),
        ));
      }
    }

    final totalResults = _parseOpenSearchInt(feed, 'totalResults', minValue: 0);
    final startIndex = _parseOpenSearchInt(feed, 'startIndex', minValue: 1);

    return OpdsFeed(
      title: title,
      nextUrl: nextUrl,
      prevUrl: prevUrl,
      navigationLinks: navigationLinks,
      entries: entries,
      searchTemplate: searchTemplate,
      searchDescriptionUrl: searchDescriptionUrl,
      totalResults: totalResults,
      startIndex: startIndex,
    );
  }

  /// 以 OpenSearch 1.1 命名空間網址比對（不依賴前綴）讀取非負或正整數欄位。
  int? _parseOpenSearchInt(XmlElement parent, String name, {required int minValue}) {
    final elements = parent.findElements(name, namespace: _openSearchNamespace);
    if (elements.isEmpty) return null;
    final parsed = int.tryParse(elements.first.innerText.trim());
    if (parsed == null || parsed < minValue) return null;
    return parsed;
  }

  OpdsEntry _parseBookEntry(
    XmlElement entry,
    List<XmlElement> entryLinks,
    List<XmlElement> acquisitionLinks,
    Uri feedUri,
    OpdsFallbackTitles fallbackTitles,
  ) {
    final rawTitle = _firstText(entry, 'title');
    final entryTitle = rawTitle ?? fallbackTitles.unknownBook;
    final authorElement = _firstWhereOrNull(entry.findElements('author'), (_) => true);
    final author = authorElement == null ? null : _firstText(authorElement, 'name');
    // remoteBookId 是持久化的去重鍵，不可隨介面語言（後備標題）改變：缺 id 時退回原始標題，
    // 連標題也沒有才用固定識別字。
    final remoteBookId = _firstText(entry, 'id') ?? rawTitle ?? _kUnidentifiedBookId;

    final thumbnailLink = _firstWhereOrNull(entryLinks, (l) {
      final rel = l.getAttribute('rel') ?? '';
      return rel == 'http://opds-spec.org/image' ||
          rel == 'http://opds-spec.org/image/thumbnail';
    });
    final thumbnailHref = thumbnailLink?.getAttribute('href');

    final acquisitions = acquisitionLinks
        .map((l) {
          final href = l.getAttribute('href');
          if (href == null) return null;
          final resolvedHref = _resolve(feedUri, href);
          return OpdsAcquisition(
            href: resolvedHref,
            format: _detectFormat(l.getAttribute('type'), resolvedHref),
            sizeBytes: int.tryParse(l.getAttribute('length') ?? ''),
          );
        })
        .whereType<OpdsAcquisition>()
        .toList();

    return OpdsEntry(
      remoteBookId: remoteBookId,
      title: entryTitle,
      author: author,
      thumbnailUrl: thumbnailHref == null ? null : _resolve(feedUri, thumbnailHref),
      updated: _firstText(entry, 'updated'),
      acquisitions: acquisitions,
    );
  }

  String? _firstText(XmlElement parent, String name) {
    final elements = parent.findElements(name);
    if (elements.isEmpty) return null;
    final text = elements.first.innerText.trim();
    return text.isEmpty ? null : text;
  }

  XmlElement? _firstWhereOrNull(
    Iterable<XmlElement> elements,
    bool Function(XmlElement) test,
  ) {
    for (final element in elements) {
      if (test(element)) return element;
    }
    return null;
  }

  /// **〔`review-plan-issue-1.md` Finding 4 採納〕** 部分不規範伺服器的
  /// XML `href` 屬性值可能帶有前後空白字元，`trim()` 後再交給
  /// `Uri.resolve()`，避免產生非預期的 URL 編碼或解析例外。
  String _resolve(Uri base, String href) => base.resolve(href.trim()).toString();

  /// 依 `spec.md:138`「格式過濾」規範判斷格式。epic-54 Issue 37 起改為
  /// **副檔名優先、MIME 為輔**（由 [detectBookFileFormatByNameAndMime] 統一），
  /// 避免 `text/plain` 把 `.md` 誤判為 txt；皆無法判斷才回傳 `null`
  /// （MOBI 等真正不支援的格式落在這裡）。[href] 傳入時已經過 [_resolve]
  /// 正規化為絕對 URL，用 `Uri.tryParse(href)?.path` 只取路徑部分再判斷
  /// 副檔名——不能直接對整個 URL 字串比對，OPDS 下載連結常帶簽章／權杖查詢
  /// 字串（例如 `download/1.epub?token=abc`），直接比對整串會誤判。
  BookFileFormat? _detectFormat(String? mimeType, String href) {
    final path = Uri.tryParse(href)?.path ?? href;
    return detectBookFileFormatByNameAndMime(path, mimeType);
  }
}
