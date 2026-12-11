import { ReloadOutlined } from '@ant-design/icons'
import {
  Alert,
  Button,
  Card,
  Col,
  Collapse,
  Modal,
  Row,
  Select,
  Space,
  Spin,
  Statistic,
  Table,
  Tabs,
  Tag,
  Typography,
} from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { useAtom } from 'jotai'
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { 字頻表類型 } from '@/atoms/charFrequency'
import { 字頻表緩存原子狀態, 當前字頻表類型原子狀態 } from '@/atoms/charFrequency'
import { 碼表原子狀態 } from '@/atoms/codeTable'
import type { 手感診斷結果介面 } from '@/atoms/fingeringDiagnosis'
import { 手感診斷分析原子狀態 } from '@/atoms/fingeringDiagnosis'
import { 當前方案原子狀態 } from '@/atoms/scheme'
import { 字頻表服務類别 } from '@/services/charFrequencyService'
import type { 差手感類别, 手感鍵對明細 } from '@/services/fingeringDiagnosisService'
import {
  差手感權重,
  差手感説明,
  差手感類别列表,
  診斷碼表手感,
} from '@/services/fingeringDiagnosisService'
import { 加載全息字根表 } from '@/services/holoRootService'
import type { 處理後的碼表結果介面, 頻率數據型别 } from '@/types'
import { 默認選重鍵表 } from '@/types/scheme'

const { Paragraph, Text } = Typography

const 類别顔色: Record<差手感類别, string> = {
  大跨: 'volcano',
  小跨: 'gold',
  干擾: 'purple',
  錯手: 'magenta',
}

interface 全息字根行 {
  字符: string
  全碼: string
  字根拆解: string
  字根數: number
  頻率: number
}

const 字頻選項: { value: 字頻表類型; label: string }[] = [
  { value: '北語簡體字頻', label: '北語簡體' },
  { value: '知乎簡體字頻', label: '知乎簡體' },
  { value: '臺標繁體字頻', label: '臺標繁體' },
  { value: '古籍繁體字頻', label: '古籍繁體' },
  { value: '繁簡聯合字頻', label: '繁簡聯合' },
]

/**
 * 字根手感診斷面板
 *
 * 原本是獨立頁面，現在並入整句測評——同一頁既看「打得準不準」（句準率）、
 * 「打得順不順手」（連擊分析），也看「字根落鍵喫不喫力」（差手感鍵對）。
 * 只依賴碼表與字頻，與整句解碼無關，所以自帶字頻來源切換與重算。
 */
export const 字根手感面板: React.FC = () => {
  const [碼表數據] = useAtom(碼表原子狀態)
  const [字頻表緩存] = useAtom(字頻表緩存原子狀態)
  const [字頻類型, 設置字頻類型] = useAtom(當前字頻表類型原子狀態)
  const [當前方案] = useAtom(當前方案原子狀態)
  const [診斷結果, 設置診斷結果] = useAtom(手感診斷分析原子狀態)

  const [計算中, 設置計算中] = useState(false)
  const [錯誤信息, 設置錯誤信息] = useState<string | null>(null)
  const [激活頁籤, 設置激活頁籤] = useState<'全碼' | '簡碼'>('全碼')
  const [詳情鍵對, 設置詳情鍵對] = useState<手感鍵對明細 | null>(null)
  const [全息字根表, 設置全息字根表] = useState<Map<string, string> | null>(null)
  const [全息字根錯誤, 設置全息字根錯誤] = useState<string | null>(null)
  const [字頻數據, 設置字頻數據] = useState<頻率數據型别 | null>(null)

  const 處理後碼表 = 碼表數據 as 處理後的碼表結果介面 | null
  const 選重鍵表 = 當前方案?.方案參數?.選重鍵表 ?? 默認選重鍵表

  const 重新計算 = useCallback(async () => {
    if (!處理後碼表) {
      設置錯誤信息('請先上傳碼表')
      return
    }

    設置計算中(true)
    設置錯誤信息(null)
    try {
      // 優先取全局緩存；換到没預載的字頻來源時再按需加載
      let 字頻 = 字頻表緩存.get(字頻類型)
      if (!字頻 || Object.keys(字頻).length === 0) {
        字頻 = await 字頻表服務類别.加載字頻表(字頻類型)
      }
      if (!字頻 || Object.keys(字頻).length === 0) {
        設置錯誤信息(`字頻表「${字頻類型}」尚未加載成功，請稍後重試或換一個來源`)
        return
      }
      設置字頻數據(字頻)

      const 新結果: 手感診斷結果介面 = {
        字頻來源: 字頻類型,
        全碼: 診斷碼表手感(處理後碼表.全碼加選重鍵表, 字頻, 選重鍵表),
        簡碼: 診斷碼表手感(處理後碼表.簡碼加選重鍵表, 字頻, 選重鍵表),
        更新時間: new Date().toISOString(),
      }
      設置診斷結果(新結果)
    } catch (e) {
      設置錯誤信息(e instanceof Error ? e.message : '診斷失敗')
    } finally {
      設置計算中(false)
    }
  }, [處理後碼表, 字頻表緩存, 字頻類型, 選重鍵表, 設置診斷結果])

  // 碼表或字頻來源變了才重算（持久化結果只作爲重算前的過渡顯示，不能當最終值——
  // 它可能來自另一份碼表）
  const 上次計算依據 = useRef<{ 碼表: unknown; 字頻類型: string } | null>(null)
  useEffect(() => {
    if (!處理後碼表) return
    const 上次 = 上次計算依據.current
    if (上次 && 上次.碼表 === 處理後碼表 && 上次.字頻類型 === 字頻類型) return
    上次計算依據.current = { 碼表: 處理後碼表, 字頻類型 }
    void 重新計算()
  }, [處理後碼表, 字頻類型, 重新計算])

  // 全息字根表只讀一次：字根拆解来自宇浩全息码表.duckdb 的静态导出
  useEffect(() => {
    let 已卸載 = false
    加載全息字根表()
      .then(表 => {
        if (!已卸載) 設置全息字根表(表)
      })
      .catch(錯誤 => {
        if (!已卸載) 設置全息字根錯誤(錯誤 instanceof Error ? 錯誤.message : '全息字根數據加載失敗')
      })
    return () => {
      已卸載 = true
    }
  }, [])

  const 當前分項 = 診斷結果 ? (激活頁籤 === '全碼' ? 診斷結果.全碼 : 診斷結果.簡碼) : null

  /** 所有問題鍵對的影響分數之和，用於把影響分數換算成百分比。 */
  const 總影響分數 = useMemo(
    () => (當前分項 ? 當前分項.鍵對明細.reduce((總和, 記録) => 總和 + 記録.影響分數, 0) : 0),
    [當前分項]
  )

  /** 数据库字根拆解：取当前字频最高的 20 个有拆解的字，与全码并排看 */
  const 全息字根行 = useMemo<全息字根行[]>(() => {
    if (!全息字根表 || !字頻數據) return []
    return Object.entries(字頻數據)
      .sort((甲, 乙) => 乙[1] - 甲[1])
      .filter(([字符]) => 全息字根表.has(字符))
      .slice(0, 20)
      .map(([字符, 頻率]) => {
        const 拆解 = 全息字根表.get(字符) ?? ''
        return {
          字符,
          全碼: 處理後碼表?.全碼表.get(字符)?.[0] ?? '—',
          字根拆解: 拆解,
          字根數: Array.from(拆解).length,
          頻率,
        }
      })
  }, [全息字根表, 字頻數據, 處理後碼表])

  const 全息字根列 = useMemo<ColumnsType<全息字根行>>(
    () => [
      {
        title: '字符',
        dataIndex: '字符',
        width: 72,
        render: (值: string) => <Text strong>{值}</Text>,
      },
      {
        title: '全碼',
        dataIndex: '全碼',
        width: 96,
        render: (值: string) => <Text code>{值}</Text>,
      },
      {
        title: '字根拆解（全息码表）',
        dataIndex: '字根拆解',
        render: (值: string) => (
          <Text style={{ fontFamily: 'Yuniversus, var(--font-sans)' }}>{值}</Text>
        ),
      },
      { title: '字根數', dataIndex: '字根數', width: 88, align: 'right' },
      {
        title: '字頻',
        dataIndex: '頻率',
        width: 108,
        align: 'right',
        render: (值: number) => 值.toLocaleString(),
      },
    ],
    []
  )

  const 明細列 = useMemo<ColumnsType<手感鍵對明細>>(
    () => [
      { title: '#', width: 52, render: (_值, _記録, 索引) => 索引 + 1 },
      {
        title: '鍵對',
        dataIndex: '鍵對',
        width: 84,
        render: (值: string) => <Text strong>{值}</Text>,
      },
      {
        title: '差手感類别',
        dataIndex: '類别',
        width: 150,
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
        title: '影響占比',
        dataIndex: '影響分數',
        width: 104,
        align: 'right',
        sorter: (甲, 乙) => 甲.影響分數 - 乙.影響分數,
        defaultSortOrder: 'descend',
        render: (值: number) =>
          `${總影響分數 > 0 ? ((值 / 總影響分數) * 100).toFixed(2) : '0.00'}%`,
      },
      {
        title: '加權頻率',
        dataIndex: '加權頻率',
        width: 104,
        align: 'right',
        sorter: (甲, 乙) => 甲.加權頻率 - 乙.加權頻率,
        render: (值: number) => `${(值 * 100).toFixed(2)}%`,
      },
      {
        title: '字符數',
        dataIndex: '出現字符數',
        width: 88,
        align: 'right',
        sorter: (甲, 乙) => 甲.出現字符數 - 乙.出現字符數,
      },
      {
        title: '示例字符',
        dataIndex: '示例字符',
        render: (字符列表: string[]) => (
          <Text type="secondary">{字符列表.slice(0, 12).join(' ') || '—'}</Text>
        ),
      },
    ],
    [總影響分數]
  )

  const 概覽卡 = 當前分項
    ? [
        {
          名: `差手感占比（${診斷結果?.字頻來源 ?? ''}）`,
          值: 當前分項.差手感占比 * 100,
          注: '按字頻加權，越低越順手',
          色: 當前分項.差手感占比 > 0.3 ? '#c0543f' : '#2a9d8f',
        },
        {
          名: `受影響字符（${當前分項.命中字符數}/${當前分項.參照字符數}）`,
          值: 當前分項.參照字符數 > 0 ? (當前分項.命中字符數 / 當前分項.參照字符數) * 100 : 0,
          注: '含至少一處差手感的字佔比',
          色: undefined,
        },
        ...差手感類别列表.map(類别 => ({
          名: `${類别}（權重 ${差手感權重[類别]}）`,
          值: 當前分項.類别統計[類别].加權頻率 * 100,
          注: `${當前分項.類别統計[類别].出現字符數} 個字命中`,
          色: undefined,
        })),
      ]
    : []

  return (
    <>
      <Space wrap size={12}>
        <span>字頻來源</span>
        <Select
          value={字頻類型}
          onChange={v => 設置字頻類型(v)}
          options={字頻選項}
          style={{ width: 150 }}
          aria-label="字頻來源"
        />
        <Button
          icon={<ReloadOutlined />}
          onClick={() => void 重新計算()}
          loading={計算中}
          disabled={!處理後碼表}
        >
          重新計算
        </Button>
        <Text type="secondary">
          相鄰兩鍵組成的鍵對按指法分五類，同手不算差手感，其餘四類按字頻加權統計
        </Text>
      </Space>

      {錯誤信息 && (
        <Alert
          title={錯誤信息}
          type="error"
          showIcon
          closable
          style={{ marginTop: 12 }}
          onClose={() => 設置錯誤信息(null)}
        />
      )}

      {計算中 && (
        <div style={{ textAlign: 'center', padding: '32px 0' }}>
          <Spin />
          <p style={{ marginTop: 12 }}>正在診斷字根手感…</p>
        </div>
      )}

      {!計算中 && 當前分項 && (
        <div style={{ marginTop: 12 }}>
          <Tabs
            activeKey={激活頁籤}
            onChange={鍵 => 設置激活頁籤(鍵 as '全碼' | '簡碼')}
            items={[
              { key: '全碼', label: '全碼' },
              { key: '簡碼', label: '簡碼' },
            ]}
          />

          <Row gutter={[12, 12]}>
            {概覽卡.map(項 => (
              <Col key={項.名} xs={12} sm={8} lg={4}>
                <Card size="small">
                  <Statistic
                    title={項.名}
                    value={項.值}
                    precision={2}
                    suffix="%"
                    valueStyle={項.色 ? { color: 項.色 } : undefined}
                  />
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    {項.注}
                  </Text>
                </Card>
              </Col>
            ))}
          </Row>

          <div style={{ marginTop: 16 }}>
            <Space wrap style={{ marginBottom: 10 }}>
              <Text strong>問題鍵對明細</Text>
              <Text type="secondary">
                共 {當前分項.鍵對明細.length} 對 · 點任意一行看全部示例字符
              </Text>
            </Space>
            <Table
              columns={明細列}
              dataSource={當前分項.鍵對明細}
              rowKey="鍵對"
              size="small"
              bordered
              scroll={{ x: 820 }}
              pagination={{ pageSize: 10, showSizeChanger: false }}
              onRow={記録 => ({
                onClick: () => 設置詳情鍵對(記録),
                style: { cursor: 'pointer' },
              })}
            />
          </div>
        </div>
      )}

      {!計算中 && !當前分項 && !錯誤信息 && (
        <Alert title="碼表就緒後會自動診斷一次" type="info" showIcon style={{ marginTop: 12 }} />
      )}

      {(全息字根表 || 全息字根錯誤) && (
        <div style={{ marginTop: 16 }}>
          <Space wrap style={{ marginBottom: 10 }}>
            <Text strong>全息字根拆解（宇浩全息码表.duckdb）</Text>
            <Text type="secondary">
              数据库 154,017 字 · 当前字频前 20 字 · PUA 字根自动加载字体
            </Text>
          </Space>
          {全息字根錯誤 ? (
            <Alert title={全息字根錯誤} type="error" showIcon />
          ) : (
            <Table
              columns={全息字根列}
              dataSource={全息字根行}
              rowKey="字符"
              size="small"
              bordered
              scroll={{ x: 640 }}
              pagination={false}
              locale={{ emptyText: '字頻就緒後顯示高頻字的字根拆解' }}
            />
          )}
        </div>
      )}

      <Collapse
        ghost
        style={{ marginTop: 8 }}
        items={[
          {
            key: '口徑',
            label: '口徑説明',
            children: (
              <>
                <Paragraph style={{ marginBottom: 8 }}>
                  每個字取主編碼（不含選重位數字之外的上屏鍵），逐對掃描相鄰鍵，
                  命中差手感即按字頻加權；同一字同一鍵對同一類别只計一次，長碼不會重複堆高。
                </Paragraph>
                <Paragraph style={{ marginBottom: 8 }}>四類差手感（同手不算）：</Paragraph>
                <Space size={4} wrap>
                  {差手感類别列表.map(類别 => (
                    <Tag key={類别} color={類别顔色[類别]} style={{ whiteSpace: 'normal' }}>
                      {類别}（權重 {差手感權重[類别]}）— {差手感説明[類别]}
                    </Tag>
                  ))}
                </Space>
                <Paragraph style={{ marginBottom: 0, marginTop: 8 }}>
                  「影響占比」= 該鍵對影響分數 ÷ 全部問題鍵對影響分數之和，
                  用來看哪幾對最該挪鍵位；「加權頻率」= 用到該鍵對的字頻之和。
                </Paragraph>
              </>
            ),
          },
        ]}
      />

      <Modal
        title={詳情鍵對 ? `鍵對「${詳情鍵對.鍵對}」的示例字符` : '示例字符'}
        open={詳情鍵對 !== null}
        onCancel={() => 設置詳情鍵對(null)}
        width="90vw"
        style={{ maxWidth: 700 }}
        footer={[
          <Button key="close" onClick={() => 設置詳情鍵對(null)}>
            關閉
          </Button>,
        ]}
      >
        {詳情鍵對 && (
          <div>
            <Space size={4} wrap style={{ marginBottom: 12 }}>
              {詳情鍵對.類别.map(類别 => (
                <Tag key={類别} color={類别顔色[類别]}>
                  {類别}
                </Tag>
              ))}
            </Space>
            <Paragraph type="secondary" style={{ marginBottom: 12 }}>
              共 {詳情鍵對.示例字符.length} 個字符（按字頻降序，全部顯示）。
            </Paragraph>
            <div
              style={{
                lineHeight: 2.2,
                fontSize: 16,
                maxHeight: '60vh',
                overflowY: 'auto',
              }}
            >
              {詳情鍵對.示例字符.map((字符, 索引) => (
                <span
                  key={`${字符}-${索引}`}
                  style={{
                    display: 'inline-block',
                    minWidth: 32,
                    textAlign: 'center',
                    border: '1px solid var(--color-border-secondary, #ded8c8)',
                    borderRadius: 4,
                    margin: 2,
                    padding: '0 6px',
                  }}
                >
                  {字符}
                </span>
              ))}
            </div>
          </div>
        )}
      </Modal>
    </>
  )
}

export default 字根手感面板
