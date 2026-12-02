import 'dart:math' as math;

import 'library_paging.dart';

/// 依可用寬度決定遠端書庫目錄與雲端瀏覽的格狀欄數（epic-69-opds-search Issue 3）。
///
/// 目標格寬沿用 [kLibraryLandscapeTargetCellWidth]（180 dp），讓平板或 WAVE 等
/// 寬螢幕能呈現更多欄位（例如 WAVE 直放 749 dp 為 4 欄），避免一列只有 3 張巨大
/// 封面。保底至少 3 欄，確保手機直放（約 360 dp）維持既有密度與閱讀習慣。
///
/// 不更動本機書架（`libraryGridColumns`）直放固定 3 欄的規則——書架直放 3 欄
/// 是刻意設計的分頁版面，與遠端／雲端清單瀏覽各自獨立。
///
/// [width] 應傳入 `LayoutBuilder` 提供的 `constraints.maxWidth`；[padding] 與
/// [spacing] 須與對應 `GridView` 的左右內距及欄間距一致。
int adaptiveGridColumns({
  required double width,
  double padding = 0,
  double spacing = 0,
}) {
  final cols =
      ((width - 2 * padding + spacing) /
              (kLibraryLandscapeTargetCellWidth + spacing))
          .floor();
  return math.max(3, cols);
}
