/**
 * 逐字首選基線（對照 AutoRime 跟打口徑）的單元測試
 *
 * 這條基線只做兩件事：拿每字全碼去詞圖查首選、按碼位順序拼起來。
 * 它的意義全在「首選取的是誰」——同碼下必須優先單字邊、名次小的在前，
 * 否則會把詞庫排序的功勞算到模型頭上（或反過來）。
 */
import { describe, expect, it } from 'bun:test'
import { 取逐字首選 } from '../src/services/sentenceEngine/index.ts'
import { 整句詞圖 } from '../src/services/sentenceEngine/lexicon.ts'

const 建圖 = (行: string[]) => 整句詞圖.解析(行.join('\n'))

describe('逐字首選基線', () => {
  it('按碼位順序拼接每碼首選', () => {
    const 圖 = 建圖(['人\tabc', '大\tdef'])
    expect(取逐字首選(['abc', 'def'], 圖)).toBe('人大')
  })

  it('同碼多字時取名次在前的（名次＝入圖順序，由字頻排好）', () => {
    const 圖 = 建圖(['入\tabc', '人\tabc'])
    expect(取逐字首選(['abc'], 圖)).toBe('入')
  })

  it('同碼同時有詞與單字時優先單字：那個碼位是給單字打的', () => {
    const 圖 = 建圖(['中國\tabc', '中\tabc'])
    expect(取逐字首選(['abc'], 圖)).toBe('中')
  })

  it('碼不在圖裏返回 null，讓上層跳過這句而不是編一條假首選', () => {
    const 圖 = 建圖(['人\tabc'])
    expect(取逐字首選(['abc', 'zzz'], 圖)).toBeNull()
  })
})
