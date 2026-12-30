import { mutation } from '@/server/http'
import { menuAi, menuAiInput } from '@/server/ai/menu'
export const maxDuration = 90
export const POST = mutation(menuAiInput, ({ db, actor, body, params }) => menuAi(db, actor, params.id!, body))
