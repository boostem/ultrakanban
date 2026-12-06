import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { isMacPlatform, modShortcut } from './keys.ts'

describe('isMacPlatform', () => {
  test('detects Mac and iOS platforms', () => {
    assert.equal(isMacPlatform('MacIntel'), true)
    assert.equal(isMacPlatform('iPhone'), true)
    assert.equal(isMacPlatform('Linux x86_64'), false)
    assert.equal(isMacPlatform('Win32'), false)
  })

  test('falls back to the user agent when the platform is empty', () => {
    assert.equal(isMacPlatform('', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)'), true)
    assert.equal(isMacPlatform('', 'Mozilla/5.0 (X11; Linux x86_64)'), false)
  })
})

describe('modShortcut', () => {
  test('uses ⌘ on a Mac and Ctrl+ elsewhere', () => {
    assert.equal(modShortcut('B', true), '⌘B')
    assert.equal(modShortcut('B', false), 'Ctrl+B')
  })
})
