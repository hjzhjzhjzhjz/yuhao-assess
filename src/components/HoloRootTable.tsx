import {
  Alert,
  Button,
  Checkbox,
  Dropdown,
  Input,
  Segmented,
  Select,
  Space,
  Table,
  Typography,
} from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { useAtom } from 'jotai'
import React, { useEffect, useMemo, useState } from 'react'
import type { 字頻表類型 } from '@/atoms/charFrequency'
import { 當前字頻表類型原子狀態 } from '@/atoms/charFrequency'
import { 編碼預覽數據原子狀態 } from '@/atoms/codeTable'
import { 字頻表服務類别 } from '@/services/charFrequencyService'
import { 加載全息字根表 } from '@/services/holoRootService'
import type { 頻數數據型别 } from '@/types'

const { Text } = Typography

const 字頻選項: { value: 字頻表類型; label: string }[] = [
  { value: '北語簡體字頻', label: '北語簡體' },
  { value: '知乎簡體字頻', label: '知乎簡體' },
  { value: '臺標繁體字頻', label: '臺標繁體' },
  { value: '古籍繁體字頻', label: '古籍繁體' },
  { value: '繁簡聯合字頻', label: '繁簡聯合' },
]

interface 合併行 {
  key: string
  字符: string
  全碼: string
  簡碼: string
  全碼加選重: string
  簡碼加選重: string
  字根拆解: string
  字根數: number
  碼長: number
  頻率: number | null
}

/** 全部可切換的列（key 與列定義一致） */
const 可選列: { key: keyof 合併行; label: string }[] = [
  { key: '字符', label: '字符' },
  { key: '全碼', label: '全碼' },
  { key: '簡碼', label: '簡碼' },
  { key: '字根拆解', label: '字根拆解' },
  { key: '字根數', label: '字根數' },
  { key: '碼長', label: '碼長' },
  { key: '全碼加選重', label: '全碼(帶選重)' },
  { key: '簡碼加選重', label: '簡碼(帶選重)' },
  { key: '頻率', label: '字頻' },
]
const 默認隱藏列 = new Set<keyof 合併行>(['簡碼加選重'])

/** 碼表解析裏的單字編碼與宇浩全息字根合一表：支持排序、列顯隱、密度切換。 */
export const HoloRootTablePanel: React.FC = () => {
  const [編碼預覽數據] = useAtom(編碼預覽數據原子狀態)
  const [字頻類型, 設置字頻類型] = useAtom(當前字頻表類型原子狀態)
  const [全息字根表, 設置全息字根表] = useState<Map<string, string> | null>(null)
  const [字頻頻數, 設置字頻頻數] = useState<頻數數據型别 | null>(null)
  const [錯誤信息, 設置錯誤信息] = useState<string | null>(null)
  const [加載中, 設置加載中] = useState(true)
  const [搜索關鍵詞, 設置搜索關鍵詞] = useState('')
  const [隱藏列, 設置隱藏列] = useState<Set<keyof 合併行>>(new Set(默認隱藏列))
  const [密度, 設置密度] = useState<'small' | 'middle'>('small')

  useEffect(() => {
    let 已卸載 = false
    設置加載中(true)
    設置錯誤信息(null)
    Promise.all([加載全息字根表(), 字頻表服務類别.加載字頻頻數(字頻類型)])
      .then(([字根表, 頻數]) => {
        if (已卸載) return
        設置全息字根表(字根表)
        設置字頻頻數(頻數)
      })
      .catch(錯誤 => {
        if (!已卸載) 設置錯誤信息(錯誤 instanceof Error ? 錯誤.message : '全息字根數據加載失敗')
      })
      .finally(() => {
        if (!已卸載) 設置加載中(false)
      })
    return () => {
      已卸載 = true
    }
  }, [字頻類型])

  const 全部行 = useMemo<合併行[]>(() => {
    if (!全息字根表 || !字頻頻數) return []

    const 列序 = new Map<string, number>()
    const 列 = new Map<string, 合併行>()

    const 加入 = (行: 合併行) => {
      if (!列.has(行.字符)) {
        列序.set(行.字符, 列.size)
        列.set(行.字符, 行)
      }
    }

    // 已解析碼表：保留全部編碼行；全息字根按字符補上，不另起一套行
    for (const 項 of 編碼預覽數據) {
      const 拆解 = 全息字根表.get(項.char) ?? ''
      const 頻率 = 字頻頻數[項.char] ?? null
      加入({
        key: 項.char,
        字符: 項.char,
        全碼: 項.fullCode,
        簡碼: 項.shortCode,
        全碼加選重: 項.全碼加選重鍵表,
        簡碼加選重: 項.簡碼加選重鍵表,
        字根拆解: 拆解,
        字根數: Array.from(拆解).length,
        碼長: Array.from(項.fullCode).length,
        頻率,
      })
    }

    // 未解析碼表時也要有内容：取字頻最高的 20 字，編碼留空
    if (編碼預覽數據.length === 0) {
      Object.entries(字頻頻數)
        .sort((甲, 乙) => 乙[1] - 甲[1])
        .filter(([字符]) => 全息字根表.has(字符))
        .slice(0, 20)
        .forEach(([字符, 頻率]) => {
          const 拆解 = 全息字根表.get(字符) ?? ''
          加入({
            key: 字符,
            字符,
            全碼: '—',
            簡碼: '—',
            全碼加選重: '—',
            簡碼加選重: '—',
            字根拆解: 拆解,
            字根數: Array.from(拆解).length,
            碼長: 0,
            頻率,
          })
        })
    }

    // 字頻降序；没有字頻的按碼表原行序排在後面
    return [...列.values()].sort((甲, 乙) => {
      if (甲.頻率 === null && 乙.頻率 === null) {
        return (列序.get(甲.字符) ?? 0) - (列序.get(乙.字符) ?? 0)
      }
      if (甲.頻率 === null) return 1
      if (乙.頻率 === null) return -1
      return 乙.頻率 - 甲.頻率
    })
  }, [編碼預覽數據, 全息字根表, 字頻頻數])

  const 總頻數 = useMemo(
    () => (字頻頻數 ? Object.values(字頻頻數).reduce((總和, 次數) => 總和 + 次數, 0) : 0),
    [字頻頻數]
  )

  const 顯示行 = useMemo(() => {
    const 關鍵詞 = 搜索關鍵詞.trim().toLowerCase()
    if (!關鍵詞) return 全部行
    return 全部行.filter(
      行 =>
        行.字符.includes(關鍵詞) ||
        行.全碼.toLowerCase().includes(關鍵詞) ||
        行.簡碼.toLowerCase().includes(關鍵詞) ||
        行.字根拆解.includes(關鍵詞)
    )
  }, [全部行, 搜索關鍵詞])

  const 所有列 = useMemo<ColumnsType<合併行>>(
    () => [
      {
        title: '字符',
        dataIndex: '字符',
        key: '字符',
        width: 72,
        sorter: (甲, 乙) => 甲.字符.localeCompare(乙.字符, 'zh'),
        render: (值: string) => <Text strong>{值}</Text>,
      },
      {
        title: '全碼',
        dataIndex: '全碼',
        key: '全碼',
        width: 96,
        render: (值: string) => <Text code>{值}</Text>,
      },
      {
        title: '簡碼',
        dataIndex: '簡碼',
        key: '簡碼',
        width: 96,
        render: (值: string) => <Text code>{值}</Text>,
      },
      {
        title: '字根拆解（全息码表）',
        dataIndex: '字根拆解',
        key: '字根拆解',
        render: (值: string) => (
          <Text style={{ fontFamily: 'Yuniversus, var(--font-sans)' }}>{值}</Text>
        ),
      },
      {
        title: '字根數',
        dataIndex: '字根數',
        key: '字根數',
        width: 88,
        align: 'right',
        sorter: (甲, 乙) => 甲.字根數 - 乙.字根數,
      },
      {
        title: '碼長',
        dataIndex: '碼長',
        key: '碼長',
        width: 76,
        align: 'right',
        sorter: (甲, 乙) => 甲.碼長 - 乙.碼長,
        render: (值: number) => (值 === 0 ? '—' : 值),
      },
      {
        title: '全碼（帶選重）',
        dataIndex: '全碼加選重',
        key: '全碼加選重',
        width: 150,
        render: (值: string) => <Text code>{值}</Text>,
      },
      {
        title: '簡碼（帶選重）',
        dataIndex: '簡碼加選重',
        key: '簡碼加選重',
        width: 150,
        render: (值: string) => <Text code>{值}</Text>,
      },
      {
        title: '字頻（次數 / 佔比）',
        dataIndex: '頻率',
        key: '頻率',
        width: 168,
        align: 'right',
        defaultSortOrder: 'descend',
        sorter: (甲, 乙) => (乙.頻率 ?? -1) - (甲.頻率 ?? -1),
        render: (值: number | null) =>
          值 === null ? '—' : `${值.toLocaleString()}（${((值 / 總頻數) * 100).toFixed(2)}%）`,
      },
    ],
    [總頻數]
  )

  const 可見列 = useMemo(
    () => 所有列.filter(列 => !隱藏列.has(列.key as keyof 合併行)),
    [所有列, 隱藏列]
  )

  const 列菜單 = (
    <div style={{ padding: 8, minWidth: 160 }}>
      <Checkbox
        checked={隱藏列.size === 0}
        indeterminate={隱藏列.size > 0 && 隱藏列.size < 可選列.length}
        onChange={事件 =>
          設置隱藏列(事件.target.checked ? new Set() : new Set(可選列.map(列 => 列.key)))
        }
      >
        全部列
      </Checkbox>
      <div style={{ borderTop: '1px solid #eee', margin: '8px 0' }} />
      <Checkbox.Group
        value={可選列.filter(列 => !隱藏列.has(列.key)).map(列 => 列.key)}
        onChange={值 => {
          const 顯示 = new Set(值 as (keyof 合併行)[])
          設置隱藏列(new Set(可選列.map(列 => 列.key).filter(列 => !顯示.has(列))))
        }}
        options={可選列.map(列 => ({ value: 列.key, label: 列.label }))}
        style={{ display: 'flex', flexDirection: 'column', gap: 6 }}
      />
    </div>
  )

  return (
    <div>
      <Space wrap style={{ marginBottom: 10 }}>
        <Text strong>單字編碼與全息字根</Text>
        <Text type="secondary">字頻來源</Text>
        <Select
          size="small"
          value={字頻類型}
          onChange={值 => 設置字頻類型(值)}
          options={字頻選項}
          style={{ width: 120 }}
        />
        <Dropdown popupRender={() => 列菜單} trigger={['click']} placement="bottomLeft">
          <Button size="small">
            列顯示 ({可見列.length}/{可選列.length})
          </Button>
        </Dropdown>
        <Segmented
          size="small"
          value={密度}
          onChange={值 => 設置密度(值 as 'small' | 'middle')}
          options={[
            { value: 'small', label: '緊湊' },
            { value: 'middle', label: '舒適' },
          ]}
        />
        <Text type="secondary">點表頭排序 · 154,017 字 · 無字頻者排在最後</Text>
      </Space>
      {錯誤信息 ? (
        <Alert title={錯誤信息} type="error" showIcon />
      ) : (
        <>
          <Input.Search
            placeholder="搜索字符、編碼或字根..."
            value={搜索關鍵詞}
            onChange={事件 => 設置搜索關鍵詞(事件.target.value)}
            allowClear
            style={{ width: 320, marginBottom: 12 }}
          />
          <Table
            columns={可見列}
            dataSource={顯示行}
            rowKey="key"
            size={密度}
            bordered
            loading={加載中}
            scroll={{
              x: Math.max(
                560,
                可見列.reduce((和, 列) => 和 + ((列.width as number) ?? 140), 0)
              ),
              y: 密度 === 'small' ? 360 : 480,
            }}
            pagination={{
              defaultPageSize: 10,
              pageSizeOptions: ['10', '20', '50', '100', '200'],
              showSizeChanger: true,
              showTotal: (總數, 範圍) => `顯示 ${範圍[0]}-${範圍[1]} 個，共 ${總數} 個字符`,
            }}
            locale={{ emptyText: '字頻或碼表就緒後顯示' }}
          />
        </>
      )}
    </div>
  )
}

export default HoloRootTablePanel
