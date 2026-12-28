import { z } from 'zod'
import { mutation, originOf } from '@/server/http'
import { startPayment } from '@/server/services/payments'
export const POST = mutation(z.object({}).strict(), ({ db, actor, params, req }) => startPayment(db, actor, params.id!, originOf(req)))
