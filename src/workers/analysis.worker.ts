/**
 * 分析 Worker：把主線程上最重的三件事搬走
 *   ① 碼表解析（切列、判定漢字、建四張表、哈希、預覽）
 *   ② 五類分析重算（靜態重碼／動態選重／速度當量／簡碼效率／鍵位熱力）
 *   ③ 整句測評（詞圖 + beam 解碼 + 逐鍵延遲）
 *
 * 與主線程只通過 workerTypes.ts 的消息協議通信；所有計算都複用服務層的同一份純函數，
 * 因此 Worker 化前後的數值逐位一致。
 */

import { 生成編碼預覽, 碼表處理服務實例 } from '@/services/codeTableService'
import { 計算所有分析, 載入分析所需數據 } from '@/services/inPlaceRecomputeService'
import type { 四元Delta表, 逐鍵延遲結果 } from '@/services/sentenceEngine'
import {
  加載4gramDelta表,
  加載内置整句模型,
  建立整句引擎,
  type 整句引擎,
  評估句準率,
  評估逐鍵延遲,
} from '@/services/sentenceEngine'
import type { Worker回應, Worker請求, 列序, 碼表分隔符 } from '@/services/workerTypes'
import type { 原始碼表型别, 處理後的碼表結果介面 } from '@/types'
import { dataLoaders } from '@/utils/data-loader'

type 請求包 = Worker請求 & { id: number }

const 發出 = (消息: Worker回應): void => {
  ;(self as unknown as { postMessage(m: Worker回應): void }).postMessage(消息)
}

/** 碼表只從主線程克隆一次；之後同一方案的反覆測評都按 id 複用 */
const 碼表緩存 = new Map<number, 處理後的碼表結果介面>()
const 引擎緩存 = new Map<number, 整句引擎>()
const Delta表緩存 = new Map<number, 四元Delta表 | null>()
let 已中止 = false

async function 計算哈希(原始表: 原始碼表型别): Promise<string> {
  const 片段: string[] = []
  for (const [, [字符, 編碼]] of 原始表) 片段.push(`${字符}\t${編碼}`)
  const 編碼器 = new TextEncoder()
  const 哈希緩衝 = await crypto.subtle.digest('SHA-256', 編碼器.encode(片段.join('\n')))
  return Array.from(new Uint8Array(哈希緩衝))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('')
}

async function 解析(請求: 請求包 & { 類型: 'parse' }): Promise<void> {
  const { 文本, 最大碼長, 編碼終止指示符列表 } = 請求
  let 分隔符: 碼表分隔符 = 請求.分隔符
  let 第一列類型: 列序 = 請求.第一列類型
  let 解析結果 = await 碼表處理服務實例.解析原始碼表文本(文本, 分隔符, 第一列類型)
  let 附註 = ''

  if (解析結果.rawCodeTable.size === 0) {
    const 偵測 = await 碼表處理服務實例.偵測碼表列序(文本, 分隔符)
    if (偵測 && 偵測 !== 第一列類型) {
      const 再解析 = await 碼表處理服務實例.解析原始碼表文本(文本, 分隔符, 偵測)
      if (再解析.rawCodeTable.size > 0) {
        解析結果 = 再解析
        第一列類型 = 偵測
        附註 = `已按「${偵測}在前」解析（方案原設定是「${請求.第一列類型}在前」），方案設定已同步更正`
      }
    }
  }

  if (解析結果.rawCodeTable.size === 0) {
    for (const 候選 of ['空格', '製表符', '逗號', '分號'] as const) {
      if (候選 === 分隔符) continue
      for (const 列 of ['字符', '編碼'] as const) {
        const 再解析 = await 碼表處理服務實例.解析原始碼表文本(文本, 候選, 列)
        if (再解析.rawCodeTable.size > 0) {
          解析結果 = 再解析
          分隔符 = 候選
          第一列類型 = 列
          附註 = `已按「分隔符：${候選}、第一列：${列}」解析（與方案原設定不同），方案設定已同步更正`
          break
        }
      }
      if (解析結果.rawCodeTable.size > 0) break
    }
  }

  if (解析結果.rawCodeTable.size === 0) {
    const 統 = 解析結果.統計
    throw new Error(
      `碼表解析失敗：讀入 ${統.總行數.toLocaleString()} 行，没有認出任何漢字` +
        `（空行／註釋 ${統.空行或註釋.toLocaleString()}、無法分列 ${統.無法分列.toLocaleString()}、` +
        `非單字 ${統.非單字.toLocaleString()}、非漢字 ${統.非漢字.toLocaleString()}）。`
    )
  }

  發出({ 類型: 'progress', id: 請求.id, 完成: 1, 總: 2, 名稱: '正在整理碼表' })
  const 處理結果 = await 碼表處理服務實例.處理原始碼表(解析結果.rawCodeTable, {
    最大碼長,
    編碼終止指示符列表,
  })
  const 哈希值 = await 計算哈希(解析結果.rawCodeTable)
  發出({
    類型: 'done',
    id: 請求.id,
    結果: {
      處理結果,
      統計: 解析結果.統計,
      分隔符,
      第一列類型,
      附註,
      哈希值,
      編碼預覽: 生成編碼預覽(處理結果),
    },
  })
}

async function 重算(請求: 請求包 & { 類型: 'recompute' }): Promise<void> {
  const { 字頻表, 當量表 } = await 載入分析所需數據()
  const 結果 = await 計算所有分析(請求.碼表, 字頻表, 當量表, 請求.選重鍵表, 請求.最大碼長, 進度 =>
    發出({
      類型: 'progress',
      id: 請求.id,
      完成: 進度.完成項,
      總: 進度.總項,
      名稱: 進度.當前名稱,
    })
  )
  發出({ 類型: 'done', id: 請求.id, 結果 })
}

async function 整句(請求: 請求包 & { 類型: 'sentence' }): Promise<void> {
  if (請求.碼表) 碼表緩存.set(請求.會話, 請求.碼表)
  const 碼表 = 碼表緩存.get(請求.會話)
  if (!碼表) throw new Error('Worker 内没有對應的碼表，請重試')

  let 引擎 = 引擎緩存.get(請求.會話)
  if (!引擎) {
    const [模型, 字頻, 詞頻, delta表] = await Promise.all([
      加載内置整句模型(),
      dataLoaders
        .charAbsoluteFrequencyZhihu()
        .then(數據 => 數據 as Record<string, number>)
        .catch(() => undefined),
      dataLoaders
        .wordAbsoluteFrequencySC()
        .then(數據 => 數據 as Record<string, number>)
        .catch(() => undefined),
      加載4gramDelta表(),
    ])
    引擎 = 建立整句引擎(模型, 碼表, 字頻, 詞頻)
    引擎緩存.set(請求.會話, 引擎)
    Delta表緩存.set(請求.會話, delta表)
  }

  let 上次報告 = 0
  const 報告 = (完成: number, 總: number, 名稱: string) => {
    const 現時 = performance.now()
    if (完成 < 總 && 現時 - 上次報告 < 120) return
    上次報告 = 現時
    發出({
      類型: 'progress',
      id: 請求.id,
      完成: Math.round((完成 / Math.max(總, 1)) * 100),
      總: 100,
      名稱,
    })
  }

  const 句準 = await 評估句準率(引擎.解碼器, 碼表, 請求.句子列, {
    上限: 請求.句子列.length,
    當量表: 請求.當量表,
    詞圖: 引擎.詞圖,
    保留逐句: 請求.保留逐句,
    領域: 請求.領域,
    delta表: Delta表緩存.get(請求.會話) ?? null,
    應中止: () => 已中止,
    回調: (完成, 總) => 報告(完成, 總, '整句解碼'),
  })

  let 逐鍵延遲: 逐鍵延遲結果 | null = null
  if (!句準.已中止 && 請求.測按鍵延遲) {
    上次報告 = 0
    逐鍵延遲 = await 評估逐鍵延遲(引擎.解碼器, 碼表, 請求.句子列, {
      句數上限: 100,
      應中止: () => 已中止,
      回調: (完成, 總) => 報告(完成, 總, '按鍵延遲'),
    })
  }
  發出({
    類型: 'done',
    id: 請求.id,
    結果: { 句準, 逐鍵延遲, delta表命中: (Delta表緩存.get(請求.會話) ?? null) !== null },
  })
}

const 工作者 = self as unknown as {
  onmessage: ((事件: MessageEvent<請求包>) => void) | null
}

工作者.onmessage = (事件: MessageEvent<請求包>) => {
  const 請求 = 事件.data
  if (請求.類型 === 'abort') {
    已中止 = true
    return
  }
  已中止 = false
  const 執行 = async () => {
    switch (請求.類型) {
      case 'parse':
        await 解析(請求)
        break
      case 'recompute':
        await 重算(請求)
        break
      case 'sentence':
        await 整句(請求)
        break
    }
  }
  執行().catch(錯誤 =>
    發出({
      類型: 'error',
      id: 請求.id,
      訊息: 錯誤 instanceof Error ? 錯誤.message : String(錯誤),
    })
  )
}
