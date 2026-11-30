import 'dart:convert';
import 'dart:io';

import 'package:elinkbook/remote/opds_http_client.dart';
import 'package:elinkbook/remote/opds_types.dart';
import 'package:elinkbook/remote/remote_server_profile.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

void main() {
  final server = RemoteServerProfile(
    id: 's1',
    name: 'NAS',
    baseUrl: 'http://nas/opds',
    type: RemoteServerType.opds,
    username: 'admin',
    allowInsecure: false,
    createdAt: DateTime.fromMillisecondsSinceEpoch(1000),
  );
  const fallback = OpdsFallbackTitles(unknownBook: '', unnamedCategory: '');

  Future<T> withServer<T>(
    Future<T> Function() body,
    Future<http.Response> Function(http.Request) handler,
  ) =>
      http.runWithClient(body, () => MockClient(handler));

  // 刻意不帶 charset，驗證解碼不退回 Latin-1
  http.Response xml(String body) => http.Response.bytes(
        utf8.encode(body),
        200,
        headers: {'content-type': 'application/atom+xml'},
      );

  test('fetchFeed 保留兩個搜尋欄位', () async {
    final feed = await withServer(
      () => OpdsHttpClient().fetchFeed(server, fallbackTitles: fallback),
      (_) async => xml(
        '<feed xmlns="http://www.w3.org/2005/Atom"><title>t</title>'
        '<link rel="search" type="application/atom+xml" href="/s?q={searchTerms}"/>'
        '<link rel="search" type="application/opensearchdescription+xml" href="/osd"/>'
        '</feed>',
      ),
    );
    expect(feed.searchTemplate?.template, '/s?q={searchTerms}');
    expect(feed.searchDescriptionUrl, 'http://nas/osd');
  });

  test('同一實例抓第 1 → 2 → 1 頁後 nextUrl 仍保留', () async {
    const page1 = 'http://nas/opds';
    const page2 = 'http://nas/opds?page=2';
    String page(String rel, String href) =>
        '<feed xmlns="http://www.w3.org/2005/Atom"><title>t</title>'
        '<link rel="$rel" href="$href"/></feed>';

    await withServer(() async {
      final client = OpdsHttpClient();
      Future<OpdsFeed> fetch(String url) =>
          client.fetchFeed(server, feedUrl: url, fallbackTitles: fallback);
      expect((await fetch(page1)).nextUrl, page2);
      expect((await fetch(page2)).prevUrl, page1);
      expect((await fetch(page1)).nextUrl, page2);
    }, (request) async => xml(
          request.url.toString() == page1
              ? page('next', page2)
              : page('previous', page1),
        ));
  });

  group('fetchSearchTemplate', () {
    Future<OpdsSearchTemplate> call(
      Future<http.Response> Function(http.Request) handler, {
      String url = 'http://nas/osd',
    }) =>
        withServer(
          () => OpdsHttpClient().fetchSearchTemplate(
            server,
            password: 'pw',
            descriptionUrl: url,
          ),
          handler,
        );

    test('成功並帶 Basic Auth；無 charset 的中文內容正確解碼', () async {
      late http.Request sent;
      final t = await call((request) async {
        sent = request;
        return xml(
          '<OpenSearchDescription><Url type="application/atom+xml" '
          'template="/搜尋?q={searchTerms}"/></OpenSearchDescription>',
        );
      });
      expect(t.template, '/搜尋?q={searchTerms}');
      expect(t.baseUri, Uri.parse('http://nas/osd'));
      expect(
        sent.headers['Authorization'],
        'Basic ${base64Encode(utf8.encode('admin:pw'))}',
      );
    });

    test('HTTP 錯誤丟 HttpException', () async {
      await expectLater(
        call((_) async => http.Response('', 404)),
        throwsA(isA<HttpException>()),
      );
    });

    test('非 http/https 網址不發請求', () async {
      var requests = 0;
      await expectLater(
        call(
          (_) async {
            requests++;
            return http.Response('', 200);
          },
          url: 'file:///etc/osd',
        ),
        throwsFormatException,
      );
      expect(requests, 0);
    });
  });
}
