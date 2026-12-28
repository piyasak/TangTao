import { mutation } from '@/server/http'
import { changeSettings, settingsInput } from '@/server/services/admin'
export const POST = mutation(settingsInput, ({ db, actor, body }) => db.tx(tx => changeSettings(tx, actor, body)))
