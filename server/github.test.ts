import assert from 'node:assert/strict'
import { afterEach, describe, mock, test } from 'node:test'
import { createGitHubClient } from './github.ts'

describe('GitHub client paging', () => {
  afterEach(() => mock.restoreAll())

  /** Stubs fetch to answer each request with the next page size; returns the requested URLs. */
  function stubPages(sizes: number[]) {
    const urls: string[] = []
    mock.method(globalThis, 'fetch', async (url: string) => {
      urls.push(url)
      const size = sizes[urls.length - 1] ?? 0
      const files = Array.from({ length: size }, (_, index) => ({ filename: `file-${urls.length}-${index}` }))
      return new Response(JSON.stringify(files), { status: 200 })
    })
    return urls
  }

  const client = () => createGitHubClient(() => 'test-token')

  test('stops after a page with fewer than 100 items', async () => {
    const urls = stubPages([100, 40, 100])
    const files = await client().listPullRequestFiles('owner/repo', 7)
    assert.equal(files.length, 140)
    assert.deepEqual(urls, [
      'https://api.github.com/repos/owner/repo/pulls/7/files?per_page=100&page=1',
      'https://api.github.com/repos/owner/repo/pulls/7/files?per_page=100&page=2',
    ])
  })

  test('stops after 3 full pages', async () => {
    const urls = stubPages([100, 100, 100, 100])
    const numbers = await client().listPullRequestsInto('owner/repo', 'main')
    assert.equal(numbers.length, 300)
    assert.equal(urls.length, 3)
    assert.equal(urls[2], 'https://api.github.com/repos/owner/repo/pulls?state=open&base=main&per_page=100&page=3')
  })
})
