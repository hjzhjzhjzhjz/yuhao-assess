/**
 * 本地方案端到端檢查
 *
 * 為什麼要有這一支：本地方案這一路的毛病都是「編譯過、類型對、頁面也畫得出來，
 * 可是存進 localStorage 的東西是空的」。單元測試照不到，只有真點一遍才看得見。
 *
 * 用本機裝好的瀏覽器（先找 Chrome，沒有就退 Edge），不下載 Playwright 自帶的那一份。
 * 部署工作流會在 build 之後跑這一支，失敗即阻斷 Pages 部署。
 */

import path from 'node:path'
import { chromium } from 'playwright'

const 端口 = 4319
const 網址 = `http://localhost:${端口}/`

let 失敗 = 0
function 檢查(通過, 說的是, 附註 = '') {
  console.log(`${通過 ? '✅' : '❌'}  ${說的是}${附註 ? '   [' + 附註 + ']' : ''}`)
  if (!通過) 失敗 += 1
}

async function 等服務(毫秒 = 30000) {
  const 截止 = Date.now() + 毫秒
  while (Date.now() < 截止) {
    try {
      if ((await fetch(網址)).ok) return true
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
  console.error(`起不來 ${網址}——先 bun run build 再跑這一支`)
  process.exit(1)
}

async function 開瀏覽器() {
  const 失敗原因 = []
  for (const 牌子 of ['chrome', 'msedge']) {
    try {
      const b = await chromium.launch({ channel: 牌子 })
      console.log(`瀏覽器：${牌子}\n`)
      return b
    } catch (e) {
      失敗原因.push(`${牌子}: ${String(e).split('\n')[0]}`)
    }
  }
  // CI 上 ubuntu runner 未必有 Chrome/Edge；這裏才用預先裝好的 Playwright Chromium。
  if (process.env.CI) {
    try {
      const b = await chromium.launch()
      console.log('瀏覽器：playwright chromium\n')
      return b
    } catch (e) {
      失敗原因.push(`playwright chromium: ${String(e).split('\n')[0]}`)
    }
  }
  console.error('找不到可用瀏覽器：\n  ' + 失敗原因.join('\n  '))
  process.exit(1)
}

const 瀏覽器 = await 開瀏覽器()
/* Playwright 1.66 新特性：locator 只匹配可見元素，避免 Table 隱藏測量行等節點干擾 */
const 頁 = await 瀏覽器.newPage({
  viewport: { width: 1500, height: 950 },
  locateOnlyVisible: true,
})
const 頁面報錯 = []
頁.on('pageerror', e => 頁面報錯.push(String(e)))

const 標題 = () =>
  頁
    .locator('h1')
    .first()
    .innerText()
    .then(s => s.trim())
const 本地存檔 = () =>
  頁.evaluate(() => {
    const 列表 = JSON.parse(localStorage.getItem('yuhao-assess:local-schemes') || '[]')
    const 當前 = JSON.parse(localStorage.getItem('yuhao-assess:current-local-scheme-id') || 'null')
    const 當前方案 = 列表.find(x => x.元數據.標識符 === 當前)
    return {
      列表: 列表.map(x => ({ 名: x.元數據.方案名, 結果數: Object.keys(x.測評結果 ?? {}).length })),
      當前,
      當前的結果: Object.keys(當前方案?.測評結果 ?? {}),
    }
  })

async function 打開導航() {
  await 頁.getByRole('button', { name: '打開導航選單' }).click()
  await 頁.getByRole('menuitem', { name: '首頁' }).waitFor()
}

await 頁.goto(網址, { waitUntil: 'networkidle' })
await 頁.evaluate(() => localStorage.clear())
await 頁.reload({ waitUntil: 'networkidle' })
await 頁.locator('button[aria-pressed]').first().waitFor({ timeout: 30000 })

檢查(
  (await 頁.getByRole('heading', { name: '本地方案', level: 4 }).count()) === 0,
  '沒有本地方案時，本地方案區不畫出來'
)

// ── 選一個內建方案 ──────────────────────────────────────────────────────────
const 方案卡 = 頁.locator('button[aria-pressed]').first()
const 方案名 = (await 方案卡.innerText()).split('\n')[0].trim()
await 方案卡.click()
await 頁.waitForFunction(
  name => document.querySelector('h1')?.textContent?.trim() === name,
  方案名,
  {
    timeout: 20000,
  }
)
檢查((await 標題()) === 方案名, `首頁卡片切到內建方案「${方案名}」`)

// ── 克隆 ─────────────────────────────────────────────────────────────────────
const 當前卡 = 頁.locator('button[aria-pressed="true"]').first()
await 當前卡.locator('button:has(.anticon-copy)').click()
await 頁.waitForFunction(
  () => JSON.parse(localStorage.getItem('yuhao-assess:local-schemes') || '[]').length === 2
)

const 存檔 = await 本地存檔()
檢查(存檔.列表.length === 2, '本地列表兩份：原方案快照 ＋ 克隆', JSON.stringify(存檔.列表))
const 七類結果 = [
  '靜態重碼分析',
  '動態選重分析',
  '速度當量分析',
  '簡碼效率分析',
  '鍵位熱力',
  '字根手感',
  '整句測評',
]
檢查(
  七類結果.every(名 => 存檔.當前的結果.includes(名)),
  '克隆出來的那一份把七類測評結果都存進了 localStorage',
  存檔.當前的結果.join('、') || '空的'
)
檢查(
  存檔.當前的結果.includes('鍵位熱力') && 存檔.當前的結果.includes('速度當量分析'),
  '鍵位熱力與速度當量都在克隆快照裏',
  存檔.當前的結果.join('、')
)
檢查(
  存檔.當前的結果.includes('字根手感') && 存檔.當前的結果.includes('整句測評'),
  '字根手感與整句測評也都在克隆快照裏',
  存檔.當前的結果.join('、')
)

await 頁.waitForTimeout(1200)
檢查((await 標題()).includes('Copy on'), '克隆後當前方案改名成「原名 Copy on …」', await 標題())

// ── 靜態重碼結果還在 ────────────────────────────────────────────────────────
await 打開導航()
await 頁.getByRole('menuitem', { name: '分析' }).click()
await 頁.locator('.ant-table-tbody tr').first().waitFor({ timeout: 20000 })
檢查((await 頁.locator('.ant-table-tbody tr').count()) > 0, '克隆方案下靜態重碼結果仍在')

// ── 碼表解析：字集覆蓋面板默認可見 ──────────────────────────────────────────
await 打開導航()
await 頁.getByRole('menuitem', { name: '首頁' }).click()
await 頁.locator('button[aria-pressed="true"]').first().waitFor()
await 頁
  .locator('button[aria-pressed="true"]')
  .first()
  .locator('button:has(.anticon-upload)')
  .click()
await 頁.getByText('字集覆蓋', { exact: false }).first().waitFor({ timeout: 20000 })
檢查(
  (await 頁.getByText('字集覆蓋', { exact: false }).count()) > 0,
  '碼表解析彈窗裏字集覆蓋面板默認可見'
)
const 自動抓取開關 = 頁.getByRole('switch', { name: '載入時自動抓取並解析' })
檢查((await 自動抓取開關.getAttribute('aria-checked')) === 'false', '碼表解析默認不自動聯網抓取')
檢查(
  (await 頁.getByText('最快，不聯網', { exact: false }).count()) > 0,
  '碼表解析突出本地文件與本機緩存入口'
)
await 頁.keyboard.press('Escape')
await 頁.waitForTimeout(500)

// ── 對比頁 ───────────────────────────────────────────────────────────────────
await 打開導航()
await 頁.getByRole('menuitem', { name: '方案對比' }).click()
await 頁
  .getByRole('button', { name: /選\s*擇\s*對\s*比\s*方\s*案/ })
  .first()
  .click()
await 頁
  .locator('.ant-modal, [role="dialog"]')
  .filter({ hasText: '選擇對比方案' })
  .first()
  .waitFor()
const 彈窗 = await 頁
  .locator('.ant-modal, [role="dialog"]')
  .filter({ hasText: '選擇對比方案' })
  .first()
  .innerText()
檢查(
  /本地方案/.test(彈窗) && /内置方案|內置方案/.test(彈窗),
  '彈窗分「本地方案」與「內置方案」兩區'
)

檢查(頁面報錯.length === 0, '整趟沒有 page error', 頁面報錯.slice(0, 3).join(' | '))

await 瀏覽器.close()
console.log(失敗 === 0 ? '\n全部通過' : `\n${失敗} 項沒過`)
process.exit(失敗 === 0 ? 0 : 1)
