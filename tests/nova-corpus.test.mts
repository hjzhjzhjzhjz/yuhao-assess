/**
 * nova-eval 語料的解析與許可標註
 */
import { describe, expect, test } from 'bun:test'
import {
  nova摘要,
  取領域許可,
  抓取nova評測集,
  解析nova文本,
  許可等級文案,
  領域許可表,
} from '../src/services/novaEvalCorpus'

const 表頭 = 'id\tsplit\tdomain\tsentence\tzrm\tpinyin\tcontext'

describe('解析nova文本', () => {
  test('按 TAB 分列，取 id / domain / sentence', () => {
    const 文本 = [
      表頭,
      '1\teval0\tnews\t今天天氣很好\tjin tian\tjīn tiān\t',
      '2\teval1\tlegal\t法院今日宣判\tfay yuan\tfǎ yuàn\t前日，',
    ].join('\n')
    const 集 = 解析nova文本(文本)
    expect(集.句子).toEqual(['今天天氣很好', '法院今日宣判'])
    expect(集.領域).toEqual(['news', 'legal'])
    expect(集.編號).toEqual(['1', '2'])
    expect(集.領域數).toBe(2)
    expect(集.領域句數.get('news')).toBe(1)
  })

  test('表頭行不算數據', () => {
    const 集 = 解析nova文本(`${表頭}\n1\teval0\tnews\t今天天氣很好\ta\tb\t`)
    expect(集.句子).toHaveLength(1)
  })

  test('空行與欄位不足的行被跳過', () => {
    const 文本 = [
      表頭,
      '1\teval0\tnews\t今天天氣很好\ta\tb\t',
      '',
      '2\teval0',
      '3\teval0\tnews\t',
    ].join('\n')
    const 集 = 解析nova文本(文本)
    expect(集.句子).toEqual(['今天天氣很好'])
  })

  test('**不過濾、不改寫**任何一行：帶標點的句子原樣保留', () => {
    const 集 = 解析nova文本(`${表頭}\n1\teval0\tnews\t你好，世界！\ta\tb\t`)
    expect(集.句子).toEqual(['你好，世界！'])
  })

  test('id 缺失時按 1 起編號', () => {
    const 集 = 解析nova文本('id\tdomain\tsentence\n\tnews\t今天天氣很好')
    expect(集.編號).toEqual(['1'])
  })

  test('CRLF 行尾也能解析', () => {
    const 集 = 解析nova文本(`${表頭}\r\n1\teval0\tnews\t今天天氣很好\ta\tb\t\r\n`)
    expect(集.句子).toEqual(['今天天氣很好'])
    expect(集.領域).toEqual(['news'])
  })

  test('BOM 不影響解析', () => {
    const 集 = 解析nova文本(`\uFEFF${表頭}\n1\teval0\tnews\t今天天氣很好\ta\tb\t`)
    expect(集.句子).toEqual(['今天天氣很好'])
  })
})

describe('領域許可標註', () => {
  test('三档狀態都有對應領域', () => {
    expect(取領域許可('ime-cscd').等級).toBe('寬鬆')
    expect(取領域許可('chat-lccc').等級).toBe('僅限研究')
    expect(取領域許可('weibo').等級).toBe('許可未知')
    expect(取領域許可('tech-csdn').等級).toBe('上傳者標注')
  })

  test('上游新增的領域按未知處理，不編造', () => {
    const 未知 = 取領域許可('brand-new-domain')
    expect(未知.等級).toBe('許可未知')
    expect(未知.説明).toContain('SOURCES.md')
  })

  test('上游 23 個領域全部在對照表裏', () => {
    expect(Object.keys(領域許可表)).toHaveLength(23)
  })

  test('每個等級都有頁面文案', () => {
    for (const 等級 of ['寬鬆', '僅限研究', '許可未知', '上傳者標注'] as const) {
      expect(許可等級文案[等級]).toBeTruthy()
    }
  })
})

describe('nova摘要', () => {
  test('統計各許可檔位的領域數', () => {
    const 集 = 解析nova文本(
      [
        表頭,
        '1\teval0\tweb-cwt2\t今天天氣很好\ta\tb\t',
        '2\teval0\tchat-lccc\t法院今日宣判\ta\tb\t',
        '3\teval0\tweibo\t窗外下著大雨\ta\tb\t',
      ].join('\n')
    )
    const 摘要 = nova摘要(集)
    expect(摘要).toContain('3 句')
    expect(摘要).toContain('3 個領域')
    // web-cwt2 寬鬆 / chat-lccc 僅限研究 / weibo 許可未知
    expect(摘要).toContain('寬鬆 1')
    expect(摘要).toContain('僅限研究 1')
    expect(摘要).toContain('許可未知 1')
  })

  test('上游表裏没有的領域算進「許可未知」，不冒充寬鬆', () => {
    const 集 = 解析nova文本(`${表頭}\n1\teval0\tnews\t今天天氣很好\ta\tb\t`)
    expect(nova摘要(集)).toContain('許可未知 1')
  })
})

describe('抓取nova評測集', () => {
  test('鏡像全挂時報出可讀的錯誤', async () => {
    await expect(
      抓取nova評測集({ 鏡像: ['http://127.0.0.1:1/nope.tsv'], 超時毫秒: 3000 })
    ).rejects.toThrow(/所有鏡像都失敗/)
  })

  test('鏡像返回空內容時視爲失敗並嘗試下一個', async () => {
    await expect(
      抓取nova評測集({ 鏡像: ['http://127.0.0.1:1/nope.tsv'], 超時毫秒: 3000 })
    ).rejects.toThrow()
  })
})
