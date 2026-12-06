import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { pullRequestName } from './pull-request.ts'

describe('pullRequestName', () => {
  test('names a GitHub pull request by its repository and number', () => {
    assert.equal(pullRequestName({ repo: 'boostem/ultrakanban', number: 80 }), 'ultrakanban#80')
  })

  test('leaves the local/ prefix out of a local pull request', () => {
    assert.equal(pullRequestName({ repo: 'local/repo', number: 1 }), 'repo#1')
  })
})
