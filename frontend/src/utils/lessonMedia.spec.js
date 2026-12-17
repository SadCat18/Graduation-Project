import { describe, expect, it } from 'vitest'
import { lessonFocus, lessonMedia } from './lessonMedia'
const origin = 'https://local.example.test'
describe('lesson source classification', () => {
  it.each(['', 'https://www.bilibili.com', 'https://www.bilibili.com/en', 'https://www.bilibili.com/video/', 'javascript:alert(0)'])
  ('does not present %s as a playable lesson source', value => expect(lessonMedia(value, origin)).toEqual({ direct:'', external:'' }))
  it('preserves a real supplied URL and distinguishes embed files from watch pages', () => {
    expect(lessonMedia('/upload/videos/own.webm',origin)).toEqual({direct:'/upload/videos/own.webm',external:''})
    expect(lessonMedia('https://media.example.test/tutorials/braking',origin)).toEqual({direct:'',external:'https://media.example.test/tutorials/braking'})
  })
  it('uses topic-specific practice notes instead of an Ollie boilerplate', () => {
    expect(lessonFocus({title:'AI 老师：脚刹和低速控板'}).join(' ')).toContain('后脚轻触地面')
    expect(lessonFocus({title:'第一块滑板怎么选'}).join(' ')).not.toContain('落地')
    expect(lessonFocus({title:'没有匹配的话题'})).toEqual([])
  })
})
