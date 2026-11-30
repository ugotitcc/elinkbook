import 'package:xml/xml.dart';

import 'opds_types.dart';

/// 解析 OpenSearch 1.1 描述文件，回傳第一個可用的 Atom OPDS 搜尋樣板。
///
/// 以 [descriptionUri] 作為相對樣板的解析基準。若 XML 非良構或找不到
/// 可用的 `<Url>` 元素，拋出例外（[XmlException] 或 [FormatException]）。
OpdsSearchTemplate parseOpenSearchDescription(
  String xmlString,
  Uri descriptionUri,
) {
  final document = XmlDocument.parse(xmlString);
  final root = document.rootElement;
  for (final element in root.findElements('Url', namespace: '*')) {
    final type = (element.getAttribute('type') ?? '').trim().toLowerCase();
    if (!type.contains('application/atom+xml')) continue;
    final method = (element.getAttribute('method') ?? '').trim().toLowerCase();
    if (method.isNotEmpty && method != 'get') continue;
    final template = (element.getAttribute('template') ?? '').trim();
    if (template.isEmpty) continue;
    if (OpdsSearchTemplate.isUsable(template)) {
      return OpdsSearchTemplate(template, descriptionUri);
    }
  }
  throw const FormatException('OpenSearch 描述文件未提供可用的 Atom 搜尋樣板');
}
