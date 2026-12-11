// Props of the built-in scenes: zod schemas and defaults. Pure data, so the
// agent tools (Bun) and the Remotion sandbox share them.
import {z} from 'zod/v4';
import {DrawingOverridesSchema, DrawingSchema, TONES} from './drawing';
import {ICON_NAMES, MOTIONS, POSE_NAMES} from './picture';

/** Fonts the renderer ships (public/fonts). */
export const FONTS = ['Inter', 'JetBrains Mono'] as const;

export const color = (d = '') => z.string().meta({ui: 'color', label: d});
export const num = (min: number, max: number, step = 1) => z.number().min(min).max(max).meta({step});
export const font = () => z.string().meta({ui: 'font', options: FONTS});
export const weight = () => num(100, 900, 100);

const xy = {x: num(0, 1, 0.01), y: num(0, 1, 0.01)};
const motion = z.enum(['classic', 'pro']).describe('classic: spring and fade; pro: flowIn/flowOut with motion blur');
const speed = num(0.5, 2, 0.05).describe('tempo of entrance and exit, shape unchanged');

export const TitleSchema = z.object({
  text: z.string().describe('*word* takes the accent colour; a newline breaks the line'),
  ...xy,
  background: color('Background'), color: color('Text'), accent: color('Accent word'),
  font: font(), fontWeight: weight(), fontSize: num(40, 240),
  shadowBlur: num(0, 80), shadowOpacity: num(0, 1, 0.05),
  fade: z.boolean().describe('fade in and out; without it, hard cut'),
  motion,
  reveal: z.enum(['words', 'whole']).describe('pro: word by word when the title follows the voice, whole when it adds unsaid context'),
  speed,
});

export const LowerThirdSchema = z.object({
  title: z.string(), subtitle: z.string(), ...xy,
  background: color('Background'), color: color('Text'),
  font: font(), fontWeight: weight(), fontSize: num(24, 120), subtitleSize: num(12, 120),
  radius: num(0, 60), shadowBlur: num(0, 80), shadowOpacity: num(0, 1, 0.05), shadowDistance: num(0, 40),
  float: num(0, 40), glassBlur: num(0, 60).describe('frosted glass; pair with a semi-transparent background'),
  motion, speed,
});

export const SparklesSchema = z.object({
  count: num(1, 40), ...xy, width: num(0.05, 1, 0.01), height: num(0.05, 1, 0.01),
  size: num(10, 200), color: color('Sparkle'), glow: num(0, 60), twinkles: num(1, 10), seed: num(0, 999),
});

export const ProgressBarSchema = z.object({y: num(0, 1, 0.01), height: num(2, 60), color: color('Bar'), track: color('Track')});

export const RecSchema = z.object({
  text: z.string(), ...xy, size: num(16, 160), color: color('Dot'), textColor: color('Text'), font: font(), blinksPerSecond: num(0.2, 4, 0.1),
});

export const FlashSchema = z.object({
  ...xy, color: color('Flash'), spread: num(0.2, 3, 0.05).describe('glow radius in frame widths (over 1.5: whole frame)'),
});

export const WordStackSchema = z.object({
  text: z.string().describe('words in arrival order; *word* = key word (key font and colour)'),
  times: z.string().describe('one time per word (s from start); empty = one word every `every` s; set by code from `words`'),
  words: z.array(z.number().int()).max(40).optional().describe('word id each word lands on (anchor clip); code turns them into `times` through the cut and follows recuts. Prefer to times'),
  every: num(0.05, 1, 0.01), ...xy, width: num(0.2, 1, 0.01), height: num(0.1, 1, 0.01), seed: num(1, 99),
  font: font(), fontWeight: weight(), fontSize: num(30, 240), color: color('Text'),
  keyFont: font(), keyItalic: z.boolean(), keySize: num(40, 400), keyColor: color('Key word'),
  zoom: num(0, 0.6, 0.01).describe('group pull-back over the whole duration (0.25 = starts at 125%)'),
  blur: num(0, 60), shadowBlur: num(0, 80), shadowOpacity: num(0, 1, 0.05),
});

export const AnnotateSchema = z.object({
  shape: z.enum(['underline', 'circle', 'strike', 'box']),
  x: num(0, 1, 0.01).describe('marked area: top-left corner, width and height as frame fractions'),
  y: num(0, 1, 0.01), width: num(0.02, 1, 0.01), height: num(0.02, 1, 0.01),
  color: color('Stroke'), thickness: num(2, 40), glow: num(0, 30), speed, seed: num(1, 99),
});

export const HookSchema = z.object({
  text: z.string().describe('newline breaks the line; *word* = accent colour'),
  ...xy, maxWidth: num(0.3, 1, 0.01).describe('max width as a frame fraction; wraps past it'),
  color: color('Text'), boxColor: color('Box'), accent: color('Accent word'),
  font: font(), fontWeight: weight(), fontSize: num(24, 200), radius: num(0, 60), shadowOpacity: num(0, 1, 0.05), speed,
});


const frac = () => num(0, 1, 0.001);
export const BOARD_KINDS = ['title', 'box', 'arrow', 'text', 'badge', 'pill', 'terminal', 'file', 'window', 'person', 'brace', 'tick', 'cross', 'dimension', 'path', 'circle', 'gear', 'icon', 'group'] as const;
/** Kinds that draw a picture rather than words; a board with none of them is only text. */
export const PICTURE_KINDS = ['path', 'circle', 'gear', 'icon', 'person', 'group', 'window', 'terminal', 'file'] as const;
export const BoardMotionSchema = z.object({
  type: z.enum(MOTIONS).describe('slide (moves by dx, dy each cycle; loops fade at the ends: stagger `delay` for a stream, e.g. units on a belt), spin (turns), sway (rocks about `pivot`), bob (floats up and down), pulse (swells), wiggle (small fidget, tinkering), blink, bubble (bubbles rise out of it), gesture (a figure moves its arms), follow (rides a track: `along` an element, or `points` / `d`; `turn` faces it along the way; `copies` for a train)'),
  word: z.number().int().optional().describe('word id it starts on (clip: `clip`); default just after the element has drawn'),
  clip: z.string().optional(),
  at: z.number().min(0).optional().describe('set by code from `word`'),
  every: num(0.2, 20, 0.05).optional().describe('seconds per cycle'),
  amount: z.number().min(-10).max(360).optional().describe('size: degrees (sway, wiggle, gesture), turns per cycle (spin, minus turns back), share of the frame height (bob), scale (pulse 0.06), bubbles (bubble), dim opacity (blink); the default is subtle'),
  dx: z.number().min(-1).max(1).optional().describe('slide: distance per cycle, a fraction of its box (the group or the frame)'), dy: z.number().min(-1).max(1).optional(),
  delay: num(0, 30, 0.05).optional().describe('seconds after its start before it moves'),
  times: z.number().int().min(1).max(50).optional().describe('cycles, then it rests; default loops to the end'),
  pivot: z.tuple([frac(), frac()]).optional().describe('turn point (spin, sway, wiggle, pulse), x,y fractions of its box; default the element centre'),
  along: z.string().max(40).optional().describe('follow: id of a path, circle or gear to ride (a gear: round its pitch circle)'),
  points: z.array(z.tuple([z.number().min(-0.5).max(1.5), z.number().min(-0.5).max(1.5)])).min(2).max(200).optional().describe('follow: the track as points, x,y fractions of its box'),
  d: z.string().max(4000).optional().describe('follow: the track as an SVG path in a 100 x 100 box mapped onto its box'),
  curve: z.boolean().optional().describe('follow: a smooth track through the points'),
  closed: z.boolean().optional().describe('follow: the track is a loop (points: last joins first); loops run round with no fade'),
  turn: z.boolean().optional().describe('follow: face along the track (draw it facing right)'),
  speed: num(0.01, 5, 0.01).optional().describe('follow: frame heights per second; else `every` is seconds per lap'),
  copies: z.number().int().min(1).max(24).optional().describe('follow: riders on the track, evenly spaced round a lap (a train of units on a belt); with `gap`, each starts `gap` s after the last'),
  gap: num(0, 30, 0.05).optional().describe('follow: seconds between copies starting'),
});
export type BoardMotion = z.infer<typeof BoardMotionSchema>;
export const BoardElementSchema = z.object({
  kind: z.enum(BOARD_KINDS),
  id: z.string().max(40).optional().describe('name, for arrows to connect'),
  word: z.number().int().optional().describe('word id it lands on (anchor clip, or `clip`); code turns it into its second in the cut'),
  clip: z.string().optional(),
  at: z.number().min(0).optional().describe('seconds from the board start; set by code from `word`'),
  x: num(-0.5, 1.5, 0.001).optional().describe('fraction of its box (the frame, or its group); a part may reach past its group'), y: num(-0.5, 1.5, 0.001).optional(), w: frac().optional(), h: frac().optional(),
  text: z.string().max(200).optional(), sub: z.string().max(120).optional(),
  lines: z.array(z.string().max(120)).max(12).optional().describe('terminal lines, typed one after another'),
  from: z.string().optional().describe('arrow: element id or "x,y" (fractions)'), to: z.string().optional(),
  bend: num(-400, 400).optional(), dashed: z.boolean().optional(),
  side: z.enum(['down', 'up', 'left', 'right']).optional().describe('brace: the side it sits on, its point and label facing out: down (default; under a span starting at x,y, w wide), up (over it), left or right (beside a span h tall)'),
  tone: z.enum(TONES).optional(), size: num(12, 200).optional().describe('text px; pill at least 4.5% of the frame height'),
  in: z.string().max(40).optional().describe('id of a group: x, y, w, h, points and d are then fractions of that group\'s box, and it moves and turns with it; with no word it draws just after the group, parts one by one'),
  points: z.array(z.tuple([z.number().min(-0.5).max(1.5), z.number().min(-0.5).max(1.5)])).min(2).max(200).optional().describe('path: the pen\'s points, x,y fractions of its box (the group or the frame)'),
  d: z.string().max(4000).optional().describe('path: an SVG path in a 100 x 100 box mapped onto x, y, w, h (default its whole box); for arcs and curves points cannot make'),
  curve: z.boolean().optional().describe('path: a smooth line through the points'),
  closed: z.boolean().optional().describe('path: join the last point to the first'),
  fill: z.boolean().optional().describe('path, circle, gear, icon: shade it in the look (hachure in sketch); a look with no fill gets a tint'),
  weight: num(1, 40).optional().describe('stroke width px'),
  icon: z.enum(ICON_NAMES).optional().describe('icon: one of a few ready-made pictures; compose the rest from paths'),
  pose: z.enum(POSE_NAMES).optional().describe('person: bust (head and shoulders, the default) or a stick figure: stand, wave, point, work (arms out at a bench), cheer'),
  flip: z.boolean().optional().describe('person: face left'),
  rotate: num(-360, 360).optional().describe('group, path, icon: turn it by degrees about its centre'),
  labelWord: z.number().int().optional().describe('arrow, box, icon, person: word id its label (text) writes on, after the shape; set the arrow\'s verb here'),
  labelAt: z.number().min(0).optional().describe('set by code from `labelWord`'),
  teeth: z.number().int().min(5).max(80).optional().describe('gear: teeth (default 12)'),
  depth: num(0.02, 0.5, 0.01).optional().describe('gear: tooth depth, share of its radius (default by teeth)'),
  mesh: z.string().max(40).optional().describe('gear: id of a gear this one meshes with; code places it touching that gear (x, y ignored), same tooth size, teeth lined up, and turns it the other way at the right ratio when that gear spins'),
  meshAngle: num(-360, 360).optional().describe('gear with mesh: which side of that gear it sits, degrees (0 right, 90 down, 180 left, -90 up)'),
  motion: BoardMotionSchema.optional().describe('light motion once drawn or on its own word; keep it subtle and on what the line is about'),
});
export type BoardElement = z.infer<typeof BoardElementSchema>;

export const BoardSchema = z.object({
  style: DrawingOverridesSchema.describe('one-off look: {preset: blueprint|editorial|neon|paper|sketch, stroke:{style: clean|glow|ink|cut|rough}, fill: none|tint|solid|paper|hachure|scribble, palette, board:{mode: card|panel|transparent}, ...}; over the edit\'s style'),
  panel: z.enum(['left', 'right']).describe('board.mode panel: which side the board takes'),
  elements: z.array(BoardElementSchema).min(1).max(120),
  tokens: DrawingSchema.optional().describe('set by code: the resolved look'),
  brandFonts: z.array(z.object({family: z.string(), file: z.string()})).max(4).optional().describe('set by code'),
});

export const BUILTIN_SCENES = {
  Title: {
    schema: TitleSchema, about: 'Full-screen title on a solid background; pro reveals word by word.',
    defaults: {text: 'Title', x: 0.5, y: 0.5, background: '#111111', color: '#ffffff', accent: '#ffd400', font: 'Inter', fontWeight: 800, fontSize: 120, shadowBlur: 0, shadowOpacity: 0.5, fade: false, motion: 'classic', reveal: 'words', speed: 1},
  },
  LowerThird: {
    schema: LowerThirdSchema, about: 'Name card on a transparent frame; arrives from the nearest edge.',
    defaults: {title: 'Name', subtitle: '', x: 0.15, y: 0.25, background: '#ffffff', color: '#111111', font: 'Inter', fontWeight: 800, fontSize: 56, subtitleSize: 31, radius: 24, shadowBlur: 30, shadowOpacity: 0.35, shadowDistance: 12, float: 0, glassBlur: 0, motion: 'classic', speed: 1},
  },
  Hook: {
    schema: HookSchema, about: 'Short-form hook: text on one rounded box with hollow joins between lines.',
    defaults: {text: 'The hook\non two lines', x: 0.5, y: 0.3, maxWidth: 0.8, color: '#111111', boxColor: '#ffffff', accent: '#fe2c55', font: 'Inter', fontWeight: 800, fontSize: 76, radius: 16, shadowOpacity: 0, speed: 1},
  },
  Annotate: {
    schema: AnnotateSchema, about: 'Hand-drawn underline, circle, strike or box drawn on, then erased from its tail.',
    defaults: {shape: 'underline', x: 0.3, y: 0.45, width: 0.4, height: 0.1, color: '#ffd400', thickness: 10, glow: 0, speed: 1, seed: 1},
  },
  Sparkles: {
    schema: SparklesSchema, about: 'Twinkling star icons over an area.',
    defaults: {count: 14, x: 0.05, y: 0.05, width: 0.9, height: 0.5, size: 60, color: '#ffe27a', glow: 18, twinkles: 3, seed: 1},
  },
  ProgressBar: {
    schema: ProgressBarSchema, about: 'Bar that fills left to right over its whole duration.',
    defaults: {y: 0, height: 12, color: '#ffd400', track: '#ffffff33'},
  },
  Rec: {
    schema: RecSchema, about: 'Blinking REC dot and label.',
    defaults: {text: 'REC', x: 0.85, y: 0.05, size: 48, color: '#ff2a2a', textColor: '#ffffff', font: 'Inter', blinksPerSecond: 1},
  },
  WordStack: {
    schema: WordStackSchema, about: '"3D" stacked words: each lands with a blur reveal while the group pulls back.',
    defaults: {text: 'Let me show you how *3D* this can look', times: '', every: 0.22, x: 0.5, y: 0.45, width: 0.6, height: 0.3, seed: 1, font: 'Inter', fontWeight: 700, fontSize: 90, color: '#ffffff', keyFont: 'Inter', keyItalic: true, keySize: 220, keyColor: '#ffffff', zoom: 0.25, blur: 24, shadowBlur: 20, shadowOpacity: 0.4},
  },
  Board: {
    schema: BoardSchema, about: 'Drawn diagram that builds up as it is said: each element lands on its own word and draws on (blueprint, editorial, neon, paper or hand-drawn sketch look). Up to 90 s.',
    defaults: {style: {}, panel: 'right', elements: [{kind: 'title', text: 'Title', at: 0}]},
  },
  Flash: {
    schema: FlashSchema, about: 'Transition: glow grows to a full white frame at its middle; place it across a cut.', transition: true,
    defaults: {x: 0.5, y: 0.5, color: '#ffffff', spread: 2},
  },
} as const satisfies Record<string, {schema: z.ZodObject; about: string; defaults: Record<string, unknown>; transition?: boolean}>;

export type BuiltinScene = keyof typeof BUILTIN_SCENES;
export const BUILTIN_NAMES = Object.keys(BUILTIN_SCENES) as BuiltinScene[];
