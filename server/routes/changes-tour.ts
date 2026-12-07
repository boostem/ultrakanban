import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { Hono } from 'hono'
import { z } from 'zod'
import { databasePath } from '../db.ts'
import { readJson } from '../http.ts'

// The changes tour (/changes): which audit changes the owner keeps or tosses, kept in a file beside the database so the
// choices survive restarts and other devices see them, without touching the database's schema.
const file = databasePath === ':memory:' ? null : join(dirname(databasePath), 'changes-tour.json')
let memory: unknown = { decisions: {}, index: 0 }

const tourSchema = z.object({
  decisions: z.record(z.string(), z.enum(['keep', 'toss'])),
  index: z.number().int().min(0),
  updatedAt: z.string().optional(),
})

function read(): unknown {
  if (!file) return memory
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return { decisions: {}, index: 0 }
  }
}

export const changesTourRoutes = new Hono()
  .get('/', (c) => c.json(read()))
  .put('/', async (c) => {
    const tour = { ...(await readJson(c, tourSchema)), updatedAt: new Date().toISOString() }
    if (!file) memory = tour
    else {
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(`${file}.tmp`, JSON.stringify(tour, null, 1))
      renameSync(`${file}.tmp`, file)
    }
    return c.json(tour)
  })
