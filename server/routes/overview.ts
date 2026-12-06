import { Hono } from 'hono'
import { overviewActivityQuerySchema, overviewQuerySchema } from '../../shared/schemas.ts'
import { getOverview, getOverviewActivity } from '../store/overview.ts'

export const overviewRoutes = new Hono()
  .get('/', (c) => {
    const { days } = overviewQuerySchema.parse({ days: c.req.query('days') })
    return c.json(getOverview(days))
  })
  .get('/activity', (c) => {
    const { days, board } = overviewActivityQuerySchema.parse({
      days: c.req.query('days'),
      board: c.req.query('board'),
    })
    return c.json(getOverviewActivity(days, board ?? null))
  })
