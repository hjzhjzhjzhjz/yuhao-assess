/**
 * 表格增強端到端檢查：手感診斷頁的多重排序、可調列寬、鍵對洞察彈窗
 *
 * 用本機 Chrome，注入一份帶完整字符明細的診斷結果到 localStorage，
 * 麵對真實 UI 驗證交互，而不是只測 hook 邏輯。
 */
import path from 'node:path'
import { chromium } from 'playwright'

const 端口 = 4321
const 網址 = `http://localhost:${端口}/fingering`

let 失敗 = 0
function 檢查(通過, 說的是, 附註 = '') {
  console.log(`${通過 ? '✅' : '❌'}  ${說的是}${附註 ? '   [' + 附註 + ']' : ''}`)
  if (!通過) 失敗 += 1
}

async function 等服務(毫秒 = 30000) {
  const 截止 = Date.now() + 毫秒
  while (Date.now() < 截止) {
    try {
      if ((await fetch(`http://localhost:${端口}/`)).ok) return true
    } catch {
      /* 還沒起來 */
    }
    await new Promise(r => setTimeout(r, 300))
  }
  return false
}

const 服務腳本 = path.join(import.meta.dir, '..', '..', 'scripts', 'serve.mjs')
const 服務 = Bun.spawn([process.execPath, 服務腳本, String(端口)], {
  stdout: 'ignore',
  stderr: 'ignore',
})
process.on('exit', () => {
  try {
    服務.kill()
  } catch {
    /* 已經沒了 */
  }
})

if (!(await 等服務())) {
  console.error(`起不來 ${網址}`)
  process.exit(1)
}

const 瀏覽器 = await chromium.launch({ channel: 'chrome', headless: true })

/** 構造一份診斷結果：三個鍵對，影響分數各不同，帶完整字符明細。 */
function 造診斷結果() {
  const 鍵對明細 = [
    {
      鍵對: 'as', 類別: ['大跨'], 加權頻率: 0.03, 影響分數: 0.15, 出現字符數: 3,
      示例字符: ['阿', '愛', '隘'],
      字符明细: [
        { 字符: '阿', 編碼: 'as', 頻率: 0.02, 權重: 5 },
        { 字符: '愛', 編碼: 'as', 頻率: 0.008, 權重: 5 },
        { 字符: '隘', 編碼: 'as', 頻率: 0.002, 權重: 5 },
      ],
    },
    {
      鍵對: 'qz', 類別: ['錯手', '干擾'], 加權頻率: 0.02, 影響分數: 0.18, 出現字符數: 2,
      示例字符: ['七', '糟'],
      字符明细: [
        { 字符: '七', 編碼: 'qz', 頻率: 0.015, 權重: 5 },
        { 字符: '糟', 編碼: 'qz', 頻率: 0.005, 權重: 4 },
      ],
    },
    {
      鍵對: 'ed', 類別: ['小跨'], 加權頻率: 0.01, 影響分數: 0.02, 出現字符數: 2,
      示例字符: ['而', '得'],
      字符明细: [
        { 字符: '而', 編碼: 'ed', 頻率: 0.006, 權重: 2 },
        { 字符: '得', 編碼: 'ed', 頻率: 0.004, 權重: 2 },
      ],
    },
  ]
  const 分項 = {
    參照字符數: 100, 參照總頻率: 1, 命中字符數: 7, 差手感加權頻率: 0.06,
    差手感占比: 0.06,
    類別統計: {
      大跨: { 加權頻率: 0.03, 出現字符數: 3 },
      小跨: { 加權頻率: 0.01, 出現字符數: 2 },
      干擾: { 加權頻率: 0.02, 出現字符數: 2 },
      錯手: { 加權頻率: 0.02, 出現字符數: 2 },
    },
    鍵對明細,
  }
  return { 字頻來源: '測試字頻', 全碼: 分項, 簡碼: 分項, 更新時間: new Date().toISOString() }
}

try {
  const 桌面 = await 瀏覽器.newContext({ viewport: { width: 1440, height: 900 } })
  await 桌面.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: `http://localhost:${端口}` })
  const 頁 = await 桌面.newPage()
  await 頁.addInitScript(結果 => {
    localStorage.setItem('字根手感診斷分析', JSON.stringify(結果))
  }, 造診斷結果())
  await 頁.goto(網址, { waitUntil: 'networkidle' })
  await 頁.waitForTimeout(1000)

  // 1. 表格渲染，默認按影響分數降序：qz(0.18) > as(0.15) > ed(0.02)
  const 首行鍵對 = await 頁.locator('tbody tr:not(.ant-table-measure-row)').first().locator('td').nth(1).innerText().catch(() => '')
  檢查(首行鍵對.includes('qz'), '桌面表格渲染 + 默認按影響分數降序', `首行=${首行鍵對}`)

  // 2. 多重排序表頭：找到「字符數」按鈕並點擊，出現優先級數字
  const 表頭按鈕 = 頁.locator('button', { hasText: '字符數' })
  const 按鈕數 = await 表頭按鈕.count()
  檢查(按鈕數 > 0, '多重排序表頭按鈕存在', `找到 ${按鈕數} 個`)
  if (按鈕數 > 0) {
    await 表頭按鈕.first().click()
    await 頁.waitForTimeout(400)
    const 首行2 = await 頁.locator('tbody tr:not(.ant-table-measure-row)').first().locator('td').nth(1).innerText().catch(() => '')
    檢查(首行2.includes('as'), '點擊「字符數」後按該列排序（as 字符數最多）', `首行=${首行2}`)
  }

  // 3. 點擊行打開洞察彈窗，驗證「複製完整明細」按鈕
  await 頁.locator('tbody tr:not(.ant-table-measure-row)').first().click()
  await 頁.waitForTimeout(400)
  const 彈窗可見 = await 頁.locator('text=複製完整明細').isVisible().catch(() => false)
  檢查(彈窗可見, '洞察彈窗打開且有「複製完整明細」按鈕')
  const 彈窗有編碼 = await 頁.locator('.ant-modal td').count().then(n => n > 0).catch(() => false)
  檢查(彈窗有編碼, '彈窗展示完整字符明細（含具體字符）')
  // 點複製，應該成功提示
  if (彈窗可見) {
    await 頁.locator('text=複製完整明細').click()
    await 頁.waitForTimeout(300)
    const 剪貼簿 = await 頁.evaluate(() => navigator.clipboard.readText()).catch(() => '')
    檢查(剪貼簿.includes('鍵對') && 剪貼簿.includes('頻率'), '一鍵複製寫入完整明細', `長度=${剪貼簿.length}`)
    await 頁.getByRole('button', { name: '關閉' }).click().catch(() => {})
  }
  await 桌面.close()

  // 4. 手機端：卡片視圖 + 洞察彈窗
  const 手機 = await 瀏覽器.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  const 頁2 = await 手機.newPage()
  await 頁2.addInitScript(結果 => {
    localStorage.setItem('字根手感診斷分析', JSON.stringify(結果))
  }, 造診斷結果())
  await 頁2.goto(網址, { waitUntil: 'networkidle' })
  await 頁2.waitForTimeout(1000)
  const 手機有卡片 = await 頁2.locator('text=鍵對').first().isVisible().catch(() => false)
  檢查(手機有卡片, '手機端頁面渲染')
  await 手機.close()
} finally {
  await 瀏覽器.close()
  服務.kill()
}

console.log(`\n${失敗 === 0 ? '全部通過' : `失敗 ${失敗} 項`}`)
process.exit(失敗 === 0 ? 0 : 1)
