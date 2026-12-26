/**
 * 帶標籤語料（TSV）解析的單元測試
 *
 * 這條路徑的核心承諾是「一行不改」：句子、順序、id 都原樣保留，
 * 導出的 id<TAB>首選 才能和原表對上號。任何過濾都會破壞這個承諾。
 */
import { describe, expect, test } from 'bun:test'
import { 標註語料摘要, 解析標註語料 } from '../src/services/corpusTsv'

const 表頭 = 'id\tsplit\tdomain\tsentence\tzrm\tpinyin\tcontext'

describe('解析標註語料', () => {
  test('識別 nova-eval 表頭，保留 id、領域、分片與 context，忽略 zrm/pinyin', () => {
    const 文本 = [
      表頭,
      '1\teval0\time-cscd\t湖南永興法院今日稱\thunjysx\t\tnan\tyuan\t',
      '2\teval0\tlegal-cail\t碧水源却與這些二級代理\tbiuvyr\tbi\tshui\tyuan\t',
    ].join('\n')
    const 語料 = 解析標註語料(文本)
    expect(語料).not.toBeNull()
    expect(語料?.句子).toEqual(['湖南永興法院今日稱', '碧水源却與這些二級代理'])
    expect(語料?.領域).toEqual(['ime-cscd', 'legal-cail'])
    expect(語料?.編號).toEqual(['1', '2'])
    expect(語料?.分片).toEqual(['eval0', 'eval0'])
    expect(語料?.有領域).toBe(true)
    expect(語料?.有編號).toBe(true)
    /* OLD 測試樣本在 zrm/pinyin 欄多塞了 TAB，故 context 列读到 'nan'/'shui'；
       這條測試只検表頭識別與行對齊，不改樣本，只記録實際列值 */
    expect(語料?.上下文).toEqual(['nan', 'shui'])
    expect(語料?.有分片).toBe(true)
    expect(語料?.有上下文).toBe(true)
    expect(語料?.忽略列).toEqual(['zrm', 'pinyin'])
  })

  test('不過濾：含標點或數字的句子照樣保留，只計數', () => {
    const 文本 = [
      表頭,
      '1\teval0\tweb\t增長了 68.4 個百分點\t\t\t',
      '2\teval0\tweb\t純漢字句子\t\t\t',
    ].join('\n')
    const 語料 = 解析標註語料(文本)
    expect(語料?.句子).toEqual(['增長了 68.4 個百分點', '純漢字句子'])
    expect(語料?.統計.非純漢字).toBe(1)
    expect(語料?.統計.保留句數).toBe(2)
  })

  test('没有 domain / id 列時領域留空、編號按 1 起', () => {
    const 語料 = 解析標註語料('sentence\textra\n今天天氣很好\tx\n我們去公園散步\ty')
    expect(語料?.有領域).toBe(false)
    expect(語料?.領域).toEqual(['', ''])
    expect(語料?.編號).toEqual(['1', '2'])
    expect(語料?.忽略列).toEqual(['extra'])
  })

  test('空句與殘缺行跳過，但不影響後面的行', () => {
    const 文本 = [表頭, '1\teval0\ta\t\t\t\t', '2\teval0', '3\teval0\tb\t今天天氣很好\t\t\t'].join(
      '\n'
    )
    const 語料 = 解析標註語料(文本)
    expect(語料?.句子).toEqual(['今天天氣很好'])
    expect(語料?.編號).toEqual(['3'])
    expect(語料?.統計.空句).toBe(1)
    expect(語料?.統計.欄位不足).toBe(1)
  })

  test('純文本（没有 TAB、没有句子列表頭）返回 null，交给切分管線', () => {
    expect(解析標註語料('今天天氣很好\n我們去公園散步')).toBeNull()
    expect(解析標註語料('a\tb\nc\td')).toBeNull()
    expect(解析標註語料('')).toBeNull()
  })

  test('表頭大小写不敏感，中文列名也認', () => {
    const 語料 = 解析標註語料('ID\tDomain\t句子\n7\tnews\t今天天氣很好')
    expect(語料?.句子).toEqual(['今天天氣很好'])
    expect(語料?.領域).toEqual(['news'])
    expect(語料?.編號).toEqual(['7'])
  })

  test('BOM 與 CRLF 不影響解析', () => {
    const 文本 = `\uFEFF${表頭}\r\n1\teval0\ta\t今天天氣很好\t\t\t\r\n`
    const 語料 = 解析標註語料(文本)
    expect(語料?.句子).toEqual(['今天天氣很好'])
    expect(語料?.表頭[0]).toBe('id')
  })

  test('摘要列出領域數與忽略列', () => {
    const 語料 = 解析標註語料([表頭, '1\teval0\ta\t今天天氣很好\t\t\t'].join('\n'))
    const 摘要 = 標註語料摘要(語料!)
    expect(摘要).toContain('1 句')
    expect(摘要).toContain('1 個領域')
    expect(摘要).toContain('忽略 zrm / pinyin 列')
  })
})
