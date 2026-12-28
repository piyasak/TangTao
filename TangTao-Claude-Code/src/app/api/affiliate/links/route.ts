import { mutation } from '@/server/http'
import { affiliateLinkInput, createAffiliateLink } from '@/server/services/partners'
export const POST = mutation(affiliateLinkInput, ({ db, actor, body }) => db.tx(tx => createAffiliateLink(tx, actor, body)), { status: 201 })
