import { mutation } from '@/server/http'
import { merchantReviewInput, reviewMerchant } from '@/server/services/admin'
export const POST = mutation(merchantReviewInput, ({ db, actor, body, params }) => db.tx(tx => reviewMerchant(tx, actor, params.id!, body)))
