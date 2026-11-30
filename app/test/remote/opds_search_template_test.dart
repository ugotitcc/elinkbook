import 'package:elinkbook/remote/opds_types.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  final base = Uri.parse('http://nas:8080/calibre/opds');
  String run(String template, String keyword) =>
      OpdsSearchTemplate(template, base).expand(keyword).toString();

  group('isUsable', () {
    for (final t in [
      '/s?q={searchTerms}',
      '/s/{searchTerms?}',
      '/s?q={searchTerms}&p={startPage?}&a={atom:author?}',
    ]) {
      test('可用：$t', () => expect(OpdsSearchTemplate.isUsable(t), isTrue));
    }
    for (final t in [
      '/s',
      '/s?p={startPage?}',
      '/s?q={searchTerms}&k={apiKey}',
    ]) {
      test('不可用：$t', () => expect(OpdsSearchTemplate.isUsable(t), isFalse));
    }
  });

  group('expand', () {
    test('三種實際樣板', () {
      expect(
        run('/opds/search?q={searchTerms}', 'abc'),
        'http://nas:8080/opds/search?q=abc',
      );
      expect(
        run('/opds/search?query={searchTerms}', 'abc'),
        'http://nas:8080/opds/search?query=abc',
      );
      expect(
        run('/opds/search/{searchTerms}', 'abc'),
        'http://nas:8080/opds/search/abc',
      );
    });

    test('空白為 %20，保留字元與中文皆編碼', () {
      expect(
        run('/s/{searchTerms}', 'a b+c?d&e#f%g/h'),
        'http://nas:8080/s/a%20b%2Bc%3Fd%26e%23f%25g%2Fh',
      );
      expect(
        run('/s?q={searchTerms}', '紅樓'),
        'http://nas:8080/s?q=%E7%B4%85%E6%A8%93',
      );
    });

    test('{searchTerms?} 代入關鍵字，其他選填參數代空值', () {
      expect(
        run('/s?q={searchTerms?}&p={startPage?}', 'x'),
        'http://nas:8080/s?q=x&p=',
      );
    });

    test('相對樣板以 baseUri 解析（子路徑、無前導斜線）', () {
      expect(
        run('search?q={searchTerms}', 'x'),
        'http://nas:8080/calibre/search?q=x',
      );
    });

    test('絕對樣板不受 baseUri 影響', () {
      expect(
        run('https://other/s?q={searchTerms}', 'x'),
        'https://other/s?q=x',
      );
    });

    test('非 http/https 丟 FormatException', () {
      expect(
        () => run('ftp://nas/s?q={searchTerms}', 'x'),
        throwsFormatException,
      );
    });

    test('關鍵字含大括號時不再次代換', () {
      expect(
        run('/s?q={searchTerms}', '{searchTerms}{x}'),
        'http://nas:8080/s?q=%7BsearchTerms%7D%7Bx%7D',
      );
    });

    for (final keyword in ['.', '..']) {
      test('路徑段樣板搜「$keyword」仍在同一主機', () {
        final url = OpdsSearchTemplate(
          '/opds/search/{searchTerms}',
          base,
        ).expand(keyword);
        expect(url.authority, 'nas:8080');
      });
    }
  });

  test('OpdsFeed 的相等性納入搜尋欄位', () {
    final a = OpdsFeed(
      title: 't',
      searchTemplate: OpdsSearchTemplate('/s?q={searchTerms}', base),
    );
    final same = OpdsFeed(
      title: 't',
      searchTemplate: OpdsSearchTemplate('/s?q={searchTerms}', base),
    );
    expect(a, same);
    expect(a.hashCode, same.hashCode);
    expect(a, isNot(const OpdsFeed(title: 't')));
    expect(
      const OpdsFeed(title: 't', searchDescriptionUrl: 'http://nas/osd'),
      isNot(const OpdsFeed(title: 't')),
    );
  });
}
