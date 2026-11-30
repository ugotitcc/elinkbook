import 'package:flutter/material.dart';

import '../l10n/app_localizations.dart';

/// 遠端書庫關鍵字搜尋輸入對話框。
///
/// 必須由 [StatefulWidget] 自行持有並 [dispose] [TextEditingController]，
/// 避免在外部提早 dispose 時，對話框退場動畫仍存取到已釋放的控制器。
class RemoteSearchDialog extends StatefulWidget {
  final String initialQuery;

  const RemoteSearchDialog({super.key, this.initialQuery = ''});

  /// 顯示搜尋輸入對話框；送出時回傳 trim 後的非空關鍵字，取消回傳 `null`。
  static Future<String?> show(
    BuildContext context, {
    String initialQuery = '',
  }) {
    return showDialog<String>(
      context: context,
      builder: (_) => RemoteSearchDialog(initialQuery: initialQuery),
    );
  }

  @override
  State<RemoteSearchDialog> createState() => _RemoteSearchDialogState();
}

class _RemoteSearchDialogState extends State<RemoteSearchDialog> {
  late final TextEditingController _controller;

  @override
  void initState() {
    super.initState();
    _controller = TextEditingController(text: widget.initialQuery);
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  void _submit() {
    final trimmed = _controller.text.trim();
    if (trimmed.isEmpty) return;
    Navigator.of(context).pop(trimmed);
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    return AlertDialog(
      title: Text(l10n.remoteCatalogSearchDialogTitle),
      content: TextField(
        key: const Key('remote_search_field'),
        controller: _controller,
        autofocus: true,
        textInputAction: TextInputAction.search,
        decoration: InputDecoration(hintText: l10n.remoteCatalogSearchFieldHint),
        onSubmitted: (_) => _submit(),
      ),
      actions: [
        TextButton(
          key: const Key('remote_search_cancel'),
          onPressed: () => Navigator.of(context).pop(),
          child: Text(l10n.cancel),
        ),
        TextButton(
          key: const Key('remote_search_submit'),
          onPressed: _submit,
          child: Text(l10n.remoteCatalogSearchAction),
        ),
      ],
    );
  }
}
