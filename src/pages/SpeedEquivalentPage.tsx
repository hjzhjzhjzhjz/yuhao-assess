import { ReloadOutlined } from '@ant-design/icons'
import type { TableColumnsType } from 'antd'
import { Alert, Button, Input, Modal, message, Space, Spin, Table } from 'antd'
import { useAtom } from 'jotai'
import React, { useEffect, useRef, useState } from 'react'
import { ComputationStatusArea } from '@/components/ComputationStatusArea'
import { 字頻表緩存原子狀態 } from '../atoms/charFrequency'
import { 碼表原子狀態 } from '../atoms/codeTable'
import { 當前方案原子狀態 } from '../atoms/scheme'
import type { 當量例字信息介面, 速度當量分析結果介面 } from '../atoms/speedEquivalent'
import { 當量詳情原子狀態, 速度當量分析原子狀態 } from '../atoms/speedEquivalent'
import { 字頻表服務類别 } from '../services/charFrequencyService'
import { 當量表服務實例 } from '../services/equivTableService'
import type { EquivDistributionItem } from '../services/speedEquivalentService'
import {
  從碼表計算加權速度當量,
  替換選重鍵,
  生成一級簡碼加選重鍵表,
  生成二級簡碼加選重鍵表,
  計算等效空間利用率,
  計算編碼對頻率,
  計算速度指數,
  計算速度當量分佈,
} from '../services/speedEquivalentService'
import { 默認選重鍵表 } from '../types/scheme'

/**
 * 速度當量分析頁面
 */
const SpeedEquivalentPage: React.FC = () => {
  const [碼表數據] = useAtom(碼表原子狀態)
  const [分析結果, 設置分析結果] = useAtom(速度當量分析原子狀態)
  const [當量詳情, 設置當量詳情] = useAtom(當量詳情原子狀態)
  const [字頻表緩存] = useAtom(字頻表緩存原子狀態)
  const [當前方案] = useAtom(當前方案原子狀態)

  const [計算中, 設置計算中] = useState(false)
  const [錯誤信息, 設置錯誤信息] = useState<string | null>(null)
  const [顯示詳情, 設置顯示詳情] = useState(false)
  const [詳情計算中, 設置詳情計算中] = useState(false)
  const [搜索关键词, 設置搜索关键词] = useState('')
  const [顯示當量分佈, 設置顯示當量分佈] = useState(false)
  const [當量分佈數據, 設置當量分佈數據] = useState<EquivDistributionItem[]>([])
  const [當量分佈標題, 設置當量分佈標題] = useState('')
  const [分佈計算中, 設置分佈計算中] = useState(false)
  // 服務層寫入 Jotai 默認 store，而頁面在 <Provider> 的獨立 store 中，
  // 不能直接讀 atom，改由頁面保存實際加載的當量表。
  const [實際當量表, 設置實際當量表] = useState<Record<string, number>>({})
  const 已初始化計算 = useRef(false)

  // 類型斷言：碼表數據實際上是 處理後的碼表結果
  const 處理後碼表 = 碼表數據

  // 選重鍵按方案配置折算（如二重按 ; 、三重按 '）
  const 選重鍵表 = 當前方案?.方案參數?.選重鍵表 ?? 默認選重鍵表

  /**
   * 加載當量表（使用服务）
   */
  const 確保當量表 = async (): Promise<Record<string, number>> => {
    if (Object.keys(實際當量表).length > 0) return 實際當量表
    const 表 = await 當量表服務實例.加載當量表()
    設置實際當量表(表)
    return 表
  }

  /**
   * 重新計算速度當量
   */
  const 重新計算 = async () => {
    if (!處理後碼表) {
      設置錯誤信息('請先在「碼表解析」頁面上傳碼表')
      return
    }

    if (!字頻表緩存) {
      設置錯誤信息('字頻表尚未加載')
      return
    }

    設置計算中(true)
    設置錯誤信息(null)

    try {
      // 確保所有字頻數據已加載（如果緩存爲空）
      if (字頻表緩存.size === 0) {
        await Promise.all([
          字頻表服務類别.加載知乎簡體字頻(),
          字頻表服務類别.加載北語簡體字頻(),
          字頻表服務類别.加載臺標繁體字頻(),
          字頻表服務類别.加載古籍繁體字頻(),
          字頻表服務類别.計算繁簡聯合字頻(),
        ])
      }

      // 加載當量表
      const 當量表數據 = await 確保當量表()

      const 全碼加選重鍵表 = 處理後碼表.全碼加選重鍵表
      const 簡碼加選重鍵表 = 處理後碼表.簡碼加選重鍵表

      // 計算全碼當量
      const 知乎簡體字頻全碼速度當量 = 從碼表計算加權速度當量(
        全碼加選重鍵表,
        字頻表緩存.get('知乎簡體字頻') || {},
        當量表數據,
        選重鍵表
      )
      const 北語簡體字頻全碼速度當量 = 從碼表計算加權速度當量(
        全碼加選重鍵表,
        字頻表緩存.get('北語簡體字頻') || {},
        當量表數據,
        選重鍵表
      )
      const 臺標繁體字頻全碼速度當量 = 從碼表計算加權速度當量(
        全碼加選重鍵表,
        字頻表緩存.get('臺標繁體字頻') || {},
        當量表數據,
        選重鍵表
      )
      const 古籍繁體字頻全碼速度當量 = 從碼表計算加權速度當量(
        全碼加選重鍵表,
        字頻表緩存.get('古籍繁體字頻') || {},
        當量表數據,
        選重鍵表
      )
      const 繁簡聯合字頻全碼速度當量 = 從碼表計算加權速度當量(
        全碼加選重鍵表,
        字頻表緩存.get('繁簡聯合字頻') || {},
        當量表數據,
        選重鍵表
      )

      // 計算簡碼當量
      const 知乎簡體字頻全部簡碼速度當量 = 從碼表計算加權速度當量(
        簡碼加選重鍵表,
        字頻表緩存.get('知乎簡體字頻') || {},
        當量表數據,
        選重鍵表
      )
      const 北語簡體字頻全部簡碼速度當量 = 從碼表計算加權速度當量(
        簡碼加選重鍵表,
        字頻表緩存.get('北語簡體字頻') || {},
        當量表數據,
        選重鍵表
      )
      const 臺標繁體字頻全部簡碼速度當量 = 從碼表計算加權速度當量(
        簡碼加選重鍵表,
        字頻表緩存.get('臺標繁體字頻') || {},
        當量表數據,
        選重鍵表
      )
      const 古籍繁體字頻全部簡碼速度當量 = 從碼表計算加權速度當量(
        簡碼加選重鍵表,
        字頻表緩存.get('古籍繁體字頻') || {},
        當量表數據,
        選重鍵表
      )
      const 繁簡聯合字頻全部簡碼速度當量 = 從碼表計算加權速度當量(
        簡碼加選重鍵表,
        字頻表緩存.get('繁簡聯合字頻') || {},
        當量表數據,
        選重鍵表
      )

      // 生成一級簡碼表和二級簡碼表
      const 一級簡碼加選重鍵表 = 生成一級簡碼加選重鍵表(
        簡碼加選重鍵表,
        全碼加選重鍵表,
        [] // 如果有上屏鍵配置，可以從方案配置中讀取
      )
      const 二級簡碼加選重鍵表 = 生成二級簡碼加選重鍵表(
        簡碼加選重鍵表,
        全碼加選重鍵表,
        [] // 如果有上屏鍵配置，可以從方案配置中讀取
      )

      // 計算一級簡碼當量
      const 知乎簡體字頻一級簡碼速度當量 = 從碼表計算加權速度當量(
        一級簡碼加選重鍵表,
        字頻表緩存.get('知乎簡體字頻') || {},
        當量表數據,
        選重鍵表
      )
      const 北語簡體字頻一級簡碼速度當量 = 從碼表計算加權速度當量(
        一級簡碼加選重鍵表,
        字頻表緩存.get('北語簡體字頻') || {},
        當量表數據,
        選重鍵表
      )
      const 臺標繁體字頻一級簡碼速度當量 = 從碼表計算加權速度當量(
        一級簡碼加選重鍵表,
        字頻表緩存.get('臺標繁體字頻') || {},
        當量表數據,
        選重鍵表
      )
      const 古籍繁體字頻一級簡碼速度當量 = 從碼表計算加權速度當量(
        一級簡碼加選重鍵表,
        字頻表緩存.get('古籍繁體字頻') || {},
        當量表數據,
        選重鍵表
      )
      const 繁簡聯合字頻一級簡碼速度當量 = 從碼表計算加權速度當量(
        一級簡碼加選重鍵表,
        字頻表緩存.get('繁簡聯合字頻') || {},
        當量表數據,
        選重鍵表
      )

      // 計算二級簡碼當量
      const 知乎簡體字頻二級簡碼速度當量 = 從碼表計算加權速度當量(
        二級簡碼加選重鍵表,
        字頻表緩存.get('知乎簡體字頻') || {},
        當量表數據,
        選重鍵表
      )
      const 北語簡體字頻二級簡碼速度當量 = 從碼表計算加權速度當量(
        二級簡碼加選重鍵表,
        字頻表緩存.get('北語簡體字頻') || {},
        當量表數據,
        選重鍵表
      )
      const 臺標繁體字頻二級簡碼速度當量 = 從碼表計算加權速度當量(
        二級簡碼加選重鍵表,
        字頻表緩存.get('臺標繁體字頻') || {},
        當量表數據,
        選重鍵表
      )
      const 古籍繁體字頻二級簡碼速度當量 = 從碼表計算加權速度當量(
        二級簡碼加選重鍵表,
        字頻表緩存.get('古籍繁體字頻') || {},
        當量表數據,
        選重鍵表
      )
      const 繁簡聯合字頻二級簡碼速度當量 = 從碼表計算加權速度當量(
        二級簡碼加選重鍵表,
        字頻表緩存.get('繁簡聯合字頻') || {},
        當量表數據,
        選重鍵表
      )

      const 新結果: 速度當量分析結果介面 = {
        知乎簡體字頻全碼速度當量,
        北語簡體字頻全碼速度當量,
        臺標繁體字頻全碼速度當量,
        古籍繁體字頻全碼速度當量,
        繁簡聯合字頻全碼速度當量,
        知乎簡體字頻一級簡碼速度當量,
        北語簡體字頻一級簡碼速度當量,
        臺標繁體字頻一級簡碼速度當量,
        古籍繁體字頻一級簡碼速度當量,
        繁簡聯合字頻一級簡碼速度當量,
        知乎簡體字頻二級簡碼速度當量,
        北語簡體字頻二級簡碼速度當量,
        臺標繁體字頻二級簡碼速度當量,
        古籍繁體字頻二級簡碼速度當量,
        繁簡聯合字頻二級簡碼速度當量,
        知乎簡體字頻全部簡碼速度當量,
        北語簡體字頻全部簡碼速度當量,
        臺標繁體字頻全部簡碼速度當量,
        古籍繁體字頻全部簡碼速度當量,
        繁簡聯合字頻全部簡碼速度當量,
        更新時間: new Date().toISOString(),
      }

      設置分析結果(新結果)
      message.success('速度當量計算完成')
    } catch (error) {
      設置錯誤信息(error instanceof Error ? error.message : '計算失敗')
    } finally {
      設置計算中(false)
    }
  }

  /**
   * 顯示當量分佈（點擊當量數值）
   */
  const 顯示當量分佈詳情 = async (字頻類型: string, 碼類型: string) => {
    if (!處理後碼表 || !字頻表緩存) return

    設置分佈計算中(true)
    設置顯示當量分佈(true)

    const 字頻名稱映射: Record<string, string> = {
      知乎簡體字頻: '知乎簡體字頻',
      北語簡體字頻: '北語簡體字頻',
      臺標繁體字頻: '臺標繁體字頻',
      古籍繁體字頻: '古籍繁體字頻',
      繁簡聯合字頻: '繁簡聯合字頻',
    }
    const 碼類型名稱映射: Record<string, string> = {
      全碼: '全碼',
      一級簡碼: '一簡',
      二級簡碼: '二簡',
      簡碼: '全簡',
    }
    設置當量分佈標題(`${字頻名稱映射[字頻類型]} - ${碼類型名稱映射[碼類型]}當量分佈`)

    try {
      // 選擇碼表
      let 使用碼表: Map<string, string[]>
      if (碼類型 === '全碼') {
        使用碼表 = 處理後碼表.全碼加選重鍵表
      } else if (碼類型 === '一級簡碼') {
        使用碼表 = 生成一級簡碼加選重鍵表(處理後碼表.簡碼加選重鍵表, 處理後碼表.全碼加選重鍵表, [])
      } else if (碼類型 === '二級簡碼') {
        使用碼表 = 生成二級簡碼加選重鍵表(處理後碼表.簡碼加選重鍵表, 處理後碼表.全碼加選重鍵表, [])
      } else {
        使用碼表 = 處理後碼表.簡碼加選重鍵表
      }

      // 獲取字頻
      type 字頻來源型别 =
        '知乎簡體字頻' | '北語簡體字頻' | '臺標繁體字頻' | '古籍繁體字頻' | '繁簡聯合字頻'
      const 字頻 = 字頻表緩存.get(字頻類型 as 字頻來源型别) || {}

      // 加載當量表
      const 當量表數據 = await 確保當量表()

      // 計算碼對頻率
      const 碼對頻率 = 計算編碼對頻率(使用碼表, 字頻, 選重鍵表)

      // 計算當量分佈
      const 分佈 = 計算速度當量分佈(碼對頻率, 當量表數據)
      設置當量分佈數據(分佈)
    } catch (error) {
      console.error('計算當量分佈失敗:', error)
      設置當量分佈數據([])
    } finally {
      設置分佈計算中(false)
    }
  }

  /**
   * 顯示當量詳情（點擊字頻來源）
   */
  const 顯示當量例字 = async (字頻類型: string) => {
    if (!處理後碼表 || !字頻表緩存) return

    設置詳情計算中(true)
    設置顯示詳情(true)

    try {
      const 全碼表 = 處理後碼表.全碼加選重鍵表
      const 簡碼表 = 處理後碼表.簡碼加選重鍵表

      // 使用更嚴格的類型定義
      type 字頻來源型别 =
        '知乎簡體字頻' | '北語簡體字頻' | '臺標繁體字頻' | '古籍繁體字頻' | '繁簡聯合字頻'
      const 字頻映射: Record<字頻來源型别, Record<string, number>> = {
        知乎簡體字頻: 字頻表緩存.get('知乎簡體字頻') || {},
        北語簡體字頻: 字頻表緩存.get('北語簡體字頻') || {},
        臺標繁體字頻: 字頻表緩存.get('臺標繁體字頻') || {},
        古籍繁體字頻: 字頻表緩存.get('古籍繁體字頻') || {},
        繁簡聯合字頻: 字頻表緩存.get('繁簡聯合字頻') || {},
      }

      // 類型檢查：確保 字頻類型 是有效的鍵
      if (!(字頻類型 in 字頻映射)) {
        throw new Error(`無效的字頻類型: ${字頻類型}`)
      }
      const 字頻 = 字頻映射[字頻類型 as 字頻來源型别]

      // 計算碼對頻率（不使用，但保留以備將來使用）
      const 當量表數據 = await 確保當量表()

      // 計算每個字符的全碼和簡碼當量
      const 例字列表: 當量例字信息介面[] = []

      // 獲取所有字符（從全碼表和簡碼表的並集）
      const 所有字符 = new Set([...全碼表.keys(), ...簡碼表.keys()])

      for (const 字符 of 所有字符) {
        const 字頻值 = 字頻[字符] || 0
        if (字頻值 === 0) continue

        // 獲取全碼和簡碼
        const 全碼編碼數組 = 全碼表.get(字符)
        const 簡碼編碼數組 = 簡碼表.get(字符)

        if (!全碼編碼數組 || !簡碼編碼數組) continue

        // 選重鍵 2、3 換成實際按鍵 `;`、`'` 後再算當量
        const 全碼 = 全碼編碼數組[0] ? 替換選重鍵(全碼編碼數組[0], 選重鍵表) : undefined
        const 簡碼 = 簡碼編碼數組[0] ? 替換選重鍵(簡碼編碼數組[0], 選重鍵表) : undefined

        if (!全碼 || !簡碼) continue

        // 計算全碼當量
        let 全碼總當量 = 0
        let 全碼碼對數 = 0
        for (let i = 0; i < 全碼.length - 1; i++) {
          const 碼對 = 全碼.substring(i, i + 2)
          const 當量值 = 當量表數據[碼對]
          if (當量值 !== undefined) {
            全碼總當量 += 當量值
            全碼碼對數++
          }
        }
        const 全碼平均當量 = 全碼碼對數 > 0 ? 全碼總當量 / 全碼碼對數 : 0

        // 計算簡碼當量
        let 簡碼總當量 = 0
        let 簡碼碼對數 = 0
        for (let i = 0; i < 簡碼.length - 1; i++) {
          const 碼對 = 簡碼.substring(i, i + 2)
          const 當量值 = 當量表數據[碼對]
          if (當量值 !== undefined) {
            簡碼總當量 += 當量值
            簡碼碼對數++
          }
        }
        const 簡碼平均當量 = 簡碼碼對數 > 0 ? 簡碼總當量 / 簡碼碼對數 : 0

        // 計算加權當量差
        const 加權當量差 = (簡碼平均當量 - 全碼平均當量) * 字頻值

        例字列表.push({
          字符,
          全碼,
          簡碼,
          全碼當量: 全碼平均當量,
          簡碼當量: 簡碼平均當量,
          字頻: 字頻值,
          加權當量差,
        })
      }

      // 按加權當量差降序排列
      例字列表.sort((a, b) => Math.abs(b.加權當量差) - Math.abs(a.加權當量差))

      設置當量詳情({
        字頻類型,
        例字列表,
      })
    } catch (error) {
      console.error('計算當量詳情失敗:', error)
      設置當量詳情(null)
    } finally {
      設置詳情計算中(false)
    }
  }

  /**
   * 組件掛載時檢查數據
   */
  useEffect(() => {
    if (!分析結果 && 處理後碼表 && 字頻表緩存 && !已初始化計算.current) {
      已初始化計算.current = true
      重新計算()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 已初始化計算 ref 守衛確保只自動計算一次；補全依賴會重複觸發
  }, [處理後碼表, 字頻表緩存])

  /**
   * 等效空間利用率需要當量表。分析結果可能是從 localStorage 或方案 JSON
   * 讀出來的（刷新、切方案），這時不會觸發重新計算，所以掛載時單獨把
   * 當量表載進來，否則利用率會一直按空表顯示 0%。
   */
  useEffect(() => {
    let 已取消 = false
    當量表服務實例
      .加載當量表()
      .then(表 => {
        if (!已取消) 設置實際當量表(表)
      })
      .catch(error => {
        console.error('加載當量表失敗:', error)
      })
    return () => {
      已取消 = true
    }
  }, [])

  /**
   * 渲染表格
   */
  const 渲染表格 = () => {
    if (!分析結果) return null

    type 表格數據項型别 = {
      key: string
      字頻來源: string
      全碼當量: number
      全碼速度指數: number
      等效空間利用率: number | null
      一級簡碼當量: number
      二級簡碼當量: number
      簡碼當量: number
    }

    /* 速度指數 = 100/當量；等效空間利用率按官網口徑由升序鍵對的累計平均當量求得。
       當量表還没載入時顯示「-」，避免把空表算出的 0% 當成真實數值。 */
    const 當量表已就緒 = Object.keys(實際當量表).length > 0
    const 派生指標 = (
      全碼當量: number
    ): Pick<表格數據項型别, '全碼當量' | '全碼速度指數' | '等效空間利用率'> => ({
      全碼當量,
      全碼速度指數: 計算速度指數(全碼當量),
      等效空間利用率: 當量表已就緒 ? 計算等效空間利用率(實際當量表, 全碼當量) : null,
    })

    const 表格數據: 表格數據項型别[] = [
      {
        key: '知乎簡體字頻',
        字頻來源: '知乎簡體字頻',
        ...派生指標(分析結果.知乎簡體字頻全碼速度當量),
        一級簡碼當量: 分析結果.知乎簡體字頻一級簡碼速度當量,
        二級簡碼當量: 分析結果.知乎簡體字頻二級簡碼速度當量,
        簡碼當量: 分析結果.知乎簡體字頻全部簡碼速度當量,
      },
      {
        key: '北語簡體字頻',
        字頻來源: '北語簡體字頻',
        ...派生指標(分析結果.北語簡體字頻全碼速度當量),
        一級簡碼當量: 分析結果.北語簡體字頻一級簡碼速度當量,
        二級簡碼當量: 分析結果.北語簡體字頻二級簡碼速度當量,
        簡碼當量: 分析結果.北語簡體字頻全部簡碼速度當量,
      },
      {
        key: '臺標繁體字頻',
        字頻來源: '臺標繁體字頻',
        ...派生指標(分析結果.臺標繁體字頻全碼速度當量),
        一級簡碼當量: 分析結果.臺標繁體字頻一級簡碼速度當量,
        二級簡碼當量: 分析結果.臺標繁體字頻二級簡碼速度當量,
        簡碼當量: 分析結果.臺標繁體字頻全部簡碼速度當量,
      },
      {
        key: '古籍繁體字頻',
        字頻來源: '古籍繁體字頻',
        ...派生指標(分析結果.古籍繁體字頻全碼速度當量),
        一級簡碼當量: 分析結果.古籍繁體字頻一級簡碼速度當量,
        二級簡碼當量: 分析結果.古籍繁體字頻二級簡碼速度當量,
        簡碼當量: 分析結果.古籍繁體字頻全部簡碼速度當量,
      },
      {
        key: '繁簡聯合字頻',
        字頻來源: '繁簡聯合字頻',
        ...派生指標(分析結果.繁簡聯合字頻全碼速度當量),
        一級簡碼當量: 分析結果.繁簡聯合字頻一級簡碼速度當量,
        二級簡碼當量: 分析結果.繁簡聯合字頻二級簡碼速度當量,
        簡碼當量: 分析結果.繁簡聯合字頻全部簡碼速度當量,
      },
    ]

    const 列定義: TableColumnsType<表格數據項型别> = [
      {
        title: '字頻來源',
        dataIndex: '字頻來源',
        key: '字頻來源',
        fixed: 'left',
        width: 110,
        render: (value: string, record) => (
          <span
            style={{ cursor: 'pointer', color: '#1d756b', textDecoration: 'underline' }}
            onClick={() => 顯示當量例字(record.key)}
          >
            {value}
          </span>
        ),
      },
      {
        title: '全碼當量',
        dataIndex: '全碼當量',
        key: '全碼當量',
        align: 'right',
        width: 80,
        render: (value: number, record) => (
          <span
            style={{ cursor: 'pointer', color: '#1d756b' }}
            onClick={() => 顯示當量分佈詳情(record.key, '全碼')}
          >
            {value.toFixed(4)}
          </span>
        ),
      },
      {
        title: '速度指數',
        dataIndex: '全碼速度指數',
        key: '全碼速度指數',
        align: 'right',
        width: 90,
        render: (value: number) => value.toFixed(2),
      },
      {
        title: '等效空間利用率',
        dataIndex: '等效空間利用率',
        key: '等效空間利用率',
        align: 'right',
        width: 110,
        render: (value: number | null) => (value === null ? '-' : `${(value * 100).toFixed(1)}%`),
      },
      {
        title: '一級簡碼',
        dataIndex: '一級簡碼當量',
        key: '一級簡碼當量',
        align: 'right',
        width: 80,
        render: (value: number, record) => (
          <span
            style={{ cursor: 'pointer', color: '#1d756b' }}
            onClick={() => 顯示當量分佈詳情(record.key, '一級簡碼')}
          >
            {value.toFixed(4)}
          </span>
        ),
      },
      {
        title: '二級簡碼',
        dataIndex: '二級簡碼當量',
        key: '二級簡碼當量',
        align: 'right',
        width: 80,
        render: (value: number, record) => (
          <span
            style={{ cursor: 'pointer', color: '#1d756b' }}
            onClick={() => 顯示當量分佈詳情(record.key, '二級簡碼')}
          >
            {value.toFixed(4)}
          </span>
        ),
      },
      {
        title: '全部簡碼',
        dataIndex: '簡碼當量',
        key: '簡碼當量',
        align: 'right',
        width: 80,
        render: (value: number, record) => (
          <span
            style={{ cursor: 'pointer', color: '#1d756b' }}
            onClick={() => 顯示當量分佈詳情(record.key, '簡碼')}
          >
            {value.toFixed(4)}
          </span>
        ),
      },
    ]

    return (
      <Table
        columns={列定義}
        dataSource={表格數據}
        pagination={false}
        bordered
        style={{ marginTop: 16 }}
      />
    )
  }

  /**
   * 詳情表格列定義
   */
  const 詳情列定義: TableColumnsType<當量例字信息介面> = [
    {
      title: '#',
      render: (_text: unknown, _record: unknown, index: number) => index + 1,
      width: 60,
    },
    { title: '字符', dataIndex: '字符', width: 80 },
    { title: '全碼', dataIndex: '全碼', width: 100 },
    { title: '簡碼', dataIndex: '簡碼', width: 100 },
    {
      title: '全碼當量',
      dataIndex: '全碼當量',
      width: 100,
      align: 'right',
      render: (v: number) => v.toFixed(4),
    },
    {
      title: '簡碼當量',
      dataIndex: '簡碼當量',
      width: 100,
      align: 'right',
      render: (v: number) => v.toFixed(4),
    },
    {
      title: '字頻（‱）',
      dataIndex: '字頻',
      width: 100,
      align: 'right',
      render: (v: number) => (v * 10000).toFixed(2),
    },
    {
      title: '加權當量差',
      dataIndex: '加權當量差',
      width: 120,
      align: 'right',
      render: (v: number) => (
        <span style={{ color: v < 0 ? '#1d756b' : v > 0 ? '#c0543f' : undefined }}>
          {v.toFixed(6)}
        </span>
      ),
    },
  ]

  return (
    <div>
      <Space orientation="vertical" size="large" style={{ width: '100%' }}>
        {/* 操作按鈕 */}
        <Space>
          <Button
            type="primary"
            icon={<ReloadOutlined />}
            onClick={重新計算}
            loading={計算中}
            disabled={!處理後碼表 || !字頻表緩存}
          >
            重新計算
          </Button>
        </Space>

        <ComputationStatusArea
          錯誤信息={錯誤信息}
          清除錯誤={() => 設置錯誤信息(null)}
          計算中={計算中}
          計算中文字="正在計算速度當量..."
          無數據提示={分析結果 ? undefined : '請點擊「重新計算」來查看分析結果'}
          區塊樣式={{ marginTop: 16 }}
        />

        {/* 指標口徑 */}
        {!計算中 && 分析結果 && (
          <Alert
            type="info"
            showIcon
            style={{ marginTop: 16 }}
            message="速度指數 = 100 ÷ 全碼當量，越高越快（100 爲理論上限）。等效空間利用率 = 按鍵對當量升序累加，平均當量不高於該方案全碼當量時覆蓋的編碼空間占比，越高表示在這一擊鍵成本下可用的編碼空間越大。"
            description="與官網口徑一致：只統計 26 個字母鍵的 676 個有序鍵對；完全隨機使用編碼空間時平均當量約 1.394。"
          />
        )}

        {/* 數據表格 */}
        {!計算中 && 分析結果 && 渲染表格()}
      </Space>

      {/* 當量分佈 Modal */}
      <Modal
        title={當量分佈標題}
        open={顯示當量分佈}
        onCancel={() => 設置顯示當量分佈(false)}
        width={900}
        footer={[
          <Button key="close" onClick={() => 設置顯示當量分佈(false)}>
            關閉
          </Button>,
        ]}
      >
        {分佈計算中 ? (
          <div style={{ textAlign: 'center', padding: 48 }}>
            <Spin size="large" />
            <p style={{ marginTop: 16 }}>正在計算當量分佈...</p>
          </div>
        ) : 當量分佈數據.length > 0 ? (
          <Table
            columns={[
              {
                title: '當量值',
                dataIndex: 'equivValue',
                key: 'equivValue',
                width: 80,
                render: (v: number) => v.toFixed(1),
              },
              {
                title: '按鍵組合',
                dataIndex: 'keyPairs',
                key: 'keyPairs',
                render: (pairs: string[]) => (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                    {pairs.map(pair => (
                      <span
                        key={pair}
                        style={{
                          display: 'inline-block',
                          padding: '2px 8px',
                          borderRadius: 4,
                          border: '1px solid #d9d9d9',
                          fontSize: 12,
                          fontFamily: 'monospace',
                        }}
                      >
                        {pair}
                      </span>
                    ))}
                  </div>
                ),
              },
              {
                title: '頻率',
                dataIndex: 'frequencyRatio',
                key: 'frequencyRatio',
                width: 80,
                align: 'right' as const,
                render: (v: number) => (v * 100).toFixed(2) + '%',
              },
            ]}
            dataSource={當量分佈數據}
            rowKey="equivValue"
            pagination={false}
            bordered
          />
        ) : (
          <p>無數據</p>
        )}
      </Modal>

      {/* 當量詳情 Modal */}
      <Modal
        title={當量詳情 ? `${當量詳情.字頻類型} - 簡碼與全碼當量對比` : '當量詳情'}
        open={顯示詳情}
        onCancel={() => {
          設置顯示詳情(false)
          設置搜索关键词('')
        }}
        width={1200}
        footer={[
          <Button
            key="close"
            onClick={() => {
              設置顯示詳情(false)
              設置搜索关键词('')
            }}
          >
            關閉
          </Button>,
        ]}
      >
        {詳情計算中 ? (
          <div style={{ textAlign: 'center', padding: 48 }}>
            <Spin size="large" />
            <p style={{ marginTop: 16 }}>正在計算當量詳情...</p>
          </div>
        ) : 當量詳情 ? (
          <>
            <div style={{ marginBottom: 16 }}>
              <Input.Search
                placeholder="搜索字符或編碼..."
                value={搜索关键词}
                onChange={e => 設置搜索关键词(e.target.value)}
                onSearch={value => 設置搜索关键词(value)}
                allowClear
                style={{ width: 300 }}
              />
            </div>
            <Table
              columns={詳情列定義}
              dataSource={當量詳情.例字列表.filter(item => {
                if (!搜索关键词) return true
                const keyword = 搜索关键词.toLowerCase()
                return (
                  item.字符.includes(搜索关键词) ||
                  item.全碼.toLowerCase().includes(keyword) ||
                  item.簡碼.toLowerCase().includes(keyword)
                )
              })}
              rowKey="字符"
              pagination={{
                defaultPageSize: 50,
                pageSizeOptions: ['20', '50', '100', '200'],
                showSizeChanger: true,
                showTotal: (total, range) => `第 ${range[0]}-${range[1]} 項，共 ${total} 個字符`,
              }}
              bordered
              scroll={{ y: 500 }}
            />
          </>
        ) : null}
      </Modal>
    </div>
  )
}

export default SpeedEquivalentPage
