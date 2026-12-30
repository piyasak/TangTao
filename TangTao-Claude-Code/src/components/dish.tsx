import { cn } from '@/lib/cn'

const Steam = ({ x = 0, y = 0 }: { x?: number; y?: number }) => <path transform={`translate(${x} ${y})`} d="M70 30q-10-9 0-18M100 24q-11-10 0-20M130 30q-10-9 0-18" stroke="white" strokeWidth="5" fill="none" strokeLinecap="round" />
const Pork = ({ x, y, r = 0, cooked }: { x: number; y: number; r?: number; cooked?: boolean }) => <g transform={`translate(${x} ${y}) rotate(${r})`}><path d="M-15-5Q-8-10 0-6T15-6Q18 1 14 6 6 9-1 6T-14 7Q-19 1-15-5Z" fill={cooked ? '#c26a3d' : '#f09a86'} /><path d="M-13-1Q-6-5 0-1T13-1" stroke={cooked ? '#f1c08f' : '#fff0e6'} strokeWidth="3" fill="none" strokeLinecap="round" /></g>
const Leaf = ({ x, y, r = 0 }: { x: number; y: number; r?: number }) => <g transform={`translate(${x} ${y}) rotate(${r})`}><ellipse rx="13" ry="7" fill="#2f7d5b" /><path d="M-10 0H10" stroke="#bfe3c8" strokeWidth="2" /></g>
const Egg = ({ x, y }: { x: number; y: number }) => <g transform={`translate(${x} ${y})`}><ellipse rx="13" ry="7.5" fill="white" /><ellipse cx="1" cy="-1" rx="6" ry="4" fill="#ffbc27" /></g>

/** หมูกระทะ: a domed grill with a ring of broth, over a charcoal stove. */
export function Grill({ className }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 200 180" className={className}>
      <circle cx="100" cy="92" r="86" fill="#ffda77" /><Steam />
      <path d="M48 104h104l-12 60q-40 12-80 0Z" fill="#8a4a2c" /><path d="M48 104h104l-3 14H51Z" fill="#6e3820" /><path d="M78 164v-12q22-22 44 0v12q-22 5-44 0Z" fill="#252923" /><path d="M86 163q-1-11 6-15 0 6 5 4 1-8 7-10 0 8 6 9 6 4 4 12-14 3-28 0Z" fill="#ff8a2b" />
      <ellipse cx="100" cy="98" rx="84" ry="30" fill="#4b4f47" /><ellipse cx="100" cy="93" rx="84" ry="30" fill="#c9c6b8" /><ellipse cx="100" cy="93" rx="75" ry="25" fill="#e8a13d" />
      <Leaf x={38} y={96} r={-20} /><Leaf x={56} y={108} r={15} /><Egg x={101} y={112} /><Leaf x={146} y={107} r={-18} /><Leaf x={163} y={94} r={25} />
      <path d="M50 93C54 38 146 38 150 93A50 14 0 0 1 50 93Z" fill="#7f8378" /><path d="M62 86C70 48 100 46 112 47" stroke="#a9ac9f" strokeWidth="4" fill="none" strokeLinecap="round" />
      <Pork x={100} y={57} r={-4} cooked /><Pork x={74} y={74} r={-24} /><Pork x={124} y={72} r={20} /><Pork x={99} y={82} r={3} cooked /><Pork x={132} y={92} r={14} />
    </svg>
  )
}
/** ชาบู in a steel pot, แจ่วฮ้อน in a clay one. */
function Pot({ clay, className }: { clay?: boolean; className?: string }) {
  const [body, rim, broth] = clay ? ['#8a4a2c', '#a75d39', '#b5521f'] : ['#4b4f47', '#c9c6b8', '#e8a13d']
  return (
    <svg aria-hidden viewBox="0 0 200 180" className={className}>
      <circle cx="100" cy="92" r="86" fill="#ffda77" /><Steam y={14} />
      <path d="M26 86h-12v16h16M174 86h12v16h-16" stroke={rim} strokeWidth="8" fill="none" strokeLinejoin="round" />
      <path d="M26 84h148q0 70-38 76H64Q26 154 26 84Z" fill={body} /><ellipse cx="100" cy="84" rx="76" ry="28" fill={rim} /><ellipse cx="100" cy="84" rx="66" ry="22" fill={broth} />
      <Leaf x={56} y={80} r={-15} /><Leaf x={72} y={92} r={20} /><Pork x={98} y={74} r={-6} cooked={clay} /><Pork x={122} y={92} r={8} cooked={clay} />{clay ? <Leaf x={96} y={97} r={-8} /> : <Egg x={96} y={97} />}<Leaf x={143} y={78} r={25} />
    </svg>
  )
}
/** Stands in for a missing photo and says what kind of food it is, never what the plate looks like. */
export function DishArt({ category, className }: { category: string; className?: string }) {
  return <span className={cn('grid place-items-center rounded-xl bg-yolk-soft', className)}>{category === 'grill' ? <Grill className="w-[88%]" /> : <Pot clay={category === 'jaew'} className="w-[88%]" />}</span>
}
