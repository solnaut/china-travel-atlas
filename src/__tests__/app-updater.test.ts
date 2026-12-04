import { describe, expect, it } from 'vitest'
import { compareSemver, detectRuntimePlatform, isNewerAndroidRelease } from '../utils/appUpdater'

describe('应用内置更新器逻辑', () => {
  it('在普通浏览器或测试环境下保持静默 web 模式', () => {
    expect(detectRuntimePlatform()).toBe('web')
  })

  it('正确比较 semver 版本号', () => {
    expect(compareSemver('0.1.0', '0.1.0')).toBe(0)
    expect(compareSemver('0.2.0', '0.1.9')).toBe(1)
    expect(compareSemver('v1.0.0', '0.9.9')).toBe(1)
    expect(compareSemver('0.1.0-beta.1', '0.1.0')).toBe(-1)
    expect(compareSemver('0.1.0', '0.1.1')).toBe(-1)
  })

  it('同时校验 semver 与 Android versionCode', () => {
    expect(isNewerAndroidRelease('0.1.0', 1, { version: '0.1.0', versionCode: 1 })).toBe(false)
    expect(isNewerAndroidRelease('0.1.0', 1, { version: '0.1.0', versionCode: 2 })).toBe(true)
    expect(isNewerAndroidRelease('0.1.0', 2, { version: '0.1.1', versionCode: 2 })).toBe(true)
    expect(isNewerAndroidRelease('0.2.0', 3, { version: '0.1.9', versionCode: 5 })).toBe(false)
  })
})
