import {
  BufferGeometry, CanvasTexture, CircleGeometry, Color, CylinderGeometry, DirectionalLight, DoubleSide, Float32BufferAttribute, Group, HemisphereLight, IcosahedronGeometry, InstancedMesh, LatheGeometry,
  Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, PCFShadowMap, PerspectiveCamera, PlaneGeometry, PointLight, Scene, SphereGeometry, Sprite, SpriteMaterial, TorusGeometry, TorusKnotGeometry, Vector2, WebGLRenderer,
} from 'three'
import type { Section } from '@/domain/labels'
import { layTable, type TableState } from '@/domain/table'

export interface TableScene { update(s: TableState): void; turn(by: number): void; dispose(): void }
const TAU = Math.PI * 2
/** Same "random" every time, so a plate does not reshuffle when something else changes. */
const noise = (n: number) => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x) }
const solid = (color: string, roughness = 0.75, metalness = 0) => new MeshStandardMaterial({ color, roughness, metalness })
const lathe = (points: [number, number][], segments = 48) => new LatheGeometry(points.map(([x, y]) => new Vector2(x, y)), segments)

/** One wavy slice with a strip of fat, lying flat on x/z. */
function sliceGeometry(lean: string, fat: string) {
  const g = new PlaneGeometry(0.34, 0.15, 10, 4), p = g.attributes.position!, colors: number[] = [], [a, b] = [new Color(lean), new Color(fat)]
  for (let i = 0; i < p.count; i++) {
    const [x, y] = [p.getX(i), p.getY(i)]
    p.setXYZ(i, x, Math.sin(x * 26) * 0.018 + Math.abs(y) * 0.12, -y + Math.sin(x * 14) * 0.018)
    const c = Math.abs(y) < 0.03 || y > 0.06 ? b : a; colors.push(c.r, c.g, c.b)
  }
  g.setAttribute('color', new Float32BufferAttribute(colors, 3)); g.computeVertexNormals()
  return g
}

export function createTable(host: HTMLElement, calm: boolean): TableScene {
  const renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' }) // throws where 3D is not available
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = PCFShadowMap; renderer.shadowMap.autoUpdate = false
  const canvas = renderer.domElement
  canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:pan-y;cursor:grab' // sideways turns the table, up and down still scrolls the page
  canvas.setAttribute('aria-hidden', 'true')
  host.append(canvas)

  const scene = new Scene(), camera = new PerspectiveCamera(34, 1, 0.1, 60)
  scene.add(new HemisphereLight('#fff6e4', '#c9a27c', 1.9))
  const sun = new DirectionalLight('#fff1d6', 2.4); sun.position.set(4, 9, 3); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); sun.shadow.radius = 4
  Object.assign(sun.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: 1, far: 20 }); scene.add(sun)
  const glow = new PointLight('#ff7a2b', 1.4, 3); glow.position.set(0, 0.35, 0); scene.add(glow)

  const M = {
    wood: solid('#b9793f', 0.7), edge: solid('#8d5528', 0.8), clay: solid('#a4552f', 0.95), steel: solid('#c4c5bf', 0.32, 0.75), iron: solid('#6b6f68', 0.5, 0.5), white: solid('#fffaf0', 0.35), yolk: solid('#ffb41f', 0.45),
    broth: solid('#e0a04a', 0.18), spicy: solid('#a8431c', 0.2), leaf: solid('#3f8f4f', 0.8), dark: solid('#23694a', 0.8), stem: solid('#dff0cf', 0.8), mushroom: solid('#e9d9bf', 0.8), basket: solid('#d7b273', 0.95), chop: solid('#7b2f1c', 0.6),
    shrimp: solid('#f58a5d', 0.5), noodle: solid('#fbf3dc', 0.6), sauce: solid('#8f1f12', 0.25), drink: solid('#5b2b16', 0.15), cap: solid('#b93419', 0.5), ember: new MeshBasicMaterial({ color: '#ff8a34' }),
    meat: new MeshStandardMaterial({ vertexColors: true, side: DoubleSide, roughness: 0.6 }),
  }
  const G = {
    raw: sliceGeometry('#d9604f', '#ffe3d6'), pork: sliceGeometry('#ef7f78', '#ffe9df'), beef: sliceGeometry('#8f1a20', '#e59a86'), pale: sliceGeometry('#f3c3a2', '#fbe3cf'), done: sliceGeometry('#a85a30', '#f0c08d'), plate: lathe([[0, 0], [0.3, 0], [0.42, 0.06], [0.44, 0.07], [0.41, 0.08], [0.3, 0.03], [0, 0.03]]), dish: lathe([[0, 0], [0.17, 0], [0.26, 0.06], [0.24, 0.07], [0.16, 0.025], [0, 0.025]], 32),
    bowl: lathe([[0, 0], [0.13, 0], [0.24, 0.16], [0.27, 0.2], [0.25, 0.2], [0.12, 0.04], [0, 0.04]], 32), stick: new CylinderGeometry(0.012, 0.016, 0.72, 8), leaf: new IcosahedronGeometry(0.13, 1), ball: new SphereGeometry(0.1, 16, 12), stalk: new CylinderGeometry(0.03, 0.035, 0.14, 10),
    basket: lathe([[0, 0], [0.32, 0], [0.42, 0.18], [0.45, 0.2], [0.4, 0.2], [0.3, 0.04], [0, 0.04]], 24), shrimp: new TorusGeometry(0.075, 0.03, 10, 18, 4.2), noodle: new TorusKnotGeometry(0.08, 0.016, 90, 6, 5, 7), disc: new CircleGeometry(1, 40).rotateX(-Math.PI / 2), can: new CylinderGeometry(0.09, 0.09, 0.3, 20), neck: new CylinderGeometry(0.035, 0.08, 0.14, 16),
  }
  const mesh = (g: BufferGeometry, m: MeshStandardMaterial | MeshBasicMaterial, x = 0, y = 0, z = 0) => { const o = new Mesh(g, m); o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true; return o }
  const own: BufferGeometry[] = [] // geometry made for one piece only
  const made = <T extends BufferGeometry>(g: T) => { own.push(g); return g }

  const table = new Group(); scene.add(table)
  const top = new Group(); table.add(top)
  top.add(mesh(made(new CylinderGeometry(3.8, 3.8, 0.12, 72)), M.wood, 0, -0.06), mesh(made(new CylinderGeometry(3.72, 3.5, 0.2, 72)), M.edge, 0, -0.22))

  const slices = (count: number, ring: (i: number) => [number, number, number, number], cut = G.raw) => {
    const o = new InstancedMesh(cut, M.meat, count), d = new Object3D()
    for (let i = 0; i < count; i++) { const [x, y, z, r] = ring(i); d.position.set(x, y, z); d.rotation.set(0.12 * (noise(i) - 0.5), r, 0.25 * (noise(i + 9) - 0.5)); d.updateMatrix(); o.setMatrixAt(i, d.matrix) }
    o.castShadow = true; return o
  }
  const platter = (count: number) => {
    const g = new Group(); g.add(mesh(G.plate, M.white), slices(count, i => { const inner = i >= 12, n = inner ? count - 12 : Math.min(count, 12), a = (i / n) * TAU + (inner ? 0.3 : 0), r = inner ? 0.13 : 0.26; return [Math.cos(a) * r, inner ? 0.12 : 0.08, Math.sin(a) * r, -a] })); return g
  }
  const greens = (scale: number) => {
    const g = new Group()
    for (let i = 0; i < 9; i++) { const a = i * 2.4, r = 0.22 * Math.sqrt(i / 9), l = mesh(G.leaf, i % 3 ? M.leaf : M.dark, Math.cos(a) * r, 0.14 + noise(i) * 0.06, Math.sin(a) * r); l.scale.set(1.1, 0.6 + noise(i + 3) * 0.5, 0.9); l.rotation.set(noise(i), a, noise(i + 5)); g.add(l) }
    for (let i = 0; i < 3; i++) { const a = i * 2.1 + 0.6, top = mesh(G.ball, M.mushroom, Math.cos(a) * 0.2, 0.32, Math.sin(a) * 0.2); top.scale.set(0.75, 0.45, 0.75); g.add(top, mesh(G.stalk, M.stem, Math.cos(a) * 0.2, 0.25, Math.sin(a) * 0.2)) }
    g.scale.setScalar(scale); return g
  }
  const basket = () => { const g = new Group(); g.add(mesh(G.basket, M.basket), greens(1)); return g }
  const dish = (section: Section) => {
    const g = new Group()
    if (section === 'drink') { g.add(mesh(G.can, M.drink, 0, 0.15), mesh(G.neck, M.drink, 0, 0.37), mesh(G.stalk, M.cap, 0, 0.46)); g.children[2]!.scale.set(1.3, 0.35, 1.3); return g }
    if (section === 'sauce') { const b = mesh(G.bowl, M.white), s = mesh(G.disc, M.sauce, 0, 0.14); b.scale.setScalar(0.85); s.scale.setScalar(0.17); g.add(b, s); return g }
    g.add(mesh(G.dish, M.white))
    if (section === 'pork' || section === 'beef' || section === 'meat') g.add(slices(9, i => [Math.cos(i * 0.785) * 0.12, 0.06 + (i % 2) * 0.03, Math.sin(i * 0.785) * 0.12, -i * 0.785], section === 'meat' ? G.pale : G[section]))
    else if (section === 'seafood') for (let i = 0; i < 5; i++) { const s = mesh(G.shrimp, M.shrimp, Math.cos(i * 1.257) * 0.12, 0.07, Math.sin(i * 1.257) * 0.12); s.rotation.set(Math.PI / 2, 0, i * 1.257); g.add(s) }
    else if (section === 'noodle') { const n = mesh(G.noodle, M.noodle, 0, 0.1); n.rotation.x = Math.PI / 2; n.scale.set(1.2, 1.2, 0.9); g.add(n) }
    else if (section === 'vegetable') g.add(greens(0.52))
    else { const e = mesh(G.ball, M.white, 0, 0.06), y = mesh(G.ball, M.yolk, 0, 0.09); e.scale.set(1.7, 0.4, 1.5); y.scale.setScalar(0.62); g.add(e, y) }
    return g
  }
  const seat = () => {
    const g = new Group(), [a, b] = [mesh(G.stick, M.chop, 0.38, 0.02, 0), mesh(G.stick, M.chop, 0.44, 0.02, 0.01)]; a.rotation.x = b.rotation.x = Math.PI / 2; b.rotation.y = 0.05
    g.add(mesh(G.bowl, M.white), a, b); return g
  }
  /** หมูกระทะ gets its domed grill; ชาบู a steel pot; แจ่วฮ้อน a clay one. All on the same charcoal stove. */
  const stove = (category: string) => {
    const g = new Group()
    g.add(mesh(made(lathe([[0, 0], [0.62, 0], [0.7, 0.1], [0.92, 0.5], [0.98, 0.52], [0.98, 0.6], [0.86, 0.6], [0.6, 0.14], [0, 0.14]])), M.clay))
    for (let i = 0; i < 3; i++) { const a = i * (TAU / 3) + 0.5, hole = mesh(G.ball, M.ember, Math.cos(a) * 0.76, 0.24, Math.sin(a) * 0.76); hole.scale.set(1.2, 0.8, 1.2); hole.castShadow = false; g.add(hole) }
    const wet = (n: number, r: number, y: number) => { for (let i = 0; i < n; i++) { const a = i * (TAU / n) + 0.2; if (i % 4 === 3) { const w = mesh(G.ball, M.white, Math.cos(a) * r, y, Math.sin(a) * r), k = mesh(G.ball, M.yolk, Math.cos(a) * r, y + 0.03, Math.sin(a) * r); w.scale.set(1.2, 0.3, 1); k.scale.set(0.55, 0.45, 0.55); g.add(w, k) } else { const l = mesh(G.leaf, i % 2 ? M.leaf : M.dark, Math.cos(a) * r, y, Math.sin(a) * r); l.scale.set(1.1, 0.35, 0.7); l.rotation.y = -a; g.add(l) } } }
    const cooked = (n: number, at: (i: number) => [number, number, number, number, number]) => { for (let i = 0; i < n; i++) { const [x, y, z, r, tilt] = at(i), s = new Mesh(i % 3 ? G.done : G.raw, M.meat); s.position.set(x, y, z); s.rotation.order = 'YXZ'; s.rotation.set(0, r, tilt); s.castShadow = true; g.add(s) } }
    if (category === 'grill') {
      g.add(mesh(made(lathe([[0.7, 0.56], [1.05, 0.62], [1.22, 0.78], [1.26, 0.8], [1.2, 0.82], [1.02, 0.68], [0.7, 0.66]])), M.steel), mesh(made(lathe([[0.78, 0.68], [0.68, 0.84], [0.45, 1.02], [0.2, 1.12], [0, 1.14]])), M.iron))
      const broth = mesh(G.disc, M.broth, 0, 0.74); broth.scale.setScalar(1.12); g.add(broth); wet(11, 0.97, 0.76)
      cooked(3, i => [Math.cos(i * 2.09) * 0.2, 1.14, Math.sin(i * 2.09) * 0.2, -i * 2.09, -0.18]); cooked(8, i => { const a = i * (TAU / 8); return [Math.cos(a) * 0.5, 1.02, Math.sin(a) * 0.5, -a, -0.62] })
    } else {
      const clay = category === 'jaew'
      g.add(mesh(made(lathe([[0, 0.56], [0.75, 0.56], [1.02, 0.72], [1.06, 1.06], [1.12, 1.08], [1.1, 1.12], [0.99, 1.1], [0.95, 0.78], [0, 0.66]])), clay ? M.clay : M.steel))
      for (const x of [-1.16, 1.16]) { const h = mesh(made(new TorusGeometry(0.13, 0.035, 10, 20)), clay ? M.clay : M.steel, x, 0.98); h.rotation.x = Math.PI / 2; g.add(h) }
      const broth = mesh(G.disc, clay ? M.spicy : M.broth, 0, 1); broth.scale.setScalar(0.98); g.add(broth); wet(10, 0.72, 1.02); cooked(7, i => [Math.cos(i * 0.9) * 0.36, 1.03, Math.sin(i * 0.9) * 0.36, -i * 0.9, 0.05])
    }
    return g
  }
  const puff = document.createElement('canvas'); puff.width = puff.height = 64
  const pen = puff.getContext('2d')!, soft = pen.createRadialGradient(32, 32, 0, 32, 32, 32); soft.addColorStop(0, 'rgba(255,255,255,.9)'); soft.addColorStop(1, 'rgba(255,255,255,0)'); pen.fillStyle = soft; pen.fillRect(0, 0, 64, 64)
  const cloud = new CanvasTexture(puff)
  const steam = Array.from({ length: 8 }, () => { const o = new Sprite(new SpriteMaterial({ map: cloud, transparent: true, opacity: 0, depthWrite: false })); scene.add(o); return o })

  // Pieces keep their identity: a new one grows in, one that is taken away shrinks out, the others slide to make room.
  interface Piece { o: Object3D; x: number; z: number; r: number; size: number }
  const pieces = new Map<string, Piece>(), leaving: Object3D[] = []
  const put = (key: string, x: number, z: number, r: number, make: () => Object3D) => {
    const p = pieces.get(key)
    if (p) { Object.assign(p, { x, z, r }); return }
    const o = make(); o.position.set(x, 0, z); o.rotation.y = r; o.scale.setScalar(calm ? 1 : 0.001); table.add(o); pieces.set(key, { o, x, z, r, size: 1 })
  }
  let angle = 0.5, spin = 0, held = false, touched = calm, frame = 0, seen = true, last = 0, settle = 1
  const wake = () => { if (!frame && seen && !document.hidden) { last = performance.now(); frame = requestAnimationFrame(draw) } }
  function draw(now: number) {
    frame = 0
    const dt = Math.min((now - last) / 1000, 0.05), k = calm ? 1 : 1 - Math.exp(-dt * 9); last = now
    if (!held) { angle += spin * dt; spin *= Math.exp(-dt * 3); if (!touched) angle += dt * 0.12 }
    if (settle > 0) {
      top.scale.x = top.scale.z += (size - top.scale.x) * k; far = back * top.scale.x
      settle -= dt; renderer.shadowMap.needsUpdate = true
      for (const p of pieces.values()) { p.o.position.x += (p.x - p.o.position.x) * k; p.o.position.z += (p.z - p.o.position.z) * k; p.o.rotation.y += (p.r - p.o.rotation.y) * k; p.o.scale.setScalar(p.o.scale.x + (1 - p.o.scale.x) * k) }
      for (let i = leaving.length; i--;) { const o = leaving[i]!; o.scale.multiplyScalar(1 - k); if (o.scale.x < 0.02 || calm) { table.remove(o); o.traverse(c => { if (c instanceof InstancedMesh) c.dispose() }); leaving.splice(i, 1) } }
    }
    if (!calm) { const t = now / 1000; glow.intensity = 1.4 + Math.sin(t * 7) * 0.2 + Math.sin(t * 13) * 0.15; steam.forEach((o, i) => { const f = (t * 0.22 + i / 8) % 1; o.position.set(Math.cos(i * 2.4) * 0.45 + Math.sin(t + i) * 0.08, 1.15 + f * 1.1, Math.sin(i * 2.4) * 0.45); o.scale.setScalar(0.45 + f * 0.7); o.material.opacity = Math.sin(f * Math.PI) * 0.4 }) }
    camera.position.set(Math.sin(angle) * far * 0.72, far * 0.7, Math.cos(angle) * far * 0.72); camera.lookAt(0, -0.05, 0)
    renderer.render(scene, camera)
    if (!calm || settle > 0 || held || Math.abs(spin) > 0.01) wake()
  }
  let far = 11, back = 11, size = 1
  const fit = () => { const { clientWidth: w, clientHeight: h } = host; if (!w || !h) return; camera.aspect = w / h; back = 11.6 * Math.max(1, 1.2 / (w / h)); camera.updateProjectionMatrix(); renderer.setSize(w, h, false); settle = Math.max(settle, 0.1); wake() }
  const resize = new ResizeObserver(fit); resize.observe(host)
  const view = new IntersectionObserver(e => { seen = e[0]!.isIntersecting; wake() }); view.observe(host)
  let x0 = 0
  const down = (e: PointerEvent) => { held = touched = true; x0 = e.clientX; spin = 0; canvas.setPointerCapture(e.pointerId); wake() }
  const move = (e: PointerEvent) => { if (!held) return; const d = -(e.clientX - x0) / 140; x0 = e.clientX; angle += d; spin = d * 30; wake() }
  const up = () => { held = false; if (calm) spin = 0; wake() }
  canvas.addEventListener('pointerdown', down); canvas.addEventListener('pointermove', move); canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up); document.addEventListener('visibilitychange', wake)

  return {
    turn(by) { touched = true; if (calm) { angle += by; } else spin = by * 3; wake() },
    update(s) {
      const t = layTable(s), before = new Set(pieces.keys()), [edge, seats, mains, sides] = s.people > 6 ? [1, 3.25, 2.45, 1.68] : [0.89, 2.93, 2.26, 1.57], want = (key: string, ...a: [number, number, number, () => Object3D]) => { before.delete(key); put(key, ...a) }
      size = edge
      want(`stove:${s.category}`, 0, 0, 0, () => stove(s.category))
      for (let i = 0; i < s.people; i++) { const a = (i / s.people) * TAU; want(`seat:${i}`, Math.sin(a) * seats, Math.cos(a) * seats, a, seat) }
      const big = [...t.platters.map((n, i) => [`meat:${i}:${n}`, () => platter(n)] as const), ...Array.from({ length: t.baskets }, (_, i) => [`greens:${i}`, basket] as const)]
      big.forEach(([key, make], i) => { const a = (i / big.length) * TAU + 0.35; want(key, Math.sin(a) * mains, Math.cos(a) * mains, a, make) })
      t.dishes.forEach((d, i) => { const a = (i / Math.max(t.dishes.length, 6)) * TAU + 0.1; want(`dish:${d.key}`, Math.sin(a) * sides, Math.cos(a) * sides, a, () => dish(d.section)) })
      for (const key of before) { leaving.push(pieces.get(key)!.o); pieces.delete(key) }
      settle = 1.2; wake()
    },
    dispose() {
      cancelAnimationFrame(frame); seen = false; resize.disconnect(); view.disconnect(); document.removeEventListener('visibilitychange', wake)
      scene.traverse(o => { if (o instanceof InstancedMesh) o.dispose() }); [...own, ...Object.values(G)].forEach(g => g.dispose()); Object.values(M).forEach(m => m.dispose()); steam.forEach(o => o.material.dispose()); cloud.dispose()
      renderer.dispose(); renderer.forceContextLoss(); canvas.remove()
    },
  }
}
