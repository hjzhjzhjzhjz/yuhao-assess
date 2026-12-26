import { InboxOutlined, ReloadOutlined, ThunderboltOutlined } from '@ant-design/icons'
import type { UploadProps } from 'antd'
import {
  Alert,
  Button,
  Input,
  Progress,
  Select,
  Space,
  Spin,
  Switch,
  Table,
  Typography,
  Upload,
} from 'antd'
import { useAtom, useSetAtom, useStore } from 'jotai'
import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  原始碼表原子狀態,
  碼表元數據原子狀態,
  碼表加載中原子狀態,
  碼表原子狀態,
  編碼預覽數據原子狀態,
  解析統計原子狀態,
} from '@/atoms'
import { 當前方案原子狀態 } from '@/atoms/scheme'
import { CharsetCoveragePanel } from '@/components/CharsetCoveragePanel'
import { HoloRootTablePanel } from '@/components/HoloRootTable'
import { ParseStatsPanel } from '@/components/ParseStatsPanel'
import { 取内置碼表路徑, 讀取内置碼表 } from '@/services/bundledCodeTableService'
import {
  下載碼表文本,
  type 碼表下載結果,
  讀取碼表下載緩存,
} from '@/services/codeTableDownloadService'
import { 生成編碼預覽 } from '@/services/codeTableService'
import { 保存碼表 } from '@/services/codeTableStore'
import { 原地重算所有分析 } from '@/services/inPlaceRecomputeService'
import { worker可用, 請求Worker } from '@/services/workerClient'
import type { 解析回傳 } from '@/services/workerTypes'
import { 偵測碼表配置, type 碼表配置偵測結果 } from '@/utils/codeTableDetect'
import { type 文本編碼, 解碼文本 } from '@/utils/decodeText'

/** antd 6 主入口未直接導出 RcFile，從 UploadProps 推導等價類型 */
type RcFile = Parameters<NonNullable<UploadProps['beforeUpload']>>[0]

const { Title, Paragraph, Text, Link } = Typography
const { Option } = Select

const CodeTableParserContent: React.FC = () => {
  const store = useStore()

  // Jotai 狀態
  const [當前方案, 設置當前方案] = useAtom(當前方案原子狀態)
  const 設置原始碼表 = useSetAtom(原始碼表原子狀態)
  const 設置碼表 = useSetAtom(碼表原子狀態)
  const 設置碼表元數據 = useSetAtom(碼表元數據原子狀態)
  const [加載中, 設置加載中] = useAtom(碼表加載中原子狀態)

  // 原子狀態
  const [編碼預覽數據, 設置編碼預覽數據] = useAtom(編碼預覽數據原子狀態)
  const 設置解析統計 = useSetAtom(解析統計原子狀態)

  // 本地狀態
  const [選中的文件, 設置選中的文件] = useState<RcFile | null>(null)
  /* 下载缓存状态：命中时显示「本机缓存」，让优化可见 */
  const [緩存提示, 設置緩存提示] = useState<string | null>(null)
  const [有緩存, 設置有緩存] = useState(false)
  /* 上傳/抓取後對文本抽樣偵測出的配置；使用者可在下方下拉框手動覆蓋 */
  const [偵測結果, 設置偵測結果] = useState<碼表配置偵測結果 | null>(null)
  /* 使用者是否有手動改過配置——改過就不再用偵測值覆蓋下拉框 */
  const 手動改過配置 = useRef(false)
  const [文件預覽數據, 設置文件預覽數據] = useState<string[]>([])
  const [錯誤信息, 設置錯誤信息] = useState<string | null>(null)
  const [成功信息, 設置成功信息] = useState<string | null>(null)
  const [文件搜索關鍵詞, 設置文件搜索關鍵詞] = useState('')
  /* 十幾萬行 × 每次渲染重新 map：解析期間進度一刷新就白算一遍，改成記憶 */
  const 文件行數據 = useMemo(
    () =>
      文件預覽數據
        .map((行, 索引) => ({ key: 索引, 行號: 索引 + 1, 内容: 行 }))
        .filter(item => !文件搜索關鍵詞 || item.内容.includes(文件搜索關鍵詞)),
    [文件預覽數據, 文件搜索關鍵詞]
  )
  /* 解析這幾秒到底在幹什麽：下載、讀文件、切列、整理碼表、重算分析各有各的慢法，
     一句「解析中...」看不出卡在哪一步。統一放一條帶階段文字的進度條。 */
  const [進度, 設置進度] = useState<{ 標題: string; 説明: string; 百分?: number } | null>(null)

  /* 載入彈窗時自動抓取＋解析：官方站點動輒幾分鐘，默認關；
     優先直接上傳本地文件或讀本機緩存，用户需要時再手動打開（記到本機）。 */
  const [自動抓取, 設置自動抓取] = useState(() => {
    try {
      return localStorage.getItem('yuhao-assess-auto-fetch') === '1'
    } catch {
      return false
    }
  })
  const 已調度自動抓取 = useRef(false)
  const 切換自動抓取 = (值: boolean) => {
    設置自動抓取(值)
    try {
      localStorage.setItem('yuhao-assess-auto-fetch', 值 ? '1' : '0')
    } catch {
      /* 隱私模式存不下也衹影響下次的默認值 */
    }
  }

  /* 隨站點預裝的内置碼表：命中時直接讀同源靜態資源，不發任何外部請求 */
  const 内置碼表路徑 = useMemo(
    () => 取内置碼表路徑(當前方案?.元數據.標識符, 當前方案?.元數據.碼表下載鏈接),
    [當前方案?.元數據.標識符, 當前方案?.元數據.碼表下載鏈接]
  )

  // 方案切換時刷新「本机缓存」状态，决定「強制刷新」按钮是否可用
  useEffect(() => {
    if (内置碼表路徑) {
      設置有緩存(true)
      設置緩存提示('已内置碼表（隨站點預裝，無需聯網）')
      return
    }
    const url = 當前方案?.元數據.碼表下載鏈接
    if (!url) {
      設置有緩存(false)
      設置緩存提示(null)
      return
    }
    void 讀取碼表下載緩存(url).then(記録 => {
      設置有緩存(!!記録)
      設置緩存提示(
        記録
          ? `本机缓存：${new Date(記録.時間戳).toLocaleString()}（${(記録.文本.length / 10000).toFixed(1)} 万字）`
          : null
      )
    })
  }, [内置碼表路徑, 當前方案?.元數據.碼表下載鏈接])

  // 讀取文件：按 BOM／UTF-8／GBK 順序解碼，順帶回報實際編碼
  const 讀取文件 = async (file: RcFile): Promise<{ 文本: string; 編碼: 文本編碼 }> => {
    const 緩衝 = await file.arrayBuffer()
    return 解碼文本(緩衝)
  }

  /**
   * 抽樣偵測分隔符與列序並回填方案配置。使用者手動改過配置後就不再覆蓋，
   * 避免把使用者的選擇沖掉。兩條入口（上傳、抓取）讀到文本後都調這裏。
   */
  const 偵測並套用配置 = (文本: string) => {
    const 偵測 = 偵測碼表配置(文本)
    設置偵測結果(偵測)
    if (!偵測 || !當前方案 || 手動改過配置.current) return
    設置當前方案({
      ...當前方案,
      元數據: { ...當前方案.元數據, 更新時間: new Date().toISOString() },
      碼表元數據: {
        分隔符: 偵測.分隔符,
        第一列類型: 偵測.第一列類型,
      },
    })
  }

  // 把 Worker 解析結果寫回全局狀態（共用邏輯）
  const 處理碼表 = async (
    解析結果: 解析回傳,
    文件名: string,
    原始文本: string,
    來源: 'upload' | 'fetch',
    文本編碼?: 文本編碼
  ) => {
    const { 處理結果, 統計, 哈希值, 分隔符, 第一列類型, 附註 } = 解析結果
    const 總字符數 = 處理結果.全碼表.size

    // 統計落盤到 atom，供解析統計面板展示（跳過原因與樣本）
    設置解析統計(統計)

    // 設置全局狀態
    設置原始碼表('')
    設置碼表元數據({
      uploadTime: Date.now(),
    })
    設置碼表(處理結果)

    // 存到本機：下次刷新/重開標籤不用再上傳（抓取的成本尤其高）。
    // 存不下（隱私模式、超額）就算了，不影響本次解析。
    void 保存碼表({
      文本: 原始文本,
      檔名: 文件名,
      來源,
      方案標識符: 當前方案?.元數據.標識符 ?? '',
      字符數: 總字符數,
      時間戳: Date.now(),
      參數: {
        分隔符,
        第一列類型,
        最大碼長: 當前方案?.方案參數.最大碼長 ?? 4,
        編碼終止指示符列表: 當前方案?.方案參數.編碼終止指示符列表,
      },
    })

    // 更新當前方案的碼表元數據和更新時間
    if (當前方案 && 當前方案.碼表元數據) {
      設置當前方案({
        ...當前方案,
        元數據: {
          ...當前方案.元數據,
          更新時間: new Date().toISOString(),
        },
        碼表元數據: {
          分隔符,
          第一列類型,
          哈希值,
          總字符數,
        },
      })
    }

    // 生成編碼預覽（每字符一行，與恢復路徑共用同一份實現）
    設置編碼預覽數據(生成編碼預覽(處理結果))
    設置文件預覽數據([]) // 隱藏源文件預覽

    const 跳過説明 = (() => {
      if (!統計) return ''
      const 跳過 = 統計.非漢字 + 統計.非單字 + 統計.無法分列
      if (跳過 === 0) return ''
      const 細項 = [
        統計.非漢字 ? `非漢字 ${統計.非漢字.toLocaleString()}` : '',
        統計.非單字 ? `詞組 ${統計.非單字.toLocaleString()}` : '',
        統計.無法分列 ? `無法分列 ${統計.無法分列.toLocaleString()}` : '',
      ].filter(Boolean)
      // 官方表裏常混着韓文音節、〇、康熙部首這類非 CJK 字符，逐個解釋一句，
      // 免得以爲是解析漏了
      const 説明 = 統計.非漢字 > 0 ? '（韓文音節、〇、康熙部首等非 CJK 字符不參與形碼測評）' : ''
      return `；讀入 ${統計.總行數.toLocaleString()} 行，跳過 ${跳過.toLocaleString()} 行：${細項.join('、')}${説明}`
    })()
    const 編碼説明 = 文本編碼 && 文本編碼 !== 'utf-8' ? `，按 ${文本編碼.toUpperCase()} 解碼` : ''

    設置成功信息(
      `碼表解析完成！共 ${總字符數.toLocaleString()} 個字符${跳過説明}${編碼説明}，${
        處理結果.詞語全碼加選重鍵表 ? '包含詞語數據' : '僅單字數據'
      }，哈希值：${哈希值.substring(0, 16)}...${附註 ? `。${附註}` : ''}`
    )

    // 解析成功後原地重算所有分析（不跳轉頁面、不關閉彈窗）
    設置進度({ 標題: '正在重算分析', 説明: '加載字頻與當量表（0/5）' })
    try {
      const 結果 = await 原地重算所有分析(store, ({ 完成項, 總項, 當前名稱 }) => {
        設置進度({ 標題: '正在重算分析', 説明: `${當前名稱}（${完成項}/${總項}）` })
      })
      if (結果.成功) {
        設置成功信息(
          `碼表解析完成（${總字符數.toLocaleString()} 字符）${跳過説明}，並已重算全部分析：${結果.已計算.join('、')}${
            附註 ? `。${附註}` : ''
          }`
        )
      } else {
        設置錯誤信息(`碼表解析完成，但重算失敗：${結果.錯誤 ?? '未知錯誤'}`)
      }
    } catch (error) {
      設置錯誤信息(
        `碼表解析完成，但重算失敗：${error instanceof Error ? error.message : '未知錯誤'}`
      )
    } finally {
      設置進度(null)
    }
  }

  // 解析指定文件（不管理加載中狀態，由調用方負責）
  // 已讀：抓取路徑已經解過一次文本了，直接傳進來，免得再 arrayBuffer + 解碼一遍
  const 解析碼表文件 = async (
    文件: RcFile,
    來源: 'upload' | 'fetch',
    已讀?: { 文本: string; 編碼: 文本編碼 }
  ) => {
    if (!當前方案) {
      設置錯誤信息('請先在首頁選擇或創建方案')
      return
    }

    設置編碼預覽數據([])

    try {
      設置進度({ 標題: '正在解析碼表', 説明: '正在讀取文件…' })
      const { 文本, 編碼 } = 已讀 ?? (await 讀取文件(文件))

      /* 抓取＋解析同一輪裏，偵測回填的 atom 更新還没生效，
         直接拿舊的方案配置解析會把「編碼在前」的表當「字符在前」，解析出的 key 全是編碼、
         字集覆蓋全 0。這裏按剛抓到的文本重算一次配置（用户手動改過就以方案爲準）。 */
      const 偵測 = 已讀 && !手動改過配置.current ? 偵測碼表配置(文本) : null
      const 宣告分隔符 = 偵測?.分隔符 ?? 當前方案.碼表元數據?.分隔符 ?? '製表符'
      const 宣告列序 = 偵測?.第一列類型 ?? 當前方案.碼表元數據?.第一列類型 ?? '字符'
      設置進度({ 標題: '正在解析碼表', 説明: '正在切分各列、判定漢字…' })
      if (!worker可用()) throw new Error('分析 Worker 不可用，請刷新頁面重試')
      const 解析結果 = await 請求Worker<解析回傳>(
        {
          類型: 'parse',
          文本,
          分隔符: 宣告分隔符,
          第一列類型: 宣告列序,
          最大碼長: 當前方案.方案參數.最大碼長,
          編碼終止指示符列表: 當前方案.方案參數.編碼終止指示符列表 ?? [],
        },
        (完成, 總, 名稱) => {
          設置進度({ 標題: 名稱, 説明: `${完成}/${總}` })
        }
      )

      await 處理碼表(解析結果, 文件.name, 文本, 來源, 編碼)
    } catch (error) {
      設置進度(null)
      設置錯誤信息(error instanceof Error ? error.message : '解析失敗')
    }
  }

  // 下載碼表並生成虚拟文件；失敗時返回 null（錯誤信息已就位）
  // 之所以把文件與已解碼的文本一起返回，是因爲「抓取＋解析」要接着解析，
  // 此時 設置選中的文件 引起的狀態更新還没生效，只能用返回值傳遞；
  // 順帶把文本帶回去，抓取路徑就不必再 arrayBuffer + 解碼一遍。
  const 下載碼表文件 = async (
    選項: { 強制刷新?: boolean } = {}
  ): Promise<{
    文件: RcFile
    文本: string
    編碼: 文本編碼
  } | null> => {
    if (!當前方案?.元數據.碼表下載鏈接) {
      設置錯誤信息('没有碼表下載鏈接')
      return null
    }

    // 官方站點很慢（實測 2–6 KB/s，一份 1.2 MB 的表要幾分鐘），
    // 不設上限就會一直轉圈、用户以爲卡死；超時後給明確的替代方案。
    /* 上一輪的九萬多行編碼預覽還掛在下面，新一輪下載期間它會跟着進度條一起重繪，
       既費渲染也讓人以爲已經解析完了 */
    設置編碼預覽數據([])

    /* 内置碼表優先：同源靜態文件，没有網絡瓶頸；只有「強制刷新」才走外鏈 */
    if (内置碼表路徑 && !選項.強制刷新) {
      設置進度({ 標題: '正在讀取内置碼表', 説明: '已隨站點預裝，直接解析，不聯網…' })
      try {
        const { 文本, 編碼 } = await 讀取内置碼表(内置碼表路徑)
        手動改過配置.current = false
        偵測並套用配置(文本)
        const 虚拟文件 = new window.File([文本], 當前方案.元數據.標識符 + '.txt', {
          type: 'text/plain',
        }) as RcFile
        設置選中的文件(虚拟文件)
        設置有緩存(true)
        設置緩存提示('已使用内置碼表（隨站點預裝，無需聯網）')
        return { 文件: 虚拟文件, 文本, 編碼 }
      } catch (error) {
        設置錯誤信息(error instanceof Error ? error.message : '内置碼表讀取失敗')
        return null
      } finally {
        設置進度(null)
      }
    }

    const 連結 = 當前方案.元數據.碼表下載鏈接
    const 控制器 = new AbortController()
    const 計時器 = setTimeout(() => 控制器.abort(), 180_000)
    const 現有緩存 = 選項.強制刷新 ? null : await 讀取碼表下載緩存(連結)
    設置進度({
      標題: 現有緩存 ? '正在讀取本機緩存' : '正在下載碼表',
      説明: 現有緩存 ? '直接使用已下載的碼表，不聯網…' : '正在檢查本機緩存…',
    })

    try {
      const 結果: 碼表下載結果 = await 下載碼表文本(連結, {
        強制刷新: 選項.強制刷新,
        信號: 控制器.signal,
        進度: (已收, 總長) => {
          /* 服務器開 gzip 時 content-length 是壓縮後的大小，收到字節會超過它；
             這時不顯示總量與百分比，免得「0.99 MB / 0.59 MB」這種數字 */
          const 有總量 = 總長 > 0 && 已收 <= 總長
          設置進度({
            標題: '正在下載碼表',
            説明: `已收到 ${(已收 / 1024 / 1024).toFixed(2)} MB${
              有總量 ? ` / ${(總長 / 1024 / 1024).toFixed(2)} MB` : ''
            }`,
            百分: 有總量 ? Math.min(99, Math.round((已收 / 總長) * 100)) : undefined,
          })
        },
      })
      const { 文本, 編碼 } = 結果
      設置有緩存(true)
      設置緩存提示(`本机缓存：${new Date(結果.時間戳).toLocaleString()}`)
      手動改過配置.current = false
      偵測並套用配置(文本)

      // 创建一个虚拟文件对象（用于后续解析）
      const 虚拟文件 = new window.File([文本], 當前方案.元數據.標識符 + '.txt', {
        type: 'text/plain',
      }) as RcFile
      設置選中的文件(虚拟文件)

      return { 文件: 虚拟文件, 文本, 編碼 }
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        設置錯誤信息(
          '下載超時（180 秒）。官方站點可能很慢或暫時不通，建議先在流覽器裏打開下載鏈接、' +
            '存成本地文件再用「上傳」解析。'
        )
      } else {
        設置錯誤信息(error instanceof Error ? error.message : '抓取失敗')
      }
      return null
    } finally {
      clearTimeout(計時器)
      設置進度(null)
    }
  }

  // 抓取＋解析（方案帶下載鏈接時的手動聯網入口；有緩存時會直接命中，不下載）
  const 抓取並解析 = async (強制刷新 = false) => {
    已調度自動抓取.current = true
    設置加載中(true)
    設置錯誤信息(null)
    設置成功信息(null)

    try {
      const 結果 = await 下載碼表文件({ 強制刷新 })
      if (結果) {
        await 解析碼表文件(結果.文件, 'fetch', { 文本: 結果.文本, 編碼: 結果.編碼 })
      }
    } finally {
      設置加載中(false)
    }
  }

  /** 直接用本機緩存或内置碼表解析：整個過程不發任何外部請求 */
  const 解析本機緩存 = async () => {
    if (内置碼表路徑) {
      await 抓取並解析(false)
      return
    }
    const url = 當前方案?.元數據.碼表下載鏈接
    if (!url || !當前方案) return
    已調度自動抓取.current = true
    設置加載中(true)
    設置錯誤信息(null)
    設置成功信息(null)

    try {
      設置進度({ 標題: '正在讀取本機緩存', 説明: '直接使用已下載的碼表，不聯網…' })
      const 記録 = await 讀取碼表下載緩存(url)
      if (!記録) {
        設置錯誤信息('本機没有可用緩存，請直接拖入本地碼表文件解析（最快），或點「聯網抓取+解析」')
        return
      }
      const 虚拟文件 = new window.File([記録.文本], 當前方案.元數據.標識符 + '.txt', {
        type: 'text/plain',
      }) as RcFile
      手動改過配置.current = false
      偵測並套用配置(記録.文本)
      設置選中的文件(虚拟文件)
      await 解析碼表文件(虚拟文件, 'fetch', { 文本: 記録.文本, 編碼: 記録.編碼 })
    } finally {
      設置進度(null)
      設置加載中(false)
    }
  }

  /* 載入即抓：方案帶下載鏈接、本機没有恢復出碼表、烟草也正在進站恢復時，
     自動跑一次「抓取＋解析」。延遲幾百毫秒是爲了等 MainLayout 的進站恢復先設好加載標誌，
     不然兩邊會同時下載同一份表。衹調度一次；手動選了文件/已有碼表就不再摻和。 */
  useEffect(() => {
    if (!自動抓取 || 已調度自動抓取.current) return
    if (!當前方案?.元數據.碼表下載鏈接 && !内置碼表路徑) return
    if (store.get(碼表原子狀態)) {
      已調度自動抓取.current = true
      return
    }
    if (加載中 || 選中的文件 || 編碼預覽數據.length > 0) return

    const 定時器 = window.setTimeout(() => {
      if (已調度自動抓取.current) return
      if (store.get(碼表原子狀態) || store.get(碼表加載中原子狀態)) return
      if (store.get(碼表原子狀態)) return
      已調度自動抓取.current = true
      設置成功信息(
        内置碼表路徑 ? '已自動解析内置碼表（無需聯網）' : '未找到本機緩存的碼表，已自動抓取並解析'
      )
      void 抓取並解析()
    }, 600)
    return () => window.clearTimeout(定時器)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 抓取並解析每次渲染都重建，加進去會讓下面的 600ms 定時器被反覆重置
  }, [當前方案, 内置碼表路徑, 加載中, 選中的文件, 編碼預覽數據.length, 自動抓取, store])

  // 處理文件上傳
  const 處理文件變化 = async (file: RcFile) => {
    已調度自動抓取.current = true
    設置選中的文件(file)
    設置錯誤信息(null)
    設置成功信息(null)
    設置編碼預覽數據([])

    try {
      const { 文本, 編碼 } = await 讀取文件(file)
      const 行數組 = 文本.split('\n')
      設置文件預覽數據(行數組)
      手動改過配置.current = false
      偵測並套用配置(文本)
      設置成功信息(
        `文件已選擇: ${file.name}${編碼 !== 'utf-8' ? `（按 ${編碼.toUpperCase()} 解碼）` : ''}，請點擊「開始解析」`
      )
    } catch (error) {
      設置錯誤信息(error instanceof Error ? error.message : '文件讀取失敗')
    }

    return false // 阻止自動上傳
  }

  // 開始解析（用户上傳文件）
  const 開始解析 = async () => {
    if (!當前方案) {
      設置錯誤信息('請先在首頁選擇或創建方案')
      return
    }

    if (!選中的文件) {
      設置錯誤信息('請先上傳碼表文件')
      return
    }

    設置加載中(true)
    設置錯誤信息(null)
    設置成功信息(null)

    try {
      await 解析碼表文件(選中的文件, 'upload')
    } finally {
      設置進度(null)
      設置加載中(false)
    }
  }

  const 強制刷新並解析 = () => void 抓取並解析(true)

  // 移除文件
  const 移除文件 = () => {
    設置選中的文件(null)
    設置解析統計(null)
    設置偵測結果(null)
    手動改過配置.current = false
    設置文件預覽數據([])
    設置編碼預覽數據([])
    設置錯誤信息(null)
    設置成功信息(null)
  }

  return (
    <div>
      <Space orientation="vertical" style={{ width: '100%' }} size="large">
        <div>
          {當前方案 ? (
            <Paragraph>
              當前方案：<Text strong>{當前方案.元數據.方案名}</Text>
              {當前方案.碼表元數據 && (
                <Text type="secondary">
                  {' '}
                  （分隔符：{當前方案.碼表元數據.分隔符}，第一列：
                  {當前方案.碼表元數據.第一列類型}）
                </Text>
              )}
            </Paragraph>
          ) : (
            <Alert
              title="未選擇方案"
              description="請先在首頁選擇或創建方案"
              type="warning"
              showIcon
            />
          )}
        </div>

        {/* 全息字根拆解：来自宇浩全息码表.duckdb，与是否解析码表无关，常驻可见 */}
        <HoloRootTablePanel />

        {/* 碼表下載鏈接：默認不聯網抓取，優先本地文件／本機緩存 */}
        {當前方案?.元數據.碼表下載鏈接 && (
          <div>
            <Space style={{ marginBottom: 8 }}>
              <Text type="secondary">碼表下載鏈接：</Text>
              <Switch
                size="small"
                checked={自動抓取}
                onChange={切換自動抓取}
                aria-label="載入時自動抓取並解析"
              />
              <Text type="secondary">
                {内置碼表路徑
                  ? '載入時自動解析（内置碼表已預裝，不聯網）'
                  : '載入時自動抓取並解析（默認關，聯網較慢）'}
              </Text>
            </Space>
            <div>
              <Space wrap>
                <Link href={當前方案.元數據.碼表下載鏈接} target="_blank">
                  {當前方案.元數據.碼表下載鏈接}
                </Link>
                {内置碼表路徑 ? (
                  <Button
                    type="primary"
                    icon={<ThunderboltOutlined />}
                    size="middle"
                    onClick={() => void 解析本機緩存()}
                    loading={加載中}
                  >
                    解析内置碼表（不聯網）
                  </Button>
                ) : 有緩存 ? (
                  <Button
                    type="primary"
                    icon={<ThunderboltOutlined />}
                    size="middle"
                    onClick={() => void 解析本機緩存()}
                    loading={加載中}
                  >
                    使用本機緩存解析
                  </Button>
                ) : (
                  <Text type="secondary">
                    本地尚無緩存，推薦直接拖入下方本地碼表文件（最快，不聯網）
                  </Text>
                )}
                <Button
                  size="middle"
                  onClick={() => void 抓取並解析(!!内置碼表路徑)}
                  loading={加載中}
                  disabled={!當前方案.碼表元數據}
                >
                  {内置碼表路徑 ? '強制從官網抓取（慢）' : '聯網抓取+解析（慢）'}
                </Button>
                {!内置碼表路徑 && 有緩存 && (
                  <Button size="middle" onClick={強制刷新並解析} disabled={加載中}>
                    忽略緩存重新抓取
                  </Button>
                )}
              </Space>
            </div>
            {緩存提示 && (
              <Text type="secondary" style={{ display: 'block', marginTop: 6 }}>
                {緩存提示} · 點「{内置碼表路徑 ? '解析内置碼表' : '使用本機緩存解析'}
                」直接讀取，不需重新下載
              </Text>
            )}
          </div>
        )}

        {/* 進度：下載、讀文件、切列、整理碼表、重算分析都在這一行裏，放在按鈕上方——
            擺在按鈕下面時它落在彈窗可視區外，用户只看到「解析中...」轉圈，以爲卡死 */}
        {進度 && (
          <Alert
            title={進度.標題}
            description={
              <Space orientation="vertical" size={4} style={{ width: '100%' }}>
                <Space>
                  <Spin size="small" />
                  <span>{進度.説明}</span>
                </Space>
                {進度.百分 !== undefined && (
                  <Progress percent={進度.百分} size="small" style={{ margin: 0, maxWidth: 320 }} />
                )}
              </Space>
            }
            type="info"
            showIcon
          />
        )}

        {/* 碼表解析配置 */}
        {當前方案 && 選中的文件 && (
          <div style={{ marginBottom: '16px' }}>
            {偵測結果 && (
              <Alert
                type={手動改過配置.current ? 'warning' : 'success'}
                showIcon
                style={{ marginBottom: 12 }}
                title={`已抽樣偵測配置：分隔符「${偵測結果.分隔符}」、第一列「${偵測結果.第一列類型}」`}
                description={`抽樣 ${偵測結果.採樣行數} 行（字符在前 ${偵測結果.字符在前票數} / 編碼在前 ${偵測結果.編碼在前票數}）。${
                  手動改過配置.current
                    ? '你已手動修改，解析將以手動設定爲準。'
                    : '已自動回填到下方設定，可手動覆蓋。'
                }`}
              />
            )}
            <Space size="large">
              <div>
                <Text type="secondary">分隔符：</Text>
                <Select
                  value={當前方案.碼表元數據?.分隔符 || '製表符'}
                  style={{ width: '120px' }}
                  onChange={值 => {
                    手動改過配置.current = true
                    設置當前方案({
                      ...當前方案,
                      元數據: { ...當前方案.元數據, 更新時間: new Date().toISOString() },
                      碼表元數據: {
                        分隔符: 值,
                        第一列類型: 當前方案.碼表元數據?.第一列類型 || '字符',
                      },
                    })
                  }}
                >
                  <Option value="空格">空格</Option>
                  <Option value="製表符">製表符</Option>
                  <Option value="逗號">逗號</Option>
                  <Option value="分號">分號</Option>
                </Select>
              </div>
              <div>
                <Text type="secondary">第一列類型：</Text>
                <Select
                  value={當前方案.碼表元數據?.第一列類型 || '字符'}
                  style={{ width: '120px' }}
                  onChange={值 => {
                    手動改過配置.current = true
                    設置當前方案({
                      ...當前方案,
                      元數據: { ...當前方案.元數據, 更新時間: new Date().toISOString() },
                      碼表元數據: {
                        分隔符: 當前方案.碼表元數據?.分隔符 || '製表符',
                        第一列類型: 值,
                      },
                    })
                  }}
                >
                  <Option value="字符">字符</Option>
                  <Option value="編碼">編碼</Option>
                </Select>
              </div>
            </Space>
          </div>
        )}

        {/* 文件上傳 */}
        {!選中的文件 && 編碼預覽數據.length === 0 && (
          <div>
            <Upload.Dragger
              accept=".txt,.csv,.tsv"
              beforeUpload={處理文件變化}
              disabled={加載中 || !當前方案}
            >
              <p className="ant-upload-drag-icon">
                <InboxOutlined />
              </p>
              <p className="ant-upload-text">點擊上傳或拖拽本地碼表文件到此處（最快，不聯網）</p>
              <p className="ant-upload-hint">支持 .txt、.csv 和 .tsv 格式</p>
            </Upload.Dragger>
          </div>
        )}

        {/* 文件預覽 */}
        {文件預覽數據.length > 0 && (
          <div>
            <Title level={4}>文件預覽（前 {文件預覽數據.length} 行）</Title>
            <div style={{ marginBottom: 16 }}>
              <Input.Search
                placeholder="搜索行内容..."
                value={文件搜索關鍵詞}
                onChange={e => 設置文件搜索關鍵詞(e.target.value)}
                allowClear
                style={{ width: 400 }}
              />
            </div>
            <Table
              dataSource={文件行數據}
              pagination={{
                defaultPageSize: 10,
                pageSizeOptions: ['10', '20', '50', '100', '200'],
                showSizeChanger: true,
                showTotal: (total, range) => `顯示 ${range[0]}-${range[1]} 行，共 ${total} 行`,
              }}
              columns={[
                { title: '行號', dataIndex: '行號', width: 80 },
                {
                  title: '内容',
                  dataIndex: '内容',
                  render: (text: string) => <span className="monospace-cell">{text}</span>,
                },
              ]}
            />
          </div>
        )}

        {/* 操作按鈕 */}
        <Space>
          <Button
            type="primary"
            size="middle"
            icon={<ThunderboltOutlined />}
            onClick={開始解析}
            disabled={!當前方案 || !選中的文件 || 加載中}
            loading={加載中}
          >
            {加載中 ? '解析中...' : '開始解析'}
          </Button>
          {(選中的文件 || 編碼預覽數據.length > 0) && (
            <Button size="middle" icon={<ReloadOutlined />} onClick={移除文件} disabled={加載中}>
              重新選擇
            </Button>
          )}
        </Space>

        {/* 錯誤提示 */}
        {錯誤信息 && (
          <Alert
            title="錯誤"
            description={錯誤信息}
            type="error"
            closable
            onClose={() => 設置錯誤信息(null)}
          />
        )}

        {/* 成功提示（編碼與字根已合爲一表） */}
        {成功信息 && (
          <Alert
            title="成功"
            description={成功信息}
            type="success"
            closable
            onClose={() => 設置成功信息(null)}
          />
        )}

        {/* 解析統計：有效/跳過各類行數 + 可展開的跳過行樣本 */}
        <ParseStatsPanel />

        {/* 字集覆蓋：Unicode 18 名義/實填範圍 + 當前碼表收録率，常駐可見 */}
        <CharsetCoveragePanel />
      </Space>
    </div>
  )
}

export default CodeTableParserContent
