import {
  DownloadOutlined,
  InboxOutlined,
  ReloadOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons'
import type { UploadProps } from 'antd'
import { Alert, Button, Input, Select, Space, Spin, Table, Typography, Upload } from 'antd'
import { useAtom, useSetAtom, useStore } from 'jotai'
import React, { useRef, useState } from 'react'
import {
  原始碼表原子狀態,
  碼表元數據原子狀態,
  碼表加載中原子狀態,
  碼表原子狀態,
  碼表恢復信息原子狀態,
  編碼預覽數據原子狀態,
} from '@/atoms'
import { 當前方案原子狀態 } from '@/atoms/scheme'
import { 生成編碼預覽, 碼表處理服務實例, type 解析統計 } from '@/services/codeTableService'
import { 保存碼表 } from '@/services/codeTableStore'
import { 原地重算所有分析 } from '@/services/inPlaceRecomputeService'
import type { 原始碼表型别 } from '@/types'
import { type 文本編碼, 解碼文本 } from '@/utils/decodeText'

/** antd 6 主入口未直接導出 RcFile，從 UploadProps 推導等價類型 */
type RcFile = Parameters<NonNullable<UploadProps['beforeUpload']>>[0]

const { Title, Paragraph, Text, Link } = Typography
const { Option } = Select

const 碼表解析内容: React.FC = () => {
  const store = useStore()

  // Jotai 狀態
  const [當前方案, 設置當前方案] = useAtom(當前方案原子狀態)
  const 設置原始碼表 = useSetAtom(原始碼表原子狀態)
  const 設置碼表 = useSetAtom(碼表原子狀態)
  const 設置碼表元數據 = useSetAtom(碼表元數據原子狀態)
  const 設置恢復信息 = useSetAtom(碼表恢復信息原子狀態)
  const [加載中, 設置加載中] = useAtom(碼表加載中原子狀態)

  // 原子狀態
  const [編碼預覽數據, 設置編碼預覽數據] = useAtom(編碼預覽數據原子狀態)

  // 本地狀態
  const [選中的文件, 設置選中的文件] = useState<RcFile | null>(null)
  /* 選中文件是上傳來的還是從方案鏈接抓來的——決定存檔時記哪個來源 */
  const 選中文件來源 = useRef<'upload' | 'fetch'>('upload')
  const [文件預覽數據, 設置文件預覽數據] = useState<string[]>([])
  const [錯誤信息, 設置錯誤信息] = useState<string | null>(null)
  const [成功信息, 設置成功信息] = useState<string | null>(null)
  const [文件搜索關鍵詞, 設置文件搜索關鍵詞] = useState('')
  const [編碼搜索關鍵詞, 設置編碼搜索關鍵詞] = useState('')
  const [重算中, 設置重算中] = useState(false)
  const [重算進度, 設置重算進度] = useState('')
  const [下載進度, 設置下載進度] = useState('')

  // 服務實例（不再需要 useRef，直接使用單例）
  // 生成碼表哈希值（SHA-256）

  const 生成碼表哈希值 = async (原始碼表: 原始碼表型别): Promise<string> => {
    // 將原始碼表轉換爲字符串（排序以確保一致性）
    const 排序數據 = Array.from(原始碼表.entries())
      .sort((a, b) => a[0] - b[0]) // 按行號排序
      .map(([_, [字符, 編碼]]) => `${字符}\t${編碼}`)
      .join('\n')

    // 使用 Web Crypto API 計算 SHA-256
    // eslint-disable-next-line no-undef
    const 編碼器 = new TextEncoder()
    const 數據 = 編碼器.encode(排序數據)
    // eslint-disable-next-line no-undef
    const 哈希緩衝 = await crypto.subtle.digest('SHA-256', 數據)

    // 轉換爲十六進制字符串
    const 哈希數組 = Array.from(new Uint8Array(哈希緩衝))
    const 哈希字符串 = 哈希數組.map(b => b.toString(16).padStart(2, '0')).join('')

    return 哈希字符串
  }
  // 讀取文件：按 BOM／UTF-8／GBK 順序解碼，順帶回報實際編碼
  const 讀取文件 = async (file: RcFile): Promise<{ 文本: string; 編碼: 文本編碼 }> => {
    const 緩衝 = await file.arrayBuffer()
    return 解碼文本(緩衝)
  }

  // 處理碼表（共用邏輯）
  const 處理碼表 = async (
    原始碼表: 原始碼表型别,
    文件名: string,
    原始文本: string,
    來源: 'upload' | 'fetch',
    解析參數: { 分隔符: '空格' | '製表符' | '逗號' | '分號'; 第一列類型: '字符' | '編碼' },
    統計?: 解析統計,
    文本編碼?: 文本編碼,
    附註?: string
  ) => {
    // 處理碼表
    const 處理結果 = await 碼表處理服務實例.處理原始碼表(原始碼表, {
      最大碼長: 當前方案!.方案參數.最大碼長,
      編碼終止指示符列表: 當前方案!.方案參數.編碼終止指示符列表,
    })

    // 生成哈希值
    const 哈希值 = await 生成碼表哈希值(原始碼表)
    const 總字符數 = 處理結果.全碼表.size

    // 設置全局狀態
    設置原始碼表('')
    設置碼表元數據({
      uploadTime: Date.now(),
    })
    設置碼表(處理結果)
    // 手動解析過就不再是「恢復」來的，首頁那條提示該收起來
    設置恢復信息(null)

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
        分隔符: 解析參數.分隔符,
        第一列類型: 解析參數.第一列類型,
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
          分隔符: 解析參數.分隔符,
          第一列類型: 解析參數.第一列類型,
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
    設置重算中(true)
    設置重算進度('正在準備數據...')
    try {
      const 結果 = await 原地重算所有分析(store, ({ 完成項, 總項, 當前名稱 }) => {
        設置重算進度(`正在計算 ${當前名稱}（${完成項}/${總項}）`)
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
      設置重算中(false)
      設置重算進度('')
    }
  }

  // 解析指定文件（不管理加載中狀態，由調用方負責）
  const 解析碼表文件 = async (文件: RcFile, 來源: 'upload' | 'fetch') => {
    if (!當前方案) {
      設置錯誤信息('請先在首頁選擇或創建方案')
      return
    }

    // 如果没有碼表元數據，使用默認值創建
    const 宣告分隔符 = 當前方案.碼表元數據?.分隔符 || '製表符'
    const 宣告列序 = 當前方案.碼表元數據?.第一列類型 || '字符'

    設置編碼預覽數據([])

    try {
      const { 文本, 編碼 } = await 讀取文件(文件)
      let 分隔符 = 宣告分隔符
      let 第一列類型 = 宣告列序
      let 解析 = await 碼表處理服務實例.解析原始碼表文本(文本, 分隔符, 第一列類型)
      let 附註 = ''

      // 一條都没認出來：先懷疑列序反了，再懷疑分隔符不對。
      // 這兩種錯法在界面上長得一樣（都是「解析失敗」），但改一下設定就好，
      // 直接替用户試出來，比讓他對着錯誤提示猜要省事。
      if (解析.rawCodeTable.size === 0) {
        const 偵測列序 = await 碼表處理服務實例.偵測碼表列序(文本, 分隔符)
        if (偵測列序 && 偵測列序 !== 第一列類型) {
          const 再解析 = await 碼表處理服務實例.解析原始碼表文本(文本, 分隔符, 偵測列序)
          if (再解析.rawCodeTable.size > 0) {
            解析 = 再解析
            第一列類型 = 偵測列序
            附註 = `已按「${偵測列序}在前」解析（方案原設定是「${宣告列序}在前」），方案設定已同步更正`
          }
        }

        if (解析.rawCodeTable.size === 0) {
          for (const 候選分隔符 of ['空格', '製表符', '逗號', '分號'] as const) {
            if (候選分隔符 === 分隔符) continue
            for (const 候選列序 of ['字符', '編碼'] as const) {
              const 再解析 = await 碼表處理服務實例.解析原始碼表文本(文本, 候選分隔符, 候選列序)
              if (再解析.rawCodeTable.size > 0) {
                解析 = 再解析
                分隔符 = 候選分隔符
                第一列類型 = 候選列序
                附註 = `已按「分隔符：${候選分隔符}、第一列：${候選列序}」解析（與方案原設定不同），方案設定已同步更正`
                break
              }
            }
            if (解析.rawCodeTable.size > 0) break
          }
        }
      }

      if (!解析.rawCodeTable || 解析.rawCodeTable.size === 0) {
        const 統 = 解析.統計
        throw new Error(
          `碼表解析失敗：讀入 ${統.總行數.toLocaleString()} 行，没有認出任何漢字` +
            `（空行／註釋 ${統.空行或註釋.toLocaleString()}、無法分列 ${統.無法分列.toLocaleString()}、` +
            `非單字 ${統.非單字.toLocaleString()}、非漢字 ${統.非漢字.toLocaleString()}）。` +
            `當前設定是「分隔符：${分隔符}、第一列：${第一列類型}」——` +
            '如果文件第一列是漢字，請把「第一列類型」改成「字符」；如果不是製表符分隔，也換一下「分隔符」。'
        )
      }

      await 處理碼表(
        解析.rawCodeTable,
        文件.name,
        文本,
        來源,
        { 分隔符, 第一列類型 },
        解析.統計,
        編碼,
        附註
      )
    } catch (error) {
      設置錯誤信息(error instanceof Error ? error.message : '解析失敗')
    }
  }

  // 下載碼表並生成虚拟文件；失敗時返回 null（錯誤信息已就位）
  // 之所以把文件返回出去，是因爲「抓取＋解析」要在同一輪事件裏接着解析，
  // 而此時 設置選中的文件 引起的狀態更新還没生效，只能用返回值傳遞
  const 下載碼表文件 = async (): Promise<RcFile | null> => {
    if (!當前方案?.元數據.碼表下載鏈接) {
      設置錯誤信息('没有碼表下載鏈接')
      return null
    }

    // 官方站點很慢（實測 2–6 KB/s，一份 1.2 MB 的表要幾分鐘），
    // 不設上限就會一直轉圈、用户以爲卡死；超時後給明確的替代方案。
    const 控制器 = new AbortController()
    const 計時器 = setTimeout(() => 控制器.abort(), 180_000)
    設置下載進度('正在連接…')

    try {
      const response = await fetch(當前方案.元數據.碼表下載鏈接, { signal: 控制器.signal })
      if (!response.ok) {
        throw new Error(`下載失敗: ${response.status} ${response.statusText}`)
      }

      const 總長 = Number(response.headers.get('content-length') ?? 0)
      const 塊: Uint8Array[] = []
      let 已收 = 0

      if (response.body) {
        const 讀取器 = response.body.getReader()
        for (;;) {
          const { done, value } = await 讀取器.read()
          if (done) break
          if (value) {
            塊.push(value)
            已收 += value.length
            設置下載進度(
              `已收到 ${(已收 / 1024 / 1024).toFixed(2)} MB${
                總長 > 0 ? ` / ${(總長 / 1024 / 1024).toFixed(2)} MB` : ''
              }`
            )
          }
        }
      } else {
        const 全 = new Uint8Array(await response.arrayBuffer())
        塊.push(全)
        已收 = 全.length
      }

      const 合併 = new Uint8Array(已收)
      let 位移 = 0
      for (const 一塊 of 塊) {
        合併.set(一塊, 位移)
        位移 += 一塊.length
      }
      const { 文本, 編碼 } = 解碼文本(合併.buffer)

      // 生成文件预览（所有行）
      const 行數組 = 文本.split('\n')
      設置文件預覽數據(行數組)

      // 创建一个虚拟文件对象（用于后续解析）
      const 虚拟文件 = new window.File([文本], 當前方案.元數據.標識符 + '.txt', {
        type: 'text/plain',
      }) as RcFile
      選中文件來源.current = 'fetch'
      設置選中的文件(虚拟文件)

      if (編碼 !== 'utf-8') {
        設置成功信息(`碼表已抓取（按 ${編碼.toUpperCase()} 解碼），請點擊「開始解析」`)
      } else {
        設置成功信息('碼表已抓取，請點擊「開始解析」')
      }

      return 虚拟文件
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
      設置下載進度('')
    }
  }

  // 抓取碼表（仅下載不解析）
  const 抓取碼表 = async () => {
    設置加載中(true)
    設置錯誤信息(null)
    設置成功信息(null)

    try {
      await 下載碼表文件()
    } finally {
      設置加載中(false)
    }
  }

  // 抓取＋解析（快捷路徑：等同於先點「抓取」再點「開始解析」）
  const 抓取並解析 = async () => {
    設置加載中(true)
    設置錯誤信息(null)
    設置成功信息(null)

    try {
      const 文件 = await 下載碼表文件()
      if (文件) {
        await 解析碼表文件(文件, 'fetch')
      }
    } finally {
      設置加載中(false)
    }
  }

  // 處理文件上傳
  const 處理文件變化 = async (file: RcFile) => {
    選中文件來源.current = 'upload'
    設置選中的文件(file)
    設置錯誤信息(null)
    設置成功信息(null)
    設置編碼預覽數據([])

    try {
      const { 文本, 編碼 } = await 讀取文件(file)
      const 行數組 = 文本.split('\n')
      設置文件預覽數據(行數組)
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
      await 解析碼表文件(選中的文件, 選中文件來源.current)
    } finally {
      設置加載中(false)
    }
  }

  // 移除文件
  const 移除文件 = () => {
    設置選中的文件(null)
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

        {/* 碼表下載鏈接 */}
        {當前方案?.元數據.碼表下載鏈接 && (
          <div>
            <Text type="secondary">碼表下載鏈接：</Text>
            <div style={{ marginTop: '8px' }}>
              <Space>
                <Link href={當前方案.元數據.碼表下載鏈接} target="_blank">
                  {當前方案.元數據.碼表下載鏈接}
                </Link>
                <Button
                  icon={<DownloadOutlined />}
                  size="middle"
                  onClick={抓取碼表}
                  loading={加載中}
                  disabled={!當前方案.碼表元數據}
                >
                  抓取
                </Button>
                {/* 快捷路徑：抓取後直接接着解析，省掉中間那一次點擊 */}
                <Button
                  icon={<ThunderboltOutlined />}
                  size="middle"
                  onClick={抓取並解析}
                  loading={加載中}
                  disabled={!當前方案.碼表元數據}
                >
                  抓取+解析
                </Button>
              </Space>
            </div>
          </div>
        )}

        {/* 碼表解析配置 */}
        {當前方案 && 選中的文件 && (
          <div style={{ marginBottom: '16px' }}>
            <Space size="large">
              <div>
                <Text type="secondary">分隔符：</Text>
                <Select
                  value={當前方案.碼表元數據?.分隔符 || '製表符'}
                  style={{ width: '120px' }}
                  onChange={值 => {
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
              accept=".txt,.csv,.tsv,.yaml,.yml"
              beforeUpload={處理文件變化}
              disabled={加載中 || !當前方案}
            >
              <p className="ant-upload-drag-icon">
                <InboxOutlined />
              </p>
              <p className="ant-upload-text">點擊上傳或拖拽文件到此處</p>
              <p className="ant-upload-hint">支持 .txt、.csv、.tsv、.yaml 和 .yml 格式</p>
            </Upload.Dragger>
          </div>
        )}

        {/* 文件預覽 */}
        {文件預覽數據.length > 0 && (
          <div>
            <Title level={4}>文件預覽（共 {文件預覽數據.length} 行）</Title>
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
              dataSource={文件預覽數據
                .map((行, 索引) => ({ key: 索引, 行號: 索引 + 1, 内容: 行 }))
                .filter(item => {
                  if (!文件搜索關鍵詞) return true
                  return item.内容.includes(文件搜索關鍵詞)
                })}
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

        {/* 下載進度：官方站點慢，没有進度就分不清「在下載」和「卡死了」 */}
        {下載進度 && (
          <Alert
            title="正在下載碼表"
            description={
              <Space>
                <Spin size="small" />
                <span>{下載進度}</span>
              </Space>
            }
            type="info"
            showIcon
          />
        )}

        {/* 重算進度 */}
        {重算中 && (
          <Alert
            title="正在重算所有分析"
            description={
              <Space>
                <Spin size="small" />
                <span>{重算進度}，頁面將保持不變</span>
              </Space>
            }
            type="info"
            showIcon
          />
        )}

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

        {/* 編碼預覽 */}
        {編碼預覽數據.length > 0 && (
          <div>
            <Title level={4}>單字編碼預覽（共 {編碼預覽數據.length} 個）</Title>
            <div style={{ marginBottom: 16 }}>
              <Input.Search
                placeholder="搜索字符或編碼..."
                value={編碼搜索關鍵詞}
                onChange={e => 設置編碼搜索關鍵詞(e.target.value)}
                allowClear
                style={{ width: 400 }}
              />
            </div>
            <Table
              dataSource={編碼預覽數據.filter(item => {
                if (!編碼搜索關鍵詞) return true
                const keyword = 編碼搜索關鍵詞.toLowerCase()
                return (
                  item.char.includes(編碼搜索關鍵詞) ||
                  item.fullCode.toLowerCase().includes(keyword) ||
                  item.shortCode.toLowerCase().includes(keyword) ||
                  item.全碼加選重鍵表.toLowerCase().includes(keyword) ||
                  item.簡碼加選重鍵表.toLowerCase().includes(keyword)
                )
              })}
              rowKey="char"
              pagination={{
                defaultPageSize: 10,
                pageSizeOptions: ['10', '20', '50', '100', '200'],
                showSizeChanger: true,
                showTotal: (total, range) => `顯示 ${range[0]}-${range[1]} 個，共 ${total} 個字符`,
              }}
              columns={[
                {
                  title: '行號',
                  render: (_text: unknown, _record: unknown, index: number) => index + 1,
                  width: 60,
                },
                { title: '漢字', dataIndex: 'char', width: 60 },
                { title: '全碼', dataIndex: 'fullCode', width: 120 },
                { title: '簡碼', dataIndex: 'shortCode', width: 120 },
                { title: '全碼（帶選重）', dataIndex: '全碼加選重鍵表', width: 150 },
                { title: '簡碼（帶選重）', dataIndex: '簡碼加選重鍵表', width: 150 },
              ]}
            />

            {/* 成功提示 */}
            {成功信息 && (
              <Alert
                title="成功"
                description={成功信息}
                type="success"
                closable
                onClose={() => 設置成功信息(null)}
                style={{ marginTop: 16 }}
              />
            )}
          </div>
        )}
      </Space>
    </div>
  )
}

export default 碼表解析内容
