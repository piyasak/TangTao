import { z } from 'zod'
import { requireRole } from '@/server/core'
import { mutation } from '@/server/http'
import { reconcile } from '@/server/services/finance'
export const POST = mutation(z.object({}).strict(), ({ db, actor }) => { requireRole(actor, 'founder'); return reconcile(db) })
