// Editing pace (EditDoc v11): how calm or tight the cut runs. A preset
// (calm / normal / tight) sets concrete knobs; knobs given by hand win over
// it; sections give a word range of one clip its own preset and knobs.
// "normal" with no knobs is the edit as it always was: the style's numbers
// and the cutter's own pads. Pure: no I/O.
import { z } from "zod";
import type { EditStyle } from "./style";

export const PACE_PRESETS = ["calm", "normal", "tight"] as const;
export type PacePreset = (typeof PACE_PRESETS)[number];
export const ZOOM_FREQUENCIES = ["none", "low", "medium", "high"] as const;
export type ZoomFrequency = (typeof ZOOM_FREQUENCIES)[number];
/**
 * Seconds a cut should run per punch-in, by zoom frequency: code's own
 * zooms start at least this far apart, and set_zooms warns past one per
 * this many seconds. A talking head reads a zoom every 20-30 s as stress;
 * more reads as a tic. Our pick, from creator feedback on real cuts.
 */
export const ZOOM_EVERY: Record<ZoomFrequency, number> = { none: Infinity, low: 25, medium: 15, high: 8 };
/** Least wide time, seconds, between the end of one agent zoom and the start of the next: closer is dropped. */
export const ZOOM_MIN_GAP: Record<ZoomFrequency, number> = { none: Infinity, low: 8, medium: 6, high: 4 };

export const paceKnobsSchema = z.object({
  /** Pauses longer than this, seconds, are cut out of a segment. */
  pauseOver: z.number().min(0.1).max(10).optional(),
  /** Breath kept before the first word of a piece, seconds. */
  breathBefore: z.number().min(0).max(0.5).optional(),
  /** Breath kept after the last word of a piece, seconds. */
  breathAfter: z.number().min(0).max(1).optional(),
  /** A pause is cut only when that saves this much, seconds: less is a stutter. */
  minTrim: z.number().min(0.05).max(2).optional(),
  /** Segments shorter than this, seconds, are flagged by the checks. */
  minSegment: z.number().min(0).max(30).optional(),
  /** Kept pauses longer than this, seconds, are listed by the review. */
  pauseWarn: z.number().min(0.2).max(10).optional(),
  /** How often zooms come: none, low (about one per 25 s), medium (one per 15 s, + hook push), high (one per 8 s, + a push on each beat). See ZOOM_EVERY. */
  zooms: z.enum(ZOOM_FREQUENCIES).optional(),
  /** Cuts a minute the checks compare against. */
  cutsPerMinute: z.number().min(0).max(120).optional(),
  /** Pause kept between phrases by clean-by-level, seconds. */
  cleanPause: z.number().min(0.05).max(1.5).optional(),
}).strict();
export type PaceKnobs = z.infer<typeof paceKnobsSchema>;
export type ResolvedPace = Required<PaceKnobs>;

/** A word range of one clip (word ids, inclusive) at its own pace. */
export const paceSectionSchema = z.object({
  clipId: z.string().min(1).max(120),
  from: z.number().int().nonnegative(),
  to: z.number().int().nonnegative(),
  preset: z.enum(PACE_PRESETS).optional(),
  knobs: paceKnobsSchema.optional(),
  note: z.string().max(200).optional(),
}).strict().refine(s => s.to >= s.from, "a section ends on or after its first word");
export type PaceSection = z.infer<typeof paceSectionSchema>;

export const paceSchema = z.object({
  preset: z.enum(PACE_PRESETS).default("normal"),
  knobs: paceKnobsSchema.default({}),
  sections: z.array(paceSectionSchema).max(200).default([]),
}).strict();
export type Pace = z.infer<typeof paceSchema>;

/** The cutter's own breath around kept words (normal pace). */
export const PACE_BREATH = { before: 0.08, after: 0.14 } as const;
/** The cutter's least pause worth a cut, and clean-by-level's kept pause (normal pace). */
export const PACE_MIN_TRIM = 0.25, PACE_CLEAN_PAUSE = 0.25;
/** The review's kept-pause line (normal pace). */
export const PACE_PAUSE_WARN = 1;

const order = (f: ZoomFrequency) => ZOOM_FREQUENCIES.indexOf(f);
const atMost = (f: ZoomFrequency, cap: ZoomFrequency) => (order(f) > order(cap) ? cap : f);
const atLeast = (f: ZoomFrequency, floor: ZoomFrequency) => (order(f) < order(floor) ? floor : f);
const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * A preset's knobs over the style's pace. Normal is the style as it is.
 * Calm keeps pauses up to 1.2 s (or the style's, if longer), more breath,
 * cuts a pause only when that saves 0.4 s, few punch-ins. Tight cuts pauses
 * over 0.35 s (or the style's, if shorter), less breath, more punch-ins.
 */
export function presetKnobs(style: EditStyle["pace"], preset: PacePreset): ResolvedPace {
  const normal: ResolvedPace = {
    pauseOver: style.maxPauseSeconds, breathBefore: PACE_BREATH.before, breathAfter: PACE_BREATH.after,
    minTrim: PACE_MIN_TRIM, minSegment: style.minShotSeconds / 2, pauseWarn: PACE_PAUSE_WARN,
    zooms: style.zoomFrequency, cutsPerMinute: style.targetCutsPerMinute, cleanPause: PACE_CLEAN_PAUSE,
  };
  if (preset === "calm") return {
    pauseOver: Math.max(style.maxPauseSeconds, 1.2), breathBefore: 0.12, breathAfter: 0.3,
    minTrim: 0.4, minSegment: Math.max(normal.minSegment, 1.5), pauseWarn: 2,
    zooms: atMost(style.zoomFrequency, "low"), cutsPerMinute: r2(style.targetCutsPerMinute * 0.6), cleanPause: 0.45,
  };
  if (preset === "tight") return {
    pauseOver: Math.min(style.maxPauseSeconds, 0.35), breathBefore: 0.05, breathAfter: 0.1,
    minTrim: 0.15, minSegment: Math.min(normal.minSegment, 0.5), pauseWarn: 0.7,
    zooms: atLeast(style.zoomFrequency, "medium"), cutsPerMinute: r2(style.targetCutsPerMinute * 1.5), cleanPause: 0.15,
  };
  return normal;
}

const defined = (k: PaceKnobs | undefined): PaceKnobs =>
  Object.fromEntries(Object.entries(k ?? {}).filter(([, v]) => v !== undefined)) as PaceKnobs;

/** The project's own knobs: its preset, then its knobs. */
export function projectPace(style: EditStyle["pace"], pace: Pace | undefined): ResolvedPace {
  return { ...presetKnobs(style, pace?.preset ?? "normal"), ...defined(pace?.knobs) };
}

/**
 * The knobs at word `word` of clip `clipId`: the last section holding it
 * (its preset, else the project's; the project's knobs only where the section
 * keeps the project's preset; then the section's knobs), else the project's.
 */
export function paceAt(style: EditStyle["pace"], pace: Pace | undefined, clipId: string, word: number): ResolvedPace {
  const s = [...(pace?.sections ?? [])].reverse().find(x => x.clipId === clipId && x.from <= word && word <= x.to);
  if (!s) return projectPace(style, pace);
  const base = s.preset ? presetKnobs(style, s.preset) : projectPace(style, pace);
  return { ...base, ...defined(s.knobs) };
}

/** True when the pace changes nothing: no pace, or normal with no knobs and no sections. */
export const paceIsDefault = (pace: Pace | undefined) =>
  !pace || (pace.preset === "normal" && !Object.keys(defined(pace.knobs)).length && !pace.sections.length);

/** The pace in a few lines, for the agent. */
export function paceText(style: EditStyle["pace"], pace: Pace | undefined): string {
  const line = (k: ResolvedPace) => `pauses over ${k.pauseOver}s cut (only when that saves ${k.minTrim}s), breath ${k.breathBefore}s before / ${k.breathAfter}s after, `
    + `segments under ${r2(k.minSegment)}s flagged, kept pauses over ${k.pauseWarn}s listed, zooms ${k.zooms}, about ${k.cutsPerMinute} cuts/min, clean keeps ${k.cleanPause}s`;
  const own = defined(pace?.knobs);
  const head = `pace ${pace?.preset ?? "normal"}${Object.keys(own).length ? ` + ${JSON.stringify(own)}` : ""}${paceIsDefault(pace) ? " (the default: the style's own)" : ""}: ${line(projectPace(style, pace))}`;
  const secs = (pace?.sections ?? []).map((s, k) => {
    const sk = defined(s.knobs);
    return `section ${k + 1}: ${s.clipId} words ${s.from}-${s.to} ${s.preset ?? "(project preset)"}${Object.keys(sk).length ? ` + ${JSON.stringify(sk)}` : ""}${s.note ? ` (${s.note})` : ""}: ${line(paceAt(style, pace, s.clipId, s.from))}`;
  });
  return [head, ...secs].join("\n");
}
