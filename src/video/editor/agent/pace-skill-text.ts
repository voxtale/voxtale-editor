// Text for set_pace (pace-tools.ts) and its guide section (skill v35).
import {PACE_PRESETS} from '@voxtale/editdoc';

export const SET_PACE_DESCRIPTION=`How calm or tight the whole edit runs, and per section. Presets (${PACE_PRESETS.join(', ')}): normal is the default and the style's own pace; calm keeps pauses up to 1.2 s, more breath, fewer cuts and punch-ins, longer shortest segment; tight cuts pauses over 0.35 s, less breath, more punch-ins. knobs set one number over the preset ("calm but trim pauses over 1.5 s" = preset calm, knobs {pauseOver:1.5}). sections give a word range (clip + word ids) or a stretch of the cut (start/end output seconds, turned into its words now) its own preset and knobs; a later section wins where two overlap. Each field you pass replaces what was there; sections: [] clears them; preset "normal" with knobs {} and sections [] is the default again. With nothing passed it reports the pace. Code reads the pace at each word: pause cuts, breath, the short-segment check, the kept-pause review line, punch-ins. A segment's own pace (fast, slow) still works on top. Change it only when the creator or the brief asks, or the content plainly calls for it.`;

export const PACE_SKILL_TEXT=`### Edit pace (set_pace)

The default pace is normal: the style's own numbers, the edit as it has
always been cut. Leave it unless the creator or the brief asks for a pace
("calmer", "fewer cuts", "keep the pauses", "snappier", "tighter"), or the
content plainly calls for one (a meditation, a slow story). \`set_pace\`:

- \`preset\`: calm (pauses up to 1.2 s stay, more breath, a pause is cut only
  when that saves 0.4 s, fewer punch-ins), normal, or tight (pauses over
  0.35 s go, less breath, more punch-ins).
- \`knobs\`: one number over the preset, as the creator said it. "Calm but
  trim pauses over 1.5 s" is \`{preset:"calm",knobs:{pauseOver:1.5}}\`.
- \`sections\`: a part of the video at its own pace. "Calm intro, tight
  middle, calm takeaway" is preset calm with one tight section over the
  middle's words. Give word ids, or start/end seconds of the cut.

The cut rebuilds at once; no set_cut needed. check_cut shows the pace and
judges short segments and kept pauses by it. A segment's \`pace\`
(fast, slow) still shapes one stretch on top of it.
`;
