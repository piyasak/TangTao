import { mutation } from '@/server/http'
import { alertAction, alertsInput } from '@/server/services/store-alerts'
export const POST = mutation(alertsInput, ({ db, actor, body, params }) => alertAction(db, actor, params.id!, body))
