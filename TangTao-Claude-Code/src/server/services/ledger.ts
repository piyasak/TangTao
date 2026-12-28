import { assertBalanced, type JournalLine } from '@/domain/ledger'
import type { Row, Tx } from '../db'

/** Posts once per idempotency key. The database also rejects anything unbalanced at commit. */
export async function postEntry(tx: Tx, e: { order: Row; kind: string; key: string; memo?: string; at: Date; lines: JournalLine[]; affiliateId?: string | null; agencyId?: string | null }): Promise<boolean> {
  assertBalanced(e.lines)
  const row = await tx.maybe<{ id: string }>(
    'insert into journal_entries (order_id, kind, idempotency_key, memo, occurred_at) values ($1,$2,$3,$4,$5) on conflict (idempotency_key) do nothing returning id',
    [e.order.id, e.kind, e.key, e.memo ?? '', e.at])
  if (!row) return false
  for (const l of e.lines) {
    const beneficiary = l.account === 'affiliate_payable' ? e.affiliateId : l.account === 'agency_payable' ? e.agencyId : null
    await tx.q('insert into journal_lines (entry_id, account, component, merchant_id, beneficiary_id, amount_satang) values ($1,$2,$3,$4,$5,$6)', [row.id, l.account, l.component, e.order.merchant_id, beneficiary ?? null, l.amount])
  }
  return true
}
export async function partners(tx: Tx, orderId: string): Promise<{ affiliateId: string | null; agencyId: string | null }> {
  const rows = await tx.q('select kind, beneficiary_id from commissions where order_id = $1 and not is_adjustment', [orderId])
  const of = (k: string) => (rows.find(r => r.kind === k)?.beneficiary_id as string | undefined) ?? null
  return { affiliateId: of('affiliate'), agencyId: of('agency') }
}
