// Drawing tokens: how drawn diagram boards look and move. Pure data, shared by
// the agent tools (Bun: style folders, set_drawing) and the sandbox (./draw).
// A style folder keeps overrides in style.json `drawing`; resolveDrawing lays
// preset < brand < overrides, then fixes contrast so no tweak hides a label.
import {z} from 'zod/v4';

export const PRESET_NAMES = ['blueprint', 'editorial', 'neon', 'paper', 'sketch'] as const;
export type DrawPreset = (typeof PRESET_NAMES)[number];
export const DEFAULT_PRESET: DrawPreset = 'blueprint';

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'a #rrggbb colour');
const TONES = ['ink', 'muted', 'accent', 'good', 'warn', 'bad'] as const;
export type Tone = (typeof TONES)[number];

export const DrawingSchema = z.object({
  preset: z.enum(PRESET_NAMES),
  palette: z.object({ink: hex, muted: hex, accent: hex, good: hex, warn: hex, bad: hex, fills: z.array(hex).min(1).max(6).describe('box fills in turn (fill solid/paper)')}),
  board: z.object({
    background: hex, background2: hex.describe('second ground colour (gradient edge)'),
    texture: z.enum(['grid', 'dots', 'paper', 'none']),
    mode: z.enum(['card', 'panel', 'transparent']).describe('card: full-frame board; panel: board on one side, speaker on the other; transparent: lines over the footage'),
  }),
  stroke: z.object({width: z.number().min(1).max(14), style: z.enum(['clean', 'glow', 'ink', 'cut', 'rough']).describe('rough: hand-drawn, two wobbly passes per line, the same on every frame'), cap: z.enum(['square', 'round'])}),
  fill: z.enum(['none', 'tint', 'solid', 'paper', 'hachure', 'scribble']).describe('hachure: slanted pen lines; scribble: one zigzag pen line'),
  radius: z.number().min(0).max(40),
  shadow: z.enum(['none', 'hard', 'soft', 'glow']),
  fonts: z.object({title: z.string(), label: z.string(), code: z.string(), case: z.enum(['upper', 'as-is']),
    titleWeight: z.number().min(100).max(900), labelWeight: z.number().min(100).max(900)}),
  motion: z.object({
    draw: z.enum(['trace', 'pop', 'drop', 'type']),
    shapeSeconds: z.number().min(0.1).max(2), charsPerSecond: z.number().min(5).max(80),
    lead: z.number().min(0).max(0.6).describe('seconds an element starts before its word'),
  }),
});
export type Drawing = z.infer<typeof DrawingSchema>;

/** Partial tokens: what style.json `drawing` and a board's `style` prop hold. */
export const DrawingOverridesSchema = z.object({
  preset: z.enum(PRESET_NAMES).optional(),
  palette: DrawingSchema.shape.palette.partial().optional(),
  board: DrawingSchema.shape.board.partial().optional(),
  stroke: DrawingSchema.shape.stroke.partial().optional(),
  fill: DrawingSchema.shape.fill.optional(),
  radius: DrawingSchema.shape.radius.optional(),
  shadow: DrawingSchema.shape.shadow.optional(),
  fonts: DrawingSchema.shape.fonts.partial().optional(),
  motion: DrawingSchema.shape.motion.partial().optional(),
});
export type DrawingOverrides = z.infer<typeof DrawingOverridesSchema>;

const ROLES = {good: '#7ee2a8', warn: '#ffd166', bad: '#ff7b7b'};

export const PRESETS: Record<DrawPreset, Drawing> = {
  // A: fine line art on a grid, mono caps, crop ticks; traced on, text typed in.
  blueprint: {
    preset: 'blueprint',
    palette: {ink: '#dbeaff', muted: '#8fb4d9', accent: '#5cd0ff', ...ROLES, fills: ['#13375c']},
    board: {background: '#0e2a47', background2: '#0a1f36', texture: 'grid', mode: 'card'},
    stroke: {width: 2.5, style: 'clean', cap: 'square'}, fill: 'none', radius: 0, shadow: 'none',
    fonts: {title: 'JetBrains Mono', label: 'Inter', code: 'JetBrains Mono', case: 'upper', titleWeight: 400, labelWeight: 500},
    motion: {draw: 'trace', shapeSeconds: 0.45, charsPerSecond: 22, lead: 0.2},
  },
  // B: flat fills, thick black ink, hard offset shadows, heavy type; shapes slam in.
  editorial: {
    preset: 'editorial',
    palette: {ink: '#111111', muted: '#3a3a3a', accent: '#ff4d2e', good: '#1f9d55', warn: '#e8a400', bad: '#d7263d', fills: ['#ffd23f', '#8fb3ff', '#ff9fb2', '#9be7c4']},
    board: {background: '#f3eee4', background2: '#ebe4d6', texture: 'none', mode: 'card'},
    stroke: {width: 7, style: 'ink', cap: 'square'}, fill: 'solid', radius: 0, shadow: 'hard',
    fonts: {title: 'Inter', label: 'Inter', code: 'JetBrains Mono', case: 'as-is', titleWeight: 900, labelWeight: 700},
    motion: {draw: 'pop', shapeSeconds: 0.35, charsPerSecond: 30, lead: 0.15},
  },
  // C: glowing strokes on near-black, mono type, a cursor; lines trace on.
  neon: {
    preset: 'neon',
    palette: {ink: '#e8e6ff', muted: '#bcb8e6', accent: '#39ff9c', good: '#39ff9c', warn: '#ffe14f', bad: '#ff4f6d', fills: ['#39ff9c', '#ff4fd8', '#4fc3ff', '#ffe14f']},
    board: {background: '#141225', background2: '#08070f', texture: 'dots', mode: 'card'},
    stroke: {width: 4, style: 'glow', cap: 'round'}, fill: 'none', radius: 22, shadow: 'glow',
    fonts: {title: 'JetBrains Mono', label: 'Inter', code: 'JetBrains Mono', case: 'as-is', titleWeight: 400, labelWeight: 500},
    motion: {draw: 'trace', shapeSeconds: 0.5, charsPerSecond: 24, lead: 0.2},
  },
  // D: paper cards with tabs and tape, soft shadows; cards drop and settle.
  paper: {
    preset: 'paper',
    palette: {ink: '#2f4858', muted: '#5f7381', accent: '#bc4b51', good: '#5b8e7d', warn: '#f4a259', bad: '#bc4b51', fills: ['#f4a259', '#5b8e7d', '#8cb8d9', '#bc4b51']},
    board: {background: '#d9d2c2', background2: '#cfc6b3', texture: 'paper', mode: 'card'},
    stroke: {width: 3, style: 'cut', cap: 'round'}, fill: 'paper', radius: 10, shadow: 'soft',
    fonts: {title: 'Poppins', label: 'Poppins', code: 'JetBrains Mono', case: 'as-is', titleWeight: 700, labelWeight: 600},
    motion: {draw: 'drop', shapeSeconds: 0.55, charsPerSecond: 26, lead: 0.2},
  },
  // E: hand drawn on white: wobbly double-pass pen lines, hachure fills, handwriting; traced on.
  sketch: {
    preset: 'sketch',
    palette: {ink: '#22252b', muted: '#5c6370', accent: '#d9480f', good: '#2f8a4a', warn: '#c77700', bad: '#c43131', fills: ['#f2b84b', '#7fb2de', '#8cc98a', '#ec8f96']},
    board: {background: '#fcfbf7', background2: '#f4f1e8', texture: 'none', mode: 'card'},
    stroke: {width: 3, style: 'rough', cap: 'round'}, fill: 'hachure', radius: 12, shadow: 'none',
    fonts: {title: 'Kalam', label: 'Kalam', code: 'JetBrains Mono', case: 'as-is', titleWeight: 700, labelWeight: 400},
    motion: {draw: 'trace', shapeSeconds: 0.6, charsPerSecond: 20, lead: 0.2},
  },
};

/** Brand colours a style folder has (style.json brand.colors). */
export type BrandColors = Partial<Record<'primary' | 'accent' | 'background' | 'text', string>>;
/** Brand fonts as family names the board can load (brand/ files). */
export type BrandFonts = {heading?: string; body?: string};

const HEX = /^#[0-9a-fA-F]{6}$/;
function lum(c: string) {
  const v = [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16) / 255).map(x => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * v[0]! + 0.7152 * v[1]! + 0.0722 * v[2]!;
}
/** WCAG contrast ratio of two #rrggbb colours. */
export function contrast(a: string, b: string) {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p) as [number, number];
  return (x + 0.05) / (y + 0.05);
}
/** `fg`, or pushed toward white or black until it reads on `bg` at `ratio`. */
export function readableOn(fg: string, bg: string, ratio: number) {
  if (!HEX.test(fg) || !HEX.test(bg) || contrast(fg, bg) >= ratio) return fg;
  const to = lum(bg) < 0.4 ? 255 : 0;
  const c = [1, 3, 5].map(i => parseInt(fg.slice(i, i + 2), 16));
  for (let k = 0.1; k <= 1.001; k += 0.1) {
    const m = '#' + c.map(v => Math.round(v + (to - v) * k).toString(16).padStart(2, '0')).join('');
    if (contrast(m, bg) >= ratio) return m;
  }
  return to ? '#ffffff' : '#000000';
}

const merge = <T extends object>(a: T, b: Partial<T> | undefined): T => ({...a, ...Object.fromEntries(Object.entries(b ?? {}).filter(([, v]) => v !== undefined))});

/**
 * Full tokens, lowest to highest: the preset (layers' last preset wins, else blueprint), the brand
 * (ink ← text, accent ← accent, board ← background, fonts ← brand fonts) for what no layer sets, then each layer.
 * Labels are then kept readable on the board (3:1 for lines and titles, 4.5:1 for muted text).
 */
export function resolveDrawing(layers: (DrawingOverrides | undefined)[], brand?: {colors?: BrandColors; fonts?: BrandFonts}): Drawing {
  const set = layers.filter((l): l is DrawingOverrides => !!l);
  const preset = [...set].reverse().find(l => l.preset)?.preset ?? DEFAULT_PRESET;
  const base = PRESETS[preset];
  const bc = brand?.colors ?? {}, ok = (c?: string) => (c && HEX.test(c) ? c : undefined);
  const fromBrand: DrawingOverrides = {
    palette: {...(ok(bc.text) ? {ink: bc.text} : {}), ...(ok(bc.accent ?? bc.primary) ? {accent: ok(bc.accent ?? bc.primary)} : {})},
    board: ok(bc.background) ? {background: bc.background!, background2: bc.background!} : {},
    fonts: {...(brand?.fonts?.heading ? {title: brand.fonts.heading} : {}), ...(brand?.fonts?.body ? {label: brand.fonts.body} : {})},
  };
  let d: Drawing = base;
  for (const l of [fromBrand, ...set]) {
    d = {
      ...d, preset,
      palette: merge(d.palette, l.palette), board: merge(d.board, l.board), stroke: merge(d.stroke, l.stroke),
      fonts: merge(d.fonts, l.fonts), motion: merge(d.motion, l.motion),
      ...(l.fill ? {fill: l.fill} : {}), ...(l.radius !== undefined ? {radius: l.radius} : {}), ...(l.shadow ? {shadow: l.shadow} : {}),
    };
  }
  const bg = d.board.mode === 'transparent' ? (lum(d.palette.ink) > 0.4 ? '#000000' : '#ffffff') : d.board.background;
  return {...d, palette: {...d.palette, ink: readableOn(d.palette.ink, bg, 4.5), muted: readableOn(d.palette.muted, bg, 3), accent: readableOn(d.palette.accent, bg, 3)}};
}

/** Colour of a tone in the palette. */
export const toneColor = (d: Drawing, tone: Tone | undefined) => d.palette[tone ?? 'ink'];
export {TONES};
