# ReaderScreen 浮動「返回」膠囊（Epic 70 Issue 2）實作計畫

> **給執行計畫的 agent：** 必須使用 superpowers:subagent-driven-development（建議）或 superpowers:executing-plans 逐 Task 執行。步驟用核取方塊（`- [ ]`）追蹤。

## 目標

在 `ReaderScreen` 底部居中顯示浮動「返回」膠囊：跳轉後一鍵（或逐層）返回原閱讀位置；`×` 清空跳轉歷史並以目前位置為新起點。

## 架構

- 新增獨立的 `ReaderJumpBackPill` widget（純展示，不碰 `ReaderScreen` 狀態），負責外觀、層數文案、E-Ink 樣式與觸控熱區。
- `ReaderScreen` 只加兩個狀態（`_canGoBack`、`_historyBackCount`）與一個 handler，接 Issue 1 已完成的 `FoliateReaderView.onHistoryChanged`，並經 `_surface.foliate?.goBackHistory()`／`resetHistory()` 觸發動作。
- 版面：膠囊與底部 HUD 放進**同一個** `Positioned(bottom: 0)` 的 `Column(mainAxisSize: min)`，膠囊在上、HUD 在下；HUD 隱藏時以固定留白墊在頁尾上方。不量測 HUD 高度，不另加 `SafeArea.bottom`（body 已在 `SafeArea` 內，`reader_screen.dart:2746-2753`）。

## 技術

Flutter／Dart、`flutter_test`、`AppLocalizations`（`flutter gen-l10n`）。E-Ink 判斷的**單一來源**是呼叫端傳入的 `isEinkMode`（`ReaderScreen` 傳 `widget.isEinkMode`），膠囊不自己讀 `ElinkTokens`。

## 依據

- 規格：[design.md](../design.md) §5「Reader UI 層」、[issues.md](../issues.md)（Issue 2）。
- 前置：Issue 1 已完成（同分支 `feat/epic-70-epub-jump-back`）。已提供 `FoliateReaderView.onHistoryChanged`、`FoliateFacet.goBackHistory()`／`resetHistory()`、`FakeFoliateFacet` 記錄呼叫、`onHistoryChanged` 一定先收到一次 `(false, 0)`、`(true, 0)` 是合法組合。
- 審查：`reviews/review-design-2026-12-20.md`、`review-design-2026-12-20-round2.md`（M-2～M-5：位置、熱區、E-Ink、l10n 命名）。

## 全域限制

- 分支：沿用 `feat/epic-70-epub-jump-back`，計畫與實作同分支同 PR。不自行 push、不自行開 PR。commit 訊息不加 `Co-Authored-By`。
- 僅限 Foliate 格式；PDF 不顯示膠囊。不攔截 Android 系統返回鍵（`PopScope` 不動）。不做自動消失計時。不新增「前進」按鈕。
- 不使用 `_jumpBackDismissed`、`_ttsPanelVisible`、`_foliateKey`（這些名稱不存在或已被設計取消）。
- 所有顯示字串與無障礙標籤走 `AppLocalizations`，四份 `.arb`（`app_en`／`app_zh`／`app_zh_CN`／`app_zh_TW`）都要加。新鍵一律用前綴 `readerJumpBack*`，不與既有 `readerBackTooltip`（離開閱讀器）混淆。
- E-Ink（`isEinkMode`）：純色**不透明**背景、高對比邊框、無陰影、無動畫、按鈕最小 56dp；一般模式最小 48dp。
  - 顏色在 `ReaderScreen` 決定：`isEinkMode` 時背景取 `colorScheme.onSurface`、前景取 `colorScheme.surface`（兩者皆不透明，E-Ink 主題為純黑／純白）；非 E-Ink 才取 `_themedFabBackgroundColor`／`_themedFabIconColor`。原因：這兩個 getter 在固定版面（CBZ／FXL EPUB）一律先回傳半透明 `Colors.black54`（`reader_screen.dart:2884-2888`，判斷順序在 `isEinkMode` 之前），「固定版面＋E-Ink」會違反不透明規範。
  - 邊框：E-Ink 時用 `foregroundColor`（2dp），不用 `colorScheme.outline`。E-Ink 主題的 `outline` 是純黑，與黑底膠囊同色而看不見；用前景色才保證與背景對比。一般模式邊框用 `colorScheme.outline`（1dp）。
- 程式碼註解與文件使用正體中文。
- 測試範圍：每個 Task 只跑異動檔案的測試；完整 `flutter test` 只在最後一個 Task 跑一次。全套測試在並行負載下已知會有環境不穩（2026-12-21 實測 `+5477 -44`，失敗集中在 `pdf_reader_view_*`、`local_book_server_test` 等，單獨重跑全過；歷史追蹤見 `docs/epics.md` 序號 39 `epic-37-test-suite-flakiness`）：全套失敗時先把失敗檔單獨重跑，不要直接當成回歸。
- 提交前 `flutter analyze` 乾淨、`node tool/check_l10n_hardcoded_strings.js`（在 `app/` 執行）通過。

## Review Focus

1. **HUD 開關時不重疊**：同一個 `Column`，HUD 展開／收合時膠囊 `bottom` 必須不低於 HUD 頂端；HUD 隱藏時膠囊落在頁尾上方，不與頁尾進度字重疊（橫排頁尾 `bottom: 0`，直排頁尾在 `left: 0, bottom: 16` 並旋轉，`reader_screen.dart:2648-2665`）。直排的實際重疊只能真機確認（Task 3）。
2. **重複事件不重建**：`onHistoryChanged` 連送相同的 `(canGoBack, backCount)`（開書時的 `(false, 0)`、`silent` 流程）不得呼叫 `setState`。
3. **重新載入後不殘留**：Foliate view 每次載入完成會呼叫 `_handlePageRendered`（`:1468`），此時必須歸零兩個狀態，否則舊書的膠囊會留在新書上。
4. **卸載後的晚到事件**：`ReaderScreen` dispose 後才到的 `onHistoryChanged` 不得拋例外（`mounted` 防護）。
5. **PDF 與無 Foliate surface**：PDF 不顯示膠囊；`_surface.foliate` 為 `null` 時點擊也不得崩潰（一律用 `?.`，不用 `!`）。
6. **點 `×` 與事件的空窗**：點擊當下先把本地狀態歸零，再呼叫 `resetHistory()`；之後 JS 回傳的 `(false, 0)` 是重複事件，不得閃爍。
7. **固定版面（CBZ）**：一般模式背景取 `_themedFabBackgroundColor`（固定版面為 `Colors.black54`／前景 `Colors.white`），文字須可讀；「固定版面＋E-Ink」背景必須不透明（見全域限制），Task 2 案例 11 同時斷言。

## 檔案配置

| 檔案 | 責任 |
|---|---|
| `app/lib/screens/reader_jump_back_pill.dart`（新增） | `ReaderJumpBackPill`：外觀、層數文案、熱區、E-Ink 樣式 |
| `app/test/screens/reader_jump_back_pill_test.dart`（新增） | pill 的 widget test |
| `app/lib/l10n/app_en.arb`、`app_zh.arb`、`app_zh_CN.arb`、`app_zh_TW.arb` | 新增 4 個 `readerJumpBack*` 鍵 |
| `app/lib/l10n/app_localizations*.dart` | `flutter gen-l10n` 重新產生 |
| `app/lib/screens/reader_screen.dart` | 兩個狀態、`_handleHistoryChanged`、`_handlePageRendered` 歸零、`FoliateReaderView(onHistoryChanged:)`、底部 `Column` 版面 |
| `app/test/screens/reader_screen_jump_back_test.dart`（新增） | `ReaderScreen` 整合 widget test（另開新檔，避免擠進逾 9,000 行的 `reader_screen_test.dart`） |
| `CONTEXT.md` | 新增詞條「跳轉返回膠囊」 |
| `docs/epics/epic-70-epub-jump-back/issues.md`、`epic.md`、`docs/epics.md` | 更新狀態 |

---

### Task 1：`ReaderJumpBackPill` 與 l10n

**檔案：**
- 新增：`app/lib/screens/reader_jump_back_pill.dart`、`app/test/screens/reader_jump_back_pill_test.dart`
- 修改：四份 `app/lib/l10n/*.arb`，並重新產生 `app_localizations*.dart`

**介面（產出）：**
```dart
class ReaderJumpBackPill extends StatelessWidget {
  const ReaderJumpBackPill({
    super.key,
    required this.backCount,        // 可退回層數；> 1 時顯示「(N)」
    required this.onBack,
    required this.onClose,
    required this.backgroundColor,
    required this.foregroundColor,
    this.isEinkMode = false,
  });
}
```
Key（供測試與 Task 2 使用）：膠囊本體 `Key('reader_jump_back_pill')`、返回區 `Key('reader_jump_back_button')`、關閉區 `Key('reader_jump_back_close')`。

l10n 鍵（四份 `.arb` 各加；`app_zh_TW.arb` 與 `app_en.arb` 依檔內既有慣例決定是否附 `@key` 說明，先看相鄰鍵怎麼寫）：

| 鍵 | zh_TW | en |
|---|---|---|
| `readerJumpBackLabel` | 返回 | Back |
| `readerJumpBackLabelWithCount`（placeholder `count`，type `int`） | 返回 ({count}) | Back ({count}) |
| `readerJumpBackTooltip` | 返回跳轉前的位置 | Return to where you were |
| `readerJumpBackCloseTooltip` | 關閉並清除跳轉紀錄 | Dismiss and clear jump history |

`app_zh.arb` 與 `app_zh_CN.arb` 比照既有 zh／zh_CN 的用字（簡體字用於 `app_zh_CN`，例如「返回跳转前的位置」「关闭并清除跳转记录」）。

- [x] **步驟 1：先寫失敗的 widget test**（`reader_jump_back_pill_test.dart`，以 `MaterialApp(locale: zh_TW, localizationsDelegates: AppLocalizations.localizationsDelegates, …)` 包裝，先例見 `reader_chrome_bottom_bar_test.dart`）：
  - `backCount: 1` → 找得到文字「返回」、找不到「返回 (1)」。
  - `backCount: 2` → 找得到「返回 (2)」。
  - `backCount: 0` → 只顯示「返回」（`(true, 0)` 合法）。
  - 點 `reader_jump_back_button` → `onBack` 呼叫一次、`onClose` 零次；點 `reader_jump_back_close` → 反之。
  - 兩個點擊區的 `tester.getSize` 寬高都 ≥ 48；`isEinkMode: true` 時 ≥ 56。
  - 無障礙：`find.byTooltip('返回跳轉前的位置')` 與 `find.byTooltip('關閉並清除跳轉紀錄')` 各 1 個。
  - 一般模式與 `isEinkMode: true` 都以 `tester.widget<Material>` 或 `DecoratedBox` 取得 decoration，斷言 E-Ink 時 `boxShadow` 為空／`elevation == 0`、有 2dp 邊框、邊框色等於傳入的 `foregroundColor`（且不等於 `backgroundColor`）、背景色等於傳入的 `backgroundColor`。透明度斷言用 `color.a == 1.0`（`Color.a` 是 0.0～1.0 的 double；舊的 `alpha` 是 0～255 整數且已棄用，不要寫 `alpha == 1`）。
  - 一般模式邊框為 1dp、色取 `Theme.of(context).colorScheme.outline`。
  - 英文介面（`Locale('en')`）：`backCount: 3` 顯示「Back (3)」。
- [x] **步驟 2：確認紅燈** — `cd app && flutter test test/screens/reader_jump_back_pill_test.dart`，預期編譯失敗（類別與鍵不存在）。
- [x] **步驟 3：新增 l10n 鍵並產生程式碼** — 編輯四份 `.arb`；執行 `cd app && flutter gen-l10n`；`git status` 確認 `app_localizations*.dart` 被更新。
- [x] **步驟 4：實作 `ReaderJumpBackPill`** — 圓角膠囊（`Material` 背景取傳入的 `backgroundColor`；邊框：E-Ink 為 `foregroundColor` 2dp，一般模式為 `colorScheme.outline` 1dp；一般模式可有小幅 `elevation`，E-Ink 為 0）。E-Ink 判斷只看傳入的 `isEinkMode`。左側返回區：箭頭圖示（`Icons.arrow_back`）＋文字，`InkWell` 觸控區最小高度 48／56dp，包 `Tooltip(message: readerJumpBackTooltip)` 與 `Semantics(button: true)`；右側 `×` 區：`Icons.close`，最小 48／56dp 方形，包 `Tooltip(message: readerJumpBackCloseTooltip)`。文字與圖示色用 `foregroundColor`，不另寫死顏色。E-Ink 時不使用 `InkWell` 的水波紋動畫（`splashFactory: NoSplash.splashFactory`）。
- [x] **步驟 5：確認綠燈** — `cd app && flutter test test/screens/reader_jump_back_pill_test.dart`；`cd app && flutter analyze`；`cd app && node tool/check_l10n_hardcoded_strings.js`。
- [x] **步驟 6：Commit**
```bash
git add app/lib/screens/reader_jump_back_pill.dart app/test/screens/reader_jump_back_pill_test.dart app/lib/l10n
git commit -m "feat(reader): 新增 ReaderJumpBackPill 與跳轉返回多語系文案"
```

---

### Task 2：`ReaderScreen` 接線與版面

**檔案：**
- 修改：`app/lib/screens/reader_screen.dart`
- 新增：`app/test/screens/reader_screen_jump_back_test.dart`

**介面（消費）：** Task 1 的 `ReaderJumpBackPill`；Issue 1 的 `FoliateReaderView.onHistoryChanged`（`void Function(bool canGoBack, int backCount)?`）、`_surface.foliate?.goBackHistory()`／`resetHistory()`。
**介面（產出，皆為 `_ReaderScreenState` 私有）：**
- `bool _canGoBack = false;`、`int _historyBackCount = 0;`
- `void _handleHistoryChanged(bool canGoBack, int backCount)`
- `bool get _showJumpBack`：`detectBookFileFormat(_activeFilePath).usesFoliate && _canGoBack`
- 常數 `static const double _jumpBackFooterInset = 32;`（HUD 隱藏時，膠囊下緣到畫面底端的留白，涵蓋頁尾進度字約 20dp 加間距）、`static const double _jumpBackGap = 8;`（膠囊與 HUD 之間）。數值是初值，Task 3 真機調整。

- [x] **步驟 1：先寫失敗的 widget test**（`reader_screen_jump_back_test.dart`）。注入 fake surface：`fakeReaderFeatureDependencies(prefsManager: FakeReaderPrefsManager(), readerSurfaceFactory: (_) => surface)`，`surface = FakeReaderSurface.foliate()`（先例 `reader_screen_open_check_test.dart:219-294`）；開書與取得 `FoliateReaderView` 的方式比照 `reader_screen_test.dart:496-517`（`tester.widget<FoliateReaderView>(find.byType(FoliateReaderView))`，直接呼叫其 `onHistoryChanged!(…)`）。案例：
  1. 初始狀態找不到 `reader_jump_back_pill`。
  2. `onHistoryChanged!(true, 1)` → 顯示「返回」、找不到「返回 (1)」；再 `(true, 2)` → 顯示「返回 (2)」。
  3. 點 `reader_jump_back_button` → `surface.foliate` 的 fake 記錄到 `goBackHistory` 一次。
  4. 點 `reader_jump_back_close` → 記錄到 `resetHistory` 一次，且膠囊立刻消失（不必等 JS 事件）；之後再收到 `(false, 0)` 無異常；再收到 `(true, 1)` 膠囊重新出現。
  5. `(false, 0)` → 膠囊消失。
  6. HUD 開啟（預設）時膠囊存在，且 `tester.getRect(膠囊).bottom <= tester.getRect(find.byType(ReaderChromeBottomBar)).top`；以 `find.byTooltip('隱藏工具列')` 收合 HUD 後膠囊仍存在，且收合後的 `膠囊.bottom` 大於收合前，同時膠囊在螢幕內（`bottom <= 螢幕高度`）。
  7. 連送兩次相同的 `(true, 1)`：膠囊仍只有一個、文字仍是「返回」、不拋例外。注意：這個案例**無法直接斷言「沒有重建」**（`tester.binding.hasScheduledFrame` 屬全域狀態，會偶發脆化），去重保護由 `_handleHistoryChanged` 開頭的相等判斷提供，靠程式碼審查而非測試把關；案例只擋「重複事件造成畫面異常」。
  8. 先 `(true, 2)` 再呼叫 `foliateView.onPageRendered()`（`onPageRendered` 是非 nullable 的 `VoidCallback`，`foliate_reader_view.dart:337`，不要加 `!`）→ 膠囊消失，狀態歸零。
  9. 卸載：`pumpWidget(SizedBox())` 移除 `ReaderScreen` 後，呼叫先前取得的 `foliateView.onHistoryChanged!(true, 1)` → 不拋例外。
  10. PDF（`test/fixtures/sample.pdf`）：找不到 `reader_jump_back_pill`；取不到 `FoliateReaderView`（不適用），以「PDF 路徑不建構 pill」斷言。
  11. 固定版面（`isFixedLayout: true` 的 EPUB 或 CBZ，擇一現成寫法，先在 `reader_screen_test.dart` 搜 `isFixedLayout: true` 找先例）：
     - 一般模式：`(true, 1)` 時膠囊存在且文字找得到。
     - **固定版面＋E-Ink**（`isEinkMode: true`）：膠囊背景色 `color.a == 1.0`（不得是半透明 `Colors.black54`），且等於 `Theme.of(context).colorScheme.onSurface`。
  12. E-Ink 主題（`resolveThemeData(theme: AppTheme.light, isEinkMode: true)` 且 `ReaderScreen(isEinkMode: true)`，流式 EPUB）：膠囊存在，兩個點擊區 ≥ 56dp，背景不透明，邊框色等於前景色。
- [x] **步驟 2：確認紅燈** — `cd app && flutter test test/screens/reader_screen_jump_back_test.dart`，預期失敗。
- [x] **步驟 3：實作狀態與 handler**（`reader_screen.dart`）：
  - 新增兩個狀態與 `_handleHistoryChanged`：`if (!mounted) return; if (canGoBack == _canGoBack && backCount == _historyBackCount) return; setState(() { … })`。
  - Foliate 分支的 `FoliateReaderView(`（`:3013`）加 `onHistoryChanged: _handleHistoryChanged`；擺在同一個建構呼叫內 `onNavigationDegraded: _handleNavigationDegraded`（`:3067`）旁邊即可（兩者相隔約 54 行，非緊鄰）。PDF 分支（`:3123` 起）不加。
  - `_handlePageRendered`（`:1468`）開頭 `mounted` 檢查之後：若 `_canGoBack || _historyBackCount != 0` 則 `setState` 歸零。
- [x] **步驟 4：實作版面**（約 `:2582-2588`）：把原本 `if (format.usesFoliate && _chromeVisible) Positioned(… _buildBottomChrome(format))` 改為：
  ```dart
  if (format.usesFoliate && (_chromeVisible || _showJumpBack))
    Positioned(
      left: 0, right: 0, bottom: 0,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (_showJumpBack) Center(child: ReaderJumpBackPill(/* 參數見下方「細節決定」 */)),
          if (_showJumpBack) const SizedBox(height: _jumpBackGap),
          if (_chromeVisible) _buildBottomChrome(format)
          else const SizedBox(height: _jumpBackFooterInset - _jumpBackGap),
        ],
      ),
    ),
  ```
  細節決定：HUD 隱藏且膠囊不顯示時，不得留下任何 `Positioned`（維持改動前零影響）；`ReaderJumpBackPill` 的顏色：`widget.isEinkMode` 時 `backgroundColor: colorScheme.onSurface`、`foregroundColor: colorScheme.surface`（不透明，涵蓋固定版面＋E-Ink）；否則取 `_themedFabBackgroundColor`／`_themedFabIconColor`。`isEinkMode: widget.isEinkMode`；`onBack: () => _surface.foliate?.goBackHistory()`；`onClose`：`setState(() { _canGoBack = false; _historyBackCount = 0; }); _surface.foliate?.resetHistory();`。這個 `Positioned` 的空白區不攔截觸控（`Column`／`Center` 不吸收命中），底下 `TapZoneDetector` 照常運作。
- [x] **步驟 5：確認綠燈** — `cd app && flutter test test/screens/reader_screen_jump_back_test.dart test/screens/reader_jump_back_pill_test.dart`；再跑 `flutter test test/screens/reader_screen_test.dart test/screens/reader_chrome_bottom_bar_test.dart`（本 Task 改動了底部 HUD 的包裝，確認零回歸）；`flutter analyze`。
- [x] **步驟 6：Commit**
```bash
git add app/lib/screens/reader_screen.dart app/test/screens/reader_screen_jump_back_test.dart
git commit -m "feat(reader): ReaderScreen 顯示書內跳轉返回膠囊"
```

---

### Task 3：文件、最終驗證與真機驗證

**檔案：**
- 修改：`CONTEXT.md`、`docs/epics/epic-70-epub-jump-back/issues.md`、`epic.md`、`docs/epics.md`

- [x] **步驟 1：新增 `CONTEXT.md` 詞條「跳轉返回膠囊」**：格式比照既有「Chrome Bar」詞條（先讀該詞條）。內容：書內跳轉後出現在底部的膠囊，點「返回」退回上一個位置、點 `×` 清空跳轉歷史並以目前位置為新起點；HUD 開啟時仍顯示並位於 HUD 之上；僅 Foliate 格式；不攔截系統返回鍵。
- [x] **步驟 2：靜態檢查與全套測試** — 在 `app/` 執行：`flutter analyze`、`node tool/check_l10n_hardcoded_strings.js`、`node tool/check_integration_keys.js`（有新增 `Key` 時）、`flutter test`（只在此步跑一次）。全套若出現 PDF／`local_book_server` 等失敗，先單獨重跑該檔確認，並在 PR 描述誠實記錄「全套 N 失敗、單獨重跑結果」。
- [ ] **步驟 3：真機驗證**（由使用者執行，用 `adb install -r`，**禁用 `flutter install`**）。逐項記錄結果到 `issues.md` Issue 2：
  1. EPUB 橫排：點註腳／內部連結 → 出現膠囊「返回」→ 點返回精準回到原頁，膠囊消失。
  2. 連續點兩個註腳 → 「返回 (2)」→ 逐層退回至 0 自動消失。
  3. 目錄跳章、搜尋跳轉、進度條拖曳（HUD 開著）都看得到膠囊，位置在 HUD 之上，不重疊。
  4. 收合 HUD（保持膠囊）→ 膠囊落在頁尾進度字上方，不重疊；調整 `_jumpBackFooterInset` 至視覺合適。
  5. 直排書重做 1～4，特別確認不與旋轉的頁尾字重疊。
  6. 點 `×` 後再跳轉 → 層數從 1 起算（不含舊紀錄）。
  7. 開書、切換橫直排、旋轉螢幕、改字級後**不**出現膠囊。
  8. 開書遇到「雲端位置不同」並選保留雲端 → 不出現膠囊。
  9. E-Ink 模式（或 E-Ink 裝置）：純色、高對比邊框、無殘影動畫，兩個按鈕好按。
  10. Chrome 83 以下裝置（iReader Ocean 4 Plus）：功能可用。
  11. 系統返回鍵仍直接離開閱讀器。
- [x] **步驟 4：更新狀態** — `issues.md`：Issue 1、Issue 2 狀態與驗收結果；`epic.md` 歷程加一行；`docs/epics.md` 依該檔圖例更新 epic-70 狀態（先讀圖例，真機驗證未完成前不標完成）。
- [x] **步驟 5：Commit**
```bash
git add CONTEXT.md docs/epics/epic-70-epub-jump-back docs/epics.md
git commit -m "docs(epic-70): 新增跳轉返回膠囊詞條並更新 Issue 狀態"
```
