import { mutation } from '@/server/http'
import { chatInput, opsChat } from '@/server/ai/chat'
export const maxDuration = 60
export const POST = mutation(chatInput, ({ db, actor, body }) => opsChat(db, actor, body, 'web'))
