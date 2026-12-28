import { z } from 'zod'
import { mutation } from '@/server/http'
import { stepUp } from '@/server/session'
export const POST = mutation(z.object({ email: z.email().optional(), secret: z.string().min(1).max(200) }).strict(), ({ actor, body }) => stepUp(actor, body))
