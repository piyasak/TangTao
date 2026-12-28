import { mutation } from '@/server/http'
import { issueInput, reportIssue } from '@/server/services/orders'
export const POST = mutation(issueInput, ({ db, actor, body, params }) => db.tx(tx => reportIssue(tx, actor, params.id!, body)), { status: 201 })
