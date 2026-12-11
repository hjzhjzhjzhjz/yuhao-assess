import { Alert, Space, Table, Typography } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { useAtom } from 'jotai'
import React, { useEffect, useMemo, useState } from 'react'
import { 當前字頻表類型原子狀態 } from '@/atoms/charFrequency'
import { 碼表原子狀態 } from '@/atoms/codeTable'
import { 字頻表服務類别 } from '@/services/charFrequencyService'
import { 加載全息字根表 } from '@/services/holoRootService'
import type { 頻率數據型别 } from '@/types'

const { Text } = Typography

interface 全息字根行 {
  字符: string
  全碼: string
  字根拆解: string
  字根數: number
  頻率: number
}

/** 宇浩全息码表.duckdb 的「字符→拆分」快照，展示当前字频最高的 20 个字。 */
export const 全息字根表组件: React.FC = () => {
  const [碼表數據] = useAtom(碼表原子狀態)
  const [字頻類型] = useAtom(當前字頻表類型原子狀態)
  const [全息字根表, 設置全息字根表] = useState<Map<string, string> | null>(null)
  const [字頻數據, 設置字頻數據] = useState<頻率數據型别 | null>(null)
  const [錯誤信息, 設置錯誤信息] = useState<string | null>(null)
  const [加載中, 設置加載中] = useState(true)

  useEffect(() => {
    let 已卸載 = false
    設置加載中(true)
    設置錯誤信息(null)
    Promise.all([加載全息字根表(), 字頻表服務類别.加載字頻表(字頻類型)])
      .then(([字根表, 字頻]) => {
        if (已卸載) return
        設置全息字根表(字根表)
        設置字頻數據(字頻)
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

  const 行數據 = useMemo<全息字根行[]>(() => {
    if (!全息字根表 || !字頻數據) return []
    return Object.entries(字頻數據)
      .sort((甲, 乙) => 乙[1] - 甲[1])
      .filter(([字符]) => 全息字根表.has(字符))
      .slice(0, 20)
      .map(([字符, 頻率]) => {
        const 拆解 = 全息字根表.get(字符) ?? ''
        return {
          字符,
          全碼: 碼表數據?.全碼表.get(字符)?.[0] ?? '—',
          字根拆解: 拆解,
          字根數: Array.from(拆解).length,
          頻率,
        }
      })
  }, [全息字根表, 字頻數據, 碼表數據])

  const 列 = useMemo<ColumnsType<全息字根行>>(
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

  return (
    <div>
      <Space wrap style={{ marginBottom: 10 }}>
        <Text strong>全息字根拆解（宇浩全息码表.duckdb）</Text>
        <Text type="secondary">数据库 154,017 字 · 当前字频前 20 字 · PUA 字根自动加载字体</Text>
      </Space>
      {錯誤信息 ? (
        <Alert title={錯誤信息} type="error" showIcon />
      ) : (
        <Table
          columns={列}
          dataSource={行數據}
          rowKey="字符"
          size="small"
          bordered
          loading={加載中}
          scroll={{ x: 640, y: 320 }}
          pagination={false}
          locale={{ emptyText: '字頻就緒後顯示高頻字的字根拆解' }}
        />
      )}
    </div>
  )
}

export default 全息字根表组件
