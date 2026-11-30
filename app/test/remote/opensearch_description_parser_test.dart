import 'package:elinkbook/remote/opds_types.dart';
import 'package:elinkbook/remote/opensearch_description_parser.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  final osdUri = Uri.parse('http://nas:8080/lib/osd');
  String doc(String urls) =>
      '<OpenSearchDescription xmlns="http://a9.com/-/spec/opensearch/1.1/">$urls</OpenSearchDescription>';
  const atom = 'application/atom+xml;profile=opds-catalog;kind=acquisition';

  test('樣板基準為描述文件網址', () {
    final t = parseOpenSearchDescription(
      doc('<Url type="$atom" template="search?q={searchTerms}"/>'),
      osdUri,
    );
    expect(t, OpdsSearchTemplate('search?q={searchTerms}', osdUri));
  });

  test('接受帶命名空間前綴的元素', () {
    const xml = '<os:OpenSearchDescription xmlns:os="http://a9.com/-/spec/opensearch/1.1/">'
        '<os:Url type="application/atom+xml" template="/s?q={searchTerms}"/>'
        '</os:OpenSearchDescription>';
    expect(parseOpenSearchDescription(xml, osdUri).template, '/s?q={searchTerms}');
  });

  test('略過 text/html、POST、不可用樣板，取第一個可用的', () {
    final t = parseOpenSearchDescription(
      doc(
        '<Url type="text/html" template="/html?q={searchTerms}"/>'
        '<Url type="$atom" method="POST" template="/post?q={searchTerms}"/>'
        '<Url type="$atom" template="/key?q={searchTerms}&amp;k={apiKey}"/>'
        '<Url type="$atom" method="get" template="/ok?q={searchTerms}"/>',
      ),
      osdUri,
    );
    expect(t.template, '/ok?q={searchTerms}');
  });

  test('type 大小寫不拘，method 空白視為 GET，template 去前後空白', () {
    final t = parseOpenSearchDescription(
      doc('<Url type="Application/Atom+XML" method=" " template="  /s?q={searchTerms}  "/>'),
      osdUri,
    );
    expect(t.template, '/s?q={searchTerms}');
  });

  test('沒有可用 Url 丟例外', () {
    expect(() => parseOpenSearchDescription(doc(''), osdUri), throwsException);
  });

  test('非良構 XML 丟例外', () {
    expect(() => parseOpenSearchDescription('<OpenSearchDescription>', osdUri), throwsException);
  });
}
