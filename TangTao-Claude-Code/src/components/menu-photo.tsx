import { cn } from '@/lib/cn'
export interface Photo { id: string; ai: 'made' | 'improved' | null }
/** Customers are always told when AI made or changed the picture. */
export function MenuPhoto({ photo, name, className, small }: { photo: Photo; name: string; className?: string; small?: boolean }) {
  const label = photo.ai === 'made' ? 'ภาพจาก AI ของจริงอาจต่าง' : photo.ai === 'improved' ? 'ปรับภาพด้วย AI' : null
  return (
    <span className={cn('relative block overflow-hidden rounded-xl bg-[#eef0ea]', small ? 'size-16 shrink-0' : 'aspect-[4/3] w-full', className)}>
      {/* eslint-disable-next-line @next/next/no-img-element -- already one small size, and the address needs the viewer's session */}
      <img src={`/api/menu-photos/${photo.id}`} alt={label ? `${name} (${label})` : name} loading="lazy" className="size-full object-cover" />
      {label && <span aria-hidden className={cn('absolute bottom-0 right-0 rounded-tl-lg bg-ink/75 text-white', small ? 'px-1 text-[0.625rem] leading-4' : 'px-2 py-0.5 text-label')}>{small ? 'AI' : label}</span>}
    </span>
  )
}
