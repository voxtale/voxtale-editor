// Hand-drawn lines for the `rough` stroke style (the sketch look): an SVG path
// is flattened to points, then drawn again as a smooth line through points
// nudged by a seeded random wobble. The seed comes from the path itself, so an
// element wobbles the same way on every frame: nothing jitters. Also hachure
// and scribble fills: slanted pen strokes over a box, clipped to its shape.
// Pure: no React, no Remotion, so tests and the agent can call it.

export type Pt = [number, number];
/** One run of the pen: its points, and whether it closes on itself. */
export interface Run {pts: Pt[]; closed: boolean}

/** FNV-1a: a stable 32-bit seed from a string. */
export function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193);}
  return h >>> 0;
}

/** Numbers in [0,1) from a seed (mulberry32): the same seed gives the same run. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const dist = (a: Pt, b: Pt) => Math.hypot(b[0] - a[0], b[1] - a[1]);

function cubic(p0: Pt, p1: Pt, p2: Pt, p3: Pt, out: Pt[]) {
  const n = Math.max(4, Math.min(32, Math.ceil((dist(p0, p1) + dist(p1, p2) + dist(p2, p3)) / 10)));
  for (let i = 1; i <= n; i++) {
    const t = i / n, u = 1 - t;
    out.push([u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
      u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1]]);
  }
}

/** SVG arc (endpoint form) to points, per the SVG spec's centre conversion. */
function arc(p0: Pt, rx: number, ry: number, rot: number, large: boolean, sweep: boolean, p1: Pt, out: Pt[]) {
  if (dist(p0, p1) < 1e-9) return;
  rx = Math.abs(rx); ry = Math.abs(ry);
  if (!rx || !ry) {out.push(p1); return;}
  const phi = (rot * Math.PI) / 180, cos = Math.cos(phi), sin = Math.sin(phi);
  const dx = (p0[0] - p1[0]) / 2, dy = (p0[1] - p1[1]) / 2;
  const x1 = cos * dx + sin * dy, y1 = -sin * dx + cos * dy;
  const lam = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
  if (lam > 1) {rx *= Math.sqrt(lam); ry *= Math.sqrt(lam);}
  const num = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1;
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, num / (rx * rx * y1 * y1 + ry * ry * x1 * x1)));
  const cx1 = (k * rx * y1) / ry, cy1 = (-k * ry * x1) / rx;
  const cx = cos * cx1 - sin * cy1 + (p0[0] + p1[0]) / 2, cy = sin * cx1 + cos * cy1 + (p0[1] + p1[1]) / 2;
  const ang = (ux: number, uy: number, vx: number, vy: number) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  const t0 = ang(1, 0, (x1 - cx1) / rx, (y1 - cy1) / ry);
  let dt = ang((x1 - cx1) / rx, (y1 - cy1) / ry, (-x1 - cx1) / rx, (-y1 - cy1) / ry);
  if (!sweep && dt > 0) dt -= 2 * Math.PI;
  if (sweep && dt < 0) dt += 2 * Math.PI;
  const n = Math.max(4, Math.min(48, Math.ceil((Math.abs(dt) * Math.max(rx, ry)) / 8)));
  for (let i = 1; i <= n; i++) {
    const t = t0 + (dt * i) / n, ex = rx * Math.cos(t), ey = ry * Math.sin(t);
    out.push([cos * ex - sin * ey + cx, sin * ex + cos * ey + cy]);
  }
}

/** An SVG path's runs as points (M L H V C S Q T A Z, absolute or relative). */
export function flatten(d: string): Run[] {
  const toks = d.match(/[MmLlHhVvCcSsQqTtAaZz]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/g) ?? [];
  const runs: Run[] = [];
  let i = 0, cmd = '', cur: Pt = [0, 0], start: Pt = [0, 0], ctrl: Pt | undefined, run: Run | undefined;
  const num = () => Number(toks[i++]);
  const isNum = () => i < toks.length && !/^[A-Za-z]$/.test(toks[i]!);
  const begin = (p: Pt) => {run = {pts: [p], closed: false}; runs.push(run);};
  const pts = () => {if (!run) begin(cur); return run!.pts;};
  while (i < toks.length) {
    if (/^[A-Za-z]$/.test(toks[i]!)) cmd = toks[i++]!;
    else if (!cmd) {i++; continue;}
    const rel = cmd === cmd.toLowerCase(), C = cmd.toUpperCase();
    const at = (x: number, y: number): Pt => (rel ? [cur[0] + x, cur[1] + y] : [x, y]);
    if (C === 'Z') {
      if (run) {run.closed = true; run = undefined;}
      cur = start; ctrl = undefined;
      continue;
    }
    if (!isNum()) {i++; continue;}
    switch (C) {
      case 'M': {cur = at(num(), num()); start = cur; begin(cur); cmd = rel ? 'l' : 'L'; ctrl = undefined; break;}
      case 'L': {cur = at(num(), num()); pts().push(cur); ctrl = undefined; break;}
      case 'H': {const x = num(); cur = [rel ? cur[0] + x : x, cur[1]]; pts().push(cur); ctrl = undefined; break;}
      case 'V': {const y = num(); cur = [cur[0], rel ? cur[1] + y : y]; pts().push(cur); ctrl = undefined; break;}
      case 'C': case 'S': {
        const c1: Pt = C === 'C' ? at(num(), num()) : ctrl ? [2 * cur[0] - ctrl[0], 2 * cur[1] - ctrl[1]] : cur;
        const c2 = at(num(), num()), p = at(num(), num());
        cubic(cur, c1, c2, p, pts()); ctrl = c2; cur = p; break;
      }
      case 'Q': case 'T': {
        const q: Pt = C === 'Q' ? at(num(), num()) : ctrl ? [2 * cur[0] - ctrl[0], 2 * cur[1] - ctrl[1]] : cur;
        const p = at(num(), num());
        cubic(cur, [cur[0] + (2 / 3) * (q[0] - cur[0]), cur[1] + (2 / 3) * (q[1] - cur[1])], [p[0] + (2 / 3) * (q[0] - p[0]), p[1] + (2 / 3) * (q[1] - p[1])], p, pts());
        ctrl = q; cur = p; break;
      }
      case 'A': {
        const rx = num(), ry = num(), rot = num(), large = num() !== 0, sweep = num() !== 0, p = at(num(), num());
        arc(cur, rx, ry, rot, large, sweep, p, pts()); cur = p; ctrl = undefined; break;
      }
      default: i++;
    }
  }
  return runs.filter(r => r.pts.length > 1);
}

/** Points kept where the line turns hard (corners), with even steps of about `step` px between them. */
function resample(r: Run, step: number): Pt[] {
  const p = r.closed && dist(r.pts[0]!, r.pts.at(-1)!) > 0.5 ? [...r.pts, r.pts[0]!] : r.pts;
  const corner = (k: number) => {
    if (k === 0 || k === p.length - 1) return true;
    const a = p[k - 1]!, b = p[k]!, c = p[k + 1]!;
    const u = Math.atan2(b[1] - a[1], b[0] - a[0]), v = Math.atan2(c[1] - b[1], c[0] - b[0]);
    let t = Math.abs(v - u); if (t > Math.PI) t = 2 * Math.PI - t;
    return t > 0.6;
  };
  const out: Pt[] = [p[0]!];
  let k = 0;
  while (k < p.length - 1) {
    let j = k + 1;
    while (j < p.length - 1 && !corner(j)) j++;
    // Even steps along k..j.
    const seg = p.slice(k, j + 1), lens = seg.slice(1).map((q, n) => dist(seg[n]!, q)), total = lens.reduce((s, x) => s + x, 0);
    const n = Math.max(1, Math.round(total / step));
    for (let m = 1; m <= n; m++) {
      let want = (total * m) / n, s = 0;
      while (s < lens.length - 1 && want > lens[s]!) {want -= lens[s]!; s++;}
      const a = seg[s]!, b = seg[s + 1]!, f = lens[s]! ? Math.min(1, want / lens[s]!) : 1;
      out.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
    }
    k = j;
  }
  return out;
}

const r2 = (v: number) => Math.round(v * 100) / 100;
/** A smooth line through points (Catmull-Rom as cubic Béziers). */
function smooth(p: Pt[]): string {
  let s = `M${r2(p[0]![0])} ${r2(p[0]![1])}`;
  for (let i = 0; i < p.length - 1; i++) {
    const a = p[Math.max(0, i - 1)]!, b = p[i]!, c = p[i + 1]!, e = p[Math.min(p.length - 1, i + 2)]!;
    s += `C${r2(b[0] + (c[0] - a[0]) / 6)} ${r2(b[1] + (c[1] - a[1]) / 6)} ${r2(c[0] - (e[0] - b[0]) / 6)} ${r2(c[1] - (e[1] - b[1]) / 6)} ${r2(c[0])} ${r2(c[1])}`;
  }
  return s;
}

/**
 * The path redrawn by hand: `passes` wobbly strokes (two by default, each its
 * own wobble), `amp` px at most off the line. Same path and seed, same result.
 * A closed shape's pen overshoots its start a little and does not quite meet it.
 */
export function roughPaths(d: string, {seed = 0, amp = 2.4, passes = 2}: {seed?: number; amp?: number; passes?: number} = {}): string[] {
  const runs = flatten(d), out: string[] = [];
  for (let pass = 0; pass < passes; pass++) {
    const rnd = seeded(hash(d) ^ Math.imul(seed + 1, 0x9e3779b1) ^ Math.imul(pass + 1, 0x85ebca6b));
    out.push(runs.map(r => {
      const len = r.pts.slice(1).reduce((s, q, n) => s + dist(r.pts[n]!, q), 0);
      // A small shape keeps its bumps: the step never passes a third of its narrow side.
      const xs = r.pts.map(q => q[0]), ys = r.pts.map(q => q[1]);
      const side = Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) || Infinity;
      const step = Math.max(8, Math.min(60, len / 5, Math.max(10, side / 3)));
      const pts = resample(r, step);
      // Short strokes wobble less, so a tick or an arrow head keeps its shape.
      const a = amp * Math.min(1, len / 90);
      const moved = pts.map(([x, y]) => [x + (rnd() - 0.5) * 2 * a, y + (rnd() - 0.5) * 2 * a] as Pt);
      if (r.closed && pts.length > 2) {
        const f = pts[1]!, s0 = pts[0]!, k = Math.min(1, (0.08 + 0.12 * rnd()) * step / Math.max(1, dist(s0, f)));
        moved.push([s0[0] + (f[0] - s0[0]) * k + (rnd() - 0.5) * a, s0[1] + (f[1] - s0[1]) * k + (rnd() - 0.5) * a]);
      }
      return smooth(moved);
    }).join(''));
  }
  return out;
}

/** The box a path's points take. */
export function bounds(d: string): {x: number; y: number; w: number; h: number} {
  const all = flatten(d).flatMap(r => r.pts);
  if (!all.length) return {x: 0, y: 0, w: 0, h: 0};
  const xs = all.map(p => p[0]), ys = all.map(p => p[1]);
  const x = Math.min(...xs), y = Math.min(...ys);
  return {x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y};
}

/**
 * Pen strokes across a box at `angle` degrees, `gap` px apart, to clip to the
 * shape: hachure gives separate strokes, scribble joins them into one zigzag.
 */
export function hatchPath(box: {x: number; y: number; w: number; h: number}, {gap = 14, angle = -41, kind = 'hachure', seed = 0}: {gap?: number; angle?: number; kind?: 'hachure' | 'scribble'; seed?: number} = {}): string {
  const t = (angle * Math.PI) / 180, ux = Math.cos(t), uy = Math.sin(t), nx = -uy, ny = ux;
  const cx = box.x + box.w / 2, cy = box.y + box.h / 2, R = Math.hypot(box.w, box.h) / 2 + gap;
  const rnd = seeded(hash(`${r2(box.x)},${r2(box.y)},${r2(box.w)},${r2(box.h)},${kind}`) ^ seed);
  const lines: [Pt, Pt][] = [];
  for (let o = -R + gap / 2; o <= R; o += gap) {
    const j = (rnd() - 0.5) * gap * 0.3, px = cx + nx * (o + j), py = cy + ny * (o + j);
    // Only the part of the line inside the box's circle; the clip trims the rest.
    const half = Math.sqrt(Math.max(0, R * R - o * o));
    if (half < 1) continue;
    lines.push([[px - ux * half, py - uy * half], [px + ux * half, py + uy * half]]);
  }
  const f = (p: Pt) => `${r2(p[0])} ${r2(p[1])}`;
  if (kind === 'scribble') return lines.map(([a, b], i) => (i === 0 ? `M${f(a)}L${f(b)}` : i % 2 ? `L${f(b)}L${f(a)}` : `L${f(a)}L${f(b)}`)).join('');
  return lines.map(([a, b]) => `M${f(a)}L${f(b)}`).join('');
}
