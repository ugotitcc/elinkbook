import 'package:flutter_test/flutter_test.dart';
import 'package:elinkbook/screens/adaptive_grid_columns.dart';

void main() {
  test('手機直放 width: 360 → 3 欄', () {
    expect(adaptiveGridColumns(width: 360), 3);
  });

  test('WAVE 直放 width: 749 → 4 欄', () {
    expect(adaptiveGridColumns(width: 749), 4);
  });

  test('寬螢幕 width: 1000 → 5 欄', () {
    expect(adaptiveGridColumns(width: 1000), 5);
  });

  test('極窄 width: 100 → 保底 3 欄', () {
    expect(adaptiveGridColumns(width: 100), 3);
  });

  test('WAVE 直放 width: 749 加上左右 padding: 8 仍為 4 欄', () {
    expect(adaptiveGridColumns(width: 749, padding: 8), 4);
  });
}
