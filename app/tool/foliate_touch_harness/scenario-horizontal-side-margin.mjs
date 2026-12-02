// /diagnose（2026-12-02，左右邊界滑桿改成實際邊距）：
// 橫排單欄下，滑桿值 N 應讓文字距視窗左/右緣恰為 N px。
// （以下為沿用的歷史註解）
// /diagnose（2026-09-17，「停用書本 CSS」開關沒有效果）：main.js 的
// buildOverrideCss() 在 publisherStyles===false 時只把既有覆蓋規則
// （font-family/font-weight/line-height/letter-spacing/text-align/
// 文字色/背景色）的 selector 從固定標籤清單換成 `*`，從未處理書本自訂
// 的 margin/padding 等版面配置屬性，導致開關對這類屬性完全無效——這正
// 是使用者回報「蘇東坡新傳」上下留白怎麼調 marginTop/marginBottom 滑桿
// 都調不掉的根因（該書 `.p-text .main { margin: 3em 1em 1em 1em; }`
// 完全不受影響）。
//
// 本情境不依賴使用者自己的版權書籍，改用記憶體中即時組出的最小合法
// EPUB（沿用 app/test/fixtures/sample.epub 的既有最小結構），內文用
// 一個帶有明顯 margin-top/padding 的 `.content` 容器包裹段落文字，
// 精確重現「書本自帶版面配置 CSS」這個 bug pattern，不需要另外提交一份
// 二進位 fixture 檔案。
import { launchHarnessPage, buildStoredZip, report } from './lib/harness.mjs'

function buildFixtureEpub() {
  const PARAS = Array.from({ length: 30 }, () => `<p>${'這是用來量測左右邊界的長段落文字，需要足夠長才能排滿一整頁並換行。'.repeat(6)}</p>`).join('')
  const containerXml = `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>
`
  const contentOpf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="pub-id">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="pub-id">urn:uuid:00000000-0000-0000-0000-000000000099</dc:identifier>
    <dc:title>停用書本CSS診斷用EPUB</dc:title>
    <dc:language>zh-TW</dc:language>
    <meta property="dcterms:modified">2026-01-01T00:00:00Z</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="chapter1" href="chapter1.xhtml" media-type="application/xhtml+xml"/>
    <item id="style" href="style.css" media-type="text/css"/>
  </manifest>
  <spine>
    <itemref idref="chapter1"/>
  </spine>
</package>
`
  const navXhtml = `<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
<head><title>目錄</title></head>
<body>
  <nav epub:type="toc">
    <ol><li><a href="chapter1.xhtml">第一章</a></li></ol>
  </nav>
</body>
</html>
`
  // 刻意比照真實回報書籍「蘇東坡新傳」的既有 bug pattern：內容容器自帶
  // margin-top（換算 px 需與 3em @ 預設 16px 字級一致，供斷言比對）。
  // `ul { padding-left: 0; }` 模擬常見的書本自帶 CSS reset（許多出版
  // 排版模板會先整體歸零再自行排版）——用來驗證「停用書本 CSS」修好
  // margin/padding 之餘，沒有連帶清掉 ul/ol 賴以呈現縮排的瀏覽器預設
  // padding-left，而是要主動復原成瀏覽器慣例縮排值。
  const styleCss = `p { margin: 0; text-align: justify; }`
  const chapter1Xhtml = `<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml">
<head><title>第一章</title><link rel="stylesheet" type="text/css" href="style.css"/></head>
<body>
  <div class="content">
    ${PARAS}
  </div>
</body>
</html>
`
  return buildStoredZip([
    { name: 'mimetype', data: Buffer.from('application/epub+zip') },
    { name: 'META-INF/container.xml', data: Buffer.from(containerXml) },
    { name: 'OEBPS/content.opf', data: Buffer.from(contentOpf) },
    { name: 'OEBPS/nav.xhtml', data: Buffer.from(navXhtml) },
    { name: 'OEBPS/style.css', data: Buffer.from(styleCss) },
    { name: 'OEBPS/chapter1.xhtml', data: Buffer.from(chapter1Xhtml) },
  ])
}


// 量第一頁可見文字距視窗左右緣的像素（只取落在第一頁內的文字矩形，排除下一欄）
async function measureGaps(page) {
  return page.evaluate(() => {
    const rd = document.querySelector('foliate-view').renderer
    const hostRect = rd.getBoundingClientRect()
    const container = rd.shadowRoot.getElementById('container')
    for (const f of container.querySelectorAll('iframe')) {
      const d = f.contentDocument
      if (!d?.querySelector('.content')) continue
      const fr = f.getBoundingClientRect()
      const rng = d.createRange(); rng.selectNodeContents(d.body)
      const vis = [...rng.getClientRects()]
        .map((x) => ({ l: x.left + fr.left - hostRect.left, r: x.right + fr.left - hostRect.left }))
        .filter((x) => x.r > 0 && x.l < hostRect.width - 1 && x.r - x.l <= hostRect.width)
      return {
        left: Math.round(Math.min(...vis.map((x) => x.l))),
        right: Math.round(hostRect.width - Math.max(...vis.map((x) => x.r))),
      }
    }
    return null
  })
}

async function main() {
  const fixtureBuffer = buildFixtureEpub()
  // [視窗, 欄數模式, 左, 右]：單欄對稱、不對稱、雙欄（1280 寬）
  const cases = [
    [{ width: 376, height: 752 }, 'single', 0, 0],
    [{ width: 376, height: 752 }, 'single', 40, 40],
    [{ width: 376, height: 752 }, 'single', 120, 120],
    [{ width: 800, height: 1200 }, 'single', 0, 0],
    [{ width: 800, height: 1200 }, 'single', 100, 100],
    [{ width: 376, height: 752 }, 'single', 20, 100],
    [{ width: 376, height: 752 }, 'single', 120, 0],
  ]
  for (const [viewport, columnMode, left, right] of cases) {
    const { browser, page } = await launchHarnessPage({ fixtureBuffer, writingMode: 'horizontal', viewport })
    try {
      await page.evaluate((l, r, columnMode) => window.applyPreferences({
        writingMode: 'horizontal', fontSize: 1.0, lineHeight: 1.0, paragraphSpacing: 1.0,
        marginTop: 32, marginBottom: 16, marginLeft: l, marginRight: r,
        pageTurnMode: 'paginated', columnMode, columnSize: 720, publisherStyles: false,
      }), left, right, columnMode)
      await new Promise((r) => setTimeout(r, 500))
      const label = `視窗 ${viewport.width}px、${columnMode}、左${left}/右${right}`
      const g1 = await measureGaps(page)
      report(`${label}：第 1 頁文字距左/右緣應為 ${left}/${right}px`,
        g1 && Math.abs(g1.left - left) <= 2 && Math.abs(g1.right - right) <= 2, `實際值＝${JSON.stringify(g1)}`)
      // 翻到下一頁：欄距若與頁寬不一致，邊距會逐頁漂移
      await page.evaluate(() => document.querySelector('foliate-view').renderer.next())
      await new Promise((r) => setTimeout(r, 600))
      const g2 = await measureGaps(page)
      report(`${label}：翻頁後邊距不漂移`,
        g2 && Math.abs(g2.left - left) <= 2 && Math.abs(g2.right - right) <= 2, `實際值＝${JSON.stringify(g2)}`)
    } finally { await browser.close() }
  }
}

// 同一頁面依序切換 單欄→雙欄→單欄：欄數改變後單欄邊距仍須精準（不殘留雙欄的 attribute）
async function sequenceCase() {
  const { browser, page } = await launchHarnessPage({ fixtureBuffer: buildFixtureEpub(), writingMode: 'horizontal', viewport: { width: 1280, height: 800 } })
  try {
    const apply = (columnMode, n) => page.evaluate((columnMode, n) => window.applyPreferences({
      writingMode: 'horizontal', fontSize: 1.0, lineHeight: 1.0, paragraphSpacing: 1.0,
      marginTop: 32, marginBottom: 16, marginLeft: n, marginRight: n,
      pageTurnMode: 'paginated', columnMode, columnSize: 720, publisherStyles: false,
    }), columnMode, n)
    const settle = () => new Promise((r) => setTimeout(r, 600))
    await apply('single', 40); await settle()
    const a = await measureGaps(page)
    report('序列：單欄 40 → 邊距 40', a && Math.abs(a.left - 40) <= 2 && Math.abs(a.right - 40) <= 2, JSON.stringify(a))
    await apply('double', 40); await settle()
    const cc = await page.evaluate(() => document.querySelector('foliate-view').renderer.columnCount)
    report('序列：切到雙欄後欄數為 2（雙欄偵測前提）', cc === 2, `columnCount＝${cc}`)
    await apply('single', 40); await settle()
    const c = await measureGaps(page)
    report('序列：再切回單欄 → 邊距仍為 40（不殘留雙欄設定）', c && Math.abs(c.left - 40) <= 2 && Math.abs(c.right - 40) <= 2, JSON.stringify(c))
  } finally { await browser.close() }
}

main().then(sequenceCase).catch((err) => { console.error(err); process.exitCode = 2 })
