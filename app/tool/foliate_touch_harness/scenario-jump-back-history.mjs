// epic-70 Issue 1：Foliate 書內跳轉歷史回報（onHistoryChanged）、退回
// （goBackHistory）、重設（resetHistory）、靜音跳轉（silent）與非使用者
// 意圖導覽（applyPreferences、無 initialCfi 的直排首次開書）。
import { launchHarnessPage, report, resetHarnessEvents } from './lib/harness.mjs'
import { buildMultiChapterEpub } from './lib/multi-chapter-epub.mjs'

const settle = (ms = 700) => new Promise((r) => setTimeout(r, ms))

const CFI_CH1 = 'epubcfi(/6/4!/4/2)'
const CFI_CH2 = 'epubcfi(/6/6!/4/4)'
const CFI_INVALID = 'epubcfi(/6/40!/4/2)'

const BASE_PREFS = {
  writingMode: 'horizontal',
  fontSize: 1.0,
  lineHeight: 1.0,
  paragraphSpacing: 1.0,
  marginTop: 32,
  marginBottom: 16,
  marginLeft: 24,
  marginRight: 24,
  pageTurnMode: 'paginated',
  columnMode: 'auto',
  columnSize: 720,
}

function historyEvents(events) {
  return events.filter((e) => e.name === 'onHistoryChanged').map((e) => e.args[0])
}

function lastHistory(events) {
  const hits = historyEvents(events)
  return hits.length ? hits[hits.length - 1] : null
}

function lastLocation(events) {
  const hits = events.filter((e) => e.name === 'onLocatorChanged')
  return hits.length ? JSON.parse(hits[hits.length - 1].args[0]) : null
}

function hasCanGoBackTrue(events) {
  return historyEvents(events).some((h) => h && h.canGoBack === true)
}

async function openFresh(opts = {}) {
  const res = await launchHarnessPage({
    fixtureBuffer: buildMultiChapterEpub(),
    ...opts,
  })
  await settle(800)
  return res
}

async function getHistoryIndex(page) {
  return await page.evaluate(() => document.getElementById('view').history.index)
}

async function main() {
  // A. 跳轉一次後退回原章節
  {
    const { browser, page } = await openFresh()
    try {
      await resetHarnessEvents(page)
      await page.evaluate((cfi) => window.jumpToLocator(cfi, null), CFI_CH1)
      await settle()
      let events = await page.evaluate(() => window.__harnessEvents)
      let last = lastHistory(events)
      report('A1 跳轉到第 1 章後回報 (true, 1)', last?.canGoBack === true && last?.backCount === 1, JSON.stringify(last))

      await resetHarnessEvents(page)
      await page.evaluate(() => window.goBackHistory())
      await settle()
      events = await page.evaluate(() => window.__harnessEvents)
      last = lastHistory(events)
      const loc = lastLocation(events)
      report('A2 goBackHistory 後回報 (false, 0)', last?.canGoBack === false && last?.backCount === 0, JSON.stringify(last))
      report('A3 goBackHistory 後回到第 0 章', loc?.index === 0, JSON.stringify(loc))
    } finally {
      await browser.close()
    }
  }

  // B. 多層跳轉與 forward 截斷
  {
    const { browser, page } = await openFresh()
    try {
      await page.evaluate((cfi) => window.jumpToLocator(cfi, null), CFI_CH1)
      await settle()
      await resetHarnessEvents(page)
      await page.evaluate((cfi) => window.jumpToLocator(cfi, null), CFI_CH2)
      await settle()
      let events = await page.evaluate(() => window.__harnessEvents)
      let last = lastHistory(events)
      report('B1 連續兩次跳轉後回報 (true, 2)', last?.canGoBack === true && last?.backCount === 2, JSON.stringify(last))

      await resetHarnessEvents(page)
      await page.evaluate(() => window.goBackHistory())
      await settle()
      events = await page.evaluate(() => window.__harnessEvents)
      last = lastHistory(events)
      report('B2 退回一次後回報 (true, 1)', last?.canGoBack === true && last?.backCount === 1, JSON.stringify(last))

      // 在 index 1 再做一次新跳轉，應截斷原本 forward 並得到 (true, 2)
      await resetHarnessEvents(page)
      await page.evaluate((cfi) => window.jumpToLocator(cfi, null), CFI_CH2)
      await settle()
      events = await page.evaluate(() => window.__harnessEvents)
      last = lastHistory(events)
      report('B3 退回後再新跳轉回報 (true, 2)', last?.canGoBack === true && last?.backCount === 2, JSON.stringify(last))

      await resetHarnessEvents(page)
      await page.evaluate(() => window.goBackHistory())
      await settle()
      await page.evaluate(() => window.goBackHistory())
      await settle()
      events = await page.evaluate(() => window.__harnessEvents)
      last = lastHistory(events)
      report('B4 連續退回兩次後回報 (false, 0)', last?.canGoBack === false && last?.backCount === 0, JSON.stringify(last))
    } finally {
      await browser.close()
    }
  }

  // C. resetHistory 清空並重設為 index 0
  {
    const { browser, page } = await openFresh()
    try {
      await page.evaluate((cfi) => window.jumpToLocator(cfi, null), CFI_CH1)
      await settle()
      await resetHarnessEvents(page)
      await page.evaluate(() => window.resetHistory())
      await settle()
      let events = await page.evaluate(() => window.__harnessEvents)
      let last = lastHistory(events)
      let idx = await getHistoryIndex(page)
      report('C1 resetHistory 後回報 (false, 0) 且 index === 0', last?.canGoBack === false && last?.backCount === 0 && idx === 0, `${JSON.stringify(last)} idx=${idx}`)

      await resetHarnessEvents(page)
      await page.evaluate((cfi) => window.jumpToLocator(cfi, null), CFI_CH2)
      await settle()
      events = await page.evaluate(() => window.__harnessEvents)
      last = lastHistory(events)
      report('C2 resetHistory 後再跳轉回報 (true, 1)', last?.canGoBack === true && last?.backCount === 1, JSON.stringify(last))
    } finally {
      await browser.close()
    }
  }

  // D. lastLocation 為空時 resetHistory 不清堆疊
  {
    const { browser, page } = await openFresh()
    try {
      await page.evaluate((cfi) => window.jumpToLocator(cfi, null), CFI_CH1)
      await settle()
      await resetHarnessEvents(page)
      await page.evaluate(() => {
        const view = document.getElementById('view')
        view.lastLocation = null
        window.resetHistory()
      })
      await settle()
      const events = await page.evaluate(() => window.__harnessEvents)
      const idx = await getHistoryIndex(page)
      report('D1 lastLocation 為空時 resetHistory 不送事件且 index 仍為 1', historyEvents(events).length === 0 && idx === 1, `${JSON.stringify(historyEvents(events))} idx=${idx}`)
    } finally {
      await browser.close()
    }
  }

  // E1. jumpToLocator silent: true 全程不送 canGoBack: true，且之後非 silent 跳轉能退回 silent 目的地
  {
    const { browser, page } = await openFresh()
    try {
      await resetHarnessEvents(page)
      await page.evaluate((cfi) => window.jumpToLocator(cfi, null, { silent: true }), CFI_CH1)
      await settle()
      let events = await page.evaluate(() => window.__harnessEvents)
      let idx = await getHistoryIndex(page)
      report('E1 jumpToLocator silent 不漏出 canGoBack: true 且 index === 0', !hasCanGoBackTrue(events) && idx === 0, `${JSON.stringify(historyEvents(events))} idx=${idx}`)

      await resetHarnessEvents(page)
      await page.evaluate((cfi) => window.jumpToLocator(cfi, null), CFI_CH2)
      await settle()
      events = await page.evaluate(() => window.__harnessEvents)
      let last = lastHistory(events)
      report('E1b silent 後再非 silent 跳轉回報 (true, 1)', last?.canGoBack === true && last?.backCount === 1, JSON.stringify(last))

      await resetHarnessEvents(page)
      await page.evaluate(() => window.goBackHistory())
      await settle()
      events = await page.evaluate(() => window.__harnessEvents)
      const loc = lastLocation(events)
      report('E1c 退回落在 silent 目的地（第 1 章）', loc?.index === 1, JSON.stringify(loc))
    } finally {
      await browser.close()
    }
  }

  // E2. jumpToLocator silent: true + 無效 CFI（降級分支）
  {
    const { browser, page } = await openFresh()
    try {
      await resetHarnessEvents(page)
      await page.evaluate((cfi) => window.jumpToLocator(cfi, 0.8, { silent: true }), CFI_INVALID)
      await settle()
      const events = await page.evaluate(() => window.__harnessEvents)
      const idx = await getHistoryIndex(page)
      report('E2 silent 降級分支不漏出 canGoBack: true 且 index === 0', !hasCanGoBackTrue(events) && idx === 0, `${JSON.stringify(historyEvents(events))} idx=${idx}`)
    } finally {
      await browser.close()
    }
  }

  // E3. jumpToFraction silent: true 與對照（省略 silent）
  {
    const { browser, page } = await openFresh()
    try {
      await resetHarnessEvents(page)
      await page.evaluate(() => window.jumpToFraction(0.5, { silent: true }))
      await settle()
      const events = await page.evaluate(() => window.__harnessEvents)
      const idx = await getHistoryIndex(page)
      report('E3 jumpToFraction silent 不漏出 canGoBack: true 且 index === 0', !hasCanGoBackTrue(events) && idx === 0, `${JSON.stringify(historyEvents(events))} idx=${idx}`)
    } finally {
      await browser.close()
    }
  }
  {
    const { browser, page } = await openFresh()
    try {
      await resetHarnessEvents(page)
      await page.evaluate(() => window.jumpToFraction(0.5))
      await settle()
      const events = await page.evaluate(() => window.__harnessEvents)
      const last = lastHistory(events)
      report('E4 對照：jumpToFraction 省略 silent 仍回報 (true, 1)', last?.canGoBack === true && last?.backCount === 1, JSON.stringify(last))
    } finally {
      await browser.close()
    }
  }
  {
    const { browser, page } = await openFresh()
    try {
      await resetHarnessEvents(page)
      await page.evaluate((cfi) => window.jumpToLocator(cfi, null), CFI_CH1)
      await settle()
      const events = await page.evaluate(() => window.__harnessEvents)
      const last = lastHistory(events)
      report('E5 對照：jumpToLocator 省略 silent 仍回報 (true, 1)', last?.canGoBack === true && last?.backCount === 1, JSON.stringify(last))
    } finally {
      await browser.close()
    }
  }

  // F. 無閱讀記錄的直排書首次開啟（main.js:817 回歸保護）
  {
    const { browser, page } = await openFresh({ writingMode: 'vertical' })
    try {
      const events = await page.evaluate(() => window.__harnessEvents)
      const idx = await getHistoryIndex(page)
      report('F 直排書無閱讀記錄首次開啟不出現 canGoBack: true 且 index === 0', !hasCanGoBackTrue(events) && idx === 0, `${JSON.stringify(historyEvents(events))} idx=${idx}`)
    } finally {
      await browser.close()
    }
  }

  // G. 切換橫直排、改字級、改視窗尺寸不誤增加歷史層數
  {
    const { browser, page } = await openFresh()
    try {
      await resetHarnessEvents(page)
      await page.evaluate((p) => window.applyPreferences(p), { ...BASE_PREFS, writingMode: 'vertical' })
      await settle()
      await page.evaluate((p) => window.applyPreferences(p), { ...BASE_PREFS, writingMode: 'vertical', fontSize: 1.4 })
      await settle()
      await page.setViewport({ width: 600, height: 1000, hasTouch: true })
      await settle()
      let events = await page.evaluate(() => window.__harnessEvents)
      report('G1 切換橫直排／字級／尺寸不出現 canGoBack: true', !hasCanGoBackTrue(events), JSON.stringify(historyEvents(events)))

      await page.evaluate((cfi) => window.jumpToLocator(cfi, null), CFI_CH1)
      await settle()
      await resetHarnessEvents(page)
      await page.evaluate((p) => window.applyPreferences(p), { ...BASE_PREFS, writingMode: 'horizontal', fontSize: 1.4 })
      await settle()
      const idx = await getHistoryIndex(page)
      events = await page.evaluate(() => window.__harnessEvents)
      report('G2 已跳轉一次後切換橫直排，index 仍為 1 且未誤推入', idx === 1 && !historyEvents(events).some((h) => h && h.backCount > 1), `idx=${idx} ${JSON.stringify(historyEvents(events))}`)
    } finally {
      await browser.close()
    }
  }
}

main().catch((err) => { console.error(err); process.exitCode = 2 })
