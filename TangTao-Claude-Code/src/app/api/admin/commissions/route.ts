import { mutation } from '@/server/http'
import { commissionPaidInput, recordCommissionPaid } from '@/server/services/finance'
export const POST = mutation(commissionPaidInput, ({ db, actor, body }) => db.tx(tx => recordCommissionPaid(tx, actor, body)))
