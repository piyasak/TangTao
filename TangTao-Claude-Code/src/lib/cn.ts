import { type ClassValue, clsx } from 'clsx'
import { extendTailwindMerge } from 'tailwind-merge'
const twMerge = extendTailwindMerge({ extend: { theme: { text: ['label', 'body', 'heading', 'total'] } } })
export const cn = (...i: ClassValue[]) => twMerge(clsx(i))
