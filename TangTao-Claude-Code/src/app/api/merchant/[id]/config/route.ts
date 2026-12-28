import { mutation } from '@/server/http'
import { merchantConfig, merchantConfigInput } from '@/server/services/partners'
export const POST = mutation(merchantConfigInput, ({ db, actor, body, params }) => db.tx(tx => merchantConfig(tx, actor, params.id!, body)))
