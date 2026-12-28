import { mutation } from '@/server/http'
import { followupInput, recordFollowup } from '@/server/services/partners'
export const POST = mutation(followupInput, ({ db, actor, body }) => db.tx(tx => recordFollowup(tx, actor, body)), { status: 201 })
