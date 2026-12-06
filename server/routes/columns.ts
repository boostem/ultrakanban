import { Hono } from 'hono'
import type { AppServices } from '../app.ts'
import { deleteColumnSchema, moveColumnSchema, releaseIdleSchema, updateColumnSchema } from '../../shared/schemas.ts'
import { transaction } from '../db.ts'
import { HttpError } from '../errors.ts'
import { actorOf, readJson } from '../http.ts'
import { listAttachmentIds } from '../store/attachments.ts'
import { deleteColumn, getColumn, moveColumn, updateColumn } from '../store/columns.ts'
import {
  archiveColumnTickets,
  listIdleTickets,
  listTickets,
  moveAllTickets,
  releaseIdleTickets,
} from '../store/tickets.ts'

export const columnRoutes = ({ attachmentFiles }: AppServices) =>
  new Hono()
    .patch('/:columnId', async (c) => {
      const input = await readJson(c, updateColumnSchema)
      return c.json(transaction(() => updateColumn(c.req.param('columnId'), input)))
    })
    .post('/:columnId/move', async (c) => {
      const { position } = await readJson(c, moveColumnSchema)
      return c.json(transaction(() => moveColumn(c.req.param('columnId'), position)))
    })
    .get('/:columnId/idle-tickets', (c) => c.json(listIdleTickets(c.req.param('columnId'))))
    .post('/:columnId/release-idle', async (c) => {
      const input = await readJson(c, releaseIdleSchema)
      return c.json(transaction(() => releaseIdleTickets(c.req.param('columnId'), input, actorOf(c))))
    })
    .post('/:columnId/archive', (c) =>
      c.json(transaction(() => archiveColumnTickets(c.req.param('columnId'), actorOf(c)))),
    )
    .delete('/:columnId', async (c) => {
      const columnId = c.req.param('columnId')
      const { moveTicketsTo, deleteTickets } = deleteColumnSchema.parse({
        moveTicketsTo: c.req.query('moveTicketsTo'),
        deleteTickets: c.req.query('deleteTickets'),
      })
      transaction(() => {
        if (!moveTicketsTo && !deleteTickets && listTickets(getColumn(columnId).boardId, { column: columnId }).length) {
          throw new HttpError(
            409,
            'column_not_empty',
            'The column has tickets: pass moveTicketsTo to move them, or deleteTickets=true to delete them',
          )
        }
        if (moveTicketsTo) moveAllTickets(columnId, moveTicketsTo, actorOf(c))
        deleteColumn(columnId)
      })
      if (deleteTickets) await attachmentFiles.sweep(listAttachmentIds)
      return c.body(null, 204)
    })
