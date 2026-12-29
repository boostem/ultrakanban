import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Tag } from '@shared/domain'
import { tagIdsFor, templateModel, todoColumn } from './new-ticket.ts'

test('a ticket for the agent goes to Todo, else the first column', () => {
  assert.equal(todoColumn([{ name: 'Backlog' }, { name: 'TODO' }])?.name, 'TODO')
  assert.equal(todoColumn([{ name: 'Inbox' }, { name: 'Done' }])?.name, 'Inbox')
  assert.equal(todoColumn([]), undefined)
})

test("a template's model is left to the board when its agent isn't on Claude", () => {
  const template = { agentModel: 'opus' }
  assert.equal(templateModel(template, null), 'opus')
  assert.equal(templateModel(template, 'claude-sonnet-5-6'), 'opus')
  assert.equal(templateModel(template, 'qwen3-coder'), null)
})

test('tags are matched whatever their case, and created when missing', async () => {
  const tag = (id: string, name: string) => ({ id, name }) as Tag
  const created: string[] = []
  const createTag = async ({ name }: { name: string }) => {
    created.push(name)
    return name === 'broken' ? undefined : tag(`new-${name}`, name)
  }
  assert.deepEqual(await tagIdsFor(['bug', 'chore', 'broken'], [tag('t1', 'Bug')], createTag), ['t1', 'new-chore'])
  assert.deepEqual(created, ['chore', 'broken'])
})
