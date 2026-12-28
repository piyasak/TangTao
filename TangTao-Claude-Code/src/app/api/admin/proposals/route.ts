import { mutation } from '@/server/http'
import { createProposal, proposalInput } from '@/server/services/proposals'
export const POST = mutation(proposalInput, ({ db, actor, body }) => db.tx(tx => createProposal(tx, actor, body, 'founder')), { status: 201 })
