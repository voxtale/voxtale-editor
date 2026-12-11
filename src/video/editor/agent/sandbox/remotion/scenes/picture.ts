// Pictures on a board: freeform paths placed in a box, a few optional icons,
// and the light motion an element can carry once drawn (a slide, a turn, a
// sway, a bob, a pulse, a wiggle, a blink, rising bubbles, a gesture). Every
// function here is pure and a function of time only, so a frame renders the
// same every time: nothing jitters. No React, no Remotion: tests call it.

import {hash, seeded, type Pt} from './rough';

const NUM = /[MmLlHhVvCcSsQqTtAaZz]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/g;
const r2 = (v: number) => Math.round(v * 100) / 100;

/**
 * An SVG path drawn in a 100 × 100 box, moved into the box at x, y, w × h (px).
 * Relative commands become absolute; H and V become L; arc radii scale with
 * the box (an unrotated arc stays exact).
 */
export function mapPath(d: string, x: number, y: number, w: number, h: number): string {
  const sx = w / 100, sy = h / 100, X = (v: number) => r2(x + v * sx), Y = (v: number) => r2(y + v * sy);
  const toks = d.match(NUM) ?? [];
  let i = 0, cmd = '', cx = 0, cy = 0, startX = 0, startY = 0;
  const out: string[] = [];
  const num = () => Number(toks[i++]);
  const isNum = () => i < toks.length && !/^[A-Za-z]$/.test(toks[i]!);
  while (i < toks.length) {
    if (/^[A-Za-z]$/.test(toks[i]!)) cmd = toks[i++]!;
    else if (!cmd) {i++; continue;}
    const rel = cmd === cmd.toLowerCase(), C = cmd.toUpperCase();
    if (C === 'Z') {out.push('Z'); cx = startX; cy = startY; continue;}
    if (!isNum()) {i++; continue;}
    const pt = (): [number, number] => {const a = num(), b = num(); return rel ? [cx + a, cy + b] : [a, b];};
    switch (C) {
      case 'M': {[cx, cy] = pt(); startX = cx; startY = cy; out.push(`M${X(cx)} ${Y(cy)}`); cmd = rel ? 'l' : 'L'; break;}
      case 'L': case 'T': {[cx, cy] = pt(); out.push(`${C}${X(cx)} ${Y(cy)}`); break;}
      case 'H': {const v = num(); cx = rel ? cx + v : v; out.push(`L${X(cx)} ${Y(cy)}`); break;}
      case 'V': {const v = num(); cy = rel ? cy + v : v; out.push(`L${X(cx)} ${Y(cy)}`); break;}
      case 'C': {const a = pt(), b = pt(), p = pt(); [cx, cy] = p; out.push(`C${X(a[0])} ${Y(a[1])} ${X(b[0])} ${Y(b[1])} ${X(p[0])} ${Y(p[1])}`); break;}
      case 'S': case 'Q': {const a = pt(), p = pt(); [cx, cy] = p; out.push(`${C}${X(a[0])} ${Y(a[1])} ${X(p[0])} ${Y(p[1])}`); break;}
      case 'A': {
        const rx = num(), ry = num(), rot = num(), large = num(), sweep = num();
        [cx, cy] = pt();
        out.push(`A${r2(rx * sx)} ${r2(ry * sy)} ${rot} ${large} ${sweep} ${X(cx)} ${Y(cy)}`); break;
      }
      default: i++;
    }
  }
  return out.join('');
}

/** A line through points (px): straight segments, or smooth (Catmull-Rom) with `curve`; `closed` joins the end to the start. */
export function pointsPath(pts: Pt[], {curve = false, closed = false}: {curve?: boolean; closed?: boolean} = {}): string {
  if (pts.length < 2) return '';
  const f = (p: Pt) => `${r2(p[0])} ${r2(p[1])}`;
  if (!curve) return `M${pts.map(f).join('L')}${closed ? 'Z' : ''}`;
  const p = closed ? [...pts, pts[0]!] : pts, n = p.length;
  const at = (k: number) => (closed ? p[((k % (n - 1)) + (n - 1)) % (n - 1)]! : p[Math.max(0, Math.min(n - 1, k))]!);
  let s = `M${f(p[0]!)}`;
  for (let i = 0; i < n - 1; i++) {
    const a = at(i - 1), b = p[i]!, c = p[i + 1]!, e = at(i + 2);
    s += `C${r2(b[0] + (c[0] - a[0]) / 6)} ${r2(b[1] + (c[1] - a[1]) / 6)} ${r2(c[0] - (e[0] - b[0]) / 6)} ${r2(c[1] - (e[1] - b[1]) / 6)} ${f(c)}`;
  }
  return closed ? `${s}Z` : s;
}

/** A toothed wheel in the 100 box. */
function gear(teeth = 8): string {
  const pts: string[] = [];
  for (let k = 0; k < teeth; k++) {
    const a = (k / teeth) * Math.PI * 2, s = (Math.PI * 2) / teeth;
    for (const [da, r] of [[-0.3, 34], [-0.17, 44], [0.17, 44], [0.3, 34]] as const) {
      const t = a + da * s;
      pts.push(`${r2(50 + Math.cos(t) * r)} ${r2(50 + Math.sin(t) * r)}`);
    }
  }
  return `M${pts.join('L')}ZM50 36A14 14 0 1 1 49.99 36Z`;
}

/**
 * A small set of helpers, drawn in a 100 × 100 box. Optional: most pictures
 * are composed from paths, circles and groups; these save time on common ones.
 */
export const ICONS = {
  gear: gear(),
  flask: 'M38 8H62M43 8V38L18 82Q14 92 26 92H74Q86 92 82 82L57 38V8M27 66H73',
  bulb: 'M50 8C30 8 20 24 22 38C24 52 36 58 36 70H64C64 58 76 52 78 38C80 24 70 8 50 8ZM38 78H62M40 86H60M45 93H55',
  cloud: 'M28 76H74C88 76 95 64 91 53C88 44 79 41 72 43C70 29 58 23 48 25C38 27 32 35 32 43C22 42 12 49 13 60C14 70 20 76 28 76Z',
  database: 'M16 22A34 10 0 1 0 84 22A34 10 0 1 0 16 22ZM16 22V78A34 10 0 0 0 84 78V22M16 50A34 10 0 0 0 84 50',
  server: 'M16 12H84V40H16ZM16 46H84V74H16ZM28 26H30M28 60H30M42 26H70M42 60H70M50 74V86M30 88H70',
  clock: 'M50 10A40 40 0 1 1 49.99 10ZM50 24V50L67 60',
  magnifier: 'M40 12A28 28 0 1 1 39.99 12ZM60 60L88 88',
  chart: 'M12 88H92M12 88V10M24 72L42 52L58 62L86 26M74 26H86V38',
  warning: 'M50 10L92 86H8ZM50 36V60M50 70V74',
} as const;
export type IconName = keyof typeof ICONS;
export const ICON_NAMES = Object.keys(ICONS) as IconName[];

/** Arm directions (degrees: 0 down, 90 toward the right, 180 up) per pose. */
export const POSES = {
  stand: [-22, 22], wave: [-22, 130], point: [-22, 90], work: [62, 78], cheer: [-140, 140],
} as const;
export type Pose = keyof typeof POSES | 'bust';
export const POSE_NAMES = ['bust', ...Object.keys(POSES)] as Pose[];

/**
 * A stick figure `size` px tall centred on x, y: its parts as paths. `flip` faces it left.
 * A gesture turns the arms about `shoulder` by a transform, so their paths (and their
 * hand-drawn wobble) stay the same from frame to frame.
 */
export function stickFigure(x: number, y: number, size: number, pose: Exclude<Pose, 'bust'>, flip = false) {
  const s = size, sh: Pt = [x, y - s * 0.2], f = flip ? -1 : 1;
  const [la, ra] = POSES[pose];
  const arm = (deg: number) => {
    const t = (deg * Math.PI) / 180, L = s * 0.3;
    const el: Pt = [sh[0] + Math.sin(t) * L * 0.5 * f, sh[1] + Math.cos(t) * L * 0.5];
    const t2 = t + (pose === 'work' ? 0.5 : 0);
    return `M${r2(sh[0])} ${r2(sh[1])}L${r2(el[0])} ${r2(el[1])}L${r2(el[0] + Math.sin(t2) * L * 0.5 * f)} ${r2(el[1] + Math.cos(t2) * L * 0.5)}`;
  };
  const r = s * 0.1, hy = y - s * 0.38;
  return {
    head: `M${r2(x)} ${r2(hy - r)}A${r2(r)} ${r2(r)} 0 1 1 ${r2(x - 0.01)} ${r2(hy - r)}`,
    body: `M${r2(x)} ${r2(hy + r)}L${r2(x)} ${r2(y + s * 0.12)}`,
    legs: `M${r2(x - s * 0.13)} ${r2(y + s * 0.5)}L${r2(x)} ${r2(y + s * 0.12)}L${r2(x + s * 0.13)} ${r2(y + s * 0.5)}`,
    left: arm(la), right: arm(ra), shoulder: sh,
    /** How each arm follows a gesture swing (the raised arm; both, out of step, at work). */
    follow: pose === 'work' ? [0.6 * f, f] as const : [0, f] as const,
  };
}

export const MOTIONS = ['slide', 'spin', 'sway', 'bob', 'pulse', 'wiggle', 'blink', 'bubble', 'gesture'] as const;
export type MotionType = (typeof MOTIONS)[number];
export interface Motion {type: MotionType; every?: number; amount?: number; dx?: number; dy?: number; delay?: number; times?: number}

/** Seconds per cycle when `every` is not set. */
export const MOTION_EVERY: Record<MotionType, number> = {slide: 2.4, spin: 4, sway: 1.6, bob: 1.8, pulse: 1.4, wiggle: 0.9, blink: 1, bubble: 1.5, gesture: 1.2};
/** Size per type when `amount` is not set: degrees (sway, wiggle, gesture), turns per cycle (spin), share of the frame height (bob), scale (pulse). Kept small: motion supports the speech, never competes with it. */
export const MOTION_AMOUNT: Record<MotionType, number> = {slide: 1, spin: 1, sway: 8, bob: 0.008, pulse: 0.06, wiggle: 3, blink: 0.25, bubble: 3, gesture: 28};

/** What a motion does at `t` seconds after it starts (t < 0: not started). Offsets in px; `dx`, `dy` already px. */
export interface MotionFrame {x: number; y: number; rotate: number; scale: number; opacity: number; swing: number; bubbles: {u: number; side: number}[]}
const REST: MotionFrame = {x: 0, y: 0, rotate: 0, scale: 1, opacity: 1, swing: 0, bubbles: []};

export function motionAt(m: Motion, t: number, H: number, seed = 0): MotionFrame {
  const every = Math.max(0.2, m.every ?? MOTION_EVERY[m.type]), amt = m.amount ?? MOTION_AMOUNT[m.type];
  const u0 = t - (m.delay ?? 0);
  // A looping slide shows from its own start (stagger `delay` for a stream); a counted one waits at its start.
  if (u0 < 0) return m.type === 'slide' && !m.times ? {...REST, opacity: 0} : REST;
  const end = m.times ? m.times * every : Infinity, u = Math.min(u0, end), done = u0 >= end;
  // Swings ease in over 0.4 s, so nothing snaps into motion.
  const k = Math.min(1, u / 0.4), wave = Math.sin((2 * Math.PI * u) / every);
  switch (m.type) {
    case 'slide': {
      const c = done ? 1 : (u / every) % 1, ease = c * c * (3 - 2 * c) * 0.35 + c * 0.65;
      const fade = m.times ? 1 : Math.min(1, c / 0.12, (1 - c) / 0.12);
      return {...REST, x: (m.dx ?? 0) * ease, y: (m.dy ?? 0) * ease, opacity: Math.max(0, fade)};
    }
    case 'spin': return {...REST, rotate: (360 * amt * u) / every};
    case 'sway': return {...REST, rotate: amt * wave * k};
    case 'gesture': return {...REST, swing: amt * wave * k};
    case 'bob': return {...REST, y: -amt * H * (0.5 - 0.5 * Math.cos((2 * Math.PI * u) / every))};
    case 'pulse': return {...REST, scale: 1 + amt * (0.5 - 0.5 * Math.cos((2 * Math.PI * u) / every))};
    case 'wiggle': {
      const ph = seeded(hash(`w${seed}`))() * Math.PI * 2;
      return {...REST, rotate: (amt * k * (Math.sin((2 * Math.PI * u) / every) + 0.6 * Math.sin((2 * Math.PI * 1.83 * u) / every + ph))) / 1.6};
    }
    case 'blink': return {...REST, opacity: done || Math.floor((2 * u) / every) % 2 === 0 ? 1 : amt};
    case 'bubble': {
      // `amount` bubbles in flight, evenly out of step; each rises once per cycle and fades as it goes.
      const n = Math.max(1, Math.round(amt)), rnd = seeded(hash(`b${seed}`));
      const sides = Array.from({length: n}, () => rnd() * 2 - 1);
      return {...REST, bubbles: done ? [] : sides.map((side, j) => ({u: ((u / every) + j / n) % 1, side}))};
    }
  }
}
