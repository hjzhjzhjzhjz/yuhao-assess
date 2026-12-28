import { Alert, Card, Space, Table, Tag, Typography } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { getDefaultStore, useAtom } from 'jotai'
import React, { useEffect, useState } from 'react'
import { CJK區塊數據原子狀態 } from '@/atoms/charset'
import { 碼表原子狀態 } from '@/atoms/codeTable'
import { 加載大字集, 統計大字集收録 } from '@/services/bigCharsetService'
import {
  getTheoreticalCharsetSize,
  loadCJKBlockData,
  取字符集説明,
  type 漢字集名稱型别,
  過濾自定義字符集,
} from '@/services/charsetService'
import { 格式化覆蓋率 } from '@/utils/coveragePercent'

const { Text } = Typography

const 單區塊名稱 = [
  'CJK基本',
  'CJK擴A',
  'CJK擴B',
  'CJK擴C',
  'CJK擴D',
  'CJK擴E',
  'CJK擴F',
  'CJK擴G',
  'CJK擴H',
  'CJK擴I',
  'CJK擴J',
] as const satisfies readonly 漢字集名稱型别[]

const 映射表名稱 = ['GB2312', '通用規範', '常用國字'] as const satisfies readonly 漢字集名稱型别[]

const 單區塊鍵: Record<(typeof 單區塊名稱)[number], string> = {
  CJK基本: 'cjk_basic',
  CJK擴A: 'cjk_a',
  CJK擴B: 'cjk_b',
  CJK擴C: 'cjk_c',
  CJK擴D: 'cjk_d',
  CJK擴E: 'cjk_e',
  CJK擴F: 'cjk_f',
  CJK擴G: 'cjk_g',
  CJK擴H: 'cjk_h',
  CJK擴I: 'cjk_i',
  CJK擴J: 'cjk_j',
}

type 覆蓋字符集名稱 = 漢字集名稱型别 | '大字集'

interface 覆蓋行 {
  key: string
  字符集: 覆蓋字符集名稱
  理論: number
  收録: number
  説明: string
}

const 碼位 = (十六進制: string): number => Number.parseInt(十六進制.replace(/^0x/i, ''), 16)

const 覆蓋列: ColumnsType<覆蓋行> = [
  {
    title: '字符集',
    dataIndex: '字符集',
    width: 120,
    render: (值: 覆蓋字符集名稱) => <Text strong>{值}</Text>,
  },
  {
    title: '理論字數',
    dataIndex: '理論',
    width: 110,
    align: 'right',
    render: (值: number) => 值.toLocaleString(),
  },
  {
    title: '已收録',
    dataIndex: '收録',
    width: 110,
    align: 'right',
    render: (值: number) => 值.toLocaleString(),
  },
  {
    title: '覆蓋率',
    key: '覆蓋率',
    width: 120,
    align: 'right',
    render: (_, 行: 覆蓋行) => {
      const 比率 = 行.理論 > 0 ? 行.收録 / 行.理論 : 0
      const 缺失 = 行.理論 - 行.收録
      return (
        <div>
          <Tag color={比率 >= 0.9 ? 'green' : 比率 >= 0.5 ? 'blue' : 'orange'}>
            {格式化覆蓋率(行.收録, 行.理論)}
          </Tag>
          {缺失 > 0 && 行.理論 > 0 && (
            <div>
              <Text type="secondary" style={{ fontSize: 10 }}>
                缺 {缺失.toLocaleString()}
              </Text>
            </div>
          )}
        </div>
      )
    },
  },
  {
    title: '碼位範圍 / 説明',
    dataIndex: '説明',
    render: (值: string) => <Text type="secondary">{值}</Text>,
  },
]

/** 碼表解析的字集覆蓋：大字集.txt 主参照字集 + cjkBlocks.json 的名義/實填上界，默認可見。 */
export const CharsetCoveragePanel: React.FC = () => {
  const [碼表] = useAtom(碼表原子狀態)
  const [區塊數據] = useAtom(CJK區塊數據原子狀態)
  const [列, 設列] = useState<覆蓋行[]>([])
  const [理論總數, 設理論總數] = useState(0)
  const [收録總數, 設收録總數] = useState(0)
  const [大字集理論, 設大字集理論] = useState(0)
  const [大字集收録, 設大字集收録] = useState(0)
  const [載入中, 設載入中] = useState(false)

  useEffect(() => {
    let 已卸載 = false
    const 字符 = new Set(碼表?.全碼表.keys() ?? [])

    async function 重算() {
      設載入中(true)
      try {
        const [大字集] = await Promise.all([加載大字集(), loadCJKBlockData()])
        const 區塊 = getDefaultStore().get(CJK區塊數據原子狀態)?.blocks ?? {}
        const 新列: 覆蓋行[] = [
          {
            key: '大字集',
            字符集: '大字集',
            理論: 大字集.size,
            收録: 統計大字集收録(字符, 大字集),
            説明: '大字集.txt 主字表（基本區、擴A–E、擴G、兼容兩區與〇）',
          },
        ]

        for (const 名稱 of 單區塊名稱) {
          const 資料 = 區塊[單區塊鍵[名稱]]
          const 説明 = await 取字符集説明(名稱)
          if (!資料) {
            新列.push({ key: 名稱, 字符集: 名稱, 理論: 0, 收録: 0, 説明 })
            continue
          }
          const 起 = 碼位(資料.start)
          const 訖 = 碼位(資料.end)
          let 收録 = 0
          for (const 字 of 字符) {
            const 碼點 = 字.codePointAt(0)
            if (碼點 !== undefined && 碼點 >= 起 && 碼點 <= 訖) 收録 += 1
          }
          新列.push({ key: 名稱, 字符集: 名稱, 理論: 訖 - 起 + 1, 收録, 説明 })
        }

        for (const 名稱 of 映射表名稱) {
          const [理论, 集合, 説明] = await Promise.all([
            getTheoreticalCharsetSize(名稱),
            過濾自定義字符集(名稱, 字符),
            取字符集説明(名稱),
          ])
          新列.push({ key: 名稱, 字符集: 名稱, 理論: 理论, 收録: 集合.size, 説明 })
        }

        const [到擴J理论, 到擴J集合] = await Promise.all([
          getTheoreticalCharsetSize('到CJK擴J'),
          過濾自定義字符集('到CJK擴J', 字符),
        ])

        if (!已卸載) {
          設列(新列)
          設理論總數(到擴J理论)
          設收録總數(到擴J集合.size)
          設大字集理論(大字集.size)
          設大字集收録(新列[0]?.收録 ?? 0)
        }
      } finally {
        if (!已卸載) 設載入中(false)
      }
    }

    void 重算()
    return () => {
      已卸載 = true
    }
  }, [碼表])

  return (
    <Card
      size="small"
      title={`字集覆蓋（Unicode ${區塊數據?.version ?? '…'}）`}
      extra={
        <Space size={8} wrap>
          <Tag color="purple">
            大字集 收録 {大字集收録.toLocaleString()} / {大字集理論.toLocaleString()}
          </Tag>
          <Tag>到擴J 理論 {理論總數.toLocaleString()}</Tag>
          <Tag color="blue">收録 {收録總數.toLocaleString()}</Tag>
        </Space>
      }
    >
      {!碼表 && (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 12 }}
          title="上傳本地碼表或使用本機緩存解析後，這裏會顯示各字符集收録情况。"
        />
      )}
      <Table
        columns={覆蓋列}
        dataSource={列}
        rowKey="key"
        size="small"
        bordered
        loading={載入中}
        pagination={false}
        scroll={{ y: 320 }}
      />
    </Card>
  )
}

export default CharsetCoveragePanel
