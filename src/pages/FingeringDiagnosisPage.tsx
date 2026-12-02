import { ReloadOutlined } from '@ant-design/icons'
import type { TableColumnsType } from 'antd'
import {
  Alert,
  Button,
  Card,
  Modal,
  message,
  Pagination,
  Select,
  Space,
  Spin,
  Statistic,
  Table,
  Tag,
} from 'antd'
import { useAtom } from 'jotai'
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import styled from 'styled-components'
import type { 字頻表類型 } from '@/atoms/charFrequency'
import { 當前字頻表類型原子狀態 } from '@/atoms/charFrequency'
import { 碼表原子狀態 } from '@/atoms/codeTable'
import type { 手感診斷結果介面 } from '@/atoms/fingeringDiagnosis'
import { 手感診斷分析原子狀態 } from '@/atoms/fingeringDiagnosis'
import { 當前方案原子狀態 } from '@/atoms/scheme'
import { 用可調列寬, 用多重排序 } from '@/hooks/useTableEnhancements'
import { 字頻表服務類别 } from '@/services/charFrequencyService'
import {
  差手感權重,
  差手感説明,
  type 差手感類别,
  差手感類别列表,
  type 手感鍵對明細,
  診斷碼表手感,
  type 鍵對字符明细,
} from '@/services/fingeringDiagnosisService'
import { 默認選重鍵表 } from '@/types/scheme'

const PageContainer = styled.div`
  padding: 24px;
  max-width: 1400px;
  margin: 0 auto;

  @media (max-width: 768px) {
    padding: 12px;
  }
`

/* 手機端鍵對明細卡片：替代窄屏難以閲讀的固定宽度表格 */
const 手機鍵對卡片 = styled.div`
  border: 1px solid var(--color-border-secondary, #ded8c8);
  border-radius: 8px;
  padding: 12px;
  margin-bottom: 10px;
  cursor: pointer;
  background: var(--color-bg-primary, #fffdf8);
  transition: box-shadow 0.2s;

  &:active {
    box-shadow: 0 2px 8px -1px rgba(28, 43, 45, 0.18);
  }
`

const 手機卡片標題 = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 8px;
`

const 手機卡片指標 = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 4px 16px;
  font-size: 13px;
  color: var(--color-text-secondary, rgba(28, 43, 45, 0.65));
`

const 手機卡片示例 = styled.div`
  margin-top: 8px;
  font-size: 13px;
  line-height: 1.8;
  word-break: break-all;
  color: var(--color-text-secondary, rgba(28, 43, 45, 0.65));
`

/* 説明標籤：窄屏允許長文案換行，避免被卡片裁切（&& 提高特異性覆蓋 antd） */
const 説明標籤 = styled(Tag)`
  && {
    white-space: normal;
    height: auto;
    max-width: 100%;
    padding: 3px 8px;
    line-height: 1.5;
  }
`

/* 手機端卡片列表：僅窄屏顯示 */
const 手機明細容器 = styled.div`
  display: none;

  @media (max-width: 767px) {
    display: block;
  }
`

/* 桌面端表格：僅寬屏顯示 */
const 桌面明細容器 = styled.div`
  display: block;

  @media (max-width: 767px) {
    display: none;
  }
`

const 類别顔色: Record<差手感類别, string> = {
  大跨: '#c0543f',
  小跨: '#d48806',
  干擾: '#722ed1',
  錯手: '#c41d7f',
}

const 字頻選項: { value: 字頻表類型; label: string }[] = [
  { value: '北語簡體字頻', label: '北語簡體字頻' },
  { value: '知乎簡體字頻', label: '知乎簡體字頻' },
  { value: '臺標繁體字頻', label: '臺標繁體字頻' },
  { value: '古籍繁體字頻', label: '古籍繁體字頻' },
  { value: '繁簡聯合字頻', label: '繁簡聯合字頻' },
]

/**
 * 字根手感診斷頁面
 */
const FingeringDiagnosisPage: React.FC = () => {
  const [碼表數據] = useAtom(碼表原子狀態)
  const [診斷結果, 設置診斷結果] = useAtom(手感診斷分析原子狀態)
  const [當前字頻表, 設置當前字頻表] = useAtom(當前字頻表類型原子狀態)
  const [當前方案] = useAtom(當前方案原子狀態)

  const [計算中, 設置計算中] = useState(false)
  const [錯誤信息, 設置錯誤信息] = useState<string | null>(null)
  const [碼類型, 設置碼類型] = useState<'全碼' | '簡碼'>('全碼')
  const [詳情鍵對, 設置詳情鍵對] = useState<手感鍵對明細 | null>(null)
  const [手機頁碼, 設置手機頁碼] = useState(1)
  /** 舊結果缺完整明細時，用字頻表即時補全頻率（編碼/權重由鍵對資訊推算）。 */
  const [補全字頻, 設置補全字頻] = useState<Record<string, number> | null>(null)
  const 已初始化計算 = useRef(false)

  const 處理後碼表 = 碼表數據
  const 選重鍵表 = 當前方案?.方案參數?.選重鍵表 ?? 默認選重鍵表

  /** 重新計算手感診斷。 */
  const 重新計算 = async () => {
    if (!處理後碼表) {
      設置錯誤信息('請先在「碼表解析」頁面上傳碼表')
      return
    }

    設置計算中(true)
    設置錯誤信息(null)

    try {
      const 字頻 = await 字頻表服務類别.加載字頻表(當前字頻表)
      if (Object.keys(字頻).length === 0) {
        設置錯誤信息(`「${當前字頻表}」尚未加載成功，請稍後重試`)
        return
      }

      const 全碼分項 = 診斷碼表手感(處理後碼表.全碼加選重鍵表, 字頻, 選重鍵表)
      const 簡碼分項 = 診斷碼表手感(處理後碼表.簡碼加選重鍵表, 字頻, 選重鍵表)

      const 新結果: 手感診斷結果介面 = {
        字頻來源: 當前字頻表,
        全碼: 全碼分項,
        簡碼: 簡碼分項,
        更新時間: new Date().toISOString(),
      }
      設置診斷結果(新結果)
      設置手機頁碼(1)
      message.success('字根手感診斷完成')
    } catch (錯誤) {
      設置錯誤信息(錯誤 instanceof Error ? 錯誤.message : '診斷失敗')
    } finally {
      設置計算中(false)
    }
  }

  // 切換字頻時清空結果，避免展示與選項不符的舊數據
  const 處理字頻切換 = (值: 字頻表類型) => {
    設置當前字頻表(值)
    已初始化計算.current = false
    設置診斷結果(null)
  }

  // 組件掛載時自動計算一次
  // biome-ignore lint/correctness/useExhaustiveDependencies: 已初始化計算 ref 守衛確保只自動計算一次
  useEffect(() => {
    if (!診斷結果 && 處理後碼表 && !已初始化計算.current) {
      已初始化計算.current = true
      void 重新計算()
    }
  }, [處理後碼表, 診斷結果])

  const 當前分項 = 診斷結果 ? (碼類型 === '全碼' ? 診斷結果.全碼 : 診斷結果.簡碼) : null

  /** 所有問題鍵對的影響分數之和，用於把影響分數換算成百分比。 */
  const 總影響分數 = 當前分項
    ? 當前分項.鍵對明細.reduce((總和, 記録) => 總和 + 記録.影響分數, 0)
    : 0

  /** 多重排序取值：把每列映射成可比較的數字或字符串。 */
  const 取值 = useCallback((記録: 手感鍵對明細, 列: string): string | number => {
    switch (列) {
      case '鍵對':
        return 記録.鍵對
      case '類别':
        return 記録.類别.join('、')
      case '影響分數':
        return 記録.影響分數
      case '加權頻率':
        return 記録.加權頻率
      case '出現字符數':
        return 記録.出現字符數
      default:
        return ''
    }
  }, [])

  const 行們 = 當前分項?.鍵對明細 ?? []
  const { 表頭, 行們排序後 } = 用多重排序({
    標識: `手感診斷:${碼類型}`,
    默認: [{ 列: '影響分數', 方向: 'descend' }],
    行們,
    取值,
    起始方向: {
      影響分數: 'descend',
      加權頻率: 'descend',
      出現字符數: 'descend',
      鍵對: 'ascend',
    },
  })
  const { 寬, 可調 } = 用可調列寬(`手感診斷:${碼類型}`, {
    鍵對: 90,
    類别: 150,
    影響分數: 110,
    加權頻率: 130,
    出現字符數: 90,
    示例字符: 160,
  })

  const 明細列定義: TableColumnsType<手感鍵對明細> = useMemo(
    () => [
      {
        title: '#',
        render: (_值, _記録, 索引) => 索引 + 1,
        width: 56,
      },
      {
        title: 可調('鍵對', 表頭('鍵對', '鍵對', '相鄰兩鍵；點擊排序')),
        dataIndex: '鍵對',
        width: 寬('鍵對'),
        render: (值: string) => <code style={{ fontSize: 15, fontWeight: 700 }}>{值}</code>,
      },
      {
        title: 可調('類别', 表頭('類别', '差手感類别', '該鍵對命中的差手感類别；點擊排序')),
        dataIndex: '類别',
        width: 寬('類别'),
        render: (類别列表: 差手感類别[]) => (
          <Space size={2} wrap>
            {類别列表.map(類别 => (
              <Tag key={類别} color={類别顔色[類别]} style={{ marginInlineEnd: 0 }}>
                {類别}
              </Tag>
            ))}
          </Space>
        ),
      },
      {
        title: 可調(
          '影響分數',
          表頭('影響分數', '影響占比', '字頻 × 命中類别最高權重之和的占比；點擊排序')
        ),
        dataIndex: '影響分數',
        width: 寬('影響分數'),
        align: 'right',
        render: (值: number) =>
          `${總影響分數 > 0 ? ((值 / 總影響分數) * 100).toFixed(2) : '0.00'}%`,
      },
      {
        title: 可調(
          '加權頻率',
          表頭('加權頻率', '加權頻率（%）', '用到該鍵對的字符字頻之和；點擊排序')
        ),
        dataIndex: '加權頻率',
        width: 寬('加權頻率'),
        align: 'right',
        render: (值: number) => `${(值 * 100).toFixed(2)}%`,
      },
      {
        title: 可調('出現字符數', 表頭('出現字符數', '字符數', '用到該鍵對的字符個數；點擊排序')),
        dataIndex: '出現字符數',
        width: 寬('出現字符數'),
        align: 'right',
      },
      {
        title: 可調('示例字符', '示例字符'),
        dataIndex: '示例字符',
        width: 寬('示例字符'),
        render: (字符列表: string[]) => 字符列表.slice(0, 12).join(' '),
      },
    ],
    [總影響分數, 表頭, 可調, 寬]
  )

  /** 舊結果打開時，按其字頻來源即時加載字頻表，用來補全明細里的頻率。 */
  useEffect(() => {
    if (!詳情鍵對 || 詳情鍵對.字符明细) return
    let 已取消 = false
    字頻表服務類别
      .加載字頻表((診斷結果?.字頻來源 ?? 當前字頻表) as 字頻表類型)
      .then(字頻 => {
        if (!已取消) 設置補全字頻(字頻)
      })
      .catch(() => {
        if (!已取消) 設置補全字頻({})
      })
    return () => {
      已取消 = true
    }
  }, [詳情鍵對, 診斷結果, 當前字頻表])

  /**
   * 把鍵對明細還原成完整字符明細。
   * 新結果直接用已存明細；舊結果只有示例字符，這裏用字頻表補頻率、
   * 用鍵對類别的最高權重補權重，編碼因舊結果未存而留空（界面標註）。
   */
  const 還原明細 = useCallback(
    (記録: 手感鍵對明細): 鍵對字符明细[] => {
      if (記録.字符明细) return 記録.字符明细
      const 最高權重 = Math.max(0, ...記録.類别.map(類别 => 差手感權重[類别] ?? 0))
      return 記録.示例字符.map(字符 => ({
        字符,
        編碼: '',
        頻率: 補全字頻?.[字符] ?? 0,
        權重: 最高權重,
      }))
    },
    [補全字頻]
  )

  /** 複製鍵對的完整字符明細（製表符分隔，便於貼進試算表）。 */
  const 複製明細 = useCallback(
    async (記録: 手感鍵對明細) => {
      const 明細 = 還原明細(記録)
      const 標頭 = '字符\t編碼\t頻率\t權重'
      const 行 = 明細.map(項 =>
        [
          項.字符,
          項.編碼,
          項.頻率 > 0 ? (項.頻率 * 100).toFixed(4) + '%' : '—',
          項.權重 > 0 ? 項.權重 : '—',
        ].join('\t')
      )
      const 文本 = `鍵對\t${記録.鍵對}\n類别\t${記録.類别.join('、')}\n\n${標頭}\n${行.join('\n')}`
      try {
        await navigator.clipboard.writeText(文本)
        message.success(`已複製 ${明細.length} 條字符明細`)
      } catch {
        // 剪貼簿不可用（非 HTTPS 或權限拒絶）時降級到 textarea + execCommand
        const 臨時 = document.createElement('textarea')
        臨時.value = 文本
        臨時.style.position = 'fixed'
        臨時.style.opacity = '0'
        document.body.appendChild(臨時)
        臨時.select()
        const 成功 = document.execCommand('copy')
        document.body.removeChild(臨時)
        if (成功) message.success(`已複製 ${明細.length} 條字符明細`)
        else message.error('複製失敗，請檢查瀏覽器權限')
      }
    },
    [還原明細]
  )

  return (
    <PageContainer>
      <Space orientation="vertical" size="large" style={{ width: '100%' }}>
        {/* 操作區 */}
        <Space wrap>
          <Select
            value={當前字頻表}
            options={字頻選項}
            onChange={處理字頻切換}
            style={{ width: 160 }}
            aria-label="字頻來源"
          />
          <Button
            type="primary"
            icon={<ReloadOutlined />}
            onClick={重新計算}
            loading={計算中}
            disabled={!處理後碼表}
          >
            重新計算
          </Button>
        </Space>

        {/* 錯誤提示 */}
        {錯誤信息 && (
          <Alert title={錯誤信息} type="error" closable onClose={() => 設置錯誤信息(null)} />
        )}

        {/* 加載中 */}
        {計算中 && (
          <div style={{ textAlign: 'center', padding: '48px 0' }}>
            <Spin size="large" />
            <p style={{ marginTop: 16 }}>正在診斷字根手感...</p>
          </div>
        )}

        {/* 説明 */}
        <Alert
          type="info"
          showIcon
          message="什麽是字根手感診斷？"
          description={
            <div>
              <p style={{ margin: '0 0 8px' }}>
                把編碼中相鄰兩鍵組成的「鍵對」按指法分爲五類，同手不算差手感，其餘四類算。
                按字頻加權統計，占比越低説明碼表手感越順。
              </p>
              <Space size={4} wrap>
                {差手感類别列表.map(類别 => (
                  <説明標籤 key={類别} color={類别顔色[類别]}>
                    {類别}（權重 {差手感權重[類别]}）— {差手感説明[類别]}
                  </説明標籤>
                ))}
              </Space>
            </div>
          }
        />

        {/* 結果 */}
        {!計算中 && 診斷結果 && 當前分項 && (
          <>
            {/* 概覽卡片 */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
                gap: 16,
              }}
            >
              <Card size="small">
                <Statistic
                  title={`差手感占比（${診斷結果.字頻來源}）`}
                  value={當前分項.差手感占比 * 100}
                  precision={2}
                  suffix="%"
                  valueStyle={{ color: 當前分項.差手感占比 > 0.3 ? '#c0543f' : '#2a9d8f' }}
                />
              </Card>
              <Card size="small">
                <Statistic
                  title={`受影響字符占比（${當前分項.命中字符數}/${當前分項.參照字符數}）`}
                  value={
                    當前分項.參照字符數 > 0 ? (當前分項.命中字符數 / 當前分項.參照字符數) * 100 : 0
                  }
                  precision={2}
                  suffix="%"
                />
              </Card>
              {差手感類别列表.map(類别 => (
                <Card size="small" key={類别}>
                  <Statistic
                    title={`${類别}（權重 ${差手感權重[類别]}）`}
                    value={當前分項.類别統計[類别].加權頻率 * 100}
                    precision={2}
                    suffix="%"
                    valueStyle={{ color: 類别顔色[類别] }}
                  />
                </Card>
              ))}
            </div>

            {/* 鍵對明細 */}
            <Card
              size="small"
              title="問題鍵對明細"
              extra={
                <Select
                  value={碼類型}
                  onChange={值 => {
                    設置碼類型(值)
                    設置手機頁碼(1)
                  }}
                  options={[
                    { value: '全碼', label: '全碼' },
                    { value: '簡碼', label: '簡碼' },
                  ]}
                  style={{ width: 100 }}
                  aria-label="碼類型"
                />
              }
            >
              {/* 手機端：卡片列表（CSS 控制僅窄屏顯示） */}
              <手機明細容器>
                {行們排序後.slice((手機頁碼 - 1) * 20, 手機頁碼 * 20).map((記録, 索引) => (
                  <手機鍵對卡片 key={記録.鍵對} onClick={() => 設置詳情鍵對(記録)}>
                    <手機卡片標題>
                      <Space size={8}>
                        <span style={{ color: '#999', fontSize: 12 }}>
                          {(手機頁碼 - 1) * 20 + 索引 + 1}
                        </span>
                        <code style={{ fontSize: 17, fontWeight: 700 }}>{記録.鍵對}</code>
                        <Space size={2} wrap>
                          {記録.類别.map(類别 => (
                            <Tag key={類别} color={類别顔色[類别]} style={{ marginInlineEnd: 0 }}>
                              {類别}
                            </Tag>
                          ))}
                        </Space>
                      </Space>
                      <strong style={{ color: '#c0543f' }}>
                        {總影響分數 > 0 ? ((記録.影響分數 / 總影響分數) * 100).toFixed(2) : '0.00'}%
                      </strong>
                    </手機卡片標題>
                    <手機卡片指標>
                      <span>頻率 {(記録.加權頻率 * 100).toFixed(2)}%</span>
                      <span>字符數 {記録.出現字符數}</span>
                    </手機卡片指標>
                    <手機卡片示例>{記録.示例字符.slice(0, 12).join(' ') || '—'}</手機卡片示例>
                  </手機鍵對卡片>
                ))}
                <Pagination
                  current={手機頁碼}
                  onChange={設置手機頁碼}
                  pageSize={20}
                  total={當前分項.鍵對明細.length}
                  align="center"
                  size="small"
                  showSizeChanger={false}
                />
              </手機明細容器>

              {/* 桌面端：完整表格（CSS 控制僅寬屏顯示） */}
              <桌面明細容器>
                <Table
                  columns={明細列定義}
                  dataSource={行們排序後}
                  rowKey="鍵對"
                  size="small"
                  bordered
                  scroll={{ x: 900 }}
                  pagination={{
                    defaultPageSize: 20,
                    pageSizeOptions: ['20', '50', '100'],
                    showSizeChanger: true,
                    showTotal: (總數, 範圍) => `第 ${範圍[0]}-${範圍[1]} 項，共 ${總數} 個鍵對`,
                  }}
                  onRow={記録 => ({
                    onClick: () => 設置詳情鍵對(記録),
                    style: { cursor: 'pointer' },
                  })}
                />
              </桌面明細容器>
            </Card>
          </>
        )}

        {/* 無數據提示 */}
        {!計算中 && !診斷結果 && !錯誤信息 && (
          <Alert
            title="請點擊「重新計算」來查看診斷結果"
            type="info"
            showIcon
            style={{ marginTop: 16 }}
          />
        )}
      </Space>

      {/* 鍵對洞察彈窗：下鑽查看是哪些字符造成該鍵對的差手感，並可一鍵複製完整明細 */}
      <Modal
        title={詳情鍵對 ? `鍵對「${詳情鍵對.鍵對}」洞察` : '鍵對洞察'}
        open={詳情鍵對 !== null}
        onCancel={() => 設置詳情鍵對(null)}
        width="90vw"
        style={{ maxWidth: 900 }}
        footer={[
          <Button key="close" onClick={() => 設置詳情鍵對(null)}>
            關閉
          </Button>,
        ]}
      >
        {詳情鍵對 &&
          (() => {
            const 明細 = 還原明細(詳情鍵對)
            const 是舊數據 = !詳情鍵對.字符明细
            const 補全中 = 是舊數據 && 補全字頻 === null
            const 表頭 = (文字: string) => <span style={{ whiteSpace: 'nowrap' }}>{文字}</span>
            const 明細列: TableColumnsType<鍵對字符明细> = [
              { title: '#', render: (_值, _記録, 索引) => 索引 + 1, width: 40 },
              {
                title: 表頭('字符'),
                dataIndex: '字符',
                width: 64,
                render: (字符: string) => <span style={{ fontSize: 16 }}>{字符}</span>,
              },
              {
                title: 表頭('編碼'),
                dataIndex: '編碼',
                width: 是舊數據 ? 96 : 130,
                render: (編碼: string) =>
                  編碼 ? <code>{編碼}</code> : <span style={{ color: '#bbb' }}>舊結果未存</span>,
              },
              {
                title: 表頭('頻率'),
                dataIndex: '頻率',
                width: 92,
                align: 'right',
                render: (頻率: number) => (頻率 > 0 ? `${(頻率 * 100).toFixed(4)}%` : '—'),
              },
              {
                title: 表頭('權重'),
                dataIndex: '權重',
                width: 56,
                align: 'right',
                render: (權重: number) => (權重 > 0 ? 權重 : '—'),
              },
            ]
            return (
              <div>
                <Space size={4} wrap style={{ marginBottom: 12 }}>
                  {詳情鍵對.類别.map(類别 => (
                    <Tag key={類别} color={類别顔色[類别]}>
                      {類别}
                    </Tag>
                  ))}
                </Space>
                <Space wrap style={{ marginBottom: 12 }}>
                  <span>共 {詳情鍵對.出現字符數} 個字符（按字頻降序）</span>
                  <span>· 加權頻率 {(詳情鍵對.加權頻率 * 100).toFixed(4)}%</span>
                  <span>· 影響分數 {詳情鍵對.影響分數.toFixed(2)}</span>
                </Space>
                <div style={{ marginBottom: 12 }}>
                  <Button size="small" type="primary" onClick={() => void 複製明細(詳情鍵對)}>
                    複製完整明細
                  </Button>
                </div>
                {是舊數據 && (
                  <Alert
                    type="info"
                    showIcon
                    style={{ marginBottom: 12 }}
                    message="舊格式結果：頻率與權重已按目前字頻表補全，編碼未隨舊結果保存"
                    description="重新計算（需先在上傳碼表頁載入碼表）即可獲得每個字符的完整編碼。"
                  />
                )}
                <Spin spinning={補全中} tip="正在補全字頻…">
                  <Table
                    columns={明細列}
                    dataSource={明細}
                    rowKey={(記録, 索引) => `${記録.字符}-${索引}`}
                    size="small"
                    bordered
                    scroll={{ x: 400, y: 400 }}
                    pagination={{ pageSize: 50, showSizeChanger: false }}
                  />
                </Spin>
              </div>
            )
          })()}
      </Modal>
    </PageContainer>
  )
}

export default FingeringDiagnosisPage
