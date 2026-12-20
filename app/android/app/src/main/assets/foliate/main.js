import { makeBook } from './view.js'
import { Overlayer } from './overlayer.js'
import { compare as compareCfi } from './epubcfi.js'
import { resolveTtsSafeWindowDirection } from './tts-safe-window.js'
import {
  applyTextConversion,
  toOriginalRange,
  resolveDisplayRange,
} from './text-conversion-walker.js'
import { convertTtsSegments } from './text-conversion.js'
import {
  compensateColumnPitch,
  measureColumnPitch,
  PITCH_TOLERANCE,
} from './column-pitch.js'

const view = document.getElementById('view')

// epic-42-text-conversion Issue 2：CFI 座標保護（見
// docs/epics/epic-42-text-conversion/offset-mapping-spec.md 第 3.2
// 節；2026-09-15 依 reviews/review-plan-issue-2.md Issue C-2 修訂）。
// view.getCFI()／view.resolveCFI() 是 view.js（釘定 vendor 檔案，
// ADR 0011 禁止修改）僅有的兩個 Range↔CFI 轉換入口，main.js 自己的
// reportSelection()／buildTocEntry()／extractSegmentsForSection()，以及
// view.js 內部 #onRelocate()（算「目前閱讀位置」CFI，main.js 完全沒有
// 對應呼叫點）全部流經這兩個公開方法。在實例上直接賦值會建立一個遮蔽
// 原型方法的自有屬性（標準 JS own-property shadowing），讓上述「全部
// 呼叫點」自動套用這層轉換，不需要逐一修改各呼叫點，也不修改 view.js
// 原始碼本身。buildTocEntry()／extractSegmentsForSection() 是對
// view.book.sections[i].createDocument() 產生的獨立、從未被
// applyTextConversion() 觸碰過的新文件操作，其文字節點沒有
// _elinkOffsetMap，toOriginalRange()／resolveDisplayRange() 對它們是
// 恆等變換，這個全域攔截不會影響 TTS／目錄既有的「CFI 永遠對應原文」
// 不變量（Global Constraints）。
//
// view.resolveCFI 刻意不寫成「事後調整 anchor(doc) 的回傳值」（例如
// (doc) => adjustXxx(anchor(doc))）——anchor(doc) 內部呼叫真正的
// CFI.toRange()，其 range.setEnd() 直接用原文 offset 對目前顯示中（可能
// 已轉換、長度較短）的 live 節點呼叫瀏覽器原生 Range API，縮短詞情境下
// 會在 anchor(doc) 內部就拋出 IndexSizeError 並被其自身 try/catch 吞成
// null，事後調整完全沒有機會執行（詳見 resolveDisplayRange() 文件註解與
// 審查報告 Issue C-2）。resolveDisplayRange(doc, anchor) 把 anchor 整個
// 閉包原封不動傳進去，由它自己負責在呼叫前後做暫時文字復原。
const originalGetCFI = view.getCFI.bind(view)
view.getCFI = (index, range) => originalGetCFI(index, toOriginalRange(range))

const originalResolveCFI = view.resolveCFI.bind(view)
view.resolveCFI = (cfi) => {
  const resolved = originalResolveCFI(cfi)
  if (!resolved) return resolved
  const { index, anchor } = resolved
  return { index, anchor: (doc) => resolveDisplayRange(doc, anchor) }
}

// 直排底線位置（使用者需求，2026-09-08 /grill-with-docs）：overlayer.js 是
// readest/foliate-js 釘定版本，CLAUDE.md 明文規定不可修改，其
// Overlayer.underline() 對 vertical-rl／vertical-lr 固定把線畫在每個字元
// 框的右側（x = right - strokeWidth / 2）。使用者要求直排底線改畫在左側，
// 故在此另寫一個等效函式，僅把 x 基準從 right 換成 left，其餘邏輯
// （顏色／筆畫寬度／padding）與 Overlayer.underline() 的 vertical 分支
// 完全對稱；橫排底線不受影響，仍直接呼叫 Overlayer.underline()（見下方
// draw-annotation 監聽器）。
function drawVerticalUnderlineLeft(rects, options = {}) {
  const { color = 'red', width: strokeWidth = 2, padding = 0 } = options
  const g = document.createElementNS('http://www.w3.org/2000/svg', 'g')
  g.setAttribute('fill', color)
  for (const { left, top, height } of rects) {
    const el = document.createElementNS('http://www.w3.org/2000/svg', 'rect')
    el.setAttribute('x', left - strokeWidth / 2 - padding)
    el.setAttribute('y', top)
    el.setAttribute('height', height)
    el.setAttribute('width', strokeWidth)
    g.append(el)
  }
  return g
}

// JS→Dart 橋接透過 window.flutter_inappwebview.callHandler(...) 呼叫（見
// 下方各處呼叫），對應的 handler 由 Dart 端 foliate_epub_reader_view.dart
// 的 _onWebViewCreated() 用 InAppWebViewController.addJavaScriptHandler()
// 註冊（epic-18 Issue 10 遷移，取代原本 Kotlin 端
// WebView.addJavascriptInterface() 注入的 FoliateBridge 機制）——不是
// console.log 解析（那是 Issue 1 Spike harness 專屬手法）。

const params = new URLSearchParams(location.search)
const initialPrefs = JSON.parse(params.get('prefs') || '{}')
// 5 款內建字型的 @font-face 宣告（見 foliate_native_bridge.dart
// buildFontFaceCss()），開書當下由 Dart 端算好透過 query string 傳入，字型
// 檔案路徑固定不隨後續 applyPreferences 呼叫變動。
const fontFaceCss = params.get('fontFaceCss') || ''
// 開書起始定位（epic-17 Issue 6）：Dart 端已透過 foliate_bridge_codec.dart
// extractCfi() 驗證過格式，這裡拿到的要嘛是合法 CFI 字串，要嘛是空字串
// （缺席／舊格式／無效資料的優雅退回，見 Global Constraints），不需要
// 再自行判斷格式。
const initialCfi = params.get('initialCfi') || ''

// epic-67 Issue 5：精確定位（initialCfi）失效時的降級進度比例（0～1）。
// 缺漏或無法解析時為 NaN，降級流程會改開在書頭。
const initialProgressionParam = params.get('initialProgression')
const initialProgression =
  initialProgressionParam === null ? NaN : parseFloat(initialProgressionParam)

// epic-10-search Issue 1：索引模式旗標（ADR 0027 決策 2）。true 時
// window.getSectionCount()/window.buildSegmentsForSection() 可用，且下方
// view.addEventListener('load', ...) 內的觸控/選取/劃線手勢初始化整段跳過
// （headless webview 永遠不會有真實觸控事件，該段邏輯掛著純屬浪費，非
// 錯誤來源，見 plan-issue-1.md Global Constraints）。
const isIndexMode = params.get('mode') === 'index'
// epic-66 Issue 7：Windows WebView2 鍵盤事件轉送旗標。
const isDesktopKeys = params.get('desktopKeys') === '1'

const forwardDesktopKey = (evt) => {
  const key = evt.key
  const lower = typeof key === 'string' ? key.toLowerCase() : ''
  const isMatch = (
    key === 'ArrowLeft' ||
    key === 'ArrowRight' ||
    key === 'ArrowUp' ||
    key === 'ArrowDown' ||
    key === 'PageUp' ||
    key === 'PageDown' ||
    key === ' ' ||
    key === 'Home' ||
    key === 'End' ||
    key === 'F11' ||
    key === 'Escape' ||
    (lower === 'f' && (evt.ctrlKey || evt.metaKey))
  )
  if (!isMatch) return
  evt.preventDefault()
  if (window.flutter_inappwebview && window.flutter_inappwebview.callHandler) {
    window.flutter_inappwebview.callHandler('onDesktopKey', {
      key: evt.key,
      shiftKey: !!evt.shiftKey,
      ctrlKey: !!evt.ctrlKey,
      altKey: !!evt.altKey,
      metaKey: !!evt.metaKey,
    })
  }
}

if (isDesktopKeys) {
  window.addEventListener('keydown', forwardDesktopKey, { capture: true })
}

// 判斷一段 CSS 文字是否宣告了直排（epic-17 Issue 4，FR-06；epic-46 擴充）。
// 判準：偵測結果要跟 WebView（Chromium）實際的渲染方式一致——
// 標準屬性和 -epub-／-webkit- 前綴都有效；數值除了 vertical-rl/vertical-lr，
// Chromium 也把舊式的 tb-rl/tb 當成別名渲染成直排，所以一併涵蓋。
// -ms-writing-mode 在 Chromium 上沒有作用（書本實際呈現橫排），
// 所以刻意不認。horizontal-tb 或其他數值都視為「未宣告直排」。
// 數值結尾用 (?![\w-]) 而非 \b：\b 會讓 `tb` 誤中非法值 `tb-lr` 的前綴
// （epic-46 程式審查 M-4）。
const WRITING_MODE_DECLARATION_RE =
  /(?:^|[^-])(?:-epub-|-webkit-)?writing-mode\s*:\s*(?:vertical-(?:rl|lr)|tb(?:-rl)?)(?![\w-])/i

// CSS 註解內的宣告不算數（例如被作者註解掉的 writing-mode）。註解換成
// 一個空白而不是直接刪除，避免前後的 token 黏在一起。
function declaresVerticalWritingMode(cssText) {
  return WRITING_MODE_DECLARATION_RE.test(String(cssText).replace(/\/\*[\s\S]*?\*\//g, ' '))
}

// FR-06 偵測結果：開書前由 detectBookWritingMode() 預掃全書定案；只有
// 書本沒有 EPUB manifest 時（KF8 等）才由下方 transformTarget 延遲判讀第一個
// CSS（回退路徑），見 plans/plan-issue-1.md。
let detectedBookWritingMode = null

// 目前生效的排版方向（epic-17 Issue 8）：與 detectedBookWritingMode
// 不同，這個變數追蹤「目前實際套用」的方向（可能被使用者手動切換），
// 供劃線/備註繪製時判斷 Overlayer.highlight()/underline() 該用哪種
// options 形狀（見下方 draw-annotation 監聽器）。初始值於下方 FR-06 的
// { once: true } relocate 監聽器內、以及每次 window.applyPreferences()
// 呼叫時更新。
let currentWritingMode = 'horizontal'
// 開書時要還原的閱讀位置（CFI），一次性。
// 直排開書的流程是：先在「尚未套用直排」的版面 goTo 到儲存位置 → 第一次
// relocate 才套用偏好（切成直排並重排）。重排時 view.lastLocation 還是
// 開書當下尚未排好版的範圍，用它導覽會落在該章第一頁，所以 applyPreferences()
// 切換方向時改以這個值導覽。用於導覽後、或使用者已翻頁／跳轉即清空，之後的
// 方向切換仍用 lastLocation（保留使用者當下位置）。
let pendingInitialCfi = ''
// Issue 9：裝置旋轉/視窗尺寸變化時重新呼叫 applyPreferences() 需要知道
// 「最後一次完整套用過的偏好物件」是什麼，見下方 window.applyPreferences()
// 開頭賦值處與 openBook() 內的 ResizeObserver 註冊。初始值設為 initialPrefs，
// 涵蓋「開書當下第一次 relocate 事件觸發 applyPreferences() 之前」若恰好
// 發生一次 resize 的邊界情況（此時仍能拿到開書時傳入的完整偏好，而非
// undefined）。
let lastAppliedPrefs = initialPrefs

// epic-42-text-conversion Issue 2：目前生效的簡繁顯示轉換模式（issues.md
// Issue 2「觸發與即時切換」），比照 currentWritingMode 既有模式——模組
// 層級可變狀態，初始值來自開書當下的 initialPrefs（見上方
// buildFoliatePreferencesMap()／_buildIndexUri() 的既有查詢字串管線），
// window.applyPreferences() 每次呼叫時視 prefs.textConversion 是否存在
// 更新。
let currentTextConversion = initialPrefs.textConversion || 'original'

// 目前顯示中標記的 cfi → Dart 端不透明 id（"highlight:5"/"note:12"）對照
// 表（epic-17 Issue 8）。view.addAnnotation({value}) 的 value 欄位本身
// 必須是 view.resolveNavigation() 可解析的目標（此處固定用 cfi 字串），
// 不能直接塞 Dart 端的不透明 id 字串，故另建這份表供 show-annotation
// 事件反查，見
// docs/epics/epic-17-epub-render-migration/reviews/spike-overlayer-annotations.md
// 「已記錄的既有 API 落差」。window.setDecorations() 每次呼叫時整組
// 重建，非增量更新。
let decorationIdByCfi = new Map()

// epic-42-text-conversion Issue 2（審查修正 I-1）：window.setDecorations()
// 最後一次收到的完整清單，供簡繁模式切換後重新呼叫 window.setDecorations()
// 使用——見 window.applyPreferences() 內對 currentTextConversion 變動的
// 處理（Step 3）。
let lastDecorations = []

/**
 * epic-66 Issue 24：找出 range 內「第一欄」的結尾位置，回傳只涵蓋第一欄的 Range。
 *
 * 雙欄時 relocate 的 range 涵蓋兩欄。第一欄（先被讀到的那一欄：橫排為左欄，直排為上欄——
 * 直排雙欄是沿 y 軸上下兩欄，每欄內的行再由右向左）的文字座標落在
 * `[renderer.start, renderer.start + renderer.size / columnCount)`，之後是第二欄。
 * 逐一檢查文字節點，找出最後一個「字的起點座標仍小於第二欄起點」的字，把它當作結尾。
 *
 * 回傳 null 代表「不需要或無法切」（range 沒有跨到第二欄、找不到文字、水平 RTL 書、任何例外），
 * 呼叫端退回完整 range（現行行為）。
 */
function firstColumnRange(view, range, columnCount) {
  try {
    const renderer = view.renderer
    const start = renderer?.start
    const size = renderer?.size
    if (typeof start !== 'number' || !(size > 0) || !(columnCount > 1)) return null
    const doc = range.startContainer.ownerDocument ?? range.startContainer
    const win = doc.defaultView
    if (!win) return null
    const rootStyle = win.getComputedStyle(doc.documentElement)
    const vertical = (rootStyle.writingMode || '').startsWith('vertical')
    // 水平 RTL（阿拉伯文等）第一欄在右側，座標判斷相反，不處理，退回完整 range。
    if (!vertical && rootStyle.direction === 'rtl') return null
    const pos = (r) => (vertical ? r.top : r.left)
    const boundary = start + size / columnCount

    // range 沒有任何行落在第二欄 → 不必切（單欄頁、章節尾頁等）。
    let reachesSecond = false
    for (const r of range.getClientRects()) {
      if (pos(r) >= boundary) { reachesSecond = true; break }
    }
    if (!reachesSecond) return null

    const charPos = (node, i) => {
      const r = doc.createRange()
      r.setStart(node, i)
      r.setEnd(node, i + 1)
      const rects = r.getClientRects()
      return rects.length ? pos(rects[0]) : NaN
    }

    // 從 range 起點所在的文字節點開始走（不要從 body 開頭走，章節可能很大）。
    const walker = doc.createTreeWalker(range.commonAncestorContainer, NodeFilter.SHOW_TEXT)
    let node = range.startContainer
    if (node.nodeType !== 3) {
      node = node.childNodes[range.startOffset] ?? node
      walker.currentNode = node
      if (node.nodeType !== 3) node = walker.nextNode()
    } else {
      walker.currentNode = node
    }
    let lastNode = null
    let lastOffset = 0
    for (; node; node = walker.nextNode()) {
      if (range.comparePoint(node, 0) > 0) break // 已超過 range 結尾
      const len = node.nodeValue.length
      const from = node === range.startContainer ? range.startOffset : 0
      const to = node === range.endContainer ? range.endOffset : len
      if (to <= from) continue
      const lastPos = charPos(node, to - 1)
      if (lastPos < boundary) { lastNode = node; lastOffset = to; continue } // 整段在第一欄
      if (Number.isNaN(lastPos)) continue // 沒有版面（例如純空白）
      // 此節點跨過邊界或整個在第二欄：二分找第一個座標 >= boundary 的字。
      let lo = from
      let hi = to - 1
      while (lo < hi) {
        const mid = (lo + hi) >> 1
        if (charPos(node, mid) >= boundary) hi = mid
        else lo = mid + 1
      }
      if (lo > from) { lastNode = node; lastOffset = lo }
      break
    }
    if (!lastNode) return null
    const result = range.cloneRange()
    result.setEnd(lastNode, lastOffset)
    return result
  } catch (_) {
    return null
  }
}

/**
 * epic-66 Issue 24：流式 EPUB 的「目前章節」（relocate 回報的 tocItemId）。
 *
 * foliate 的 `TOCProgress.getProgress(index, range)` 取「range 內最後一個目錄項」。
 * 單欄時 range 是一頁，剛好；**雙欄**時 range 涵蓋兩欄，等於取第二欄才出現的標題，比使用者
 * 先讀到的那一欄多一節。規則（人類 2026-11-13，規則 B）：雙欄時把「第一欄」當成單欄的那一頁——
 * 取**第一欄範圍內最後一個目錄項**（與單欄規則一致；開書第一頁、錨點跳轉後標題在第一欄內，
 * 都會正確標到該標題）。單欄維持原行為。
 *
 * 目錄跳轉後的補欄偏差（paginator 把前一節補進第一欄）由 Dart 端 `TocJumpOverride` 處理，
 * 不在這裡。
 *
 * 任何例外或空值一律回退 `detail.tocItem`（現行判定），且**絕不拋出**：這個函式在
 * relocate 監聽器內執行，拋出會讓後面的 `onLocatorChanged` 回報中斷、進度追蹤整個凍結。
 * `section.current` 不是數字、range 為空、切不出第一欄時同樣回退。
 */
function resolveFlowableTocItemId(view, detail) {
  const fallback = detail?.tocItem?.id ?? null
  try {
    const sectionIndex = detail?.section?.current
    const columnCount = view?.renderer?.columnCount
    if (typeof sectionIndex !== 'number' || !detail.range) return fallback
    if (!(columnCount > 1)) return fallback
    const firstColumn = firstColumnRange(view, detail.range, columnCount)
    if (!firstColumn) return fallback
    const item = view.getProgressOf(sectionIndex, firstColumn)?.tocItem
    return item?.id ?? fallback
  } catch (_) {
    return fallback
  }
}

/**
 * /diagnose（2026-11-11，馬斯克寶典字級調到 80 仍與 24 幾乎一樣小）：App 只覆蓋
 * `html { font-size: N% }`，書本若把 body 釘成絕對值（`body { font-size: 16px }`），
 * body 不會跟著 html 放大，滑桿就失效。本函式量測 body 是否「跟隨 html」：
 * 暫時把 html 設為 16px／32px（inline !important 蓋過樣式表）各讀一次 body 的
 * computed 字級，兩次相同表示 body 是絕對值，改以 inline 樣式把它乘上字級倍率
 * （保留書本原本的相對大小）；會跟隨 html 的書則清除 inline，維持原行為。
 * 倍率為 1 或未設定時一律清除，等同不介入。
 */
function applyBodyFontScale(doc, prefs) {
  const body = doc?.body
  const win = doc?.defaultView
  if (!body || !win || typeof win.getComputedStyle !== 'function') return
  body.style.removeProperty('font-size')
  const scale = prefs?.fontSize
  if (typeof scale !== 'number' || scale === 1 || !(scale > 0)) return
  const root = doc.documentElement
  const oldInline = root.style.getPropertyValue('font-size')
  const oldPriority = root.style.getPropertyPriority('font-size')
  let followsRoot = true
  let basePx = 0
  try {
    root.style.setProperty('font-size', '16px', 'important')
    const atSmall = parseFloat(win.getComputedStyle(body).fontSize)
    root.style.setProperty('font-size', '32px', 'important')
    const atLarge = parseFloat(win.getComputedStyle(body).fontSize)
    followsRoot = Math.abs(atSmall - atLarge) > 0.01
    basePx = atSmall
  } finally {
    if (oldInline) root.style.setProperty('font-size', oldInline, oldPriority)
    else root.style.removeProperty('font-size')
  }
  if (!followsRoot && basePx > 0) {
    body.style.setProperty('font-size', `${basePx * scale}px`)
  }
}

/**
 * 標記不該縮排的段落（epic-65 Issue 3）：實際顯示為置中的 p，以及沒有文字的 p
 * （空白、只有 <br>、只有圖片）。縮排 CSS 以 :not([data-elink-no-indent]) 跳過它們。
 *
 * 使用者選了「文字對齊」（prefs.textAlign 有值）時，所有 p 都被 App 強制成同一種
 * 對齊，computed 值不再反映書本原貌，此時只排除沒有文字的段落（決策 4）。
 * 不排除靠右對齊。
 *
 * 縮排關閉（firstLineIndent 不是數字）時移除標記、不做 getComputedStyle 計算
 * （決策 3、Review Focus 5）。firstLineIndent === 0 仍是合法值，照常標記——
 * 0 與「關閉」的 CSS 語意不同（0 會清掉書本原有縮排）。
 *
 * doc.defaultView 為 null 或沒有 getComputedStyle 時視為「不是置中」（只排除沒有
 * 文字的段落），刻意不退回外層 window——外層 window 對子文件元素算出的值不可靠。
 */
function markNoIndentParagraphs(doc, prefs) {
  if (!doc) return
  if (typeof prefs?.firstLineIndent !== 'number') {
    // 關閉：只清理確實有標記的節點，不全量走訪、不碰 computed style
    for (const p of doc.querySelectorAll('p[data-elink-no-indent]')) {
      p.removeAttribute('data-elink-no-indent')
    }
    return
  }
  const skipCentered = !prefs.textAlign
  const win = doc.defaultView
  const canCompute = !!win && typeof win.getComputedStyle === 'function'
  // 階段一：只讀。讀寫交錯會讓每個 p 都強制同步重算樣式（layout thrashing）。
  const toAdd = []
  const toRemove = []
  for (const p of doc.querySelectorAll('p')) {
    const empty = (p.textContent || '').trim() === ''
    // 沒有文字已確定排除，不必再算 computed style
    const centered = !empty && skipCentered && canCompute &&
      (win.getComputedStyle(p).textAlign || '').includes('center')
    const exclude = empty || centered
    const marked = p.hasAttribute('data-elink-no-indent')
    if (exclude && !marked) toAdd.push(p)
    else if (!exclude && marked) toRemove.push(p)
  }
  // 階段二：批次寫入
  for (const p of toAdd) p.setAttribute('data-elink-no-indent', '')
  for (const p of toRemove) p.removeAttribute('data-elink-no-indent')
}

/**
 * 橫排：讓文字距視窗左/右緣恰為 [left]/[right] px（見 applyPreferences 的說明）。
 * Paginator 的 gap 是「容器寬」的百分比（px = g/(1-g)*size），先以視窗寬換算，
 * 再用實測容器寬修正一次（容器寬會因 max-inline-size 上限而小於視窗寬）。
 */
function applyHorizontalSideMargins(renderer, left, right) {
  const gapPx = 2 * Math.min(left, right)
  const toPercent = (size) => (100 * gapPx) / (size + gapPx)
  const hostWidth = renderer.getBoundingClientRect().width
  renderer.setAttribute('margin-left', `${2 * left - gapPx}px`)
  renderer.setAttribute('margin-right', `${2 * right - gapPx}px`)
  renderer.setAttribute('gap', `${toPercent(hostWidth)}%`)
  const containerWidth = renderer.shadowRoot?.getElementById('container')?.getBoundingClientRect().width
  if (containerWidth && Math.abs(containerWidth - hostWidth) > 0.5) {
    renderer.setAttribute('gap', `${toPercent(containerWidth)}%`)
  }
}

/**
 * 依目前偏好 [prefs] 產生要疊加在書本樣式之上的覆蓋 CSS 文字（透過
 * Paginator.setStyles() 的第二個陣列元素套用，見 Global Constraints）。
 * `publisherStyles === false` 時改用萬用選取器 `*`，讓覆蓋規則的優先度
 * 蓋過書本自己更具體的選取器（比照 Readium「忽略出版社樣式」的既有語意
 * 精神，非逐位元組相同的實作，這兩套渲染引擎本就刻意獨立，見 ADR 0011）。
 *
 * /diagnose（2026-09-17，「停用書本 CSS」沒有效果）：上面這組 selector
 * 切換只影響 font-family/font-weight/line-height/letter-spacing/
 * text-align/文字色/背景色這幾項本來就由 App 滑桿控制的屬性，從未處理
 * 書本自己宣告的 margin/padding 等版面配置屬性，導致停用開關對這類屬性
 * 完全無效（真實案例：某書 `.main { margin: 3em ...; }`，開關切換前後
 * computed margin-top 皆為 48px，見
 * app/tool/foliate_touch_harness/scenario-disable-publisher-styles.mjs）。
 * 額外加這一條 `* { margin/padding: 0 !important }` 全域重置規則，才是
 * 真正讓「停用書本 CSS」對版面配置屬性生效的關鍵；下方 paragraphSpacing
 * 仍會用更高特異度的 `p` 選取器覆蓋回使用者設定的段落間距，不受影響。
 *
 * 但 `ul`/`ol` 的項目符號/編號縮排，瀏覽器原生就是靠 `padding-left`
 * 實作（沒有獨立的「縮排」屬性）——上面那條全域 padding 重置連帶把這個
 * 瀏覽器內建外觀也清掉了，並非預期行為。額外用 `ul, ol` 專屬規則
 * 覆蓋回瀏覽器慣例縮排值，選取器特異度天生贏過上面的 `*`，不需要調整
 * 兩條規則的先後順序。
 */
function buildOverrideCss(prefs) {
  const rules = []
  const selector = prefs.publisherStyles === false
    ? '*'
    : 'body, p, div, li, span, td, th, blockquote, dd, dt, a, h1, h2, h3, h4, h5, h6'

  if (prefs.publisherStyles === false) {
    // 必須排除 <html>：Paginator 把上下左右邊界以非 important 的 inline padding
    // 寫在 <html> 上，全域 padding 重置若連它一起清掉，使用者的邊界設定會完全失效
    // （/diagnose 2026-12-02，馬斯克寶典；回歸場景同 scenario-disable-publisher-styles）。
    rules.push('*:not(html) { margin: 0 !important; padding: 0 !important; }')
    rules.push('ul, ol { padding-left: 40px !important; }')
  }

  if (prefs.writingMode === 'vertical') {
    // 註：若原書宣告 vertical-lr，覆蓋時亦統一輸出 CJK 主流之 vertical-rl !important（符合本 App 直排規劃目標）
    rules.push('html, body { writing-mode: vertical-rl !important; }')
  } else if (prefs.writingMode === 'horizontal') {
    rules.push('html, body { writing-mode: horizontal-tb !important; }')
  }
  if (prefs.fontFamily) {
    rules.push(`${selector} { font-family: '${prefs.fontFamily}' !important; }`)
  }
  // epic-68 Issue 2：標題字型。selector 含後代（h1 *）——上面主字型規則直接指定在
  // span／a 等元素上，只寫 h1–h6 會被標題內層的 <span>／<a> 蓋回主字型。
  // 順序不可調動：h1 *（0,0,1）與主字型 selector 的 span／a（0,0,1）特異度相同且都是
  // !important，由後出現者勝，所以必須排在主字型規則之後。停用書本 CSS 時主規則為
  // *（0），h1（0,0,1）自然勝出。字重不另處理，沿用 fontWeight 規則（設計 D9）。
  // 呼叫端只在標題字型「可用」時才傳值；沒傳就不輸出，標題沿用主字型規則。
  if (prefs.headingFontFamily) {
    const headingTags = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6']
    const headingSelector = headingTags.map((h) => `${h}, ${h} *`).join(', ')
    rules.push(`${headingSelector} { font-family: '${prefs.headingFontFamily}' !important; }`)
  }
  if (typeof prefs.fontSize === 'number') {
    rules.push(`html { font-size: ${prefs.fontSize * 100}% !important; }`)
  }
  if (typeof prefs.fontWeight === 'number') {
    // 換算方式與 EpubReaderView.kt applyFontWeightCascade() 一致
    // （0-1000 CSS font-weight 數值空間，Readium 倍率 1.0 對應 CSS 400）。
    const cssWeight = Math.min(1000, Math.max(1, Math.round(prefs.fontWeight * 400)))
    rules.push(`${selector} { font-weight: ${cssWeight} !important; }`)
  }
  if (typeof prefs.lineHeight === 'number') {
    // epic-18-reader-device-qa Issue 25 把行高滑桿範圍下限改為 0 後，
    // prefs.lineHeight 可能真的是 0——CSS line-height: 0 會讓每一行文字
    // 的行高坍塌為 0px，所有行完全疊在一起、無法閱讀（審查發現，
    // 2026-08-05）。下限訂為 0.8（常見可讀行高下限，含本 App 目標的
    // CJK 直排內容），比照上面 fontWeight 已有的防呆 clamp 慣例。
    const effectiveLineHeight = Math.max(0.8, prefs.lineHeight)
    // 【診斷修正，epic-18-reader-device-qa Issue 34】原本只鎖定
    // `html, body`，只設定「可被繼承的值」——書本自己的 CSS 若在 p／
    // div 等元素直接宣告 line-height（常見於 Calibre 轉檔或出版社排版
    // 樣式），直接宣告一律贏過繼承值，不論本規則加不加 !important、
    // 不論設定的數值是多少，導致滑桿設定在這類書上完全無效。改用跟
    // fontWeight／fontFamily 相同的 selector（涵蓋 p/div/span 等實際
    // 文字容器元素），比照既有慣例直接覆蓋，不再依賴繼承。已用 headless
    // Chromium 重現並驗證：舊版對「書本宣告 p{line-height:1.2}」的最小
    // 重現案例完全無效（computed 值恆為 19.2px，不論覆蓋值為 0.9 或
    // 2.0）；改用 selector 後正確覆蓋（0.9 → computed 14.4px）。
    rules.push(`${selector} { line-height: ${effectiveLineHeight} !important; }`)
  }
  if (typeof prefs.paragraphSpacing === 'number') {
    // /diagnose（2026-10-02，蘇東坡新傳直排內文下方大片留白）：不可用物理屬性
    // margin-bottom——直排（vertical-rl）下 bottom 位於「行的結尾端」，會把每一行
    // 的可用行長縮短 paragraphSpacing em（段距調到約 3em 就少約 3 個字），而真正的
    // 段落間距（直排為 left）卻沒有套用。改用邏輯屬性 margin-block-end：橫排＝bottom，
    // 直排 vertical-rl＝left。見 foliate_touch_harness/scenario-vertical-paragraph-spacing.mjs。
    rules.push(`p { margin-block-end: ${prefs.paragraphSpacing}em !important; }`)
  }
  if (typeof prefs.firstLineIndent === 'number') {
    // epic-65-reader-indent-and-colors Issue 1：首行縮排。0 是合法值——強制
    // text-indent: 0 會把書本原有的縮排清掉，因此不能用 truthy 判斷（0 會被
    // 誤判為關閉）。text-indent 是 inline 軸的起始端縮排，vertical-rl 下
    // inline 軸為垂直方向，首行自然「往下」縮，不需要依 writingMode 分支處理。
    // `!important` 讓它不受 publisherStyles（停用書本 CSS）影響。
    //
    // epic-65 Issue 3：置中與沒有文字的段落不縮排。CSS 無法判斷「實際顯示
    // 是否置中」（置中常寫在書本自己的 class），改由 markNoIndentParagraphs()
    // 在章節載入／偏好變更時以 getComputedStyle 判定並加上
    // data-elink-no-indent 屬性。被標記的 p 明確設為 0（審查 I-1）：只跳過的話
    // 會退回書本自己的 p { text-indent } 全域規則，置中段落仍會偏移，也違反
    // 「0 清掉書本縮排」的語意。未標記的 p 用 :not() 套用縮排值；選擇器特異度
    // 因此由 (0,0,1) 升為 (0,1,1)，會蓋過書本較弱的 !important 縮排（審查 M-2）。
    rules.push(`p:not([data-elink-no-indent]) { text-indent: ${prefs.firstLineIndent}em !important; }`)
    rules.push('p[data-elink-no-indent] { text-indent: 0 !important; }')
  }
  if (typeof prefs.letterSpacing === 'number') {
    // epic-28-reader-settings-enhancements Issue 1：letter-spacing 作用於
    // inline 軸方向，vertical-rl 下 inline 軸即為垂直方向，語意依然合法，
    // 橫排/直排皆套用同一份規則，不需要依 writingMode 分支處理。沿用
    // fontWeight/lineHeight 既有的廣 selector，避免書本自己直接宣告
    // letter-spacing 時覆蓋無效（比照 Issue 34 既有教訓）。
    rules.push(`${selector} { letter-spacing: ${prefs.letterSpacing}em !important; }`)
  }
  if (prefs.textAlign) {
    rules.push(`p { text-align: ${prefs.textAlign} !important; }`)
  }
  // epic-22-reader-theme-integration Issue 1：文字色沿用上面同一組廣
  // selector（涵蓋 p/div/span 等實際文字容器元素），確保書本自己在
  // 這些元素直接宣告的文字顏色也會被蓋過（與 fontWeight/lineHeight
  // 既有覆蓋邏輯一致，比照 Issue 34 的既有教訓：只設定 html/body 這種
  // 可被繼承的值，遇到書本直接宣告會完全失效）。
  if (prefs.textColor) {
    rules.push(`${selector} { color: ${prefs.textColor} !important; }`)
  }
  // 背景色刻意只套用 html/body，不用上面的廣 selector——若逐一對
  // p/div/span 等元素套用 background-color，會在包裹圖片的容器上畫出
  // 不協調的色塊（真實可見的視覺瑕疵，取捨已於 spec.md 定案）。
  if (prefs.backgroundColor) {
    rules.push(`html, body { background-color: ${prefs.backgroundColor} !important; }`)
  }
  return rules.join('\n')
}

/**
 * 移植自 EpubReaderView.kt（Readium 路徑既有邏輯，:149-151），FXL 雙頁
 * 模式的觸發判斷——ALWAYS 恆真、AUTO 依 isLandscape、NEVER 恆假。
 * 沿用該處把結果摺疊成二值（而非細緻的三態 spread 值）的既有設計，
 * 見 plan-issue-3.md「已查證的關鍵技術事實」。
 */
function isDualPageEnabled(dualPageMode, isLandscape) {
  return dualPageMode === 'always' || (dualPageMode === 'auto' && isLandscape === true)
}

/**
 * 套用完整偏好設定（開書當下的 initialPreferences，或後續 setPreferences
 * 呼叫，兩者格式相同）：pageTurnMode 對應 Paginator 的 flow 屬性（獨立於
 * CSS 覆蓋之外的設定），其餘 9 項透過 setStyles() 疊加 CSS。暴露為
 * window 全域函式供 Dart 端 InAppWebViewController.evaluateJavascript
 * 呼叫（見 foliate_epub_reader_view.dart didUpdateWidget()，偏好變動時
 * 呼叫；開書當下的初次套用改由 _buildIndexUri() 透過 query string 傳入，
 * 不經過本函式）。
 */
window.applyPreferences = function (prefs) {
  // Issue 9：每次套用偏好都同步記錄下來，供 openBook() 內的
  // ResizeObserver debounce callback 在裝置旋轉/視窗尺寸變化後，能重新
  // 呼叫本函式並拿到「使用者最後一次實際設定的完整偏好」，而不是只拿到
  // 旋轉當下手邊剛好有的局部資料。
  lastAppliedPrefs = prefs

  // epic-26-architecture-hardening Issue 11：字級/行距/段落間距/邊距/
  // 單雙欄/螢幕方向/直橫排切換全部流經這個唯一入口，任一項改變都會讓
  // SectionProgress 已記錄的密度校正資料失真，整包清空重算（FXL 書籍
  // 沒有這筆資料，clearLocationDensity() 內部為 no-op，此處無條件呼叫
  // 不需要額外判斷 isFixedLayout，見 plans/plan-issue-11.md 規劃階段
  // 查證第 3 點）。
  view.clearLocationDensity()

  // epic-42-text-conversion Issue 2：簡繁轉換閱讀中即時切換（issues.md
  // Issue 2「閱讀中即時切換」）。刻意放在下方 FXL isFixedLayout early
  // return 之前——FXL EPUB/KF8（非 CBZ）章節同樣是含真實文字的 XHTML
  // 文件，也需要套用（Global Constraints）；isIndexMode 下的 headless
  // webview 沒有實際渲染中的內容需要走訪，略過即可，全文檢索索引一律讀取
  // view.book.sections[i].createDocument() 產生的獨立未轉換文件（見
  // extractSegmentsForSection()），不受這裡影響。只在 textConversion 真的
  // 變動時才重新走訪，避免每次無關的偏好變更（字級/邊距等）都觸發一次
  // DOM 全文字節點掃描。
  //
  // 審查 Minor 修正：下方對 prefs.textConversion 用 truthy 判斷，無法
  // 區分「這次呼叫沒有帶這個欄位」與「明確想清空/取消覆寫」——目前
  // TextConversionMode 三個合法值（original/toTraditional/toSimplified）
  // 皆為非空字串，resolveTextConversion() 的 Dart 端契約也保證一定會解析
  // 出三者之一，不存在「明確清空」的情境，故此處刻意用 truthy 簡化；若
  // 未來 textConversion 開放傳入 null/undefined 代表清空覆寫，需要改成
  // `'textConversion' in prefs` 或等效的顯式存在性檢查。
  const previousTextConversion = currentTextConversion
  if (prefs.textConversion) {
    currentTextConversion = prefs.textConversion
  }
  if (!isIndexMode && prefs.textConversion && prefs.textConversion !== previousTextConversion) {
    for (const { doc } of view.renderer.getContents()) {
      applyTextConversion(doc, currentTextConversion)
    }
    // 審查修正 I-1：applyTextConversion() 只更新文字節點內容，不會通知
    // Overlayer 既有 <rect> 已經因文字重排而錯位。重新呼叫
    // window.setDecorations() 強制對每筆既有標記重新走一次
    // view.resolveCFI()（Task 2 已修復其在縮短詞情境下的座標保護），
    // 依新的 _elinkOffsetMap 重新算出正確位置並重繪，而非只呼叫
    // Overlayer.redraw() 重用舊 Range——連續兩次不同長度的模式切換下，
    // 重用舊 Range 的 offset 會被瀏覽器依「文字內容變動時既有 Range
    // 邊界點如何調整」這個規格上不夠明確的行為自動夾住，位置未必精確。
    if (lastDecorations.length > 0) {
      window.setDecorations(lastDecorations)
    }
  }

  // Epic 20 Issue 2：FXL（定樣式）書籍不套用流式（reflowable） Paginator
  // 專屬的排版參數。`foliate-fxl` 的 observedAttributes 只有
  // ['zoom', 'scale-factor', 'spread', 'flow', 'scroll-gap']，其中只有
  // flow 共通；setStyles() 對 foliate-fxl 完全不存在（呼叫會拋 TypeError）。
  // FXL 書籍本質上是圖片頁，無 reflow 概念，不需要字級/行距/邊距/CSS 覆蓋。
  if (view.isFixedLayout) {
    // FXL 分支：只保留 flow attribute（FXL 仍可能需要）與 lastAppliedPrefs 記錄，
    // 跳過所有 Paginator 專屬呼叫。
    if (prefs.pageTurnMode) {
      view.renderer.setAttribute(
        'flow',
        prefs.pageTurnMode === 'scroll' ? 'scrolled' : 'paginated',
      )
    }
    if (prefs.writingMode) {
      currentWritingMode = prefs.writingMode
    }
    // Epic 20 Issue 3：橫向雙頁模式。'both' 同時控制 foliate-fxl 的 section
    // 配對（#spread()，非 'none' 時依 page-spread-* metadata + book.dir
    // 自動配對——封面獨立顯示/RTL 頁序不受影響）與略過容器長寬比啟發式
    // （#render()，僅 'both'/'portrait' 會強制以橫向雙頁樣式渲染），對應
    // EpubReaderView.kt:784 既有的二值 Spread.ALWAYS/NEVER 摺疊設計，見
    // plan-issue-3.md「已查證的關鍵技術事實」。
    view.renderer?.setAttribute(
      'spread',
      isDualPageEnabled(prefs.dualPageMode, prefs.isLandscape) ? 'both' : 'none',
    )
    return
  }

  // 以下為流式（reflowable）書籍的既有邏輯，完全不變動。
  if (prefs.pageTurnMode) {
    view.renderer.setAttribute(
      'flow',
      prefs.pageTurnMode === 'scroll' ? 'scrolled' : 'paginated',
    )
  }
  // epic-17 Issue 8：劃線/備註繪製需要知道目前實際生效的排版方向，見
  // currentWritingMode 宣告處註解。
  // /diagnose（Epic 18 Issue 45）：切換方向後修法需要知道「這次呼叫是否
  // 真的改變了 writingMode」，故在覆蓋前先留一份舊值（見本函式最後的
  // view.goTo() 修法段落）。
  const previousWritingMode = currentWritingMode
  if (prefs.writingMode) {
    currentWritingMode = prefs.writingMode
  }
  // /diagnose（2026-07-27，ViWoods Air Reader 直排字級過小）：paginator.js
  // 的分欄上限公式是 `maxColumnCount + (vertical ? 1 : 0)`（見
  // paginator.js #beforeRender()），直排永遠比橫排多 1 欄上限。多數裝置
  // 旋轉時寬高會互換，這個 +1 差異通常不明顯；但 ViWoods Air Reader 這類
  // 「旋轉後寬度幾乎不變、只有高度大幅縮水」的裝置上，直排會用（比橫排
  // 大上許多的）高度去逼近這個上限，導致直排硬是比橫排多切出一欄，畫面
  // 塞入更多文字、視覺上判讀為「字變小」（詳見
  // docs/epics/epic-18-reader-device-qa/reviews/ 的真機除錯面板量測記錄）。
  // 讓 --_max-column-count 依目前排版方向動態設定，使直排／橫排的「有效
  // 上限」（含 paginator.js 內建 +1）永遠一致為 2 欄，不再因排版方向而
  // 不對稱。
  view.renderer.setAttribute(
    'max-column-count',
    currentWritingMode === 'vertical' ? '1' : '2',
  )
  // Issue 6：欄數（columnMode）與欄位大小（columnSize）控制。
  // 用 max-inline-size 控制分欄閾值，徹底解決 paginator.js 對直排書籍
  // max-column-count 的 +1 邏輯問題（見 plan-issue-6.md）。
  // columnMode: 'auto' | 'single' | 'double'
  // columnSize: 360~1440px，僅 auto 時有效。
  if (prefs.columnMode === 'single') {
    // 強制單欄：設定極大 inline-size 確保 ceil(hostSize / maxInlineSize) 永遠為 1
    view.renderer.setAttribute('max-inline-size', '99999px')
  } else if (prefs.columnMode === 'double') {
    // 硬限雙欄：計算 hostSize 並將 max-inline-size 設為 Math.ceil(hostSize / 2)
    // 注意：必須使用 Math.ceil 而非 Math.floor，保證 targetSize * 2 >= hostSize，
    // 避免奇數/帶小數 hostSize 算出的 targetSize 偏小導致 ceil(hostSize / targetSize) 變成 3 欄！
    const hostRect = view.renderer.getBoundingClientRect()
    const hostSize = currentWritingMode === 'vertical' ? hostRect.height : hostRect.width
    const targetSize = Math.max(360, Math.ceil(hostSize / 2))
    view.renderer.setAttribute('max-inline-size', `${targetSize}px`)
  } else {
    // 自動模式：使用使用者設定的 columnSize（預設 720px）。
    // undefined 時保留 foliate-js 內建 --_max-inline-size: 720px 預設值。
    if (typeof prefs.columnSize === 'number') {
      view.renderer.setAttribute('max-inline-size', `${prefs.columnSize}px`)
    }
  }
  // epic-18 Issue 14：上/下邊距改用獨立的 marginTop/marginBottom 欄位
  // （取代 Issue 4 引入的 pageMargins 倍率公式），且不再限制僅直排生效
  // ——橫排模式現在也依這兩個欄位動態設定，取代原本「橫排永遠固定
  // paginator.js 內建 48px」的既有限制（見 design.md「第三輪真機使用
  // 回報」項目 4）。因為兩個方向現在共用同一套邏輯，不再需要「切換
  // 排版方向時重設回 48px」這層既有的持久性補償（原本 Issue 4 的
  // if/else 分支正是為了這個補償而存在）。
  // 未設定時的預設值（32px/16px）延續 Issue 4 當初為修正直排頂端裁切
  // 問題而定的數值；marginBottom 不再依 showFooter 動態調整——Issue 7
  // 已把頁尾改為浮動疊加層，不再壓縮 WebView 可視高度，「頁尾顯示時
  // 縮小下邊距」的補償理由已不成立，此為刻意簡化。
  const marginTopPx = typeof prefs.marginTop === 'number' ? prefs.marginTop : 32
  const marginBottomPx = typeof prefs.marginBottom === 'number' ? prefs.marginBottom : 16
  view.renderer.setAttribute('margin-top', `${marginTopPx}px`)
  view.renderer.setAttribute('margin-bottom', `${marginBottomPx}px`)
  // /diagnose（2026-07-28，左右邊界設為 0 仍留有一大塊空白）：左右邊距原本
  // 透過 buildOverrideCss() 疊加 `body { padding-left/right }` 覆蓋 CSS，
  // 但 Paginator（paginator.js）自己內建的 --_margin-left/--_margin-right
  // 預設值（48px，見該檔案 #top 樣式區塊）完全沒被觸碰，兩者是各自獨立的
  // 留白來源——使用者把滑桿調到 0 只清空了自己疊加的 body padding，
  // paginator.js 內建的 48px 邊界依然存在，看起來像「留白怎麼調都調不掉」。
  // 改為直接比照 margin-top/margin-bottom 的既有作法，把值送進 Paginator
  // 原生的 margin-left/margin-right attribute（該 custom element 的
  // observedAttributes 本就含這兩項，見 paginator.js attributeChangedCallback()），
  // 徹底取代 paginator.js 內建的 48px 預設，才能讓使用者設定的值（含 0）
  // 真正生效；使用者已確認浮動按鈕（FAB）疊在內容上沒關係，不需要另外
  // 保留按鈕安全邊界。未設定時的預設值（24px）比照 ReaderSettingsSheet
  // 滑桿的既有預設常數（_defaultMarginLeft/_defaultMarginRight）。
  const marginLeftPx = typeof prefs.marginLeft === 'number' ? prefs.marginLeft : 24
  const marginRightPx = typeof prefs.marginRight === 'number' ? prefs.marginRight : 24
  // /diagnose（2026-12-02，左右邊界滑桿改成實際邊距）：橫排時 Paginator 的實際
  // 左右留白是 `margin/2 + gap/2`（gap 預設為容器寬的 7%），滑桿值只落實約一半。
  // 且 `margin` 同時是 grid 兩側軌道寬，直接放大成 2 倍在手機寬度會讓軌道超出
  // 視窗、翻頁欄距錯位。改由 `gap` 提供共同邊距、`margin` 只補左右差額，使留白
  // 恰為滑桿值。直排的左右邊距本來就等於 margin，維持原作法。
  if (currentWritingMode === 'vertical') {
    view.renderer.setAttribute('gap', '7%')
    view.renderer.setAttribute('margin-left', `${marginLeftPx}px`)
    view.renderer.setAttribute('margin-right', `${marginRightPx}px`)
  } else {
    applyHorizontalSideMargins(view.renderer, marginLeftPx, marginRightPx)
    // 多欄（雙欄）時文字外緣由外側 grid 軌道與欄寬上限共同決定，公式與單欄不同；
    // 退回原行為（保留左右不對稱的既有語意），欄數變動時 ResizeObserver 會重新套用。
    if (view.renderer.columnCount > 1) {
      view.renderer.setAttribute('gap', '7%')
      view.renderer.setAttribute('margin-left', `${marginLeftPx}px`)
      view.renderer.setAttribute('margin-right', `${marginRightPx}px`)
    }
  }
  view.renderer.setStyles([fontFaceCss, buildOverrideCss(prefs)])

  // epic-65 Issue 3：重標已載入章節的「不縮排」段落。必須在 setStyles() 之後
  // ——它是同步寫入 <style>，之後讀到的 computed text-align 才已反映最新的
  // 統一對齊覆蓋；順序顛倒時，從「統一置中」切回預設會把整本書誤判成置中。
  // FXL 已在上面提早 return，不會走到這裡；load 事件上的 FXL firstLineIndent
  // 恆為 null，只會走 markNoIndentParagraphs() 的清理分支。
  for (const { doc } of view.renderer.getContents()) {
    applyBodyFontScale(doc, prefs)
    markNoIndentParagraphs(doc, prefs)
  }

  // /diagnose（Epic 18 Issue 45，2026-08-11）：切換書寫方向後翻頁一次跳
  // 好幾頁、退出重進才恢復正常。根因：Paginator 內部決定分欄/捲動軸
  // 方向的私有欄位 this.#vertical，只有在 section「第一次載入」時才會
  // 從 getDirection(doc) 正確推導；書本已經開啟、只是切換方向的情境下，
  // 上面 setAttribute 觸發的 render() 只會自我參照 this.#vertical 目前
  // 的值，setStyles()（上一行，真正讓 CSS 翻轉的呼叫）本身也完全不會
  // 觸發任何重新推導——已用 headless Chromium 量測證實：切換完成當下，
  // 位置在沒有任何明確翻頁動作的情況下就已經跳動數頁份量（見
  // docs/epics/epic-18-reader-device-qa/reviews/bugfix-repro-issue-45.md
  // 「審查修正（Round 2）」之後的 Phase 3/4 稽核紀錄）。
  //
  // 修法：writingMode 真的改變時，呼叫 view.goTo() 導覽回目前位置。
  // Paginator.goTo() 內建的 directionChanged 偵測（paginator.js 私有
  // 方法 #goTo()，讀取 getDirection(view.document) 這個當下真實 CSS
  // 狀態，不像 render() 是自我參照）會正確判定方向已變，強制銷毀重建
  // 該 section 的 view、重新走一次 View.load() 的 getDirection() 推導
  // 路徑，修正 this.#vertical——這是 paginator.js 既有的公開行為，不是
  // 新增或修改 vendored 檔案（ADR 0011）。
  //
  // 刻意只在 writingMode 真的變動時才觸發（不是「有帶 writingMode 欄位
  // 就觸發」）：Issue 9 裝置旋轉時會重新呼叫 applyPreferences(lastAppliedPrefs)，
  // 其中通常包含未變動的 writingMode，若不排除會讓每次旋轉都多一次不必要
  // 的 view.goTo()（#goTo() 判定 directionChanged=false 時仍會有短暫的
  // opacity 0→1 淡出淡入，見 paginator.js #goTo() 該分支）。用完整 CFI
  // （而非 section index）導覽是必要的——若只給 index，#goTo() 的
  // resolvedAnchor 會退回該 section 開頭而非保留原本閱讀位置。
  if (prefs.writingMode && prefs.writingMode !== previousWritingMode) {
    // 只在真的用來導覽時才清掉：開書時可能連續呼叫兩次 applyPreferences()（相隔數毫秒），
    // 第一次若沒進到這個分支就清掉，第二次會退回開書前尚未排版的 lastLocation，落在章首。
    // 使用者尚未翻頁／跳轉前，開書位置就等於目前位置，所以保留不會誤跳。
    const cfi = pendingInitialCfi || view.lastLocation?.cfi
    pendingInitialCfi = ''
    // epic-70 Issue 1：改用不寫歷史的導覽——沒有 initialCfi 時 view.init({})
    // 已先 pushState(0)，若再呼叫 view.goTo(cfi) 會多 push 一筆，讓無閱讀記錄
    // 的直排書一開就誤顯示「返回」膠囊。resolveNavigation 失敗時回傳 undefined，
    // 需 .catch 接住 TypeError（原本 view.goTo 會吞掉例外）。
    if (cfi) view.renderer.goTo(view.resolveNavigation(cfi)).catch(console.error)
  }
}

// epic-18-reader-device-qa Issue 39：main.js 這個 ES module 執行到這裡時
// 才「真正」定義出 window.applyPreferences，覆蓋掉 AT_DOCUMENT_START 階段
// 注入的佔位 shim（見 foliate_epub_reader_view.dart 的
// _applyPreferencesQueueShimJs）。若 Dart 端在這之前已經呼叫過一次（被
// shim 接住、存進 window.__pendingApplyPreferences），這裡立刻補套用一次，
// 避免那次呼叫被靜默遺漏。
// 真函式已就緒的旗標：舊版 WebView 偶爾讓 AT_DOCUMENT_START 注入晚到，shim 會在
// 這之後才執行；shim 看到此旗標必須放棄覆蓋（見 foliate_reader_view.dart 的
// _applyPreferencesQueueShimJs，與 scenario-late-shim-overwrite.mjs）。
window.__applyPreferencesReady = true
if (window.__pendingApplyPreferences) {
  const pendingPrefs = window.__pendingApplyPreferences
  window.__pendingApplyPreferences = null
  window.applyPreferences(pendingPrefs)
}

/**
 * 換頁／跳轉全書進度比例，供 Dart 端 foliate_epub_reader_view.dart 的
 * FoliateEpubReaderView.nextPage／previousPage／jumpToProgression static
 * helper（透過 InAppWebViewController.evaluateJavascript）呼叫
 * （evaluateJavascript 只能存取掛在 window 上的函式，view 是本模組頂層
 * 作用域的 const，不會自動出現在 window 上，見 Global Constraints）。
 * view.next()/view.prev()/view.goToFraction() 為 readest/foliate-js
 * View 類別既有 API（已查證 view.js 原始碼確認存在），本函式不重新實作
 * 任何換頁邏輯，純粹是可供 evaluateJavascript 呼叫的橋接層。
 */
window.nextPage = function () {
  pendingInitialCfi = '' // 使用者已翻頁，不再還原開書位置
  view.next()
}

window.previousPage = function () {
  pendingInitialCfi = ''
  view.prev()
}

/** silent 流程中為 true，期間不回報歷史狀態，避免漏出中間態 (true, 1)。 */
let historyReportMuted = false

/** 回報書內跳轉歷史狀態給 Dart 端（epic-70-epub-jump-back）。 */
function reportHistoryChanged() {
  if (historyReportMuted) return
  const { canGoBack, index } = view.history
  window.flutter_inappwebview.callHandler('onHistoryChanged', {
    canGoBack,
    backCount: canGoBack ? index : 0,
  })
}

/** 退回上一個書內跳轉歷史位置（epic-70-epub-jump-back）。 */
window.goBackHistory = function () {
  if (view.history.canGoBack) view.history.back()
}

/**
 * 以目前位置清空歷史並重設為新的 index 0（`×` 與 silent 跳轉共用）。
 * [beforePush] 在 clear() 與 pushState() 之間執行（供 silent 流程解除靜音）。
 */
function rebaseHistory(beforePush) {
  const cfi = view.lastLocation?.cfi
  if (!cfi) {
    beforePush?.()
    return
  }
  view.history.clear()
  beforePush?.()
  view.history.pushState(cfi)
}

window.resetHistory = () => rebaseHistory()

/**
 * 包住一段跳轉：silent 時全程靜音，結束後重設歷史，對外只看到 (false, 0)。
 * 注意：不支援重入。兩個 silent 跳轉同時進行時，第一個結束就會解除靜音，
 * 第二個跳轉的中間態可能漏出一次 (true, 1)（最終狀態仍是 (false, 0)）。
 * 目前唯一的呼叫端（雲端位置保留後的跳轉）不會重入；若日後新增呼叫端，
 * 須改為計數器。
 */
async function runJump(silent, jump) {
  if (!silent) return jump()
  historyReportMuted = true
  try {
    return await jump()
  } finally {
    rebaseHistory(() => { historyReportMuted = false })
  }
}

window.jumpToFraction = async function (fraction, { silent } = {}) {
  pendingInitialCfi = ''
  await runJump(silent, () => view.goToFraction(fraction))
}

/**
 * epic-67 Issue 5：解析 CFI 並驗證章節索引在有效範圍內。
 *
 * 不能只靠 view.goTo()／view.resolveNavigation() 判斷失敗（實測）：章節索引
 * 超界時 resolveNavigation 回傳 {index:-1} 看似成功，開書會卡死、跳轉則位置
 * 不動；格式損壞時回傳 undefined。章節存在但元素路徑不存在時，Foliate 會自行
 * 落在該章節，那不是失敗。
 * 回傳可交給 renderer.goTo() 的物件；無效時回傳 null。
 */
function resolveValidatedCfi(cfi) {
  let resolved
  try {
    resolved = view.resolveNavigation(cfi)
  } catch (_) {
    return null
  }
  if (!resolved || !Number.isInteger(resolved.index)) return null
  const sectionCount = view.book?.sections?.length ?? 0
  if (resolved.index < 0 || resolved.index >= sectionCount) return null
  return resolved
}

/** 跳到全書進度比例（夾限 0～1）；比例無效或跳轉失敗回傳 false，不拋例外。 */
async function goToFractionSafely(fraction) {
  if (!Number.isFinite(fraction)) return false
  try {
    await view.goToFraction(Math.min(1, Math.max(0, fraction)))
    return true
  } catch (_) {
    return false
  }
}

/** 通知 Dart 端「精確定位失敗，已降級」。reason：'readingPosition' | 'annotation'。 */
function reportNavigationDegraded(reason) {
  window.flutter_inappwebview.callHandler('onNavigationDegraded', reason)
}

/**
 * 開書定位：有 initialCfi 時先驗證再跳轉；失敗（無效、超界、跳轉拋例外）改用
 * initialProgression，連比例也無效就開在書頭，並回報降級。沒有 initialCfi 時
 * 與修正前完全相同。
 */
async function openAtInitialLocation() {
  if (!initialCfi) {
    await view.init({})
    return
  }
  const resolved = resolveValidatedCfi(initialCfi)
  if (resolved) {
    // 必須在 goTo 之前設定：第一次 relocate（觸發 applyPreferences）在 goTo 途中就會發生。
    pendingInitialCfi = initialCfi
    try {
      await view.renderer.goTo(resolved)
      view.history.pushState(initialCfi)
      return
    } catch (_) {
      pendingInitialCfi = ''
      // 落到下方降級流程
    }
  }
  if (!(await goToFractionSafely(initialProgression))) {
    await view.init({})
  }
  reportNavigationDegraded('readingPosition')
}

/**
 * 跳轉到指定 CFI（epic-17 Issue 6）。[cfi] 已由 Dart 端
 * foliate_bridge_codec.dart extractCfi() 驗證過格式（新格式定位 JSON 才會
 * 呼叫到這裡，舊格式/無效 JSON 在 Dart 端
 * FoliateEpubReaderView.jumpToLocator() static helper 就已被過濾掉，見
 * foliate_epub_reader_view.dart），本函式不需要再自行解析 JSON 或判斷
 * 格式。epic-67 Issue 5：第二參數為降級用的概略進度比例，可為 null。
 */
window.jumpToLocator = async function (cfi, fallbackProgression, { silent } = {}) {
  pendingInitialCfi = ''
  await runJump(silent, async () => {
    const resolved = resolveValidatedCfi(cfi)
    if (resolved) {
      // view.goTo 內部吞掉例外，失敗時回傳 undefined；成功時回傳已解析的目標物件。
      const result = await view.goTo(cfi)
      if (result) return
    }
    await goToFractionSafely(fallbackProgression)
    reportNavigationDegraded('annotation')
  })
}

/**
 * 把目前應顯示的完整標記清單一次性套用（epic-17 Issue 8，比照既有
 * window.applyPreferences「整組送出」慣例，非增量 diff）：先移除全部
 * 既有標記，再逐筆呼叫 view.addAnnotation() 重新加入。[decorations] 為
 * foliate_bridge_codec.dart buildDecorationEntries() 產生的
 * [{id, cfi, color, isUnderline}, ...] 陣列，由 Dart 端
 * FoliateEpubReaderView.setDecorations() static helper（透過
 * InAppWebViewController.evaluateJavascript）呼叫。
 * 實際繪製邏輯在下方 draw-annotation 監聽器（本函式只負責告知 view
 * 「這些位置需要標記」，繪製視覺樣式的決定權交給監聽器，因為 draw
 * callback 只有透過 view.addAnnotation() 觸發的 draw-annotation 事件才
 * 拿得到，見 view.js addAnnotation() 原始碼）。
 */
/**
 * 【已知限制，審查修正記錄於此】重複 CFI 的最後寫入覆蓋前者：
 * decorationIdByCfi（本身是 Map，key 唯一）與 Overlayer 內部的
 * annotation map（同樣以 value/CFI 當 key，見 overlayer.js `add()`：
 * `if (this.#map.has(key)) this.remove(key)`）皆以 CFI 為 key，若
 * [decorations] 中兩筆不同標記剛好指向完全相同的 CFI（例如對完全相同的
 * 選取範圍先後建立兩種不同顏色的劃線——極端邊界情況，spike 報告
 * spike-overlayer-annotations.md「已記錄的既有 API 落差」已明確記錄
 * 「Overlayer 以 annotation.value 當 Map key，必須唯一」這項前提假設，
 * 但未實測重複 key 情境），後面那筆會在兩個 Map 中都覆蓋前者：前者的
 * 視覺標記會消失、點擊該位置只會命中後者的 id。目前不主動去重/警告，
 * 依賴 Dart 端每筆標記的 CFI 天然互不相同（不同段落/選取範圍產生不同
 * CFI）這個假設；`foliate_bridge_codec.dart buildDecorationEntries()`
 * （Dart 端）本身不對重複 CFI 做任何處理，原樣保留全部項目，去重/
 * 覆蓋行為完全發生在這裡（JS 端 Map 語意）。
 */
window.setDecorations = function (decorations) {
  // epic-42-text-conversion Issue 2（審查修正 I-1）：記錄最後一次收到的
  // 完整清單，供簡繁模式切換後重新呼叫本函式使用。
  lastDecorations = decorations
  for (const cfi of decorationIdByCfi.keys()) {
    view.deleteAnnotation({ value: cfi })
  }
  decorationIdByCfi = new Map()
  for (const { id, cfi, color, isUnderline } of decorations) {
    decorationIdByCfi.set(cfi, id)
    view.addAnnotation({ value: cfi, color, isUnderline })
  }
}

/**
 * 朗讀高亮（epic-34-tts-readalong Issue 3，ADR 0026「TTS 朗讀高亮採暫態
 * UI 狀態，不寫入 highlights/notes 資料表」）：使用 view.js 既有但本應用
 * 程式劃線/備註功能（window.setDecorations()，見上方）目前未使用到的
 * `foliate-note:` 前綴（NOTE_PREFIX，見 view.js 第 8、410-427 行），組成
 * annotation value，讓 Overlayer 內部 Map 的 key（"foliate-note:" + cfi）
 * 天然與劃線/備註直接以裸 cfi 當 key 的既有 key 空間分開——同一句子若剛好
 * 也被使用者手動劃線，兩者互不覆蓋、互不干擾（view.js addAnnotation()
 * 對於帶 NOTE_PREFIX 的 value，仍會 resolveNavigation() 去掉前綴後的 cfi
 * 算出 Range，並透過既有 draw-annotation 事件把繪製決定權交還給下方監聽器，
 * 與劃線/備註走的是同一段程式碼路徑，只是 Map key 不同——不需要修改任何
 * vendored 檔案）。全程只有一個 TTS 高亮存在，故 currentTtsAnnotationValue
 * 直接記錄「目前這個」的完整 prefixed value，供 clearTtsHighlight() 精確
 * 刪除；show 新的之前先刪除舊的，呼叫端不需要自行先呼叫 clear 再呼叫 show。
 */
const TTS_HIGHLIGHT_COLOR = 'rgba(251, 146, 60, 0.45)'
// epic-34-tts-readalong Issue 8：E-Ink 高對比模式的朗讀高亮改用高對比純
// 色——半透明橙色（TTS_HIGHLIGHT_COLOR）在低對比度 E-Ink 螢幕上容易被
// 灰階轉換抹平成幾乎看不見的淡灰色。本專案目前對朗讀高亮沒有任何漸變/
// 淡入淡出動畫（overlayer.js 的 Overlayer.highlight() 純粹同步建立 SVG
// 元素，沒有 CSS transition），故「E-Ink 模式停用漸變動畫」這項需求落地
// 後只剩「改用靜態高對比色」這一半有實際程式碼；「非 E-Ink 模式維持既有
// 動畫效果」在沒有既有動畫的前提下等同維持現狀，不需要另外實作。
const TTS_HIGHLIGHT_COLOR_EINK = 'rgba(0, 0, 0, 0.75)'
let currentTtsAnnotationValue = null

window.showTtsHighlight = function (cfi, vertical, einkMode) {
  if (currentTtsAnnotationValue) {
    view.deleteAnnotation({ value: currentTtsAnnotationValue })
  }
  currentTtsAnnotationValue = 'foliate-note:' + cfi
  view.addAnnotation({
    value: currentTtsAnnotationValue,
    color: einkMode ? TTS_HIGHLIGHT_COLOR_EINK : TTS_HIGHLIGHT_COLOR,
    isUnderline: false,
    vertical,
  })
}

window.clearTtsHighlight = function () {
  if (!currentTtsAnnotationValue) return
  view.deleteAnnotation({ value: currentTtsAnnotationValue })
  currentTtsAnnotationValue = null
}

/**
 * 搜尋跳轉暫態高亮（epic-10-search Issue 5，spec.md §6）。
 *
 * 【規劃階段查證，推翻原計畫「自訂顏色/直排橫排/E-Ink 樣式」設計】
 * foliate-search: 不是本工單自訂、尚未使用的保留前綴，而是 view.js
 * （釘定 vendored 檔案）自己既有的 SEARCH_PREFIX 常數：
 * addAnnotation() 對這個前綴的處理是無條件呼叫
 * overlayer.add(value, range, Overlayer.outline)，**不帶任何 options、
 * 也不發送 draw-annotation 事件**，與 foliate-note:（TTS 朗讀高亮，會
 * 發送 draw-annotation 事件把繪製決定權交還給下方監聽器）完全不同，
 * 因此無法從這裡客製化顏色/直排橫排/E-Ink 樣式——Overlayer.outline()
 * 在沒有收到 options 時的預設值固定是紅色、3px 外框（overlayer.js
 * Overlayer.outline() 原始碼），這是 view.js 內建、無法客製化的樣式。
 *
 * 改用 foliate-note:（TTS 既有 key 空間）或裸 cfi（劃線/備註既有 key
 * 空間）雖然可以透過 draw-annotation 事件客製化樣式，但會與 TTS 播放
 * 狀態或使用者真實劃線/備註資料共用同一個 key，彼此的 show/clear 呼叫
 * 會互相覆蓋（spec.md §6 明文要求要避免這種汙染）；修改 view.js 本身
 * 讓 SEARCH_PREFIX 也發送 draw-annotation 事件則違反 ADR 0011「不修改
 * 任何 vendored 檔案」。三者相比，直接沿用 foliate-search: 既有的固定
 * 紅色外框樣式是風險最低的選擇——**已知且接受的代價**：Foliate 端暫態
 * 高亮固定為紅色外框、不隨 E-Ink 模式或直排/橫排調整，與 PDF 端可自訂
 * 的綠色填色樣式不一致，見本計畫 Global Constraints 完整說明。
 */
let currentSearchHighlightValue = null

window.showSearchHighlight = function (cfi) {
  if (currentSearchHighlightValue) {
    view.deleteAnnotation({ value: currentSearchHighlightValue })
  }
  currentSearchHighlightValue = 'foliate-search:' + cfi
  view.addAnnotation({ value: currentSearchHighlightValue })
}

window.clearSearchHighlight = function () {
  if (!currentSearchHighlightValue) return
  view.deleteAnnotation({ value: currentSearchHighlightValue })
  currentSearchHighlightValue = null
}

/**
 * 依「畫面目前可視位置」cfi 反查對應或緊隨其後的第一個朗讀段索引
 * （epic-34-tts-readalong Issue 4，2026-08-27 Issue 3 真機驗收追加範圍：
 * 首次播放與手動導覽後恢復播放皆須從畫面目前位置開始，見 issues.md
 * Issue 4「來源」欄位）。[segmentCfis] 為 Dart 端目前持有、已依文件順序
 * 排序的朗讀段 cfi 陣列（[window.buildTtsSegments()] 既有輸出順序），
 * 本函式直接重用 epubcfi.js 既有匯出的 compareCfi()（CFI 排序比較），不
 * 重新實作 CFI 解析/排序邏輯（未修改 epubcfi.js 本身，符合 ADR 0011）。
 *
 * 找不到「cfi 大於等於 visibleCfi」的段落時（使用者目前位置已在本章節
 * 最後一段之後），回傳最後一段索引，而非固定回傳 0 或 -1；[segmentCfis]
 * 為空陣列時回傳 -1（呼叫端 Dart 端不應該在段落清單為空時呼叫本函式，
 * 這裡僅作防禦，Dart 端靜態 helper 收到 -1 時會自行 clamp 回 0）。
 */
window.lookupTtsSegmentIndex = function (visibleCfi, segmentCfis) {
  try {
    let index = -1
    if (segmentCfis.length > 0) {
      index = segmentCfis.findIndex((cfi) => compareCfi(cfi, visibleCfi) >= 0)
      if (index === -1) index = segmentCfis.length - 1
    }
    window.flutter_inappwebview.callHandler('onTtsSegmentIndexReady', index)
  } catch (e) {
    window.flutter_inappwebview.callHandler('onTtsSegmentIndexReady', -1)
  }
}

/**
 * 主動清除目前的原生文字選取狀態（epic-25 Issue 3）：使用者點擊
 * AnnotationToolbar 的關閉按鈕後，Dart 端會清空 _currentSelection 讓工具列
 * 消失，但 WebView 原生選取（藍色反白＋拖曳控點）是瀏覽器自己的視覺層，
 * 不受 Dart state 影響，若不主動清除，畫面會殘留「工具列已消失、但文字
 * 仍反白」的不一致體驗。逐一走訪目前所有已載入內容（雙頁模式下可能同時
 * 有兩個 iframe），清空各自的選取——呼叫 removeAllRanges() 會自然觸發
 * selectionchange，讓既有 reportSelection()（見上方 view.addEventListener
 * ('load', ...) hook）回報 onSelectionCleared 給 Dart 端，不需要額外手動
 * 呼叫 callback，也不會與 Dart 端已經呼叫過的 _handleSelectionCleared()
 * 衝突（該方法本身是 idempotent，重複呼叫只是把已經是 null 的欄位再設一次
 * null）。
 */
window.clearSelection = function () {
  for (const { doc } of view.renderer.getContents()) {
    doc.getSelection()?.removeAllRanges()
  }
}

/**
 * 暫時收起選取（查字典面板開啟期間）：WebView 的選字拉桿（水滴）是系統
 * 另外畫的視窗，浮在 Flutter 畫面最上層，字典面板蓋不住。面板開啟時先
 * 把各 doc 的選取範圍存起來再清掉；面板關閉後由 restoreSelection() 還原。
 * suspended 旗標讓 reportSelection() 在這段期間忽略 selectionchange，
 * 否則 Dart 端會收到 onSelectionCleared 而把工具列一起關掉。
 */
let selectionSuspended = false
let suspendedSelections = []
window.suspendSelection = function () {
  if (selectionSuspended) return
  selectionSuspended = true
  suspendedSelections = []
  for (const { doc } of view.renderer.getContents()) {
    const sel = doc.getSelection()
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) continue
    suspendedSelections.push({
      doc,
      ranges: Array.from({ length: sel.rangeCount }, (_, i) => sel.getRangeAt(i).cloneRange()),
    })
    sel.removeAllRanges()
  }
}

/** 還原 suspendSelection() 存下的選取範圍；先放開旗標，讓還原觸發的
 * selectionchange 正常回報給 Dart 端。 */
window.restoreSelection = function () {
  if (!selectionSuspended) return
  selectionSuspended = false
  const saved = suspendedSelections
  suspendedSelections = []
  for (const { doc, ranges } of saved) {
    const sel = doc.getSelection()
    if (!sel) continue
    sel.removeAllRanges()
    for (const r of ranges) sel.addRange(r)
  }
}


/**
 * 遞迴解析單一目錄節點：透過 view.book.resolveHref() 取得 {index, anchor}，
 * 載入該 section 的文件（book.sections[index].createDocument()，獨立於
 * 目前實際顯示中的頁面，不影響閱讀畫面）後計算對應 CFI；href 無法解析、
 * 缺少頁內錨點（anchor(doc) 回傳非 Node 值，例如純章節起點連結）、或文件
 * 載入失敗時，退回 section 層級的 base CFI（view.getCFI(index, undefined)，
 * 不含頁內錨點精度，比照 view.js getCFI() 既有的 baseCFI 退路，仍可跳轉
 * 到正確章節，見 Global Constraints）。
 */
async function buildTocEntry(item) {
  const resolved = item.href ? view.book.resolveHref(item.href) : null
  let cfi = null
  let index = null
  let fraction = null
  if (resolved && resolved.index >= 0) {
    index = resolved.index
    try {
      const doc = await view.book.sections[index].createDocument()
      const frag = resolved.anchor(doc)
      let range
      if (frag instanceof Range) {
        range = frag
      } else if (frag && frag.nodeType) {
        range = doc.createRange()
        range.selectNodeContents(frag)
      }
      cfi = view.getCFI(index, range)
    } catch (e) {
      cfi = view.getCFI(index, undefined)
    }
    if (cfi) {
      const progress = await view.getCFIProgress(cfi)
      fraction = progress?.fraction ?? null
    }
  }
  const children = []
  for (const sub of item.subitems ?? []) {
    children.push(await buildTocEntry(sub))
  }
  return {
    title: item.label ?? '',
    locatorJson: cfi
      ? JSON.stringify({ cfi, index, fraction })
      : '',
    progression: fraction,
    // epic-54 Issue 20：foliate TOCProgress.assignIDs 指派的唯一整數 id
    //（DFS 前序、從 0 起；0 為合法值，故用 ?? 不用 ||），供 Dart 端與
    // relocate 回報的 tocItem.id 直接比對。
    tocId: item.id ?? null,
    children,
  }
}

/**
 * 讀取全書目錄（epic-17 Issue 6），供 Dart 端
 * FoliateEpubReaderView.loadTableOfContents() static helper（透過
 * InAppWebViewController.evaluateJavascript）呼叫。非同步計算完成後主動
 * 透過 window.flutter_inappwebview.callHandler('onTableOfContentsReady', ...)
 * 回呼 Dart 端——WebView.evaluateJavascript 的回傳值不會等待 async
 * function 內部的 Promise resolve（只會拿到 Promise 物件本身序列化後的
 * 無意義結果），見 foliate_epub_reader_view.dart
 * _requestTableOfContents()／addJavaScriptHandler('onTableOfContentsReady')
 * 註解與 Global Constraints，本函式因此不能單純依賴 evaluateJavascript
 * 的回傳值。
 */
window.getTableOfContents = async function () {
  try {
    const items = view.book?.toc ?? []
    const entries = []
    for (const item of items) {
      entries.push(await buildTocEntry(item))
    }
    window.flutter_inappwebview.callHandler('onTableOfContentsReady', JSON.stringify(entries))
  } catch (e) {
    window.flutter_inappwebview.callHandler('onTableOfContentsReady', JSON.stringify([]))
  }
}

/**
 * 建立指定章節（section）的「句子 → CFI」對照表（epic-34-tts-readalong
 * Issue 2，spec.md「朗讀段擷取」）。獨立載入該 section 的文件
 * （view.book.sections[index].createDocument()，同 buildTocEntry() 既有
 * 用法，獨立於目前實際顯示中的頁面），不影響閱讀畫面。
 *
 * 兩階段實作（避免跨 TextNode 邊界的狀態機錯誤）：
 * 第一階段用 TreeWalker 掃描全部符合條件的文字節點（過濾 <rt> 注音／
 * <script>），串接成單一字串 fullText，同時記錄「全域字元索引 -> (node,
 * 節點內偏移)」對照表 offsetMap；第二階段依標點切句，每句用 offsetMap
 * 查出起訖各自所在的 (node, offset)，建立可能跨多個 TextNode/標籤的
 * Range（例如「這是<em>重要</em>觀念。」），呼叫既有 view.getCFI(index,
 * range) 算 CFI，不重新實作 CFI 轉換邏輯。
 *
 * 已知限制：句子切分僅用常見中英文句末標點的簡單規則（不含精細避頭尾/
 * 引號內句界判斷），供 Phase 1 MVP 使用；不使用 Intl.Segmenter，避免對
 * 較舊 Android System WebView 的相容性風險（見
 * app/tool/check_foliate_es_compat.js 掃描範圍涵蓋本檔案）。
 *
 * 供 Dart 端 FoliateReaderView.loadTtsSegments()（透過
 * InAppWebViewController.evaluateJavascript）呼叫；非同步計算完成後主動
 * 透過 window.flutter_inappwebview.callHandler('onTtsSegmentsReady', ...)
 * 回呼 Dart 端，理由同 window.getTableOfContents()（evaluateJavascript
 * 不會等待內部 Promise resolve）。
 */
/**
 * 建立指定章節（section）的「句子 → CFI」對照表核心邏輯（epic-34-tts-readalong
 * Issue 2；epic-10-search Issue 1 抽出共用，供 window.buildTtsSegments()／
 * window.buildSegmentsForSection() 共用，避免同一段複雜邏輯維護兩份）。
 * 回傳純陣列（不呼叫 callHandler），呼叫端各自決定要回呼哪個 handler
 * name。邏輯本身與抽出前完全相同、零行為變更。
 */
async function extractSegmentsForSection(sectionIndex) {
  const doc = await view.book.sections[sectionIndex].createDocument()
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => {
      const tag = node.parentElement
        ? node.parentElement.tagName.toUpperCase()
        : ''
      return (tag === 'RT' || tag === 'SCRIPT')
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_ACCEPT
    },
  })

  let fullText = ''
  const offsetMap = []
  let node = walker.nextNode()
  while (node) {
    const text = node.textContent || ''
    for (let i = 0; i < text.length; i++) {
      offsetMap.push({ node, offset: i })
    }
    fullText += text
    node = walker.nextNode()
  }

  const terminators = /[。！？；.!?;]/
  const TTS_SECONDARY_BOUNDARY_MIN_LENGTH = 200
  const secondaryBoundary = /\s/
  const segments = []
  let start = 0
  let segmentIndex = 0
  for (let i = 0; i < fullText.length; i++) {
    const isLast = i === fullText.length - 1
    const isPrimaryBoundary = terminators.test(fullText[i])
    const isSecondaryBoundary = !isPrimaryBoundary &&
      (i - start) >= TTS_SECONDARY_BOUNDARY_MIN_LENGTH &&
      secondaryBoundary.test(fullText[i])
    if (isPrimaryBoundary || isSecondaryBoundary || isLast) {
      let rangeStart = start
      while (rangeStart < i && /\s/.test(fullText[rangeStart])) rangeStart++
      const trimmed = fullText.slice(start, i + 1).trim()
      if (trimmed.length > 0) {
        const startMap = offsetMap[rangeStart]
        const endMap = offsetMap[i]
        const range = doc.createRange()
        range.setStart(startMap.node, startMap.offset)
        range.setEnd(endMap.node, endMap.offset + 1)
        const cfi = view.getCFI(sectionIndex, range)
        segments.push({ segmentId: String(segmentIndex), cfi, text: trimmed })
        segmentIndex++
      }
      start = i + 1
    }
  }
  return segments
}

/**
 * 供 Dart 端 FoliateReaderView.loadTtsSegments()（透過
 * InAppWebViewController.evaluateJavascript）呼叫；非同步計算完成後主動
 * 透過 window.flutter_inappwebview.callHandler('onTtsSegmentsReady', ...)
 * 回呼 Dart 端（evaluateJavascript 不會等待內部 Promise resolve）。
 */
window.buildTtsSegments = async function (sectionIndex) {
  try {
    const segments = await extractSegmentsForSection(sectionIndex)
    // epic-42-text-conversion Issue 5：只有語音朗讀路徑套用顯示轉換，
    // segmentId／cfi 兩欄位由 convertTtsSegments() 原樣保留不動——cfi 來自
    // extractSegmentsForSection() 對 view.book.sections[i].createDocument()
    // 產生之獨立未轉換文件計算，天生恆對應原文，不需要、也不應該跟著
    // 轉換（見上方 view.getCFI 全域遮蔽註解）。
    // window.buildSegmentsForSection()（全文檢索索引專用）刻意不套用這層
    // 轉換，索引永遠寫入原文（epic-42-text-conversion Issue 4 Global
    // Constraints「索引寫入端不變」）。
    const converted = convertTtsSegments(segments, currentTextConversion)
    window.flutter_inappwebview.callHandler(
      'onTtsSegmentsReady', sectionIndex, JSON.stringify(converted),
    )
  } catch (e) {
    window.flutter_inappwebview.callHandler(
      'onTtsSegmentsReady', sectionIndex, JSON.stringify([]),
    )
  }
}

/**
 * epic-10-search Issue 1：背景批次索引專用——與 window.buildTtsSegments()
 * 呼叫完全相同的核心邏輯（見 extractSegmentsForSection()），差異只在回呼
 * 的 handler name，讓 Dart 端 FoliateContentIndexer 可以用獨立於 TTS 播放
 * 路徑的 handler 註冊，避免兩條呼叫路徑共用同一個 handler 名稱造成混淆。
 * 供 Dart 端 FoliateContentIndexer（透過 InAppWebViewController.evaluateJavascript）
 * 依序對每個 section 呼叫。
 */
window.buildSegmentsForSection = async function (sectionIndex) {
  try {
    const segments = await extractSegmentsForSection(sectionIndex)
    window.flutter_inappwebview.callHandler(
      'onSegmentsForSectionReady', sectionIndex, JSON.stringify(segments),
    )
  } catch (e) {
    window.flutter_inappwebview.callHandler(
      'onSegmentsForSectionReady', sectionIndex, JSON.stringify([]),
    )
  }
}

/**
 * epic-10-search Issue 1：回報書籍總章節（spine section）數，供 Dart 端
 * FoliateContentIndexer 決定要呼叫幾次 window.buildSegmentsForSection()。
 * 呼叫時機須在書籍載入完成之後（既有 onPageRendered 訊號，見
 * foliate_content_indexer.dart 說明）。
 */
window.getSectionCount = function () {
  try {
    const count = view.book && view.book.sections ? view.book.sections.length : 0
    window.flutter_inappwebview.callHandler('onSectionCountReady', count)
  } catch (e) {
    window.flutter_inappwebview.callHandler('onSectionCountReady', 0)
  }
}

// ------------------------------------------------------------------
// 觸控意圖狀態機（TouchIntentClassifier，epic-31-touch-intent-unification
// Issue 2）：收斂下方 view.addEventListener('load', ...) 內原本各自獨立
// 宣告的觸控/選取共用狀態，讓 5 個既有機制（Epic 18 Issue 47 長按候選
// 攔截／Epic 25 Issue 4 快速點擊判斷／epic-27 Issue 9 no-swipe／Issue 10
// 選取收尾保護／Issue 11 hitTest 命中判斷）改讀寫這裡的 3 個欄位，不再
// 各自宣告獨立變數。行為規則（門檻值、判斷邏輯）與重構前完全相同，只
// 收斂「誰來管理共用狀態」，見
// docs/epics/epic-31-touch-intent-unification/design.md「整體機制」。
//
// 長按候選門檻對齊 Android ViewConfiguration.getLongPressTimeout() 預設
// 值；累積位移死區＋平均速度雙門檻（而非純距離單一門檻）的理由，見下方
// touchmove 監聽器內的完整說明——純距離門檻在 paginator.js 內部
// #touchState.x/y 只在真正放行的 touchmove 才更新的前提下，會讓第一個
// 放行的 touchmove 算出「手勢一開始到現在」的全部累積位移而非單影格
// 增量，造成畫面暴跳（docs/epics/epic-18-reader-device-qa/reviews/
// bugfix-repro-issue-47.md）。
const LONG_PRESS_GATE_MS = 500
const SWIPE_DISTANCE_DEADZONE_PX = 15
const SWIPE_VELOCITY_ESCAPE_PX_PER_MS = 0.3
// 快速點擊 vs. 刻意點擊畫線的判斷門檻（epic-25-annotation-interaction-qa
// Issue 4，真機多輪校準值），與 Dart 端
// _NavZoneTapDetector._tapMaxDurationMs（foliate_epub_reader_view.dart）
// 維持同一個數值心智模型，兩側各自獨立判斷、不透過橋接同步。
const ANNOTATION_CLICK_TAP_MAX_MS = 700
// 選取收尾保護期門檻（epic-27-reader-device-compat Issue 10），取自
// issue-10-11-12-analysis.md「Issue 10」建議解法方向區間（100～150ms）
// 上緣，尚未經真機校準，比照 epic-25 Issue 1／epic-26 Issue 3 先例，後續
// 若真機回報需要調整，另立工單處理。
const SELECTION_RELEASE_GUARD_MS = 150

console.assert(LONG_PRESS_GATE_MS <= ANNOTATION_CLICK_TAP_MAX_MS,
  '長按候選門檻必須 <= 快速點擊門檻，否則兩個機制的優先順序假設會被破壞')

/**
 * 每次 view.addEventListener('load', ...) 觸發（含 look-ahead 預讀章節）
 * 各自產生一個實例，維持 3 個彼此獨立的欄位（見上方模組註解）：
 * - gesture：只服務長按候選攔截（Epic 18 Issue 47），touchend/touchcancel
 *   會重置它為 idle。
 * - lastTouchStartTime：供快速點擊判斷（Epic 25 Issue 4）讀取，touchstart
 *   寫入、touchcancel 或 click 消耗時才清空，touchend 刻意不清空（供
 *   click 事件之後才判斷用）。
 * - lastNonCollapsedSelectionAtMs：供選取收尾保護（Issue 10）讀取，由
 *   selectionchange（經 reportSelection()）寫入/清空，與手勢子狀態完全
 *   無關。
 */
class TouchIntentClassifier {
  constructor() {
    this.gesture = { state: 'idle', startX: 0, startY: 0, startTime: 0 }
    this.lastTouchStartTime = null
    this.lastNonCollapsedSelectionAtMs = null
  }
}

// epic-46：XHTML 內嵌樣式掃描上限（見 plan-issue-1.md「需人類確認的設計決定」#1）。
const INLINE_STYLE_SCAN_LIMIT = 20

// book.loadText() 遇到 manifest 有列、zip 內卻沒有的檔案時會「同步」回傳
// null 而非 Promise（view.js 的 load 包裝），直接接 .catch() 會丟 TypeError
// 讓整個預掃中斷。統一包進 Promise 鏈，單項失敗只跳過該項（epic-46 程式審查 I-1）。
function safeLoadText(book, href) {
  return Promise.resolve().then(() => book.loadText(href)).catch(() => null)
}

/**
 * 開書前預掃整本書，判定「偵測排版方向」（CONTEXT.md）：任一處宣告直排
 * 即為 'vertical'，否則為 'horizontal'。結果與閱讀位置無關。
 * 書本沒有 EPUB manifest（KF8 等）時回傳 null，交由 transformTarget
 * 延遲判讀的既有回退路徑處理。
 * 刻意不採用 page-progression-direction：阿拉伯文等由右至左的橫排書籍
 * 同樣是 rtl（見 epic-46 epic.md）。
 */
async function detectBookWritingMode(book) {
  const resources = book.resources
  if (!resources?.manifest) return null

  // 有兩種寫法：Kindle 慣例的 <meta name="…" content="…"/>，以及部分工具
  // 輸出的 <meta property="…">值</meta>（值放在文字節點）。
  const metaEl = resources.opf?.querySelector(
    'meta[name="primary-writing-mode"], meta[property="primary-writing-mode"]',
  )
  const meta = metaEl?.getAttribute('content') || metaEl?.textContent
  if (meta && /^\s*vertical/i.test(meta)) return 'vertical'

  for (const item of resources.manifest) {
    if (item.mediaType?.toLowerCase() !== 'text/css') continue
    const css = await safeLoadText(book, item.href)
    if (css && declaresVerticalWritingMode(css)) return 'vertical'
  }

  // style 屬性值依引號種類分成兩個分支，並限定不能跨越同種引號：
  // 避免遇到未閉合的引號時一路回溯到文件結尾；同時讓雙引號內含單引號
  // 的值（例如 font-family:'Noto Serif'）也能完整取到。
  // style 屬性限定出現在標籤內（`<` 開頭、不跨越 `>`），避免正文文字
  // 「style = "…"」被誤當成樣式（epic-46 程式審查 M-3）。
  const INLINE_STYLE_RE = /<style[^>]*>([\s\S]*?)<\/style>|<[a-z][^>]*?\sstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/gi
  let scanned = 0
  for (const { idref } of resources.spine) {
    if (scanned >= INLINE_STYLE_SCAN_LIMIT) break
    const item = resources.getItemByID(idref)
    if (!item) continue
    // 只掃 XHTML／HTML；spine 裡的 SVG 等其他項目不佔掃描上限。
    const type = item.mediaType?.toLowerCase()
    if (type !== 'application/xhtml+xml' && type !== 'text/html') continue
    scanned++
    const xhtml = await safeLoadText(book, item.href)
    if (!xhtml) continue
    INLINE_STYLE_RE.lastIndex = 0
    let m
    while ((m = INLINE_STYLE_RE.exec(xhtml)) !== null) {
      const styleText = m[1] ?? m[2] ?? m[3] ?? ''
      if (declaresVerticalWritingMode(styleText)) return 'vertical'
    }
  }
  return 'horizontal'
}

async function openBook() {
  try {
    let bookBase = params.get('bookBaseUrl') || 'https://appassets.androidplatform.net/book/'
    if (!bookBase.endsWith('/')) bookBase += '/'
    const book = await makeBook(
      bookBase + (params.get('bookFileName') || 'current.epub'),
    )
    // epic-46：開書前預掃全書定案「偵測排版方向」，不再依賴「第一個被載入的
    // CSS」（該 CSS 會隨閱讀位置改變）。索引模式不需要排版方向，略過；
    // 使用者已手動覆寫（initialPrefs.writingMode 有值）時，下方 relocate 的
    // `initialPrefs.writingMode ?? detectedBookWritingMode` 永遠取覆寫值，
    // 預掃結果不會被用到，同樣略過（epic-46 程式審查 M-2）。
    // 預掃失敗時維持 null，回退到下方 transformTarget 延遲判讀，不影響開書。
    if (!isIndexMode && !initialPrefs.writingMode) {
      detectedBookWritingMode = await detectBookWritingMode(book).catch(() => null)
    }
    // 雙向 writing-mode CSS 覆蓋 + FR-06 回退偵測（epic-46）：預掃已在上方
    // 完成全書判定，這裡只在 detectedBookWritingMode 仍為 null（KF8 等沒有
    // EPUB manifest 的書籍）時才判讀第一個 CSS，作為回退路徑。
    book.transformTarget?.addEventListener('data', (e) => {
      if (e.detail.type !== 'text/css') return
      e.detail.data = Promise.resolve(e.detail.data).then((css) => {
        if (detectedBookWritingMode === null) {
          detectedBookWritingMode = declaresVerticalWritingMode(css)
            ? 'vertical'
            : 'horizontal'
        }
        // epic-17 Issue 8 審查修正：Overlayer.highlight() 內建
        // `opacity: var(--overlayer-highlight-opacity, .3)`（overlayer.js
        // 既有程式碼，不可修改），若不覆寫這個 CSS 自訂屬性，會疊加在
        // foliate_bridge_codec.dart argbToCssColor() 已經算好的 tint
        // alpha 之上（兩者相乘），造成螢光筆/純備註視覺上明顯比 Readium/
        // FXL 路徑（直接用 tint alpha、無額外乘數）更淡。本 App 的透明度
        // 完全由 tint 的 ARGB alpha 決定，故固定覆蓋為 1（不透明度
        // 100%），讓 rgba() 自帶的 alpha 成為唯一透明度來源，與 Readium
        // 路徑語意一致。底線（Overlayer.underline()）不受影響，該函式
        // 未設定這個 CSS 變數。此規則須無條件套用（不像下方 writingMode
        // 覆蓋依 initialPrefs 決定是否附加），故獨立於下方判斷之外組裝。
        let overriddenCss = `${css}\nhtml, body { --overlayer-highlight-opacity: 1; }\n`
        // 初次開書若呼叫端（openBook 的 initialPreferences）未指定
        // writingMode，不附加排版方向覆蓋規則，讓書本自己的 CSS 宣告
        // （或無宣告時的預設橫排）自然生效（ADR 0003「初次開書不主動
        // 設定」）。
        if (initialPrefs.writingMode) {
          const override = initialPrefs.writingMode === 'vertical'
            ? 'writing-mode: vertical-rl !important;'
            : 'writing-mode: horizontal-tb !important;'
          overriddenCss += `html, body { ${override} }\n`
        }
        return overriddenCss
      })
    })
    // 見 Issue 1 Spike（plans/plan-issue-1.md Task 2）已驗證的行為與 Issue 3
    // 已驗證的觸發時機：view.open(book) 本身不導覽到任何 section，
    // relocate 事件在 view.init() 內部完成首次導覽後才觸發，{ once: true }
    // 確保只處理第一次。
    // epic-70 Issue 1：在 openAtInitialLocation() 之前註冊歷史異動監聽，
    // 確保開書與後續所有跳轉皆能即時回報。
    view.history.addEventListener('index-change', reportHistoryChanged)
    view.addEventListener('relocate', () => {
      const resolvedWritingMode =
        initialPrefs.writingMode ?? detectedBookWritingMode ?? 'horizontal'
      const writingModeBefore = currentWritingMode
      window.applyPreferences({ ...initialPrefs, writingMode: resolvedWritingMode })
      // 方向沒有改變就不會進 applyPreferences() 的 goTo 分支，待還原的開書位置用不到。
      // 不清掉的話，使用者之後用捲動或書內連結離開開書位置、再手動切直排，
      // 會倒跳回開書位置（pendingInitialCfi 只有翻頁／跳轉函式會清）。
      // 必須在這裡依「方向有沒有變」判斷，而不是在 applyPreferences() 一進來就清：
      // 開書時它可能連續被呼叫兩次，第一次就清掉會讓第二次退回章首。
      if (resolvedWritingMode === writingModeBefore) pendingInitialCfi = ''
      // epic-54 Issue 18：同時回報 view.isFixedLayout，供 Dart 端
      // parseFoliateLayoutResolved() 填入 EpubLayoutInfo.isFixedLayout
      //（此前 Dart 端寫死 false 的契約前提已隨 epic-20 失效）。
      window.flutter_inappwebview.callHandler(
        'onPageRendered', resolvedWritingMode, !!view.isFixedLayout)
    }, { once: true })
    // 目前定位變動持續推播（epic-17 Issue 6）：與上方 { once: true } 的
    // FR-06/onPageRendered 監聽器各自獨立、互不影響，開書當下的第一次
    // relocate 事件兩者皆會觸發。
    // epic-26-architecture-hardening Issue 10：payload 改為兩參數——
    // 第 1 個參數（locatorJson）內容維持不動，會被 Dart 端持久化並跨裝置
    // 同步，不可混入下方估計/真實頁碼；第 2 個參數是具名 JSON 物件，依
    // view.isFixedLayout 分流只填其中一組頁碼欄位，另一組明確傳 null
    // （取代原本 pageIndex/totalPages 兩個欄位在不同格式下語意不一致的
    // 舊寫法）。
    view.addEventListener('relocate', (e) => {
      const { cfi, section, fraction, location } = e.detail
      // locatorJson 內嵌的 index 是章節/spine index，非頁碼——沿用既有
      // 寫法不動（extractCfi() 從未讀取這個鍵，見規劃階段查證）。
      const chapterIndex = section?.current ?? 0
      // 重構前的判斷式多了 `!totalPages`（即 `location?.total ?? 0` 恰好為
      // 0 才覆寫成 view.renderer.page/.pages）：`location.total` 是
      // `Math.ceil(sizeTotal / 1500)`（progress.js），sizeTotal 只要 > 0
      // 該值恆 >= 1，代表這個舊條件對任何有實際內容的真實書籍幾乎從未
      // 成立過——FXL／CBZ 書籍先前實際顯示的其實長期是這個位元組估計值
      // （對圖片較大的 CBZ 而言可能是遠大於真實頁數的離譜數字），而非
      // 真實視覺頁碼。這裡刻意移除該條件閘，讓 FXL／CBZ 一律採用真實
      // 視覺頁數——這是本 Issue 順帶修正的一個既有頁碼顯示錯誤，不是嚴格
      // 的零行為改變（見 review-issue-10.md Important #2、issues.md
      // Issue 10 驗收標準）。
      // epic-54 Issue 20：tocItemId 取自 foliate 以 live DOM Range.comparePoint
      // 算出的目前目錄項（e.detail.tocItem）；流式雙欄時改以第一欄判定
      // （epic-66 Issue 24，見 resolveFlowableTocItemId）。放在第 2 參數 position，
      // 不放第 1 參數 locatorJson（凍結，會持久化並跨裝置同步）。
      const position = view.isFixedLayout && view.renderer
        // FXL/CBZ：view.renderer.page/.pages（fixed-layout.js）是全書
        // 真實視覺頁數，非估計值。
        ? {
            fraction: fraction ?? 0,
            locationIndex: null,
            locationTotal: null,
            visualPageIndex: view.renderer.page ?? 0,
            visualTotalPages: view.renderer.pages ?? 0,
            tocItemId: e.detail.tocItem?.id ?? null,
          }
        // 流式格式：location.current/.total 是 SectionProgress 的位元組
        // 估計刻度（每 1500 bytes 一個刻度），非精確視覺頁數。
        : {
            fraction: fraction ?? 0,
            locationIndex: location?.current ?? chapterIndex,
            locationTotal: location?.total ?? 0,
            visualPageIndex: null,
            visualTotalPages: null,
            // epic-66 Issue 24：雙欄時以第一欄範圍內最後一個目錄項判定（單欄與回退
            // 維持 e.detail.tocItem），見 resolveFlowableTocItemId()。
            tocItemId: resolveFlowableTocItemId(view, e.detail),
          }
      window.flutter_inappwebview.callHandler(
        'onLocatorChanged',
        JSON.stringify({ cfi, index: chapterIndex, fraction: fraction ?? 0 }),
        JSON.stringify(position),
      )
    })
    // 劃線/備註繪製（epic-17 Issue 8）：view.addAnnotation() 對於一般
    // 標記（非 foliate-search:/foliate-note: 前綴），透過 draw-annotation
    // 事件把繪製決定權交還給呼叫端（見 view.js addAnnotation() 原始碼），
    // annotation 即是 window.setDecorations() 傳入 view.addAnnotation()
    // 的 {value, color, isUnderline} 物件本身（addAnnotation() 原樣透傳，
    // 未做任何欄位過濾）。Overlayer.highlight()/underline() 的 options
    // 形狀不同（vertical: boolean vs writingMode: string），依
    // isUnderline 分流組裝，不可共用同一組參數物件（見
    // spike-overlayer-annotations.md「已記錄的既有 API 落差」）。
    view.addEventListener('draw-annotation', (e) => {
      const { draw, annotation, doc, range } = e.detail
      // epic-34-tts-readalong Issue 3：annotation.vertical 由
      // window.showTtsHighlight() 明確傳入（見上方），讓朗讀高亮的直排/
      // 橫排判斷不依賴 currentWritingMode 的更新時機（理論上兩者恆一致，
      // 這裡是額外的顯式保險，也讓 Dart 端呼叫參數本身可被觀察/測試）。
      // 劃線/備註既有呼叫（window.setDecorations()）從未設定這個欄位，
      // ??（nullish coalescing，非 ||）確保只有 undefined 才落回
      // currentWritingMode——若誤用 ||，annotation.vertical 為合法值
      // false（橫排）時會被誤判為「未設定」而錯誤退回 currentWritingMode。
      const isVertical = annotation.vertical ?? (currentWritingMode === 'vertical')
      if (annotation.isUnderline) {
        // 直排改呼叫上方 drawVerticalUnderlineLeft()（畫在文字左側），
        // 橫排維持呼叫 Overlayer.underline()（畫在文字下方，既有行為
        // 不變）——見該函式上方的說明註解。
        draw(isVertical ? drawVerticalUnderlineLeft : Overlayer.underline, {
          color: annotation.color,
          writingMode: 'horizontal-tb',
        })
      } else {
        draw(Overlayer.highlight, {
          color: annotation.color,
          vertical: isVertical,
        })
      }
      // epic-34-tts-readalong Issue 8：安全視窗跟隨翻頁。只在這是「目前
      // 的朗讀高亮」時才檢查——annotation.value 與 currentTtsAnnotationValue
      // 相符時才成立；劃線/備註（window.setDecorations()）走的是不帶
      // foliate-note: 前綴的裸 cfi key，恆不相符，不受影響。
      // resyncHighlight()（Issue 7）與一般朗讀段切換（Issue 3）都是透過
      // 同一個 window.showTtsHighlight() 進來，天然共用這段判斷。
      if (annotation.value === currentTtsAnnotationValue) {
        // epic-26-architecture-hardening Issue 12：座標數學（含 Issue 11
        // 真機驗收發現的「needNext 看 Range 結尾矩形、needPrev 看開頭
        // 矩形」判斷）已抽成 tts-safe-window.js 的純函式，這裡只負責
        // 取得 Range 的頭尾矩形與座標系資料再轉呼叫，方便脫離真機用
        // app/tool/test_tts_safe_window.mjs 單元測試整段判斷邏輯。
        const rects = range.getClientRects()
        const frameEl = doc.defaultView && doc.defaultView.frameElement
        const direction = resolveTtsSafeWindowDirection(
          rects[0],
          rects[rects.length - 1],
          frameEl && frameEl.getBoundingClientRect(),
          view.getBoundingClientRect(),
          isVertical,
        )
        if (direction) {
          window.flutter_inappwebview.callHandler('onTtsHighlightOutOfSafeWindow', direction)
        }
      }
    })
    // 選取範圍即時回報（epic-17 Issue 8）：'load' 事件對 look-ahead
    // 預讀章節同樣會觸發，故 doc/index 皆從本次 'load' 呼叫的區域變數
    // 閉包讀取，不快取到模組級共用變數再事後讀取（見
    // spike-overlayer-annotations.md「已記錄的既有 API 落差」，此陷阱
    // 在該次驗證的兩條獨立程式碼路徑上各自獨立命中）。長按拖曳選字這類
    // 使用者手勢天生只會發生在目前實際可視的 iframe 上，selectionchange
    // 在背景預讀章節的 doc 上觸發時 getSelection().rangeCount 恆為 0，
    // 不需要額外的「目前是否可視」判斷。選取範圍用
    // window.getSelection().getRangeAt(0) 取得，天然是文字節點邊界
    // （非 selectNodeContents(element)），CFI round-trip 不會被壓扁，見
    // spike-overlayer-annotations.md 研究問題 #1 的既有限制說明。
    view.addEventListener('load', (e) => {
      // epic-10-search Issue 1：索引模式下不需要任何觸控/選取/劃線手勢
      // 初始化（headless webview 不會有真實觸控事件），提早 return 跳過
      // 這整段（見上方 isIndexMode 宣告處的說明）。
      if (isIndexMode) return
      const doc = e.detail.doc
      const index = e.detail.index
      if (isDesktopKeys && doc) {
        doc.addEventListener('keydown', forwardDesktopKey, { capture: true })
      }
      // epic-42-text-conversion Issue 2：新章節載入／look-ahead 預讀章節
      // 時套用目前生效的簡繁轉換模式（issues.md Issue 2「開書當下與逐
      // section 觸發」）。currentTextConversion 此時已由上方模組層級宣告
      // 賦予 initialPrefs 的初始值，不依賴 window.applyPreferences() 是否
      // 已執行過。
      applyTextConversion(doc, currentTextConversion)
      // epic-65 Issue 3：章節載入（含 look-ahead 預讀章節）時同步標記不縮排
      // 段落，避免先縮排再消失的閃爍（Review Focus 1、2）。load 事件由
      // paginator.js 的 afterLoad 派發，派發前已先 setStyles()，此處讀到的
      // computed text-align 已是套用覆蓋後的結果。lastAppliedPrefs 以
      // initialPrefs 初始化，load 觸發時一定有值。
      applyBodyFontScale(doc, lastAppliedPrefs)
      markNoIndentParagraphs(doc, lastAppliedPrefs)
      attachColumnPitchCompensation(doc)
      const classifier = new TouchIntentClassifier()

      // 選取範圍即時回報（epic-17 Issue 8）：抽成共用函式，供既有
      // selectionchange 與下方 ADR 0013 既定的 Android 專用
      // contextmenu/pointercancel 分支共同呼叫，避免重複實作同一段
      // CFI/座標換算邏輯。'load' 事件對 look-ahead 預讀章節同樣會觸發，
      // 故 doc/index 皆從本次 'load' 呼叫的區域變數閉包讀取（見
      // spike-overlayer-annotations.md「已記錄的既有 API 落差」）。
      const reportSelection = async () => {
        if (selectionSuspended) return
        const selection = doc.getSelection()
        if (!selection || selection.rangeCount === 0 || selection.isCollapsed) {
          classifier.lastNonCollapsedSelectionAtMs = null
          window.flutter_inappwebview.callHandler('onSelectionCleared')
          return
        }
        // 用 iframe 自己的時鐘（doc.defaultView.performance.now()），不用
        // 最外層頁面的 performance.now()——兩者的時間原點（timeOrigin）
        // 不同，iframe 通常比最外層頁面晚啟動，若混用會讓下方 mousedown
        // 監聽器內 evt.timeStamp（同樣是 iframe 自己的時鐘，因為事件目標
        // 落在 iframe 文件內）減去這裡記錄的值時，算出一個恆為負數的
        // 差值，導致保護期判斷「時間差 <= 門檻」永遠成立、門檻形同虛設
        // （已用 Puppeteer 差分測試＋跨 frame 時鐘診斷埋點親自驗證重現，
        // 見 verify-issue10-guard.mjs 執行紀錄：iframe 時鐘與最外層頁面
        // 時鐘相差近 850ms，且此差值在單一次頁面載入內固定不變）。
        classifier.lastNonCollapsedSelectionAtMs = doc.defaultView.performance.now()
        const range = selection.getRangeAt(0)
        const rect = range.getClientRects()[0]
        if (!rect) return
        const cfi = view.getCFI(index, range)
        const progress = await view.getCFIProgress(cfi)
        const iframeRect = doc.defaultView.frameElement.getBoundingClientRect()
        const viewportRect = view.getBoundingClientRect()
        // epic-27-reader-device-compat Issue 11：長按已畫線文字時，原生
        // 選字機制會搶先啟動，click 事件永遠不會發生，靠 click 觸發的舊版
        // 刪除確認機制形同虛設（見 bugfix-repro.md「Issue 10」新問題 A）。
        // 改成每次選取範圍變動時，直接查詢這次選取是否命中既有的畫線/
        // 備註裝飾，讓 Dart 端能在同一個 AnnotationToolbar 上顯示「刪除」
        // 按鈕。overlayer.hitTest() 是 view.js 既有公開方法，只用選取範圍
        // 第一個 client rect 的中點做判斷（已知簡化，見上述設計文件），
        // 不修改任何 vendored 檔案（ADR 0011）。
        const overlayerEntry = view.renderer.getContents().find(c => c.index === index)
        const hit = overlayerEntry?.overlayer
          ? overlayerEntry.overlayer.hitTest({ x: (rect.left + rect.right) / 2, y: (rect.top + rect.bottom) / 2 })
          : []
        const hitCfi = hit[0]
        const existingAnnotationId = hitCfi ? (decorationIdByCfi.get(hitCfi) ?? null) : null
        window.flutter_inappwebview.callHandler(
          'onSelectionChanged',
          JSON.stringify({ cfi, index, fraction: progress?.fraction ?? 0 }),
          progress?.fraction ?? 0,
          (iframeRect.left + rect.left - viewportRect.left) / viewportRect.width,
          (iframeRect.top + rect.top - viewportRect.top) / viewportRect.height,
          (iframeRect.left + rect.right - viewportRect.left) / viewportRect.width,
          (iframeRect.top + rect.bottom - viewportRect.top) / viewportRect.height,
          selection.toString(),
          existingAnnotationId,
        )
      }

      doc.addEventListener('selectionchange', reportSelection)

      // ADR 0013 既定決策（非本計畫視情況新增）：比照 anx-reader 已驗證的
      // 手法（見 tmp/epic-18/reviews/anx_reader_foliate_js_highlighting_
      // analysis.md 5 節）——contextmenu 在長按觸發原生選字/顯示控點時
      // 觸發，需 preventDefault() 避免原生選單彈出與既有 AnnotationToolbar
      // 衝突；pointercancel 在拖曳控點期間，原本的 pointer 手勢因系統選取
      // 手勢接管而觸發，兩者皆代表「選取狀態可能剛建立或變動」，作為
      // selectionchange 的主動觸發備援（不同 Android WebView 版本/廠牌
      // 客製化/E-Ink 裝置對 selectionchange 事件觸發時機的行為差異，比
      // 依賴單一被動事件更穩健）。
      doc.addEventListener('contextmenu', (evt) => {
        evt.preventDefault()
        reportSelection()
      })
      doc.addEventListener('pointercancel', () => reportSelection())

      // Epic 18 Issue 47 修復：長按候選期間（touchstart 到瀏覽器原生
      // 選取真正建立之間）攔截 touchmove，避免 paginator.js 的
      // #onTouchMove 選取守衛（paginator.js:2191-2195，只在
      // selection.rangeCount > 0 && !selection.isCollapsed 才擋下）在
      // 這段空窗期誤判為滑動換頁而位移內容（已用 CDP 觸控注入＋真機
      // 驗證確認橫排/直排皆會重現，見
      // docs/epics/epic-18-reader-device-qa/reviews/bugfix-repro-issue-47.md）。
      //
      // 用 capture 階段監聽器搶在 paginator.js 自己註冊在同一個 doc 上
      // 的 bubble 階段監聽器（paginator.js:1452-1455）之前執行，呼叫
      // stopImmediatePropagation() 讓事件完全不會傳到 paginator 的處理
      // 常式（含其 e.preventDefault() 呼叫與後續所有分支）——不修改
      // paginator.js 任何一行（ADR 0011）。只攔截「看起來像長按候選」
      // 的 touchmove（時間短、位移小、平均速度低、選取尚未確立），真正
      // 的滑動換頁手勢與選取已確立後的 touchmove 都會立即放行。
      //
      // 【審查修正 Critical #1，見 tmp/epic-18/review-plan-issue-47-fix.md】
      // 逃逸條件必須同時看「距離」與「平均速度」，不能只看距離：
      // paginator.js 的 #touchState.x/y（2203-2204 行）只在 #onTouchMove
      // 真正執行到那裡才會更新——若前幾個 touchmove 一路被本攔截器擋下，
      // state.x/y 會停留在 touchstart 當下的初始值；等累積位移終於超過
      // 純距離門檻、放行第一個 touchmove 給 paginator.js 時，它算出的
      // dx = state.x - x 會是「手勢一開始到現在」的全部累積位移，而不是
      // 這一影格的增量，造成 scrollBy() 一次性暴跳（審查報告已用具體
      // 影格算例驗證：15px→40px→65px，第 3 影格單次跳 65px）。改用
      // 「距離死區（調降到 15px）＋平均速度」雙門檻：真正的滑動手勢
      // 通常在第一影格就有夠高的平均速度，會在距離門檻生效、state.x/y
      // 累積誤差之前就先被速度條件放行，state.x/y 這時仍是準確值，不會
      // 暴跳；長按選字的手指自然微幅晃動速度遠低於門檻，會正確停留在
      // 攔截狀態。
      doc.addEventListener('touchstart', (evt) => {
        const touch = evt.touches[0]
        if (!touch || evt.touches.length > 1) {
          classifier.gesture = { state: 'idle', startX: 0, startY: 0, startTime: 0 }
          return
        }
        classifier.gesture = {
          state: 'longPressCandidate', startX: touch.screenX, startY: touch.screenY, startTime: evt.timeStamp,
        }
      }, { capture: true })
      doc.addEventListener('touchmove', (evt) => {
        if (classifier.gesture.state !== 'longPressCandidate') return
        if (evt.touches.length > 1) {
          classifier.gesture = { state: 'idle', startX: 0, startY: 0, startTime: 0 }
          return
        }
        const selection = doc.getSelection()
        if (selection && selection.rangeCount > 0 && !selection.isCollapsed) {
          // 選取已經確立，paginator.js 既有守衛從這裡開始會正確接手。
          classifier.gesture = { state: 'idle', startX: 0, startY: 0, startTime: 0 }
          return
        }
        const touch = evt.touches[0]
        if (!touch) return
        const elapsed = evt.timeStamp - classifier.gesture.startTime
        const dx = touch.screenX - classifier.gesture.startX
        const dy = touch.screenY - classifier.gesture.startY
        const distance = Math.hypot(dx, dy)
        const avgVelocity = elapsed > 0 ? distance / elapsed : Infinity
        if (elapsed >= LONG_PRESS_GATE_MS
          || distance > SWIPE_DISTANCE_DEADZONE_PX
          || avgVelocity > SWIPE_VELOCITY_ESCAPE_PX_PER_MS) {
          // 超過長按辨識時間、或位移/平均速度已經大到明顯是滑動手勢——
          // 放行給 paginator.js 正常處理，不再攔截這個手勢剩餘的
          // touchmove。轉入 swiping（而非 idle）：語意上是「這個手勢已經
          // 確定不是長按候選」，直到下次 touchstart 前都不會再回到
          // longPressCandidate（見 design.md 狀態轉換圖）。
          classifier.gesture.state = 'swiping'
          return
        }
        // 仍在長按候選期間（時間短、位移小、速度低、尚未確立選取）：攔截。
        //
        // 【Epic 25 Issue 1，見
        // docs/epics/epic-25-annotation-interaction-qa/issues.md】
        // stopImmediatePropagation() 會讓 paginator.js 的 #onTouchMove 整個
        // 不執行，連帶它在 paginator.js:2198 無條件呼叫的
        // e.preventDefault() 也不會被呼叫，所以本攔截器自己必須先呼叫
        // preventDefault()，讓瀏覽器一開始就看到有人取消了這個
        // touchmove——否則 Chromium 會判定「沒人要攔」而自行接管為原生
        // 捲動，一旦接管，該手勢剩餘所有 touchmove 都會被標記為不可取消，
        // 之後不論攔截器還是 paginator.js 再呼叫 preventDefault() 都會被
        // 忽略，畫面位移改由瀏覽器合成器直接控制，完全繞過 paginator.js
        // 自己的 #touchState/containerPosition 追蹤（真機重現症狀：選取
        // 是否已確立無關，任何落入候選窗口且沒被成功取消的手勢皆會誘發）。
        //
        // 本監聽器必須明確加上 { passive: false }（見下方註冊）：Chromium
        // 對直接掛在 Document 物件（doc 正是 iframe 的 contentDocument）
        // 上、沒有明確指定 passive 的 touchstart/touchmove 監聽器，預設
        // 會當成 passive 處理，passive 監聽器內呼叫 preventDefault() 會被
        // 靜默忽略（只印警告，不拋例外）——若漏了這個選項，上面的
        // preventDefault() 呼叫形同虛設。
        evt.preventDefault()
        evt.stopImmediatePropagation()
      }, { capture: true, passive: false })
      doc.addEventListener('touchend', () => {
        classifier.gesture = { state: 'idle', startX: 0, startY: 0, startTime: 0 }
      }, { capture: true })
      doc.addEventListener('touchcancel', () => {
        classifier.gesture = { state: 'idle', startX: 0, startY: 0, startTime: 0 }
      }, { capture: true })

      // Epic 25 Issue 4 修法：nav-zone 熱區點擊與畫線點擊共用同一組觸控
      // 手勢、同一螢幕座標，兩者天生無法用純技術訊號區分意圖（真機資料已
      // 證實：click 事件命中畫線的時序有時早於、有時晚於
      // window.nextPage() 實際執行，純時序競速修法無法涵蓋兩種情況，見
      // docs/epics/epic-25-annotation-interaction-qa/issues.md Issue 4）。
      // 採用人類確認的產品方向：按壓時長作為判斷依據——快速點擊視為換頁
      // 意圖，攔截合成 click 事件、不讓它傳到 view.js #createOverlayer
      // 註冊的畫線點擊 hitTest 監聽器（view.js:440，bubble 階段）；按壓
      // 夠久則視為使用者確實想操作畫線，不攔截，讓 click 正常傳遞。門檻
      // 值 700ms 比照既有 _NavZoneTapDetector._tapMaxDurationMs
      // （foliate_epub_reader_view.dart，Epic 25 Issue 1 真機多輪校準得出
      // 的同一個值），維持 Dart／JS 兩側一致的「多短算快速點擊」心智模型
      // （兩者各自獨立判斷，不透過橋接同步，純粹數值上取一致，避免額外
      // 跨執行緒往返）。
      //
      // 【明確排除超連結點擊，真實回歸非假設性風險】#handleLinks
      // （view.js:353-380）的超連結點擊監聽器與 #createOverlayer 的畫線
      // 點擊監聽器是同一個 doc 節點上兩個獨立的 bubble 階段 click 監聽器，
      // stopImmediatePropagation() 會讓「呼叫當下尚未執行」的其餘監聽器
      // 整個收不到事件（不分是否與畫線相關）——若不排除超連結，快速點擊
      // 書本內文超連結會連帶失效，已用原始碼交叉核對排除此風險。排除條件
      // 選用與 #handleLinks 完全相同的 a[href] 選擇器（非更寬的
      // role="link"/button/input 等）：已用 grep 逐一核對整個 vendored＋
      // 整合層（paginator.js/view.js/epub.js/main.js）只有 main.js:679（本
      // 監聽器）、view.js:356（#handleLinks）、view.js:440
      // （#createOverlayer）三個 doc 層級 click 監聽器，沒有任何監聽器處理
      // role="button"/button/input/select/textarea——擴大排除範圍不會保護
      // 任何現存功能，只會讓這些元素若與畫線重疊時重新出現本次要修的誤觸
      // 發，故刻意不擴充（獨立審查報告 `tmp/epic-25/
      // plan-issue-4-fix-review-report.md` 建議擴充，已查證後維持現狀，
      // 詳見 Global Constraints）。
      doc.addEventListener('touchstart', (evt) => {
        classifier.lastTouchStartTime = evt.touches.length === 1 ? evt.timeStamp : null
      }, { capture: true })
      doc.addEventListener('touchcancel', () => {
        classifier.lastTouchStartTime = null
      }, { capture: true })
      // 選取收尾保護期（epic-27-reader-device-compat Issue 10）：使用者
      // 放開手指前的最後一個小動作，若被瀏覽器判讀成「點擊」而非「拖曳
      // 延伸的收尾」，瀏覽器會把點擊處設為新的插入點、連帶折疊既有選取。
      //
      // 【審查修正，見 docs/epics/epic-27-reader-device-compat/reviews/
      // review-issue-10.md Critical #1】原本把這段判斷寫在下面的 click
      // 監聽器內，經 Puppeteer 實測＋事件時序埋點證實無效：折疊選取是
      // 瀏覽器處理 mousedown（原生觸控手勢下由 touchend 合成而來）時的
      // 內部預設動作，不是 click 的預設動作——click 觸發當下（實測
      // t≈23ms），真正驅動選取折疊的 selectionchange 事件其實還要再等
      // 約 51ms（t≈74ms）才非同步觸發，且與 click 是否呼叫過
      // preventDefault() 完全無關。這是前端已知慣例：要保留文字選取、
      // 避免點擊清空選取，必須攔 mousedown（或 pointerdown），不是攔
      // click。改攔 mousedown 才是真正在「選取被折疊」這個動作的源頭
      // 阻止它——mousedown 的預設動作被取消後，click 事件本身仍會照常
      // 觸發（不影響下面既有的 700ms 快速點擊判斷／畫線點擊攔截機制）。
      // 若選取上一次被判定為非折疊的時間點在 SELECTION_RELEASE_GUARD_MS
      // 之內，代表這次 mousedown 很可能就是使用者放開手指那個動作本身
      // 觸發的收尾雜訊，非使用者刻意點擊別處要取消選取；超過門檻則視為
      // 使用者確實想點別的地方，正常放行讓瀏覽器折疊選取。真機重現序列見
      // docs/epics/epic-27-reader-device-compat/reviews/bugfix-repro.md
      // 「Issue 10」，建議解法方向見同目錄
      // issue-10-11-12-analysis.md「Issue 10」。
      doc.addEventListener('mousedown', (evt) => {
        if (
          !evt.target.closest('a[href]') &&
          classifier.lastNonCollapsedSelectionAtMs !== null &&
          evt.timeStamp - classifier.lastNonCollapsedSelectionAtMs <= SELECTION_RELEASE_GUARD_MS
        ) {
          evt.preventDefault()
        }
      }, { capture: true })

      doc.addEventListener('click', (evt) => {
        const startTime = classifier.lastTouchStartTime
        classifier.lastTouchStartTime = null

        if (startTime === null) return // 非觸控手勢產生的 click（例如滑鼠），不受影響
        if (evt.target.closest('a[href]')) return // 超連結點擊一律放行
        if (evt.timeStamp - startTime <= ANNOTATION_CLICK_TAP_MAX_MS) {
          evt.stopImmediatePropagation()
        }
      }, { capture: true })
    })
    // Epic 20 Issue 2（ADR 0017 決策 4）：isFixedLayoutHint 覆蓋機制。
    // 當 Dart 端傳入 isFixedLayoutHint === true 時，強制將書本的
    // rendition.layout 覆寫為 'pre-paginated'，讓 view.js 的 isFixedLayout
    // 偵測邏輯（book.rendition?.layout === 'pre-paginated'）觸發 FXL 路徑。
    // 用於 epub.js 自己判斷不出 FXL 但人工強制的邊界案例。
    // 覆寫必須在 view.open(book) 之前，因為 view.js 在 open() 內部讀取
    // book.rendition 並據此決定是否動態 import('./fixed-layout.js')。
    if (initialPrefs.isFixedLayoutHint === true && book.rendition?.layout !== 'pre-paginated') {
      book.rendition = { ...book.rendition, layout: 'pre-paginated' }
    }
    // epic-11-multi-format-reader Issue 3（CBZ 支援）：翻頁方向覆寫，須在
    // view.open(book) 之前設定 book.dir——fixed-layout.js 的 open() 只在
    // 當下一次性讀取 book.dir 決定 this.rtl（見 next()/prev() 固定讀取
    // this.rtl 決定要呼叫 #goLeft() 還是 #goRight()，不會之後重新推導），
    // 比照上方 isFixedLayoutHint 覆寫「必須在 open() 之前」的既有限制。
    // 僅在 isComicBookHint === true 時套用，避免誤觸 EPUB 固定版面既有的
    // page-progression-direction 自動偵測——comic-book.js 回傳的 book
    // 物件不含 dir 欄位（見 issues.md Issue 1 Spike 查證），EPUB FXL 則由
    // epub.js 自行依 OPF metadata 設定，不應被本專案覆寫（spec.md
    // 「CBZ 支援」）。
    if (initialPrefs.isComicBookHint === true) {
      book.dir = initialPrefs.dualPageDirection === 'rtl' ? 'rtl' : 'ltr'
      // 虛擬頁碼目錄（spec.md「CBZ 支援」）：comic-book.js 的 book.toc
      // 預設以檔名當作 label（例如重建後的 page_0001.jpg），對使用者無
      // 意義；book.resolveHref／book.sections 皆以 section.id（＝檔名）
      // 為鍵，href 沿用 section.id 可讓既有 window.getTableOfContents()
      // 的 buildTocEntry() 邏輯原樣重用（不需修改），只替換 label 顯示
      // 文字。buildTocEntry() 內 view.book.sections[index].createDocument()
      // 對漫畫頁面（無 createDocument 方法）會拋出例外，已有既有
      // try/catch 優雅退回 section 層級 base CFI（view.getCFI(index,
      // undefined)）——對漫畫「一頁即一個完整章節」的語意而言，這正是
      // 正確的行為，不需額外處理。
      book.toc = book.sections.map((section, i) => ({
        label: `第 ${i + 1} 頁`,
        href: section.id,
      }))
    }
    await view.open(book)
    // epic-27-reader-device-compat Issue 9：停用 paginator.js（FXL 為
    // foliate-fxl，兩者皆讀取同一個 view.renderer 參照）內建的滑動翻頁與
    // 放開時的 snap() 翻頁判定（paginator.js:2186/2499/2558 皆讀取此
    // 屬性）。已查證全專案目前從未設定過這個屬性，也沒有任何功能依賴滑動
    // 翻頁——本產品的導覽模型只有 3×3 熱區與音量鍵（見 CLAUDE.md／
    // prd.md）。不設定此屬性時，長按選字/拖曳劃線手勢會與 paginator.js
    // 內建的滑動翻頁搶同一組觸控事件，選取確立前的最初幾個 touchmove
    // 影格若被 main.js 自己的 longPressGate 攔截器放行，會被 paginator.js
    // 記錄成滑動位移，放開手指時可能誤判翻頁（見
    // docs/epics/epic-27-reader-device-compat/reviews/bugfix-repro.md
    // Issue 9 根因 B）。`setAttribute` 對任何自訂元素皆安全（不像呼叫該
    // 元素不存在的方法會拋例外），故不需要依 view.isFixedLayout 另外判斷。
    //
    // 【epic-31-touch-intent-unification Issue 2】這行是一次性、無條件的
    // 屬性設定，從未讀取 TouchIntentClassifier 管理的任何欄位，維持原樣
    // 不動——design.md「整體機制」把它列為需要「改讀 class 欄位」的第 5
    // 個機制，經比對實際程式碼確認是設計文件本身的敘述誤差，非本次遺漏。
    view.renderer.setAttribute('no-swipe', '')
    view.renderer.setAttribute(
      'flow',
      initialPrefs.pageTurnMode === 'scroll' ? 'scrolled' : 'paginated',
    )
    // 【預讀章節套用過時排版的防護】/diagnose（2026-09-24，真機 AiPaper Reader C
    // 回報：直排單欄設定下，翻到下一章偶爾變成上下兩半的雙欄，離開再進入即恢復）。
    // 根因（真機日誌＋Puppeteer 延遲載入重現，見 tmp/diag-column-harness/race.mjs）：
    // paginator.js 預讀相鄰章節時，在 `await view.load()` 之前就捕捉了 `#lastLayout`
    // （`const cachedLayout = this.#lastLayout`）；載入期間若主要章節的排版改變
    // （開書時的暫態、`applyPreferences()`、視窗尺寸變化都可能），預讀章節載完後仍套用
    // 過時的 columnWidth，且之後沒有任何機制修正——直排文件套到橫排算出的 columnWidth
    // （≈330）便在 752px 高的容器內排成 2 欄，翻到該章就看到雙欄。
    // paginator.js 是釘定的 vendored 檔案（ADR 0011／0013 不修改），故在這裡防護：
    // 每個章節載入完成（paginator 派發 create-overlayer）後，比對目前所有章節文件實際
    // 套用的 column-width，只要不一致就呼叫 renderer.render()（公開方法，會以最新排版
    // 重排所有章節）。全部一致時完全不動作，正常閱讀零成本；連續不一致最多重排 3 次，
    // 避免異常情況下無限重排。FXL 沒有 column-width 機制，直接略過。
    if (!view.isFixedLayout && typeof view.renderer.getContents === 'function') {
      let reconcileTimer = null
      let reconcileRuns = 0
      const reconcileSectionLayouts = () => {
        reconcileTimer = null
        const widths = view.renderer.getContents()
          .map((c) => parseFloat(c.doc?.documentElement?.style?.columnWidth))
          .filter((w) => Number.isFinite(w))
        const consistent = widths.length < 2 || widths.every((w) => Math.abs(w - widths[0]) <= 1)
        if (consistent) {
          reconcileRuns = 0
          return
        }
        if (reconcileRuns >= 3) return
        reconcileRuns++
        view.renderer.render()
      }
      view.renderer.addEventListener('create-overlayer', () => {
        if (reconcileTimer) clearTimeout(reconcileTimer)
        reconcileTimer = setTimeout(reconcileSectionLayouts, 0)
      })
    }
    // Issue 9：裝置旋轉/視窗尺寸變化時重新呼叫 applyPreferences()。
    // 根因（見 ADR 0012「已知限制」段）：「雙欄」欄數模式的
    // max-inline-size（targetSize = Math.ceil(hostSize / 2)，見上方
    // window.applyPreferences() 的 columnMode === 'double' 分支）是呼叫
    // applyPreferences() 當下 getBoundingClientRect() 的一次性快照，寫死後
    // 不會再變動。paginator.js 自己的 ResizeObserver（paginator.js:1367，
    // 觀察內部私有 #container）在裝置旋轉/視窗尺寸變化後只會重新計算
    // divisor（用「當下真實 hostSize」對比「呼叫當下算出、此後不變的
    // max-inline-size」），不會觸發 applyPreferences() 重新執行、也不會
    // 重新計算 targetSize。
    // 這裡新增一個本專案自建、完全獨立的 ResizeObserver（觀察
    // view.renderer 這個 <foliate-paginator> 自訂元素本身的 box 尺寸——與
    // window.applyPreferences() 的 columnMode === 'double' 分支算 hostSize
    // 時用的是同一個元素的 getBoundingClientRect()，語意一致），debounce
    // 200ms（起始建議值，避免旋轉動畫過程中連續觸發多次不必要的重排）後
    // 呼叫 window.applyPreferences(lastAppliedPrefs)，讓「雙欄」模式的
    // targetSize 依當下真實尺寸重新計算。不特例只挑 columnMode ===
    // 'double' 才重算——整包 lastAppliedPrefs 重新套用一次，其餘欄位
    // （字級/邊距/CSS 覆蓋/max-column-count）重算是 idempotent、無副作用
    // （見 Global Constraints）。
    // 保留參照（比照 paginator.js 自己的 #observer 於 destroy() 呼叫
    // unobserve() 的既有謹慎作法，見 paginator.js:3493）：openBook() 全
    // repo 只在檔案最底部被呼叫一次，本 WebView 頁面沒有「換書但不重建
    // InAppWebView」的既有機制，整個 JS context 會隨頁面關閉一併回收，
    // 故目前沒有對應的 disconnect() 呼叫時機，不無中生有加一個沒有呼叫端
    // 的 disconnect() 呼叫。
    let resizeDebounceTimer = null
    const hostResizeObserver = new ResizeObserver(() => {
      if (resizeDebounceTimer) clearTimeout(resizeDebounceTimer)
      resizeDebounceTimer = setTimeout(() => {
        window.applyPreferences(lastAppliedPrefs)
      }, 200)
    })
    hostResizeObserver.observe(view.renderer)
    await openAtInitialLocation()
  } catch (e) {
    window.flutter_inappwebview.callHandler('onError', String((e && e.message) || e))
  }
}

// epic-54 Issue 34：舊版 WebView（如 Chrome 91）直排多欄會忽略根元素上下內距、
// 把欄長直接排成頁高，使相鄰兩欄起點差（欄間隔）變成「頁高 + column-gap」，
// 每翻一頁多累積一個 column-gap 的偏移，導致畫面出現上下兩欄錯位。
// 在每個章節文件載入時量測實際欄間隔與目標頁高（renderer.size / columnCount），
// 若超出容許誤差（PITCH_TOLERANCE）則迭代調整根元素 max-height 補償；
// 並對根元素 style 屬性掛 MutationObserver，當 paginator.js 重排把 max-height
// 重設為 none 時自動重新補償。
let columnPitchGaveUpWarned = false

function canCompensateColumnPitch(doc) {
  if (!doc || !doc.defaultView || !doc.documentElement || !doc.body) return false
  if (view.isFixedLayout) return false
  const renderer = view.renderer
  if (!renderer || renderer.scrolled !== false) return false
  if (!(renderer.size > 0)) return false
  const win = doc.defaultView
  const rootWm = win.getComputedStyle(doc.documentElement).writingMode || ''
  const bodyWm = win.getComputedStyle(doc.body).writingMode || ''
  return rootWm.indexOf('vertical') === 0 || bodyWm.indexOf('vertical') === 0
}

function attachColumnPitchCompensation(doc) {
  if (!doc || !doc.defaultView || !doc.documentElement || !doc.body) return
  if (view.isFixedLayout) return

  let busy = false
  // 補償放棄時記下當時的目標值：同一個目標下不再重試（否則每次 style 變動都會
  // 白做最多 4 次強制排版）；版面改變（旋轉、改欄數）使目標值不同時才再試一次。
  let gaveUpTarget = null
  const observer = new MutationObserver(() => {
    if (!doc.defaultView || !doc.documentElement || !doc.body) return
    if (busy) return
    runCompensation()
  })

  function runCompensation() {
    if (busy) return
    if (!canCompensateColumnPitch(doc)) return
    const renderer = view.renderer
    const columnCount = renderer.columnCount || 1
    const target = renderer.size / columnCount
    if (!(target > PITCH_TOLERANCE)) return
    if (gaveUpTarget === target) return

    busy = true
    try {
      const result = compensateColumnPitch({
        target,
        measure: () =>
          measureColumnPitch(Array.from(doc.body.getClientRects()), true),
        getBoxHeight: () =>
          doc.documentElement.getBoundingClientRect().height,
        setMaxHeight: (px) => {
          doc.documentElement.style.setProperty(
            'max-height',
            px + 'px',
            'important',
          )
        },
        resetMaxHeight: () => {
          doc.documentElement.style.setProperty(
            'max-height',
            'none',
            'important',
          )
        },
      })
      gaveUpTarget = result.status === 'gave-up' ? target : null
      if (result.status === 'gave-up' && !columnPitchGaveUpWarned) {
        columnPitchGaveUpWarned = true
        console.warn('[column-pitch] 補償失敗，維持原排版')
      }
    } finally {
      observer.takeRecords()
      busy = false
    }
  }

  // 刻意不在這裡主動補償一次：'load' 事件由 paginator 的 afterLoad 派發，早於
  // columnize／render，此時文件還沒套用版面、renderer.size 也可能是上一章的殘值，
  // 量到的是無意義的數字。paginator 之後必定會改寫根元素 style，觀察者會在版面
  // 就緒後被觸發（審查 I-2）。
  observer.observe(doc.documentElement, {
    attributes: true,
    attributeFilter: ['style'],
  })
}

openBook()
