import { z } from 'zod'
import { mutation } from '@/server/http'
import { replay } from '@/server/services/jobs'
const input = z.object({ table: z.enum(['jobs', 'outbox']), reason: z.string().trim().min(3).max(300) }).strict()
export const POST = mutation(input, ({ db, actor, body, params }) => db.tx(tx => replay(tx, actor, body.table, params.id!, body.reason)))
