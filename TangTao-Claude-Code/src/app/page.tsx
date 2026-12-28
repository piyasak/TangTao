import { redirect } from 'next/navigation'
import { hasRole } from '@/server/core'
import { getActor } from '@/server/session'
export default async function Home() {
  const a = await getActor()
  redirect(hasRole(a, 'founder') ? '/admin' : hasRole(a, 'merchant') ? '/merchant' : hasRole(a, 'agency') ? '/agency' : hasRole(a, 'affiliate') ? '/affiliate' : '/shop')
}
