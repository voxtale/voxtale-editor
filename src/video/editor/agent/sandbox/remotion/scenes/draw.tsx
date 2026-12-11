// Drawn diagram kit for scenes: import from './draw'. A <DrawBoard> holds the
// tokens (a preset or a style's drawing block); every element inside it starts
// at its own second (`at`) and draws on in the board's motion: trace (lines
// drawn by their dash offset, text typed), pop, drop (paper settling) or type.
// Nothing exits; the whole board fades at the end. Coordinates are design px
// (short side 1080).
import {createContext, useContext, useId, useMemo, type ReactNode} from 'react';
import {interpolate, random, spring, useCurrentFrame, useVideoConfig} from 'remotion';
import {curves, clamp, fontFamily, textWidth} from './kit';
import {bounds, hatchPath, roughPaths} from './rough';
import {followAt, ICONS, mapPath, motionAt, stickFigure, trackPoint, type Follow, type IconName, type Motion, type MotionFrame, type Pose, type Track} from './picture';
import {PRESETS, readableOn, resolveDrawing, toneColor, type Drawing, type DrawingOverrides, type DrawPreset, type Tone} from './drawing';

export {PRESETS, PRESET_NAMES, resolveDrawing, type Drawing, type DrawingOverrides, type DrawPreset, type Tone} from './drawing';
export {followAt, gearDepth, gearPath, gearPitch, gearRatio, ICONS, ICON_NAMES, meshGear, MOTIONS, POSE_NAMES, mapPath, motionAt, pointsPath, track, trackPoint, type Follow, type Gear, type IconName, type Motion, type Pose, type Track} from './picture';

type Ctx = {d: Drawing; ids: {glow: string; soft: string; grain: string}};
const DrawCtx = createContext<Ctx>({d: PRESETS.blueprint, ids: {glow: '', soft: '', grain: ''}});
/** The board's tokens, for scenes that draw their own shapes. */
export const useDrawing = () => useContext(DrawCtx).d;

/** 0 → 1 as an element `at` seconds draws on over `seconds` (default the board's shapeSeconds). */
export function useDrawOn(at: number, seconds?: number) {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const {d} = useContext(DrawCtx);
  const a = (at - d.motion.lead) * fps, len = Math.max(1, (seconds ?? d.motion.shapeSeconds) * fps);
  return interpolate(frame, [a, a + len], [0, 1], {easing: curves.flowIn, ...clamp});
}

/** Characters shown of `text` that starts typing at `at`. */
export function useTyped(text: string, at: number) {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const {d} = useContext(DrawCtx);
  if (d.motion.draw === 'pop' || d.motion.draw === 'drop') return frame >= (at - d.motion.lead) * fps ? text : '';
  const n = Math.floor(((frame / fps) - (at - d.motion.lead)) * d.motion.charsPerSecond);
  return text.slice(0, Math.max(0, Math.min(text.length, n)));
}

/** The pop/drop entrance of one element: a transform and opacity for its group. */
function useEnter(at: number, cx: number, cy: number, seed = 1) {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const {d} = useContext(DrawCtx);
  const start = Math.round((at - d.motion.lead) * fps);
  if (frame < start) return {opacity: 0, transform: undefined as string | undefined, tilt: 0};
  const tilt = d.stroke.style === 'cut' ? (random(`tilt${seed}`) - 0.5) * 4 : 0;
  if (d.motion.draw === 'pop') {
    const s = spring({frame: frame - start, fps, config: {damping: 11, stiffness: 170, mass: 0.7}});
    const k = 0.55 + 0.45 * s;
    return {opacity: Math.min(1, (frame - start) / 3), transform: `translate(${cx} ${cy}) scale(${k}) translate(${-cx} ${-cy})`, tilt};
  }
  if (d.motion.draw === 'drop') {
    const s = spring({frame: frame - start, fps, config: {damping: 14, stiffness: 120}});
    return {opacity: Math.min(1, (frame - start) / 4), transform: `translate(0 ${(1 - s) * -70}) rotate(${(1 - s) * 6 + tilt} ${cx} ${cy})`, tilt};
  }
  return {opacity: 1, transform: tilt ? `rotate(${tilt} ${cx} ${cy})` : undefined, tilt};
}

const traced = (d: Drawing) => d.motion.draw === 'trace' || d.motion.draw === 'type';
const cased = (d: Drawing, s: string) => (d.fonts.case === 'upper' ? s.toUpperCase() : s);
const strokeColor = (d: Drawing, c: string) => (d.stroke.style === 'ink' ? d.palette.ink : c);
/** Paper card face: the board's ground pushed toward white. */
const cardFace = (d: Drawing) => mix(d.board.background, '#ffffff', 0.82);
function mix(a: string, b: string, k: number) {
  const p = (c: string, i: number) => parseInt(c.slice(i, i + 2), 16);
  return '#' + [1, 3, 5].map(i => Math.round(p(a, i) + (p(b, i) - p(a, i)) * k).toString(16).padStart(2, '0')).join('');
}
/** Halo under text drawn straight over footage (mode transparent). */
const halo = (d: Drawing) => (d.board.mode === 'transparent' ? {paintOrder: 'stroke' as const, stroke: 'rgba(0,0,0,0.55)', strokeWidth: 6, strokeLinejoin: 'round' as const} : {});

/** Font size that fits `text` in `width` px, at most `size`. */
export function fitSize(text: string, family: string, weight: number, size: number, width: number) {
  const w = textWidth(text, `${weight} ${size}px ${family}`);
  return w > width && w > 0 ? Math.max(12, Math.floor(size * width / w)) : size;
}

/** The board: tokens for everything inside, its ground (card, panel or none), and the fade at the end. */
export function DrawBoard({preset, style, tokens, durationFrames, panel = 'right', children}: {
  preset?: DrawPreset; style?: DrawingOverrides; tokens?: Drawing; durationFrames: number; panel?: 'left' | 'right'; children?: ReactNode;
}) {
  const frame = useCurrentFrame();
  const {fps, width, height} = useVideoConfig();
  const d = tokens ?? resolveDrawing([preset ? {preset} : undefined, style]);
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const ids = {glow: `g${uid}`, soft: `s${uid}`, grain: `n${uid}`};
  const fadeIn = interpolate(frame, [0, 0.3 * fps], [0, 1], clamp);
  const fadeOut = interpolate(frame, [durationFrames - 0.35 * fps, durationFrames - 1], [1, 0], clamp);
  const pw = Math.round(width * 0.56), px = panel === 'left' ? 0 : width - pw;
  const ground = d.board.mode === 'transparent' ? null : d.board.mode === 'panel'
    ? {x: px, y: 0, w: pw, h: height} : {x: 0, y: 0, w: width, h: height};
  return (
    <DrawCtx.Provider value={{d, ids}}>
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} style={{position: 'absolute', inset: 0, opacity: fadeOut}}>
        <defs>
          {/* Frame-sized regions: a box-relative region is empty for a straight horizontal or vertical line. */}
          <filter id={ids.glow} filterUnits="userSpaceOnUse" x={-60} y={-60} width={width + 120} height={height + 120}>
            <feGaussianBlur stdDeviation="9" result="b1" /><feGaussianBlur in="SourceGraphic" stdDeviation="3" result="b2" />
            <feMerge><feMergeNode in="b1" /><feMergeNode in="b2" /><feMergeNode in="SourceGraphic" /></feMerge>
          </filter>
          <filter id={ids.soft} filterUnits="userSpaceOnUse" x={-60} y={-60} width={width + 120} height={height + 120}>
            <feDropShadow dx="0" dy="12" stdDeviation="11" floodColor="#3a2c1c" floodOpacity="0.32" />
            <feDropShadow dx="0" dy="2" stdDeviation="1.5" floodColor="#3a2c1c" floodOpacity="0.35" />
          </filter>
          <filter id={ids.grain}>
            <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="4" />
            <feColorMatrix values="0 0 0 0 .35  0 0 0 0 .3  0 0 0 0 .22  0 0 0 .22 0" />
            <feComposite in2="SourceGraphic" operator="in" />
          </filter>
          <radialGradient id={`bg${uid}`} cx="50%" cy="45%" r="75%">
            <stop offset="0%" stopColor={d.board.background} /><stop offset="100%" stopColor={d.board.background2} />
          </radialGradient>
          <pattern id={`mi${uid}`} width="30" height="30" patternUnits="userSpaceOnUse"><path d="M30 0H0V30" fill="none" stroke={d.palette.ink} strokeOpacity="0.06" strokeWidth="1" /></pattern>
          <pattern id={`ma${uid}`} width="150" height="150" patternUnits="userSpaceOnUse">
            <rect width="150" height="150" fill={`url(#mi${uid})`} /><path d="M150 0H0V150" fill="none" stroke={d.palette.ink} strokeOpacity="0.13" strokeWidth="1" />
          </pattern>
          <pattern id={`dt${uid}`} width="40" height="40" patternUnits="userSpaceOnUse"><circle cx="20" cy="20" r="1.7" fill={d.palette.ink} fillOpacity="0.09" /></pattern>
          {ground && <clipPath id={`cl${uid}`}><rect x={ground.x} y={ground.y} width={ground.w} height={ground.h} /></clipPath>}
        </defs>
        {ground && (
          <g opacity={fadeIn} clipPath={`url(#cl${uid})`}>
            <rect x={ground.x} y={ground.y} width={ground.w} height={ground.h} fill={`url(#bg${uid})`} />
            {d.board.texture === 'grid' && <rect x={ground.x} y={ground.y} width={ground.w} height={ground.h} fill={`url(#ma${uid})`} />}
            {d.board.texture === 'dots' && <rect x={ground.x} y={ground.y} width={ground.w} height={ground.h} fill={`url(#dt${uid})`} />}
            {d.board.texture === 'paper' && <rect x={ground.x} y={ground.y} width={ground.w} height={ground.h} fill="#ffffff" filter={`url(#${ids.grain})`} />}
          </g>
        )}
        {children}
      </svg>
    </DrawCtx.Provider>
  );
}

/** A stroked SVG path that draws on (trace) or arrives with its element. */
export function Line({d: path, at, color, width, seconds, dashed}: {d: string; at: number; color?: string; width?: number; seconds?: number; dashed?: boolean}) {
  const {d, ids} = useContext(DrawCtx);
  const p = useDrawOn(at, seconds);
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const sw = width ?? d.stroke.width;
  const rough = d.stroke.style === 'rough';
  // Rough: two hand passes; the wobble is seeded by the path, so it holds still from frame to frame.
  const passes = useMemo(() => (rough ? roughPaths(path, {amp: Math.max(1.6, sw * 0.8)}) : []), [rough, path, sw]);
  if (!traced(d) && frame < (at - d.motion.lead) * fps) return null;
  const dash = traced(d) ? {pathLength: 1, strokeDasharray: dashed ? undefined : '1 1', strokeDashoffset: dashed ? undefined : 1 - p, opacity: dashed ? p : 1} : {};
  if (rough) return (
    <g>
      {passes.map((q, i) => <path key={i} d={q} fill="none" stroke={color ?? d.palette.ink} strokeWidth={i ? sw * 0.7 : sw} strokeLinecap="round" strokeLinejoin="round"
        {...(dashed ? {strokeDasharray: `${sw * 3} ${sw * 3}`} : {})} {...dash} />)}
    </g>
  );
  return <path d={path} fill="none" stroke={strokeColor(d, color ?? d.palette.ink)} strokeWidth={sw} strokeLinecap={d.stroke.cap} strokeLinejoin={d.stroke.cap === 'round' ? 'round' : 'miter'}
    {...(dashed ? {strokeDasharray: `${sw * 3} ${sw * 3}`} : {})} {...dash} filter={d.stroke.style === 'glow' ? `url(#${ids.glow})` : undefined} />;
}

/** Text that types in (trace, type) or arrives with its element; `anchor` as SVG text-anchor. */
export function Label({x, y, text, at, size = 34, tone = 'ink', font = 'label', anchor = 'middle', maxWidth, weight, color}: {
  x: number; y: number; text: string; at: number; size?: number; tone?: Tone; font?: 'title' | 'label' | 'code'; anchor?: 'start' | 'middle' | 'end'; maxWidth?: number; weight?: number; color?: string;
}) {
  const {d, ids} = useContext(DrawCtx);
  const shown = useTyped(cased(d, text), at);
  const family = fontFamily(d.fonts[font]), w = weight ?? (font === 'title' ? d.fonts.titleWeight : font === 'code' ? 400 : d.fonts.labelWeight);
  const fs = maxWidth ? fitSize(cased(d, text), family, w, size, maxWidth) : size;
  if (!shown) return null;
  return <text x={x} y={y} textAnchor={anchor} dominantBaseline="middle" fontFamily={family} fontWeight={w} fontSize={fs}
    fill={color ?? toneColor(d, tone)} letterSpacing={d.fonts.case === 'upper' ? '0.06em' : undefined} filter={d.stroke.style === 'glow' ? `url(#${ids.glow})` : undefined}
    {...halo(d)} style={{whiteSpace: 'pre'}}>{shown}</text>;
}

/** Board title, top left: a small kicker, the title, and a rule under it. */
export function Title({x = 150, y = 190, text, kicker, at, size: asked = 60, maxWidth}: {x?: number; y?: number; text: string; kicker?: string; at: number; size?: number; maxWidth?: number}) {
  const {d} = useContext(DrawCtx);
  const family = fontFamily(d.fonts.title);
  // Too wide for its room (a panel): a smaller size, never past it.
  const size = maxWidth ? fitSize(cased(d, text), family, d.fonts.titleWeight, asked, maxWidth / (d.fonts.case === 'upper' ? 1.08 : 1)) : asked;
  const w = textWidth(cased(d, text), `${d.fonts.titleWeight} ${size}px ${family}`) * (d.fonts.case === 'upper' ? 1.08 : 1);
  const rule = d.stroke.style === 'ink' ? Math.min(160, w) : w;
  const e = useEnter(at, x + w / 2, y);
  return (
    <g opacity={e.opacity} transform={e.transform}>
      {kicker && <Label x={x} y={y - size * 0.95} text={kicker} at={at} size={Math.round(size * 0.36)} tone="muted" font="code" anchor="start" />}
      <Label x={x} y={y} text={text} at={at} size={size} font="title" anchor="start" />
      <Line d={`M${x} ${y + size * 0.62}H${x + rule}`} at={at + 0.15} color={d.palette.accent} width={d.stroke.style === 'ink' ? 16 : Math.max(2, d.stroke.width * 0.8)} />
      {d.preset === 'blueprint' && <Line d={`M${x} ${y + size * 0.62 - 6}v12M${x + rule} ${y + size * 0.62 - 6}v12`} at={at + 0.3} color={d.palette.accent} width={2} />}
    </g>
  );
}

/** Hachure or scribble fill: slanted pen strokes over `shape` (a path), clipped to it, drawn on with `p`. */
export function Hatch({shape, color, p, kind}: {shape: string; color: string; p: number; kind: 'hachure' | 'scribble'}) {
  const {d} = useContext(DrawCtx);
  const id = `h${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const strokes = useMemo(() => {
    const b = bounds(shape), gap = Math.max(9, Math.min(18, Math.min(b.w, b.h) / 6));
    const h = hatchPath(b, {kind, gap});
    return d.stroke.style === 'rough' ? roughPaths(h, {amp: 1.2, passes: 1})[0]! : h;
  }, [shape, kind, d.stroke.style]);
  if (p <= 0) return null;
  return (
    <g>
      <defs><clipPath id={id}><path d={shape} /></clipPath></defs>
      <path d={strokes} clipPath={`url(#${id})`} fill="none" stroke={color} strokeWidth={Math.max(1.5, d.stroke.width * 0.65)} strokeLinecap="round" strokeOpacity={0.85}
        pathLength={1} strokeDasharray="1 1" strokeDashoffset={1 - p} />
    </g>
  );
}

/** A box: label in the middle, a sub-label under it; fill and shadow from the tokens. `index` picks the fill in turn. */
export function Box({x, y, w, h, label, sub, at, tone = 'ink', index = 0, size}: {
  x: number; y: number; w: number; h: number; label?: string; sub?: string; at: number; tone?: Tone; index?: number; size?: number;
}) {
  const {d, ids} = useContext(DrawCtx);
  const p = useDrawOn(at);
  const e = useEnter(at, x + w / 2, y + h / 2, index + 1);
  const r = Math.min(d.radius, h / 2), col = toneColor(d, tone);
  const fills = d.palette.fills, solid = fills[index % fills.length]!;
  const hatched = d.fill === 'hachure' || d.fill === 'scribble';
  const fill = d.fill === 'solid' ? solid : d.fill === 'paper' ? cardFace(d) : d.fill === 'tint' ? col : 'none';
  const fillOpacity = d.fill === 'tint' ? 0.12 : 1;
  const fillIn = traced(d) ? interpolate(p, [0.6, 1], [0, 1], clamp) : 1;
  const rect = `M${x + r} ${y}H${x + w - r}${r ? `A${r} ${r} 0 0 1 ${x + w} ${y + r}` : ''}V${y + h - r}${r ? `A${r} ${r} 0 0 1 ${x + w - r} ${y + h}` : ''}H${x + r}${r ? `A${r} ${r} 0 0 1 ${x} ${y + h - r}` : ''}V${y + r}${r ? `A${r} ${r} 0 0 1 ${x + r} ${y}` : ''}Z`;
  const fs = size ?? Math.round(Math.min(h * 0.3, 72));
  const tab = d.stroke.style === 'cut' ? Math.round(Math.min(64, h * 0.24)) : 0;
  const ink = d.fill === 'solid' || d.fill === 'paper' ? d.palette.ink : col;
  return (
    <g opacity={e.opacity} transform={e.transform}>
      {d.shadow === 'hard' && <path d={rect} transform="translate(14 14)" fill={d.palette.ink} opacity={fillIn} />}
      {hatched && <Hatch shape={rect} color={solid} p={traced(d) ? interpolate(p, [0.5, 1], [0, 1], clamp) : 1} kind={d.fill as 'hachure' | 'scribble'} />}
      {fill !== 'none' && <path d={rect} fill={fill} fillOpacity={fillOpacity * fillIn} filter={d.shadow === 'soft' ? `url(#${ids.soft})` : undefined} />}
      {tab > 0 && <path d={`M${x} ${y + tab}V${y + r}${r ? `A${r} ${r} 0 0 1 ${x + r} ${y}` : ''}H${x + w - r}${r ? `A${r} ${r} 0 0 1 ${x + w} ${y + r}` : ''}V${y + tab}Z`} fill={solid} opacity={fillIn} />}
      {d.stroke.style !== 'cut' && <Line d={rect} at={at} color={col} />}
      {d.preset === 'blueprint' && <Ticks x={x} y={y} w={w} h={h} at={at + 0.25} />}
      {label && <Label x={x + w / 2} y={y + tab / 2 + h / 2 - (sub ? fs * 0.35 : 0)} text={label} at={at + 0.2} size={fs} font="title" maxWidth={w * 0.86} color={ink} />}
      {sub && <Label x={x + w / 2} y={y + tab / 2 + h / 2 + fs * 0.6} text={sub} at={at + 0.35} size={Math.round(fs * 0.46)} tone="muted" maxWidth={w * 0.86} color={d.fill === 'solid' ? d.palette.ink : undefined} />}
    </g>
  );
}

/** Crop ticks at a box's corners (blueprint). */
export function Ticks({x, y, w, h, at, len = 16, gap = 18}: {x: number; y: number; w: number; h: number; at: number; len?: number; gap?: number}) {
  const {d} = useContext(DrawCtx);
  const t = `M${x - gap} ${y}h${-len}M${x} ${y - gap}v${-len}M${x + w + gap} ${y}h${len}M${x + w} ${y - gap}v${-len}M${x - gap} ${y + h}h${-len}M${x} ${y + h + gap}v${len}M${x + w + gap} ${y + h}h${len}M${x + w} ${y + h + gap}v${len}`;
  return <Line d={t} at={at} color={d.palette.accent} width={2} seconds={0.3} />;
}

/** An arrow from one point to another, optionally bent (+/- px off the straight line), with a label over its middle. */
export function Arrow({from, to, at, label, bend = 0, tone = 'accent', dashed}: {
  from: [number, number]; to: [number, number]; at: number; label?: string; bend?: number; tone?: Tone; dashed?: boolean;
}) {
  const {d} = useContext(DrawCtx);
  const [x1, y1] = from, [x2, y2] = to;
  const mx = (x1 + x2) / 2, my = (y1 + y2) / 2, len = Math.hypot(x2 - x1, y2 - y1) || 1;
  const nx = -(y2 - y1) / len, ny = (x2 - x1) / len, cx = mx + nx * bend, cy = my + ny * bend;
  const ang = Math.atan2(y2 - cy, x2 - cx), head = d.stroke.style === 'ink' ? 34 : 22;
  const hx = (s: number) => x2 - head * Math.cos(ang + s * 0.5), hy = (s: number) => y2 - head * Math.sin(ang + s * 0.5);
  const col = toneColor(d, tone);
  const e = useEnter(at, mx, my, Math.round(x1 + y2));
  const headIn = useDrawOn(at + d.motion.shapeSeconds * 0.8, 0.1), dotIn = useDrawOn(at, 0.1);
  const shaft = bend ? `M${x1} ${y1}Q${cx} ${cy} ${x2} ${y2}` : `M${x1} ${y1}L${x2} ${y2}`;
  const lx = bend ? (mx + cx) / 2 : mx, ly = (bend ? (my + cy) / 2 : my) - 34;
  if (d.stroke.style === 'cut') {
    // A cut paper strip: a filled band with a filled head.
    const w = 10, sx = Math.cos(ang + Math.PI / 2) * w, sy = Math.sin(ang + Math.PI / 2) * w;
    const bx = x2 - head * 1.4 * Math.cos(ang), by = y2 - head * 1.4 * Math.sin(ang);
    return (
      <g opacity={e.opacity} transform={e.transform}>
        <path d={`M${x1 + sx} ${y1 + sy}L${bx + sx} ${by + sy}L${bx - sx} ${by - sy}L${x1 - sx} ${y1 - sy}Z`} fill={col} />
        <path d={`M${x2} ${y2}L${bx + sx * 2.6} ${by + sy * 2.6}L${bx - sx * 2.6} ${by - sy * 2.6}Z`} fill={col} />
        {label && <Pill x={lx} y={ly - 10} text={label} at={at + 0.2} />}
      </g>
    );
  }
  return (
    <g opacity={e.opacity} transform={e.transform}>
      <Line d={shaft} at={at} color={col} {...(dashed ? {dashed} : {})} width={d.stroke.style === 'ink' ? 12 : undefined} />
      {d.stroke.style === 'ink'
        ? <path d={`M${x2} ${y2}L${hx(1)} ${hy(1)}L${hx(-1)} ${hy(-1)}Z`} fill={d.palette.ink} opacity={headIn} />
        : <Line d={`M${hx(1)} ${hy(1)}L${x2} ${y2}L${hx(-1)} ${hy(-1)}`} at={at + d.motion.shapeSeconds * 0.85} color={col} seconds={0.18} />}
      {d.preset === 'blueprint' && <circle cx={x1} cy={y1} r={5} fill={d.board.background} stroke={col} strokeWidth={2.5} opacity={dotIn} />}
      {label && (d.preset === 'editorial' || d.preset === 'paper'
        ? <Pill x={lx} y={ly - 10} text={label} at={at + 0.2} />
        : <Label x={lx} y={ly} text={label} at={at + 0.2} size={d.stroke.style === 'rough' ? 32 : 28} tone={tone} font={d.stroke.style === 'rough' ? 'label' : 'code'} />)}
    </g>
  );
}

/** A rounded tag with a word on it: a filled face and an outline in its tone, so it reads on any ground. `size`: the text, px (default 32). */
export function Pill({x, y, text, at, tone = 'accent', size = 32}: {x: number; y: number; text: string; at: number; tone?: Tone; size?: number}) {
  const {d, ids} = useContext(DrawCtx);
  const family = fontFamily(d.fonts.label), fs = size;
  const w = textWidth(cased(d, text), `${d.fonts.labelWeight} ${fs}px ${family}`) + fs * 1.75, h = Math.round(fs * 1.85);
  const e = useEnter(at, x, y, Math.round(x));
  const col = toneColor(d, tone);
  const bg = d.preset === 'editorial' ? col : cardFace(d);
  const fg = d.preset === 'editorial' ? '#ffffff' : readable(col, bg);
  const edge = d.stroke.style === 'ink' ? d.palette.ink : col, ew = d.stroke.style === 'ink' ? 6 : Math.max(3, d.stroke.width);
  const shape = `M${x - w / 2 + h / 2} ${y - h / 2}H${x + w / 2 - h / 2}A${h / 2} ${h / 2} 0 0 1 ${x + w / 2 - h / 2} ${y + h / 2}H${x - w / 2 + h / 2}A${h / 2} ${h / 2} 0 0 1 ${x - w / 2 + h / 2} ${y - h / 2}Z`;
  return (
    <g opacity={e.opacity} transform={`${e.transform ?? ''} rotate(${d.preset === 'editorial' ? -4 : d.stroke.style === 'rough' ? -1.5 : 3} ${x} ${y})`}>
      <path d={shape} fill={bg} filter={d.shadow === 'soft' ? `url(#${ids.soft})` : undefined} />
      {d.stroke.style === 'rough' ? <Line d={shape} at={at} color={edge} width={ew} /> : <path d={shape} fill="none" stroke={edge} strokeWidth={ew} />}
      <text x={x} y={y + 1} textAnchor="middle" dominantBaseline="middle" fontFamily={family} fontWeight={Math.max(d.fonts.labelWeight, 600)} fontSize={fs} fill={fg}>{cased(d, text)}</text>
    </g>
  );
}

/** `fg`, darkened or lightened until it reads on `bg`. */
const readable = (fg: string, bg: string) => readableOn(fg, bg, 4.5);

/** A small round badge with a number or a word: step markers. */
export function Badge({x, y, text, at, tone = 'accent', r = 30}: {x: number; y: number; text: string; at: number; tone?: Tone; r?: number}) {
  const {d} = useContext(DrawCtx);
  const e = useEnter(at, x, y, Math.round(x + y));
  const col = toneColor(d, tone), filled = d.fill === 'solid' || d.fill === 'paper';
  const p = useDrawOn(at, 0.3);
  return (
    <g opacity={e.opacity} transform={e.transform}>
      {filled && <circle cx={x} cy={y} r={r} fill={col} opacity={traced(d) ? p : 1} stroke={d.stroke.style === 'ink' ? d.palette.ink : 'none'} strokeWidth={5} />}
      {!filled && <Line d={`M${x} ${y - r}A${r} ${r} 0 1 1 ${x - 0.01} ${y - r}`} at={at} color={col} seconds={0.3} />}
      <Label x={x} y={y + 1} text={text} at={at + 0.1} size={Math.round(r * 1.05)} font="code" color={filled ? (d.preset === 'editorial' ? '#ffffff' : cardFace(d)) : col} />
    </g>
  );
}

/** A terminal window: a bar with three dots, lines typed in one after another (`$ ` lines take the accent). */
export function Terminal({x, y, w, h, lines, at, every = 0.6, title}: {x: number; y: number; w: number; h: number; lines: string[]; at: number; every?: number; title?: string}) {
  const {d} = useContext(DrawCtx);
  const bar = 44, fs = Math.min(30, Math.round((h - bar - 30) / Math.max(4, lines.length) / 1.5));
  return (
    <g>
      <Box x={x} y={y} w={w} h={h} at={at} index={1} />
      <Line d={`M${x} ${y + bar}H${x + w}`} at={at + 0.2} color={d.palette.muted} width={Math.max(1.5, d.stroke.width * 0.6)} />
      {[0, 1, 2].map(i => <Dot key={i} x={x + 26 + i * 24} y={y + bar / 2} at={at + 0.25 + i * 0.05} tone={(['bad', 'warn', 'good'] as const)[i]} />)}
      {title && <Label x={x + w / 2} y={y + bar / 2} text={title} at={at + 0.3} size={20} tone="muted" font="code" />}
      {lines.map((l, i) => <Label key={i} x={x + 28} y={y + bar + 26 + fs * 0.7 + i * fs * 1.5} text={l} at={at + 0.4 + i * every} size={fs} font="code" anchor="start"
        tone={l.startsWith('$') ? 'accent' : 'ink'} maxWidth={w - 56} />)}
    </g>
  );
}

function Dot({x, y, at, tone}: {x: number; y: number; at: number; tone: Tone}) {
  const {d} = useContext(DrawCtx);
  return <circle cx={x} cy={y} r={7} fill={toneColor(d, tone)} opacity={useDrawOn(at, 0.15)} />;
}

/** A file: a page with a folded corner, its name under it. */
export function FileCard({x, y, w = 150, h = 190, name, at, tone = 'ink'}: {x: number; y: number; w?: number; h?: number; name?: string; at: number; tone?: Tone}) {
  const {d} = useContext(DrawCtx);
  const f = Math.round(w * 0.28), col = toneColor(d, tone);
  const e = useEnter(at, x + w / 2, y + h / 2, Math.round(x));
  const body = `M${x} ${y}H${x + w - f}L${x + w} ${y + f}V${y + h}H${x}Z`;
  return (
    <g opacity={e.opacity} transform={e.transform}>
      {(d.fill === 'paper' || d.fill === 'solid') && <path d={body} fill={d.fill === 'paper' ? cardFace(d) : d.palette.fills[0]} />}
      <Line d={`${body}M${x + w - f} ${y}V${y + f}H${x + w}`} at={at} color={col} />
      {[0.42, 0.56, 0.7].map((k, i) => <Line key={i} d={`M${x + w * 0.18} ${y + h * k}H${x + w * (i === 2 ? 0.6 : 0.82)}`} at={at + 0.25 + i * 0.08} color={d.palette.muted} width={Math.max(1.5, d.stroke.width * 0.7)} seconds={0.2} />)}
      {name && <Label x={x + w / 2} y={y + h + 34} text={name} at={at + 0.3} size={26} font="code" maxWidth={w * 1.6} />}
    </g>
  );
}

/** An app or browser window: a title bar and an empty body for what goes inside. */
export function Window({x, y, w, h, title, at, index = 0}: {x: number; y: number; w: number; h: number; title?: string; at: number; index?: number}) {
  const {d} = useContext(DrawCtx);
  const bar = 48;
  return (
    <g>
      <Box x={x} y={y} w={w} h={h} at={at} index={index} />
      <Line d={`M${x} ${y + bar}H${x + w}`} at={at + 0.2} color={d.palette.muted} />
      {title && <Label x={x + 24} y={y + bar / 2} text={title} at={at + 0.3} size={22} font="code" anchor="start" tone="muted" maxWidth={w - 48} />}
    </g>
  );
}

/** A person: head and shoulders, a name under them. */
export function Person({x, y, size = 120, label, at, tone = 'ink'}: {x: number; y: number; size?: number; label?: string; at: number; tone?: Tone}) {
  const {d} = useContext(DrawCtx);
  const r = size * 0.22, col = toneColor(d, tone);
  const e = useEnter(at, x, y, Math.round(x));
  const head = `M${x} ${y - size * 0.5}a${r} ${r} 0 1 1 0.01 0`;
  const body = `M${x - size * 0.42} ${y + size * 0.5}C${x - size * 0.42} ${y - size * 0.05} ${x + size * 0.42} ${y - size * 0.05} ${x + size * 0.42} ${y + size * 0.5}`;
  const filled = d.fill === 'solid' || d.fill === 'paper';
  return (
    <g opacity={e.opacity} transform={e.transform}>
      {filled && <><path d={head} fill={col} /><path d={`${body}Z`} fill={col} /></>}
      {!filled && <><Line d={head} at={at} color={col} /><Line d={body} at={at + 0.2} color={col} /></>}
      {label && <Label x={x} y={y + size * 0.5 + 36} text={label} at={at + 0.3} size={28} />}
    </g>
  );
}

/** A curly brace over a span (side: which way it opens), with a label at its point. */
export function Brace({x, y, length, side = 'down', label, at, tone = 'muted'}: {x: number; y: number; length: number; side?: 'down' | 'up' | 'left' | 'right'; label?: string; at: number; tone?: Tone}) {
  const {d} = useContext(DrawCtx);
  const q = 22, horiz = side === 'down' || side === 'up', s = side === 'down' || side === 'right' ? 1 : -1, L = length;
  const path = horiz
    ? `M${x} ${y}q0 ${s * q} ${q} ${s * q}H${x + L / 2 - q}q${q} 0 ${q} ${s * q}q0 ${-s * q} ${q} ${-s * q}H${x + L - q}q${q} 0 ${q} ${-s * q}`
    : `M${x} ${y}q${s * q} 0 ${s * q} ${q}V${y + L / 2 - q}q0 ${q} ${s * q} ${q}q${-s * q} 0 ${-s * q} ${q}V${y + L - q}q0 ${q} ${-s * q} ${q}`;
  const lx = horiz ? x + L / 2 : x + s * (2 * q + 16), ly = horiz ? y + s * (2 * q + 30) : y + L / 2;
  return (
    <g>
      <Line d={path} at={at} color={toneColor(d, tone)} />
      {label && <Label x={lx} y={ly} text={label} at={at + 0.25} size={28} tone={tone} anchor={horiz ? 'middle' : s > 0 ? 'start' : 'end'} />}
    </g>
  );
}

/** A tick (good) or a cross (bad) mark, drawn on. */
export function Mark({x, y, kind = 'tick', at, size = 56}: {x: number; y: number; kind?: 'tick' | 'cross'; at: number; size?: number}) {
  const {d} = useContext(DrawCtx);
  const s = size / 2;
  const path = kind === 'tick' ? `M${x - s} ${y}L${x - s * 0.25} ${y + s * 0.7}L${x + s} ${y - s * 0.8}` : `M${x - s * 0.8} ${y - s * 0.8}L${x + s * 0.8} ${y + s * 0.8}M${x + s * 0.8} ${y - s * 0.8}L${x - s * 0.8} ${y + s * 0.8}`;
  return <Line d={path} at={at} color={toneColor(d, kind === 'tick' ? 'good' : 'bad')} width={Math.max(6, d.stroke.width * 2)} seconds={0.3} />;
}

/** A dimension line under a span with a caption (blueprint measure). */
export function Dimension({x, y, length, label, at}: {x: number; y: number; length: number; label?: string; at: number}) {
  const {d} = useContext(DrawCtx);
  return (
    <g opacity={0.8}>
      <Line d={`M${x} ${y - 12}v24M${x + length} ${y - 12}v24M${x} ${y}H${x + length}`} at={at} color={d.palette.muted} width={1.5} />
      {label && <Label x={x + length / 2} y={y + 36} text={label} at={at + 0.2} size={18} tone="muted" font="code" />}
    </g>
  );
}

/** A motion and the second it starts (seconds from the board start). */
export type Timed = Motion & {at: number};
const STILL: MotionFrame = {x: 0, y: 0, rotate: 0, scale: 1, opacity: 1, swing: 0, bubbles: []};

/** Where a motion is on this frame (still when there is none). */
export function useMotion(m: Timed | undefined, seed = 0): MotionFrame {
  const frame = useCurrentFrame();
  const {fps, height} = useVideoConfig();
  return m ? motionAt(m, frame / fps - m.at, height, seed) : STILL;
}

/**
 * Light motion for what is inside: a slide, a turn or sway about (cx, cy), a bob, a pulse,
 * a wiggle, a blink, or bubbles rising out of `box`. Paths never change, only the transform,
 * so a hand-drawn line keeps its wobble. A gesture is the figure's own (Figure).
 */
export function Moving({motion, cx, cy, box, seed = 0, children}: {motion?: Timed; cx: number; cy: number; box?: {x: number; y: number; w: number; h: number}; seed?: number; children?: ReactNode}) {
  const {d} = useContext(DrawCtx);
  const m = useMotion(motion && motion.type !== 'gesture' ? motion : undefined, seed);
  if (!motion || motion.type === 'gesture') return <>{children}</>;
  const t = `translate(${m.x} ${m.y}) rotate(${m.rotate} ${cx} ${cy}) translate(${cx} ${cy}) scale(${m.scale}) translate(${-cx} ${-cy})`;
  const b = box ?? {x: cx - 40, y: cy - 40, w: 80, h: 80};
  return (
    <g transform={t} opacity={m.opacity}>
      {children}
      {m.bubbles.map((q, i) => (
        <circle key={i} cx={cx + q.side * b.w * 0.12} cy={b.y + b.h * 0.62 - q.u * b.h * 0.85} r={Math.max(3, b.w * 0.035 * (0.7 + 0.6 * q.u))}
          fill="none" stroke={d.palette.accent} strokeWidth={Math.max(1.5, d.stroke.width * 0.7)} opacity={Math.sin(Math.PI * q.u)} />
      ))}
    </g>
  );
}

/**
 * What is inside rides a track (px, from `track`): drawn once at (cx, cy),
 * each copy moved to its place on the track by a transform, so a hand-drawn
 * line keeps its wobble. `turn` faces it along the track (draw it facing
 * right). Starts `follow.at` s into the board; speed in px/s.
 */
export function Riding({track: tr, follow, turn, cx, cy, children}: {track: Track; follow: Follow & {at: number}; turn?: boolean; cx: number; cy: number; children?: ReactNode}) {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const copies = followAt(follow, frame / fps - follow.at, tr.total, tr.closed);
  return (
    <>
      {copies.map((c, i) => {
        const p = trackPoint(tr, c.s);
        return <g key={i} opacity={c.opacity} transform={`translate(${p.x} ${p.y})${turn ? ` rotate(${p.angle})` : ''} translate(${-cx} ${-cy})`}>{children}</g>;
      })}
    </>
  );
}

/** Fill a closed `shape` in the look: hachure or scribble lines, a solid, paper or tint face; a look with no fill gets a tint. `index` picks the fill in turn. */
function ShapeFill({shape, at, tone = 'ink', index = 0}: {shape: string; at: number; tone?: Tone; index?: number}) {
  const {d} = useContext(DrawCtx);
  const p = useDrawOn(at);
  const col = toneColor(d, tone), solid = d.palette.fills[index % d.palette.fills.length]!;
  const fillIn = traced(d) ? interpolate(p, [0.6, 1], [0, 1], clamp) : 1;
  if (d.fill === 'hachure' || d.fill === 'scribble') return <Hatch shape={shape} color={tone === 'ink' ? solid : col} p={traced(d) ? interpolate(p, [0.5, 1], [0, 1], clamp) : 1} kind={d.fill} />;
  const fill = d.fill === 'solid' ? (tone === 'ink' ? solid : col) : d.fill === 'paper' ? cardFace(d) : col;
  return <path d={shape} fill={fill} fillOpacity={(d.fill === 'solid' || d.fill === 'paper' ? 1 : 0.14) * fillIn} />;
}

/**
 * A freeform shape: any SVG path in px, drawn on in the look (by hand in sketch or with rough strokes).
 * `fill` shades a closed one. The basic unit of a composed picture.
 */
export function Shape({d: path, at, tone = 'ink', fill, index = 0, width, dashed}: {d: string; at: number; tone?: Tone; fill?: boolean; index?: number; width?: number; dashed?: boolean}) {
  const {d} = useContext(DrawCtx);
  const b = useMemo(() => bounds(path), [path]);
  const e = useEnter(at, b.x + b.w / 2, b.y + b.h / 2, Math.round(b.x + b.y));
  return (
    <g opacity={e.opacity} transform={e.transform}>
      {fill && <ShapeFill shape={path} at={at} tone={tone} index={index} />}
      {(d.stroke.style !== 'cut' || !fill) && <Line d={path} at={at} color={toneColor(d, tone)} {...(width ? {width} : {})} {...(dashed ? {dashed} : {})} />}
    </g>
  );
}

/** One of the few ready-made icons (ICONS), in a box w × h px at x, y; a label under it. */
export function Icon({name, x, y, w, h = w, at, tone = 'ink', label, labelAt, fill, index = 0}: {
  name: IconName; x: number; y: number; w: number; h?: number; at: number; tone?: Tone; label?: string; labelAt?: number; fill?: boolean; index?: number;
}) {
  const path = useMemo(() => mapPath(ICONS[name], x, y, w, h), [name, x, y, w, h]);
  return (
    <g>
      <Shape d={path} at={at} tone={tone} {...(fill ? {fill} : {})} index={index} />
      {label && <Label x={x + w / 2} y={y + h + 34} text={label} at={labelAt ?? at + 0.3} size={28} maxWidth={Math.max(w * 1.8, 160)} />}
    </g>
  );
}

/** A stick figure `size` px tall centred on x, y in a pose; a gesture motion swings its arms. */
export function Figure({x, y, size, pose, at, tone = 'ink', label, labelAt, flip, motion}: {
  x: number; y: number; size: number; pose: Exclude<Pose, 'bust'>; at: number; tone?: Tone; label?: string; labelAt?: number; flip?: boolean; motion?: Timed;
}) {
  const {d} = useContext(DrawCtx);
  const f = useMemo(() => stickFigure(x, y, size, pose, flip), [x, y, size, pose, flip]);
  const m = useMotion(motion?.type === 'gesture' ? motion : undefined);
  const col = toneColor(d, tone), w = Math.max(d.stroke.width, size / 45);
  const [sx, sy] = f.shoulder;
  return (
    <g>
      <Line d={f.head} at={at} color={col} width={w} />
      <Line d={f.body} at={at + 0.15} color={col} width={w} />
      <Line d={f.legs} at={at + 0.25} color={col} width={w} />
      <g transform={`rotate(${m.swing * f.follow[0]} ${sx} ${sy})`}><Line d={f.left} at={at + 0.35} color={col} width={w} /></g>
      <g transform={`rotate(${-m.swing * f.follow[1]} ${sx} ${sy})`}><Line d={f.right} at={at + 0.4} color={col} width={w} /></g>
      {label && <Label x={x} y={y + size * 0.5 + 36} text={label} at={labelAt ?? at + 0.4} size={28} />}
    </g>
  );
}
