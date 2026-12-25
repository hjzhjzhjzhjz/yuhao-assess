import { ReloadOutlined } from '@ant-design/icons'
import type { TableColumnsType } from 'antd'
import { Button, message, Space, Table, Tooltip, Typography } from 'antd'
import { useAtom } from 'jotai'
import React, { useEffect, useState } from 'react'
import { ComputationStatusArea } from '@/components/ComputationStatusArea'
import { StaticDuplicateCharQuery } from '@/components/StaticDuplicateCharQuery'
import {
  StaticDuplicateDetailDrawer,
  type 明細指標,
  type 靜態重碼明細請求,
} from '@/components/StaticDuplicateDetailDrawer'
import { 碼表原子狀態 } from '../atoms/codeTable'
import type { 靜態重碼分析結果介面 } from '../atoms/staticDuplicate'
import { 靜態重碼分析原子狀態, 驗證靜態重碼數據 } from '../atoms/staticDuplicate'
import { 累積漢字集名稱型别 } from '../services/charsetService'
import { 計算某字符集的重碼數據 } from '../services/duplicateAnalysisService'
import type { 碼表類型 } from '../services/staticDuplicateDetailService'

/**
 * 靜態重碼分析頁面
 * 展示各字符集的靜態重碼數據（重碼組數、重碼字數、選重個數）
 */
const StaticDuplicateAnalysisPage: React.FC = () => {
  const [碼表數據] = useAtom(碼表原子狀態)
  const [分析結果, 設置分析結果] = useAtom(靜態重碼分析原子狀態)
  const [計算中, 設置計算中] = useState(false)
  const [錯誤信息, 設置錯誤信息] = useState<string | null>(null)
  const [明細請求, 設置明細請求] = useState<靜態重碼明細請求 | null>(null)

  // 類型斷言：碼表數據實際上是 處理後的碼表結果
  const 處理後碼表 = 碼表數據

  /**
   * 檢查數據是否完整（使用 atom 中的驗證函數）
   */
  const 檢查數據完整性 = (): boolean => {
    return 驗證靜態重碼數據(分析結果)
  }

  /**
   * 重新計算靜態重碼數據
   */
  const 重新計算 = async () => {
    if (!處理後碼表) {
      設置錯誤信息('請先在「碼表解析」頁面上傳碼表')
      return
    }

    設置計算中(true)
    設置錯誤信息(null)

    try {
      const 全碼表 = 處理後碼表.全碼表
      const 簡碼表 = 處理後碼表.簡碼表

      // 計算所有字符集的重碼數據
      const [
        GB2312數據全碼,
        通用規範數據全碼,
        常用國字數據全碼,
        CJK基本數據全碼,
        到CJK擴A數據全碼,
        到CJK擴B數據全碼,
        到CJK擴C數據全碼,
        到CJK擴D數據全碼,
        到CJK擴E數據全碼,
        到CJK擴F數據全碼,
        到CJK擴G數據全碼,
        到CJK擴H數據全碼,
        到CJK擴I數據全碼,
        到CJK擴J數據全碼,
      ] = await Promise.all([
        計算某字符集的重碼數據(全碼表, 'GB2312'),
        計算某字符集的重碼數據(全碼表, '通用規範'),
        計算某字符集的重碼數據(全碼表, '常用國字'),
        計算某字符集的重碼數據(全碼表, 'CJK基本'),
        計算某字符集的重碼數據(全碼表, '到CJK擴A'),
        計算某字符集的重碼數據(全碼表, '到CJK擴B'),
        計算某字符集的重碼數據(全碼表, '到CJK擴C'),
        計算某字符集的重碼數據(全碼表, '到CJK擴D'),
        計算某字符集的重碼數據(全碼表, '到CJK擴E'),
        計算某字符集的重碼數據(全碼表, '到CJK擴F'),
        計算某字符集的重碼數據(全碼表, '到CJK擴G'),
        計算某字符集的重碼數據(全碼表, '到CJK擴H'),
        計算某字符集的重碼數據(全碼表, '到CJK擴I'),
        計算某字符集的重碼數據(全碼表, '到CJK擴J'),
      ])

      const [
        GB2312數據簡碼,
        通用規範數據簡碼,
        常用國字數據簡碼,
        CJK基本數據簡碼,
        到CJK擴A數據簡碼,
        到CJK擴B數據簡碼,
        到CJK擴C數據簡碼,
        到CJK擴D數據簡碼,
        到CJK擴E數據簡碼,
        到CJK擴F數據簡碼,
        到CJK擴G數據簡碼,
        到CJK擴H數據簡碼,
        到CJK擴I數據簡碼,
        到CJK擴J數據簡碼,
      ] = await Promise.all([
        計算某字符集的重碼數據(簡碼表, 'GB2312'),
        計算某字符集的重碼數據(簡碼表, '通用規範'),
        計算某字符集的重碼數據(簡碼表, '常用國字'),
        計算某字符集的重碼數據(簡碼表, 'CJK基本'),
        計算某字符集的重碼數據(簡碼表, '到CJK擴A'),
        計算某字符集的重碼數據(簡碼表, '到CJK擴B'),
        計算某字符集的重碼數據(簡碼表, '到CJK擴C'),
        計算某字符集的重碼數據(簡碼表, '到CJK擴D'),
        計算某字符集的重碼數據(簡碼表, '到CJK擴E'),
        計算某字符集的重碼數據(簡碼表, '到CJK擴F'),
        計算某字符集的重碼數據(簡碼表, '到CJK擴G'),
        計算某字符集的重碼數據(簡碼表, '到CJK擴H'),
        計算某字符集的重碼數據(簡碼表, '到CJK擴I'),
        計算某字符集的重碼數據(簡碼表, '到CJK擴J'),
      ])

      const 新結果: 靜態重碼分析結果介面 = {
        GB2312: {
          全碼重碼組數: GB2312數據全碼.duplicateGroupCount,
          簡碼重碼組數: GB2312數據簡碼.duplicateGroupCount,
          全碼重碼字數: GB2312數據全碼.duplicateCount,
          簡碼重碼字數: GB2312數據簡碼.duplicateCount,
          實際字符數: GB2312數據全碼.totalChars,
          理論字符數: GB2312數據全碼.theoreticalSize,
          字集覆蓋率: GB2312數據全碼.totalChars / GB2312數據全碼.theoreticalSize,
        },
        通用規範: {
          全碼重碼組數: 通用規範數據全碼.duplicateGroupCount,
          簡碼重碼組數: 通用規範數據簡碼.duplicateGroupCount,
          全碼重碼字數: 通用規範數據全碼.duplicateCount,
          簡碼重碼字數: 通用規範數據簡碼.duplicateCount,
          實際字符數: 通用規範數據全碼.totalChars,
          理論字符數: 通用規範數據全碼.theoreticalSize,
          字集覆蓋率: 通用規範數據全碼.totalChars / 通用規範數據全碼.theoreticalSize,
        },
        常用國字: {
          全碼重碼組數: 常用國字數據全碼.duplicateGroupCount,
          簡碼重碼組數: 常用國字數據簡碼.duplicateGroupCount,
          全碼重碼字數: 常用國字數據全碼.duplicateCount,
          簡碼重碼字數: 常用國字數據簡碼.duplicateCount,
          實際字符數: 常用國字數據全碼.totalChars,
          理論字符數: 常用國字數據全碼.theoreticalSize,
          字集覆蓋率: 常用國字數據全碼.totalChars / 常用國字數據全碼.theoreticalSize,
        },
        CJK基本: {
          全碼重碼組數: CJK基本數據全碼.duplicateGroupCount,
          簡碼重碼組數: CJK基本數據簡碼.duplicateGroupCount,
          全碼重碼字數: CJK基本數據全碼.duplicateCount,
          簡碼重碼字數: CJK基本數據簡碼.duplicateCount,
          實際字符數: CJK基本數據全碼.totalChars,
          理論字符數: CJK基本數據全碼.theoreticalSize,
          字集覆蓋率: CJK基本數據全碼.totalChars / CJK基本數據全碼.theoreticalSize,
        },
        到CJK擴A: {
          全碼重碼組數: 到CJK擴A數據全碼.duplicateGroupCount,
          簡碼重碼組數: 到CJK擴A數據簡碼.duplicateGroupCount,
          全碼重碼字數: 到CJK擴A數據全碼.duplicateCount,
          簡碼重碼字數: 到CJK擴A數據簡碼.duplicateCount,
          實際字符數: 到CJK擴A數據全碼.totalChars,
          理論字符數: 到CJK擴A數據全碼.theoreticalSize,
          字集覆蓋率: 到CJK擴A數據全碼.totalChars / 到CJK擴A數據全碼.theoreticalSize,
        },
        到CJK擴B: {
          全碼重碼組數: 到CJK擴B數據全碼.duplicateGroupCount,
          簡碼重碼組數: 到CJK擴B數據簡碼.duplicateGroupCount,
          全碼重碼字數: 到CJK擴B數據全碼.duplicateCount,
          簡碼重碼字數: 到CJK擴B數據簡碼.duplicateCount,
          實際字符數: 到CJK擴B數據全碼.totalChars,
          理論字符數: 到CJK擴B數據全碼.theoreticalSize,
          字集覆蓋率: 到CJK擴B數據全碼.totalChars / 到CJK擴B數據全碼.theoreticalSize,
        },
        到CJK擴C: {
          全碼重碼組數: 到CJK擴C數據全碼.duplicateGroupCount,
          簡碼重碼組數: 到CJK擴C數據簡碼.duplicateGroupCount,
          全碼重碼字數: 到CJK擴C數據全碼.duplicateCount,
          簡碼重碼字數: 到CJK擴C數據簡碼.duplicateCount,
          實際字符數: 到CJK擴C數據全碼.totalChars,
          理論字符數: 到CJK擴C數據全碼.theoreticalSize,
          字集覆蓋率: 到CJK擴C數據全碼.totalChars / 到CJK擴C數據全碼.theoreticalSize,
        },
        到CJK擴D: {
          全碼重碼組數: 到CJK擴D數據全碼.duplicateGroupCount,
          簡碼重碼組數: 到CJK擴D數據簡碼.duplicateGroupCount,
          全碼重碼字數: 到CJK擴D數據全碼.duplicateCount,
          簡碼重碼字數: 到CJK擴D數據簡碼.duplicateCount,
          實際字符數: 到CJK擴D數據全碼.totalChars,
          理論字符數: 到CJK擴D數據全碼.theoreticalSize,
          字集覆蓋率: 到CJK擴D數據全碼.totalChars / 到CJK擴D數據全碼.theoreticalSize,
        },
        到CJK擴E: {
          全碼重碼組數: 到CJK擴E數據全碼.duplicateGroupCount,
          簡碼重碼組數: 到CJK擴E數據簡碼.duplicateGroupCount,
          全碼重碼字數: 到CJK擴E數據全碼.duplicateCount,
          簡碼重碼字數: 到CJK擴E數據簡碼.duplicateCount,
          實際字符數: 到CJK擴E數據全碼.totalChars,
          理論字符數: 到CJK擴E數據全碼.theoreticalSize,
          字集覆蓋率: 到CJK擴E數據全碼.totalChars / 到CJK擴E數據全碼.theoreticalSize,
        },
        到CJK擴F: {
          全碼重碼組數: 到CJK擴F數據全碼.duplicateGroupCount,
          簡碼重碼組數: 到CJK擴F數據簡碼.duplicateGroupCount,
          全碼重碼字數: 到CJK擴F數據全碼.duplicateCount,
          簡碼重碼字數: 到CJK擴F數據簡碼.duplicateCount,
          實際字符數: 到CJK擴F數據全碼.totalChars,
          理論字符數: 到CJK擴F數據全碼.theoreticalSize,
          字集覆蓋率: 到CJK擴F數據全碼.totalChars / 到CJK擴F數據全碼.theoreticalSize,
        },
        到CJK擴G: {
          全碼重碼組數: 到CJK擴G數據全碼.duplicateGroupCount,
          簡碼重碼組數: 到CJK擴G數據簡碼.duplicateGroupCount,
          全碼重碼字數: 到CJK擴G數據全碼.duplicateCount,
          簡碼重碼字數: 到CJK擴G數據簡碼.duplicateCount,
          實際字符數: 到CJK擴G數據全碼.totalChars,
          理論字符數: 到CJK擴G數據全碼.theoreticalSize,
          字集覆蓋率: 到CJK擴G數據全碼.totalChars / 到CJK擴G數據全碼.theoreticalSize,
        },
        到CJK擴H: {
          全碼重碼組數: 到CJK擴H數據全碼.duplicateGroupCount,
          簡碼重碼組數: 到CJK擴H數據簡碼.duplicateGroupCount,
          全碼重碼字數: 到CJK擴H數據全碼.duplicateCount,
          簡碼重碼字數: 到CJK擴H數據簡碼.duplicateCount,
          實際字符數: 到CJK擴H數據全碼.totalChars,
          理論字符數: 到CJK擴H數據全碼.theoreticalSize,
          字集覆蓋率: 到CJK擴H數據全碼.totalChars / 到CJK擴H數據全碼.theoreticalSize,
        },
        到CJK擴I: {
          全碼重碼組數: 到CJK擴I數據全碼.duplicateGroupCount,
          簡碼重碼組數: 到CJK擴I數據簡碼.duplicateGroupCount,
          全碼重碼字數: 到CJK擴I數據全碼.duplicateCount,
          簡碼重碼字數: 到CJK擴I數據簡碼.duplicateCount,
          實際字符數: 到CJK擴I數據全碼.totalChars,
          理論字符數: 到CJK擴I數據全碼.theoreticalSize,
          字集覆蓋率: 到CJK擴I數據全碼.totalChars / 到CJK擴I數據全碼.theoreticalSize,
        },
        到CJK擴J: {
          全碼重碼組數: 到CJK擴J數據全碼.duplicateGroupCount,
          簡碼重碼組數: 到CJK擴J數據簡碼.duplicateGroupCount,
          全碼重碼字數: 到CJK擴J數據全碼.duplicateCount,
          簡碼重碼字數: 到CJK擴J數據簡碼.duplicateCount,
          實際字符數: 到CJK擴J數據全碼.totalChars,
          理論字符數: 到CJK擴J數據全碼.theoreticalSize,
          字集覆蓋率: 到CJK擴J數據全碼.totalChars / 到CJK擴J數據全碼.theoreticalSize,
        },
        更新時間: new Date().toISOString(),
      }

      設置分析結果(新結果)
      message.success('靜態重碼分析計算完成')
    } catch (error) {
      設置錯誤信息(error instanceof Error ? error.message : '計算失敗')
    } finally {
      設置計算中(false)
    }
  }

  /**
   * 組件掛載時檢查數據
   */
  useEffect(() => {
    if (!分析結果 || !檢查數據完整性()) {
      // 數據不完整，自動觸發計算
      if (處理後碼表) {
        重新計算()
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 僅掛載時檢查一次；補全依賴會導致每次渲染重複計算
  }, [])

  /**
   * 渲染數據表格
   */
  const 渲染表格 = () => {
    if (!分析結果 || !檢查數據完整性()) return null

    type 表格數據項 = {
      key: string
      字集名稱: 累積漢字集名稱型别
      全碼重碼組數: number
      簡碼重碼組數: number
      全碼重碼字數: number
      簡碼重碼字數: number
      全碼選重個數: number
      簡碼選重個數: number
    }

    // 字集顯示順序（與 分析結果 的鍵名一一對應）
    const 字集顯示順序: 累積漢字集名稱型别[] = [
      'GB2312',
      '通用規範',
      '常用國字',
      'CJK基本',
      '到CJK擴A',
      '到CJK擴B',
      '到CJK擴C',
      '到CJK擴D',
      '到CJK擴E',
      '到CJK擴F',
      '到CJK擴G',
      '到CJK擴H',
      '到CJK擴I',
      '到CJK擴J',
    ]

    const 靜態重碼數據: 表格數據項[] = 字集顯示順序.map((字集名稱, 索引) => {
      const 字集數據 = 分析結果[字集名稱]
      // 選重個數爲運行時直接計算，不參與導入導出
      const 全碼選重個數 = 字集數據.全碼重碼字數 - 字集數據.全碼重碼組數
      const 簡碼選重個數 = 字集數據.簡碼重碼字數 - 字集數據.簡碼重碼組數
      return {
        key: String(索引 + 1),
        字集名稱,
        全碼重碼組數: 字集數據.全碼重碼組數,
        簡碼重碼組數: 字集數據.簡碼重碼組數,
        全碼重碼字數: 字集數據.全碼重碼字數,
        簡碼重碼字數: 字集數據.簡碼重碼字數,
        全碼選重個數,
        簡碼選重個數,
      }
    })

    const 渲染可查數字 = (
      值: number,
      字集名稱: 累積漢字集名稱型别,
      碼表類型: 碼表類型,
      指標: 明細指標
    ) => (
      <Tooltip
        title={
          處理後碼表
            ? `點擊查看「${字集名稱} · ${碼表類型}${指標}」對應的漢字`
            : '請先在「碼表解析」頁載入碼表，即可查看對應漢字'
        }
      >
        <Button
          type="link"
          size="small"
          disabled={!處理後碼表}
          style={{ padding: 0, height: 'auto', fontVariantNumeric: 'tabular-nums' }}
          onClick={() => 設置明細請求({ 字集名稱, 碼表類型, 指標, 數值: 值 })}
        >
          {值.toLocaleString()}
        </Button>
      </Tooltip>
    )

    const 可查列 = (
      標題: string,
      碼表類型: 碼表類型,
      指標: 明細指標
    ): TableColumnsType<表格數據項>[number] => ({
      title: 標題,
      dataIndex: 標題,
      key: 標題,
      align: 'right',
      width: 130,
      render: (值: number, 行: 表格數據項) => 渲染可查數字(值, 行.字集名稱, 碼表類型, 指標),
    })

    const 列定義: TableColumnsType<表格數據項> = [
      {
        title: '字集名稱',
        dataIndex: '字集名稱',
        key: '字集名稱',
        width: 120,
        fixed: 'left',
      },
      可查列('全碼重碼字數', '全碼', '重碼字數'),
      可查列('簡碼重碼字數', '簡碼', '重碼字數'),
      可查列('全碼重碼組數', '全碼', '重碼組數'),
      可查列('簡碼重碼組數', '簡碼', '重碼組數'),
      可查列('全碼選重個數', '全碼', '選重個數'),
      可查列('簡碼選重個數', '簡碼', '選重個數'),
    ]

    return (
      <Table
        columns={列定義}
        dataSource={靜態重碼數據}
        pagination={false}
        bordered
        scroll={{ x: 1040 }}
        style={{ marginTop: 16 }}
      />
    )
  }

  return (
    <div>
      <Space orientation="vertical" size="large" style={{ width: '100%' }}>
        {/* 操作按鈕 */}
        <Space wrap>
          <Button
            type="primary"
            icon={<ReloadOutlined />}
            onClick={重新計算}
            loading={計算中}
            disabled={!碼表數據}
          >
            重新計算
          </Button>
          <Typography.Text type="secondary">
            {處理後碼表
              ? '點擊表格中的數字可查看對應漢字，也可直接輸入漢字查詢'
              : '請先在「碼表解析」頁載入碼表，即可查看統計數字對應的漢字'}
          </Typography.Text>
        </Space>

        <ComputationStatusArea
          錯誤信息={錯誤信息}
          清除錯誤={() => 設置錯誤信息(null)}
          計算中={計算中}
          計算中文字="正在計算靜態重碼數據..."
          無數據提示={分析結果 ? undefined : '請點擊「重新計算」來查看分析結果'}
          區塊樣式={{ marginTop: 16 }}
        />

        <StaticDuplicateCharQuery 碼表={處理後碼表 ?? null} />

        {/* 數據表格 */}
        {!計算中 && 分析結果 && 渲染表格()}

        <StaticDuplicateDetailDrawer
          請求={明細請求}
          碼表={處理後碼表 ?? null}
          關閉={() => 設置明細請求(null)}
        />
      </Space>
    </div>
  )
}

export default StaticDuplicateAnalysisPage
