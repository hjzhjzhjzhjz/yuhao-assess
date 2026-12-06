/**
 * 語料元數據與首選結果導出的單元測試
 *
 * 導出格式的驗收標準是外部打分器（nova_eval.score）能讀：每行都得是
 * 「數字 + TAB + 文字」，缺行留空而不是跳過——跳過會讓對方把整份語料
 * 當成「一句都没交」。
 */
import { describe, expect, test } from 'bun:test'
import { 計算語料元數據, 語料元數據摘要 } from '../src/services/corpusMeta'
import type { 逐句明細 } from '../src/services/sentenceEngine'
import { 生成首選結果文件 } from '../src/services/sentenceExportService'

const 明細 = (首選: string, 名次 = 1): 逐句明細 => ({ 碼: 'abc', 首選, 名次, 字錯: 0 })

describe('計算語料元數據', () => {
  test('句數、字數、平均句長', () => {
    const 元 = 計算語料元數據(['今天天氣很好', '我們去公園散步'])
    expect(元.句數).toBe(2)
    expect(元.字數).toBe(13)
    expect(元.平均句長).toBe(6.5)
    expect(元.唯一句數).toBe(2)
    expect(元.重複句數).toBe(0)
    expect(元.領域數).toBe(0)
  })

  test('重複句計數（nova-eval 自己也留着重複句）', () => {
    const 元 = 計算語料元數據(['甲乙丙丁', '甲乙丙丁', '戊己庚辛'])
    expect(元.唯一句數).toBe(2)
    expect(元.重複句數).toBe(1)
  })

  test('領域數只算非空標籤', () => {
    const 元 = 計算語料元數據(['甲乙丙丁', '戊己庚辛'], ['news', '', 'news'])
    expect(元.領域數).toBe(1)
  })

  test('哈希：同樣的句子同樣的哈希，換一句或換順序都變', () => {
    const 甲 = 計算語料元數據(['甲乙丙丁', '戊己庚辛']).哈希
    expect(計算語料元數據(['甲乙丙丁', '戊己庚辛']).哈希).toBe(甲)
    expect(計算語料元數據(['戊己庚辛', '甲乙丙丁']).哈希).not.toBe(甲)
    expect(計算語料元數據(['甲乙丙丁', '戊己庚壬']).哈希).not.toBe(甲)
    expect(甲).toMatch(/^[0-9a-f]{8}$/)
  })

  test('空語料不除零', () => {
    const 元 = 計算語料元數據([])
    expect(元.句數).toBe(0)
    expect(元.平均句長).toBe(0)
    expect(元.哈希).toMatch(/^[0-9a-f]{8}$/)
  })

  test('摘要帶上領域與重複句', () => {
    const 摘要 = 語料元數據摘要(計算語料元數據(['甲乙丙丁', '甲乙丙丁'], ['news', 'news']))
    expect(摘要).toContain('2 句')
    expect(摘要).toContain('1 個領域')
    expect(摘要).toContain('重複 1 句')
  })
})

describe('生成首選結果文件', () => {
  test('每行 id+TAB+首選，整份語料都出行', () => {
    const 逐句 = new Map([
      ['今天天氣很好', 明細('今天天氣很好')],
      ['我們去公園散步', 明細('我們去公園散步')],
    ])
    const 匯出 = 生成首選結果文件(['今天天氣很好', '我們去公園散步'], 逐句)
    expect(匯出.文本).toBe('1\t今天天氣很好\n2\t我們去公園散步\n')
    expect(匯出.總行數).toBe(2)
    expect(匯出.有輸出).toBe(2)
    expect(匯出.留空).toBe(0)
    expect(匯出.編號非數字).toBe(false)
  })

  test('没測到或缺字的行留空而不是跳過（外部打分器按空輸出計分）', () => {
    const 逐句 = new Map([['今天天氣很好', 明細('今天天氣很好')]])
    const 匯出 = 生成首選結果文件(['今天天氣很好', '我們去公園散步', '明天再説'], 逐句)
    expect(匯出.文本).toBe('1\t今天天氣很好\n2\t\n3\t\n')
    expect(匯出.留空).toBe(2)
    // 每一行都必須是「數字 + TAB」開頭，否則對方會按逐行格式讀
    // （不能用 trimEnd：留空行的結尾 TAB 會被削掉）
    for (const 行 of 匯出.文本.split('\n').slice(0, -1)) {
      expect(/^\d+\t/.test(行)).toBe(true)
    }
  })

  test('用語料自帶的數字 id', () => {
    const 逐句 = new Map([['今天天氣很好', 明細('今天天氣很好')]])
    const 匯出 = 生成首選結果文件(['今天天氣很好', '我們去公園散步'], 逐句, ['42', '7'])
    expect(匯出.文本).toBe('42\t今天天氣很好\n7\t\n')
    expect(匯出.編號非數字).toBe(false)
  })

  test('自帶 id 不是純數字時退回 1 起序號並標記', () => {
    const 逐句 = new Map([['今天天氣很好', 明細('今天天氣很好')]])
    const 匯出 = 生成首選結果文件(['今天天氣很好'], 逐句, ['s-1'])
    expect(匯出.文本).toBe('1\t今天天氣很好\n')
    expect(匯出.編號非數字).toBe(true)
  })

  test('編號長度與句子數不一致時同樣退回序號', () => {
    const 逐句 = new Map([['今天天氣很好', 明細('今天天氣很好')]])
    const 匯出 = 生成首選結果文件(['今天天氣很好', '我們去公園散步'], 逐句, ['1'])
    expect(匯出.文本).toBe('1\t今天天氣很好\n2\t\n')
    expect(匯出.編號非數字).toBe(true)
  })

  test('空語料導出空文件', () => {
    const 匯出 = 生成首選結果文件([], new Map())
    expect(匯出.文本).toBe('\n')
    expect(匯出.總行數).toBe(0)
  })
})
