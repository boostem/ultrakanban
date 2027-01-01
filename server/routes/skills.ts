import { Hono } from 'hono'
import { z } from 'zod'
import {
  askForSkillSchema,
  changeSkillSchema,
  closeSkillSearchSchema,
  linkSkillSchema,
  listSkillSearchesQuerySchema,
  listSkillsQuerySchema,
  listTicketSkillsQuerySchema,
  recordSkillSearchSchema,
  reportSkillSchema,
  requestSkillSchema,
  scanErrorSchema,
  scanResultSchema,
  skillCheckedSchema,
  skillSettingsSchema,
  skillUpdateSchema,
  skippedUpdateSchema,
} from '../../shared/schemas.ts'
import { transaction } from '../db.ts'
import { actorOf, readJson } from '../http.ts'
import {
  askForSkill,
  changeSkill,
  closeSkillSearch,
  deleteSkill,
  getSkill,
  getSkillSettings,
  linkSkill,
  listSkills,
  listSkillSearches,
  listTicketSkills,
  recordCheck,
  recordScan,
  recordSkillSearch,
  reportSkill,
  requestSkill,
  setSkillSettings,
} from '../store/skills.ts'

const anyObject = z.looseObject({})

/** The skill library (see `Skill`): what the loops found and scanned, which tickets got it, and a person's say in it. */
export const skillRoutes = new Hono()
  .get('/skills', (c) => c.json(listSkills(listSkillsQuerySchema.parse(c.req.query()))))
  .post('/skills', async (c) => {
    const body = await readJson(c, anyObject)
    const byHand = Object.keys(body).every((key) => key === 'source' || key === 'skillId')
    const save = () => {
      if (!byHand) return reportSkill(reportSkillSchema.parse(body), actorOf(c))
      const { source, skillId } = requestSkillSchema.parse(body)
      return requestSkill(source, skillId, actorOf(c))
    }
    const { skill, created } = transaction(save)
    return c.json(skill, created ? 201 : 200)
  })
  // Before the routes of one skill, which would take `settings` for its id.
  .get('/skills/settings', (c) => c.json(getSkillSettings()))
  .put('/skills/settings', async (c) => {
    const settings = await readJson(c, skillSettingsSchema)
    return c.json(transaction(() => setSkillSettings(settings, actorOf(c))))
  })
  .get('/skills/:skillId', (c) => c.json(getSkill(c.req.param('skillId'))))
  .patch('/skills/:skillId', async (c) => {
    const id = c.req.param('skillId')
    const body = await readJson(c, anyObject)
    if ('enabled' in body || 'allow' in body || 'rescan' in body || 'checkUpdate' in body) {
      const change = changeSkillSchema.parse(body)
      return c.json(transaction(() => changeSkill(id, change, actorOf(c))))
    }
    if ('checked' in body || 'skippedUpdate' in body || 'remoteHead' in body) {
      const schema =
        'checked' in body ? skillCheckedSchema : 'skippedUpdate' in body ? skippedUpdateSchema : skillUpdateSchema
      const check = schema.parse(body)
      return c.json(transaction(() => recordCheck(id, check)))
    }
    const result = 'error' in body ? scanErrorSchema.parse(body) : scanResultSchema.parse(body)
    return c.json(transaction(() => recordScan(id, result)))
  })
  .delete('/skills/:skillId', (c) => {
    transaction(() => deleteSkill(c.req.param('skillId'), actorOf(c)))
    return c.body(null, 204)
  })
  .get('/tickets/:ticketId/skills', (c) => {
    const query = listTicketSkillsQuerySchema.parse(c.req.query())
    return c.json(listTicketSkills(c.req.param('ticketId'), { onlyUsable: query.usable }))
  })
  .post('/tickets/:ticketId/skills', async (c) => {
    const input = await readJson(c, linkSkillSchema)
    const { skill, created } = transaction(() => linkSkill(c.req.param('ticketId'), input))
    return c.json(skill, created ? 201 : 200)
  })
  .post('/tickets/:ticketId/skill-searches', async (c) => {
    const input = await readJson(c, askForSkillSchema)
    return c.json(
      transaction(() => askForSkill(c.req.param('ticketId'), input, actorOf(c))),
      201,
    )
  })
  .get('/skill-searches', (c) => c.json(listSkillSearches(listSkillSearchesQuerySchema.parse(c.req.query()))))
  .post('/skill-searches', async (c) => {
    const input = await readJson(c, recordSkillSearchSchema)
    return c.json(
      transaction(() => recordSkillSearch(input)),
      201,
    )
  })
  .patch('/skill-searches/:searchId', async (c) => {
    const input = await readJson(c, closeSkillSearchSchema)
    return c.json(transaction(() => closeSkillSearch(c.req.param('searchId'), input)))
  })
