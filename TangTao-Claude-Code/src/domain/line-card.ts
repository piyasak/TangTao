import { z } from 'zod'

export const cardInput = z.object({
  tone: z.enum(['order', 'warn', 'urgent', 'good', 'report']),
  label: z.string().min(1), title: z.string().min(1),
  /** The one figure to see first. */
  big: z.string().min(1).optional(), bigNote: z.string().min(1).optional(),
  items: z.array(z.tuple([z.string().min(1), z.string().min(1)])).max(13).optional(),
  rows: z.array(z.tuple([z.string().min(1), z.string().min(1)])).max(8).optional(),
  note: z.string().min(1).optional(),
  /** Only a page of our own app. A card never carries out anything by itself. */
  open: z.object({ label: z.string().min(1).max(20), path: z.string().regex(/^\/(?!\/)/) }).optional(),
}).strict()
export type LineCard = z.infer<typeof cardInput>

const INK = '#28251e', MUTED = '#6b665a', LINE = '#e5e0d3'
const TONE = { order: ['#b93419', '#ffffff'], warn: ['#ffe9b0', '#5c4300'], urgent: ['#8a1f11', '#ffffff'], good: ['#155343', '#ffffff'], report: ['#155343', '#ffffff'] } as const
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)
const text = (t: string, more: object = {}) => ({ type: 'text', text: cut(t, 300), size: 'md', color: INK, wrap: true, ...more })
const pair = ([a, b]: [string, string], strong = false) => ({ type: 'box', layout: 'horizontal', spacing: 'md', contents: [text(a, { flex: 5, color: strong ? INK : MUTED, size: strong ? 'md' : 'sm' }), text(b, { flex: 6, align: 'end', size: strong ? 'md' : 'sm', weight: strong ? 'bold' : 'regular' })] })
const line = { type: 'separator', color: LINE, margin: 'lg' }

/** One bubble: a coloured band that says what it is, the facts, and a single button. */
export function flexCard(c: LineCard, origin: string | null) {
  const [bg, fg] = TONE[c.tone]
  const parts: object[][] = [
    c.big ? [text(c.big, { size: 'xxl', weight: 'bold', color: c.tone === 'report' || c.tone === 'good' ? '#155343' : '#b93419' }), ...(c.bigNote ? [text(c.bigNote, { size: 'sm', color: MUTED })] : [])] : [],
    (c.items ?? []).map(i => ({ type: 'box', layout: 'horizontal', spacing: 'md', contents: [text(i[0], { flex: 8 }), text(i[1], { flex: 4, align: 'end', weight: 'bold' })] })),
    (c.rows ?? []).map(r => pair(r)),
    c.note ? [text(c.note, c.tone === 'order' ? { weight: 'bold' } : { size: 'sm', color: MUTED })] : [],
  ].filter(p => p.length)
  return {
    type: 'bubble', size: 'mega',
    header: { type: 'box', layout: 'vertical', backgroundColor: bg, paddingAll: 'lg', spacing: 'xs', contents: [text(c.label, { size: 'sm', color: fg }), text(c.title, { size: 'xl', weight: 'bold', color: fg })] },
    ...(parts.length ? { body: { type: 'box', layout: 'vertical', spacing: 'lg', paddingAll: 'lg', contents: parts.flatMap((p, i) => [...(i ? [line] : []), { type: 'box', layout: 'vertical', spacing: 'sm', ...(i ? { margin: 'lg' } : {}), contents: p }]) } } : {}),
    ...(c.open && origin ? { footer: { type: 'box', layout: 'vertical', paddingAll: 'lg', paddingTop: 'none', contents: [{ type: 'button', style: 'primary', height: 'md', color: c.tone === 'order' || c.tone === 'urgent' ? '#b93419' : '#155343', action: { type: 'uri', label: c.open.label, uri: `${origin}${c.open.path}` } }] } } : {}),
  }
}
/** What the phone shows on its lock screen: the text version without its link. */
export const altText = (body: string) => cut(body.split('\n').filter(l => !/^https?:\/\//.test(l)).join('\n').trim() || 'ตั้งเตา', 400)
