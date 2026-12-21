import 'package:elinkbook/l10n/app_localizations.dart';
import 'package:flutter/material.dart';

/// 書內跳轉後浮動顯示於閱讀器底部的「返回」膠囊。
///
/// 純展示元件：不直接存取閱讀器狀態，由呼叫端負責顯示條件與動作轉派。
/// E-Ink 模式以 [isEinkMode] 為單一權威來源：無陰影、無水波紋動畫、2dp
/// 高對比邊框（使用 [foregroundColor]，避免黑底黑框），且兩個觸控熱區
/// 皆不小於 56dp（一般模式 48dp）。
class ReaderJumpBackPill extends StatelessWidget {
  const ReaderJumpBackPill({
    super.key,
    required this.backCount,
    required this.onBack,
    required this.onClose,
    required this.backgroundColor,
    required this.foregroundColor,
    this.isEinkMode = false,
  });

  /// 可退回層數；大於 1 時顯示「返回 (N)」，0 或 1 時只顯示「返回」。
  final int backCount;

  /// 點擊「返回」區段時呼叫。
  final VoidCallback onBack;

  /// 點擊「×」關閉區段時呼叫。
  final VoidCallback onClose;

  /// 膠囊背景色（呼叫端在 E-Ink 模式下應傳入純色不透明色）。
  final Color backgroundColor;

  /// 文字、圖示與 E-Ink 邊框色。
  final Color foregroundColor;

  /// 是否套用 E-Ink 高對比無動畫樣式。
  final bool isEinkMode;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final minTarget = isEinkMode ? 56.0 : 48.0;
    final label = backCount > 1
        ? l10n.readerJumpBackLabelWithCount(backCount)
        : l10n.readerJumpBackLabel;
    final borderRadius = BorderRadius.circular(minTarget / 2);
    final borderColor = isEinkMode
        ? foregroundColor
        : Theme.of(context).colorScheme.outline;
    final borderWidth = isEinkMode ? 2.0 : 1.0;
    final splashFactory = isEinkMode ? NoSplash.splashFactory : null;

    return Material(
      key: const Key('reader_jump_back_pill'),
      color: backgroundColor,
      elevation: isEinkMode ? 0 : 4,
      clipBehavior: Clip.antiAlias,
      shape: RoundedRectangleBorder(
        borderRadius: borderRadius,
        side: BorderSide(color: borderColor, width: borderWidth),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Semantics(
            button: true,
            child: Tooltip(
              message: l10n.readerJumpBackTooltip,
              child: InkWell(
                key: const Key('reader_jump_back_button'),
                splashFactory: splashFactory,
                onTap: onBack,
                child: ConstrainedBox(
                  constraints: BoxConstraints(
                    minWidth: minTarget,
                    minHeight: minTarget,
                  ),
                  child: Padding(
                    padding: const EdgeInsets.only(left: 16, right: 12),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(
                          Icons.arrow_back,
                          size: 18,
                          color: foregroundColor,
                        ),
                        const SizedBox(width: 6),
                        Text(
                          label,
                          style: TextStyle(
                            color: foregroundColor,
                            fontSize: 14,
                            fontWeight: FontWeight.w500,
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ),
          Container(
            width: 1,
            height: 24,
            color: foregroundColor.withValues(alpha: isEinkMode ? 1.0 : 0.2),
          ),
          Semantics(
            button: true,
            child: Tooltip(
              message: l10n.readerJumpBackCloseTooltip,
              child: InkWell(
                key: const Key('reader_jump_back_close'),
                splashFactory: splashFactory,
                onTap: onClose,
                child: SizedBox(
                  width: minTarget,
                  height: minTarget,
                  child: Icon(
                    Icons.close,
                    size: 18,
                    color: foregroundColor,
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
