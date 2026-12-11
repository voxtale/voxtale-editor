// Agent text for native scenes, papercraft, pixel art and text behind the
// speaker: sections of skill v28 (./skill.ts). The tsx examples are checked
// by the scene gate in tests.

/** Scenes in general: the scene file shape (which tool to use is in the skill's Graphics process). */
export const SCENES_SKILL_TEXT = `## Native scenes (Remotion)

\`write_scene\` then \`render_scene\`: your own scene. A scene file:
\`\`\`tsx
import {AbsoluteFill, interpolate, useCurrentFrame, curves, clamp, z, color, num} from './kit';
import type {SceneBase} from './types';
export const schema = z.object({text: z.string(), accent: color('Accent'), size: num(40, 200)});
export const defaultProps: z.infer<typeof schema> = {text: 'Hi', accent: '#ffd400', size: 120};
export default function Scene(p: z.infer<typeof schema> & SceneBase) {
  const f = useCurrentFrame();
  const y = interpolate(f, [0, 20], [60, 0], {easing: curves.flowIn, ...clamp});
  return <AbsoluteFill style={{justifyContent: 'center', alignItems: 'center'}}>
    <div style={{transform: \`translateY(\${y}px)\`, fontSize: p.size, color: p.accent}}>{p.text}</div>
  </AbsoluteFill>;
}
\`\`\`
- Lay out in the 1080-px-short-side frame (useVideoConfig gives width and height); place by fractions of them.
- Everything comes from the frame: random(seed) from ./kit, never Math.random, Date or timers.
- Transparent where you draw nothing: the speaker shows through. An opaque scene (papercraft, pixel art) covers the frame; keep it short or use it as a cutaway.
- The gate and type check reject bad files with line numbers: fix and write again under the same name.
- Check the stills render_scene returns before you place it.`;

/** Papercraft scenes. */
export const PAPERCRAFT_SKILL_TEXT = `## Papercraft scenes

A papercraft scene is a photographed cardboard model: printed, cut cards unfold on a hinge from a printed ground, rise fast,
overshoot a little and settle; light comes from one side, soft shadows take the world's colour; a long lens looks down on the
model, a sharp band in the middle, blur above and below. Built on the papercraft lib (github.com/xikhar/papercraft, MIT).

### The laws
1. Everything is a sheet with a thickness: cut, fold, stack, slot; never a sculpted volume. Round upright things (trees, posts, tents) = two cards slotted in a cross; low things = one card facing the camera.
2. Matte, no gloss.
3. One key light from the side, a little toward the camera; soft shadows in the world's colour (amber by day, lilac on snow, night blue), never grey or black; every piece touches the ground.
4. Each print is a small paper collage: 3 to 5 inks in 3 values, one ornament, one contrasting accent; each layer has a short shadow and a light edge on the lit side.
5. The cut edge: a thin dark-brown line, a light highlight on the lit side only. Never a white halo all round.
6. A macro lens looking down (40-55°); the ground runs past every edge: no sky, horizon or table.
7. The palette comes from the subject, never from the example: a pale soft ground, one colour family carried by the pieces, contrasting accents; paper greens, cream not white, ink not black.
8. Dense and readable: a real model world (groups of 4 to 8 different pieces, at most 3 alike in view), not three props on a plain.
9. What you cross, pass under or enter is built (bridge, stairs, folded house), never a standing card.
10. Paper moves by turning on its folds: it rises fast, overshoots 8-15% with 2 or 3 quivers, settles in 1 s; nothing grows, stretches or fades in.
11. The world lives with its own things: 3 to 5 kinds (leaves, snow, birds, smoke, cloud shadows, animals), small and slow.

### The scene
\`\`\`tsx
import {z, color, num} from './kit';
import {PaperStage, P2, P3, createLife, type PaperHarness} from './paper';
import type {SceneBase} from './types';
export const schema = z.object({ground: color('Ground'), roof: color('Roofs'), start: num(0, 4, 0.1)});
type Props = z.infer<typeof schema>;
export const defaultProps: Props = {ground: '#d9cfb4', roof: '#c8513b', start: 0};
function build(p: Props) {
  return (H: PaperHarness) => {
    H.printGround(({washes}: any) => { washes([p.ground, P2.shade(p.ground, -0.05)]); /* this world's ground */ });
    // pieces: H.popup(outline, paint, {x, z, cross, sway, scale}), H.stack, H.dome, H.printed, H.lamp, H.glowing
    H.riseAt = 0.6; // the printed ground alone first, then the cards unfold
  };
}
export default function Scene(p: Props & SceneBase) {
  return <PaperStage options={{ground: p.ground, mood: 'day', view: {pitch: 47, dist: 66, target: [2, 1.5, -6]}}}
    build={build(p)} deps={[p.ground, p.roof]} start={p.start} />;
}
\`\`\`
- Import everything from './paper': PaperStage, P2 (shapes, prints, colours), P3 (material, cards, hinges, crosses, folds, platforms), paperMotion, createLife (the world's life), builtGround (bridge, stairs, ramp, terrace, house), and the full example COUNTRYSIDE + countryside. They are untyped (any): read the stage harness type PaperHarness for H.
- build(H) lays the world once. H gives printGround, popup, stack, dome, printed, cardOpts, lamp, glowing, setHero, heroWalk, onStep, onRestart, groundAt, inFrame, sharpAt, view, target, scene, camera, paper. deps: the props that rebuild the scene.
- Main colours are props (color('…')): the ground, the colour family, one or two accents, the hero's costume, the object that matters (5 to 8 at most). Derive other tints with P2.shade and P2.mix, not hard-coded.
- Time: every video frame replays the stage clock from 0 (60 steps a second). What moves beyond the hinges (a wheel, a lamp, the camera) goes in H.onStep((t, dt) => …) and resets in H.onRestart. Randomness: P2.rng(seed), never Math.random or the clock.
- Camera: options.view (pitch 40-55, dist, fov 24-32, target); it drifts gently by itself. One camera move per shot: in H.onStep move H.target or change H.view.dist, H.view.tyaw, H.view.tpitch.
- Light: options.mood: day, golden, dusk, night, or a preset from papercraft/reference/lights.json (overcast, mist, snow-bright, aquatic, hard-noon, soft-spring…); then options.light (colours, direction, leak = shadow colour) and options.lens (focusBand, maxBlur, haze, exposure). Focus on options.focus ([x, y, z]), else the hero, else target.
- A hero to follow (nearly always: a film is about someone): a paper puppet seen one card at a time: front when coming toward the camera, back when leaving, profile when crossing; never two faces mixed. viewFigure(H, {front, back, side, leg, legSide, legLen}): three drawings of body and head (P2.drawnPiece; the profile faces right and turns by itself), a leg front and side. Big head, small body, colours that cut against the ground, one costume detail, a pose that says its state.
  const fig = viewFigure(H, …); H.setHero(H.popup(null, null, {node: fig, height, x, z, scale}), {stride: fig.userData.stride}); then H.heroWalk([{at, x, z}, …], {lead: [dx, dz]}): it walks between points (two points at the same place = it stops), limbs swing, feet follow the ground or a bridge, the camera follows. To follow someone bring the camera close (dist 30-40, not 66): the hero is then 10-15% of the frame height.
- No text in the scene: a title goes on a separate graphic above, beside the subject.
- Cost: building prints every card (a few seconds for 200 pieces). One papercraft scene on screen at a time (each has its own WebGL context). Split a film into shots.
- A cut-out shape (shelter, arch, window, grid): P2.drawnPiece keeps only the outer outline; cut its openings with holes on H.popup.
- Tall things (chimneys, towers, a smoke source) leave the top of a down-looking frame: keep them in the middle band or nearer.
- Smoke: createLife().puffs (paper discs cut in a spiral); dirty smoke takes dark colours, not another shape.
- Write your own pieces. Read the countryside example to see how a recipe becomes code; never rebuild another subject from its parts, colours or river.

### Before the code
Write a short brief at the top of the file (subject, palette, light, lens, ground, layout, motion, life, banned), with numbers. Ask: would I write the same brief for another subject? If so, push palette, prints and silhouettes toward this subject (a dome on Mars: rust cards with rivets; a reef: scalloped corals).

### Story, then the shot
- The story first, from the request: what happens from start to end, what changes, what it ends on. An overview where nothing happens is not a story. Say the story you chose in your reply.
- A shot of 4-8 s (a hook: 3-4 s): 0.5-1 s of flat printed ground (H.riseAt), then the cards unfold in 1-1.5 s, near to far, then at least 2 s of living world (createLife).
- One opening per film: only the first shot starts flat; later shots open already unfolded (start 2-3 s) and alive.
- One camera move per shot: still with its drift, a slow track, or a slow pull-back; a slide from one framing to another takes ~0.9 s.
- Cuts between shots are hard cuts. Folding a world away (end of film): H.setOpen(false) once in H.onStep at the right time (a flag, reset in H.onRestart).

### Check the stills
One flat, one mid-unfold, one settled, one holding:
- Ground past every edge; no sky or horizon; a sharp band on the subject, blur above and below.
- Groups of different pieces, no copies; colours of this subject, not the example; shadows in the world's colour, never grey.
- Every piece touches the ground; thin cut edge lit on one side only; no card seen edge-on.
- Each print is a collage (3 values, an ornament, an accent), never a flat fill.
- During the unfold, cards turn on their fold; nothing grows or fades in.
When in doubt, take something out: calmer, softer, less.`;

/** Pixel-art scenes (the engine is in ./pixel). */
export const PIXEL_SKILL_TEXT = `## Pixel-art scenes

A pixel-art scene is drawn by code on a fine grid. Four choices make the look; all four together, or it looks like a blurred image blown up:
1. One fine grid only: everything is drawn at about 640 dots on the long side (360 × 640 vertical, 640 × 360 landscape), then scaled up with sharp pixels. Text, lines and moves land on that grid. Never big pixels beside small ones.
2. A short palette: one world = one colour family, near-black to light (5 to 6 tones), plus one warm accent kept for what gives light.
3. Dither instead of gradients: shadows, skies, halos and reflections are checkerboard dots, never a smooth fade.
4. Steps: 12 poses a second, moves of whole dots, no blur.
Signs of sloppy pixel art: squares too big (a grid 90 dots wide), flat fills with no shadow, a light with no halo, smoothed text on top, smooth motion.

### The engine (./pixel)
\`\`\`tsx
import {z, color} from './kit';
import {PixelCanvas, usePose, rgb, mix, dot, pixelFont, type Pix} from './pixel';
import type {SceneBase} from './types';
export const schema = z.object({sky: color('Sky, top'), sea: color('Sea'), lamp: color('Lamp')});
export const defaultProps: z.infer<typeof schema> = {sky: '#1b1f3a', sea: '#2d3f6b', lamp: '#ffb347'};
export default function Scene(p: z.infer<typeof schema> & SceneBase) {
  const {pose} = usePose();
  const ramp = [rgb(p.sky), rgb(p.sea)];
  return <PixelCanvas draw={(g: Pix) => {
    g.paint(0, 0, g.w, g.h, (x, y) => mix(ramp, y / g.h, x, y));
    const cx = Math.round(g.w * 0.7), cy = Math.round(g.h * 0.3), r = 40;
    g.paint(cx - r, cy - r, 2 * r, 2 * r, (x, y) => {const d = Math.hypot(x - cx, y - cy); return d < r && dot(x, y, (1 - d / r) ** 2) ? rgb(p.lamp) : null;});
    if (pose % 9 < 5) g.px(20, 20, rgb('#ffffff'));
  }} />;
}
\`\`\`
- Never draw in CSS (no border-radius, gradient, filter, opacity or transform on the canvas): everything goes through the canvas.
- Pix g: g.w, g.h (grid size), px, rect, paint(x, y, w, h, f) (dot by dot; with dot and mix: dithers, halos, volumes), line (dash), sprite(rows, x, y, colors, flip) (a drawing as rows of letters), text(s, x, y, {font, size, color, align, shadow}) (no smoothing), erase(a) (dithered exit), mirror(horizon, depth, shift, keep) (reflections).
- Place everything from g.w and g.h, never from 360 × 640 written in. Never scale a pixel scene in CSS: a dot would be 1.46 pixels and moiré the dither.
- Each colour is a prop (color('Sky, top')), and so is the subject's place (x, y).
- Randomness: random('star-' + i) from ./kit, never Math.random.

### Palette
- Darkest to lightest: ink (silhouettes, hard shadows), 3 background tones, a half-light, a light. Plus one warm accent for what gives light (lamp, sun, screen, fire). A second accent only if it means something else.
- Background and subject do not share their lightest tone: the subject stands out by value, not by outline.
- A new place or time = a new palette. Changing palette inside a scene is an event (night falling, an eclipse).
- Text takes the world's light tone, its shadow the ink, the key word the accent.

### Dither
- Where: a sky or sea (mix over 3 or 4 tones), the shadow side of a volume, the halo round a light (dense near it, fading with the square of distance), a beam, dust, a reflection.
- Never in text or in a drawing under about 20 dots: those stay flat.
- A halo stops at its radius (d < r && dot(…)): a squared dither computed past it draws the corners of its box.
- Light comes from one side in the whole film. A lit edge one dot wide on the light side makes the volume.

### The subject
- Silhouette first: in ink alone you must recognise the thing; if not, change pose or angle, not details.
- Big shapes by geometry in g.paint (disc, band, profile, cone); small things (boat, bird, figure, icon) as g.sprite.
- The subject takes real space: at least a quarter of the width.
- A walking figure: drive the limbs from the gesture. A step = a turning phase (8 poses a cycle); a leg is two strokes (hip, knee, foot), the foot lifts as it moves forward, the body drops one dot when the legs are apart, arms go against the legs. It moves forward by its stride each half-cycle, or the planted foot slides. A foot on a pedal, a hand on a bar: fix it to the object and solve the knee or elbow (two lengths, bent the right way).
- Size: a passer-by at least 55-60 dots tall, a hero (an animal on a bike) 150 dots wide. Frame the set to match: a street seen close, not a city from afar.
- Things that turn or scroll match the ground's speed: a wheel turns (speed ÷ radius) per pose; the background scrolls in planes, slower toward the distance.
- Water: g.mirror flips sky and set, offsets each row (ripples) and drops one in three; a few light glints under the light source.

### Motion
- Everything from usePose(): pose advances 12 times a second. Put events on twelfths of a second.
- A move is a whole number of dots (Math.round). An arrival keeps the pro rhythm (fast, then settling), sampled per pose: big steps, small steps, stop. Never MotionBlur or fades.
- A change of state happens at once, on one pose: a box filling, an object growing one dot, a lamp coming on. A change that matters can take a one-pose flash (the whole image dithered light).
- During a hold the world lives while the hero stays still: stars blinking, water rippling, a lamp turning, each on its own period (9, 5, 3 poses) so nothing beats together.
- A text exits with g.erase over its last 4 poses. A scene exits on a cut.

### Text
- The renderer ships Inter and JetBrains Mono, not a pixel font: pixelFont('JetBrains Mono', 700, size) drawn with g.text has no smoothing. Check in the stills that C does not read as O, nor 3 as 8: too bold and letters fill in.
- Sizes in grid dots: title 44-56, number 40-48, label 16-20. In vertical, nothing in the top 85 dots, the bottom 160 or the right 40 (app UI).
- Title: stacked capitals, left-aligned, typed 2 letters per pose with a block cursor; a pause at each line.
- Number: a label above, the number below, in a box with a 2-dot stroke and a hard shadow. It rolls (countSteps from ./kit) then lands on its real value.
- One text on screen at a time, beside the subject, never on it.

### Cuts
- Hard cuts. The best cut keeps a shape or pose in the same place from one world to the next (the Moon's disc becomes the one hiding the Sun).
- No mosaic wipes or filling cells.

### Check the stills
For each scene: one at the arrival, one holding, one at the text exit.
- The subject reads at a glance, and you know what to look at first.
- Nothing smooth: no soft edge, no continuous gradient, no smoothed letter.
- Every number and letter reads (C and O, 3 and 8).
- Text touches neither the subject nor the app-UI zones.`;

/** Text behind the speaker (place_graphic behindSubject). */
export const BEHIND_SUBJECT_SKILL_TEXT = `### Text behind the speaker
- place_graphic with behindSubject: true cuts the speaker out at export and draws them over the graphic: a big word that sits behind the head.
- Use it on a full-frame graphic that is see-through around its text, with the text large and partly behind the speaker, never so far behind that the word stops reading. Once or twice a video, on a line that matters.
- Not over b-roll (the speaker is not on screen there) or a pip shot.
- Needs the subject mask model; without it the graphic is drawn over the speaker and the render reports it. The stills you check do not show the cut-out: judge the overlap from the speaker's place in the frame.`;

/** Drawn diagram boards (the Board scene, ./draw): skill v36. The tsx example is checked by the scene gate in tests. */
export const BOARD_SKILL_TEXT = `## Drawn diagram boards

A board explains while the speaker talks: boxes, arrows, a terminal or a file draw on one by one, each on the word that names it. Use one when the creator explains how something works (a flow, a before and after, parts of a system); not for a single fact (a text card does that).

### The Board scene
\`render_scene\` with scene \`Board\`, then \`place_graphic\` on the anchor word. Each element names its \`word\` (word id); code turns words into seconds through the cut, so a recut moves each element with its word, and an element whose word is cut is left out (arrows to it too). \`render\` draws drifted boards again by itself. Up to 90 s; other scenes stay at 15 s.
\`\`\`json
{"scene": "Board", "seconds": 24, "anchor": {"clip": "a1", "word": 812},
 "props": {"style": {}, "panel": "right", "elements": [
  {"kind": "title", "text": "How a deploy works", "sub": "FIG. 01", "word": 812},
  {"kind": "box", "id": "repo", "x": 0.1, "y": 0.42, "w": 0.2, "h": 0.2, "text": "repo", "sub": "your code", "word": 820},
  {"kind": "box", "id": "ci", "x": 0.4, "y": 0.42, "w": 0.2, "h": 0.2, "text": "CI", "sub": "tests run", "word": 829},
  {"kind": "arrow", "from": "repo", "to": "ci", "text": "push", "word": 826},
  {"kind": "box", "id": "prod", "x": 0.7, "y": 0.42, "w": 0.2, "h": 0.2, "text": "prod", "tone": "good", "word": 841},
  {"kind": "arrow", "from": "ci", "to": "prod", "text": "green", "word": 838},
  {"kind": "cross", "x": 0.5, "y": 0.72, "word": 850},
  {"kind": "text", "x": 0.5, "y": 0.8, "text": "red: nothing ships", "tone": "bad", "word": 851}]}}
\`\`\`
Kinds: title, box, arrow, text, badge, pill, terminal (\`lines\` typed one after another), file, window, person, brace (\`side\`), tick, cross, dimension. Place by fractions of the frame (x, y: top-left for boxes, centre for marks and text). An arrow's \`from\`/\`to\` is an element id or "x,y"; \`bend\` curves it. \`tone\`: ink, muted, accent, good, warn, bad.

### Timing
- Draw only what is said: each element on the word that names it, never ahead of the speech. Code starts it a little before the word (the style's lead, 0.1-0.3 s).
- One new thing every 1-3 s. Words closer than 0.5 s: land them together or skip one.
- The board holds a beat after the last element (0.8 s or more) before it fades; end it on the line that closes the idea.
- The result names elements left out (their word is cut) and elements landing after the end: fix seconds or the word.

### Layout
- Title top-left. Steps read left to right, causes above effects. Three to six boxes; more is two boards.
- Same-rank boxes share a size and a row. Arrows go box edge to box edge; labels short (one or two words).
- Keep a margin of 8% round the frame; in vertical, leave the bottom quarter for captions.
- \`style.board.mode\`: card (full frame, a cutaway), panel (the board on one side, the speaker on the other; \`panel\` picks the side), transparent (lines over the footage). Panel suits a talking head; lay elements inside that half.
- Check the stills: every label reads, nothing touches, the last still shows the whole idea.

### The look
The look comes from the edit's style: \`set_drawing\` sets a style's preset (blueprint, the default; editorial; neon; paper) and any tokens (palette, board, stroke, fonts, motion) and returns a sample board; unset colours and fonts follow the brand. \`use_style\` with scope "folder" points a channel's folder at a style, so every video opened under it gets that look. A board's own \`style\` prop wins over all of these: use it for a one-off only (\`{"preset": "neon"}\`), never to restyle a channel. Keep one look for the whole video.

### Your own board (write_scene and ./draw)
For a layout Board cannot make, write a scene with the same pieces. Place in px of the 1080-short-side frame; you set each \`at\` (seconds from the scene start) from the words' times, so it does not follow a recut by itself: render it again after one.
\`\`\`tsx
import {z} from './kit';
import {DrawBoard, Title, Box, Arrow, Terminal, Mark} from './draw';
import type {SceneBase} from './types';
export const schema = z.object({preset: z.enum(['blueprint', 'editorial', 'neon', 'paper'])});
export const defaultProps: z.infer<typeof schema> = {preset: 'blueprint'};
export default function Scene(p: z.infer<typeof schema> & SceneBase) {
  return <DrawBoard preset={p.preset} durationFrames={p.durationFrames}>
    <Title text="Cache or database" kicker="FIG. 02" at={0} />
    <Box x={180} y={420} w={380} h={220} label="cache" sub="fast, forgets" at={0.8} />
    <Box x={1360} y={420} w={380} h={220} label="database" sub="slow, keeps" at={2.4} index={1} />
    <Arrow from={[560, 530]} to={[1360, 530]} label="miss" at={3.6} bend={-80} />
    <Terminal x={560} y={760} w={800} h={220} lines={['GET /user/42', 'cache miss', '200 in 41 ms']} at={4.4} />
    <Mark x={1800} y={300} kind="tick" at={6.2} />
  </DrawBoard>;
}
\`\`\`
- Wrap everything in DrawBoard (it draws the ground, fades in and out, and passes the look down). useDrawing() gives the tokens; useDrawOn(at) and useTyped(text, at) drive your own shapes.
- Other parts: Line, Label, Pill, Badge, FileCard, Window, Person, Brace, Dimension, Ticks.`;

/** Skill v44: draw the idea, not the words; compose from paths; motion; worked examples. A section of its own, outside the core. */
export const PICTURE_SKILL_TEXT = `## Picture the idea

A board that writes down what the speaker says fails: the captions already say it. Draw what the line means, as a picture a viewer gets at a glance, then let one or two parts move.

### Plan it first (before render_scene)
1. The idea in one line: what happens, changes or differs? ("a factory makes one thing many times; a lab makes something new each time")
2. The picture: a scene a child could sketch. Things, places, people; not nouns lifted from the script.
3. The objects, each as shapes: lines, curves, circles, closed outlines. A factory: saw-tooth roof, walls, chimney, door, belt, three crates. Five to twelve shapes a picture; past 25 is clutter.
4. The motion: one per picture, on what the line is about (crates glide, a flask bubbles, a figure works). It starts once drawn, or on its own word (\`motion.word\`).
5. Words last: one to three only where the picture cannot say it (a number, a name). Never the line just spoken.
Fail: boxes holding the speaker's words ("Factory / same thing, many units"). Pass: the factory itself, crates gliding past. render_scene, watch_cut and finish warn on a board of only boxes and pills, or one whose words are mostly the ones spoken over it.

### Draw from primitives
- \`path\`: \`points\` [[x, y], ...] the pen goes through, fractions of its box; \`closed\` shuts it, \`curve\` smooths it, \`fill\` shades it (hachure in sketch), \`dashed\`, \`weight\` (px). Or \`d\`: an SVG path in a 100 x 100 box set on x, y, w, h, for arcs.
- \`circle\`: centre x, y; width w (h for an oval).
- \`group\`: a box (x, y, w, h); elements join it with \`"in": "<group id>"\` and their numbers become fractions of it, so draw an object in its own 0-1 box, then place, \`rotate\` or move the group. A part with no word draws just after its group, one by one. Parts may reach a little past the box (-0.5 to 1.5).
- \`person\` with \`pose\`: stand, wave, point, work (arms out at a bench), cheer; \`flip\` faces left.
- \`icon\`: gear, flask, bulb, cloud, database, server, clock, magnifier, chart, warning. A shortcut, not a catalogue: a boat, a heart, a bridge, a road you draw from paths.
- A label: \`text\` on a box, arrow, icon or person; \`labelWord\` writes it on its own word.

### Motion
\`motion\`: {type, every (s a cycle), amount, delay, times, word, dx, dy, pivot}. slide moves by dx, dy (fractions of its box) and loops, fading at each end; copies with staggered \`delay\` make a stream. spin (a gear, a wheel), sway and wiggle (a sign, a plant, nerves), bob (smoke, a float), pulse (the thing that matters), blink, bubble (bubbles rise from it), gesture (a figure's arms). \`times\`: that many cycles, then rest. \`pivot\` [x, y]: turn about that point. It plays the same on every render. One or two moving parts a board; never move text.

### Example: factory vs lab, drawn from paths
"A factory makes the same thing a thousand times. A lab never makes the same thing twice." Sketch look, full frame.
\`\`\`json
[{"kind": "group", "id": "factory", "x": 0.04, "y": 0.2, "w": 0.44, "h": 0.62, "word": 301},
 {"kind": "path", "in": "factory", "closed": true, "fill": true, "points": [[0.02,0.42],[0.02,0.2],[0.16,0.34],[0.16,0.2],[0.3,0.34],[0.3,0.2],[0.44,0.34],[0.44,0.42]]},
 {"kind": "path", "in": "factory", "closed": true, "points": [[0.02,0.42],[0.56,0.42],[0.56,0.8],[0.02,0.8]]},
 {"kind": "path", "in": "factory", "points": [[0.47,0.42],[0.47,0.06],[0.55,0.06],[0.55,0.42]]},
 {"kind": "circle", "in": "factory", "x": 0.53, "y": -0.03, "w": 0.06, "motion": {"type": "bob"}},
 {"kind": "path", "in": "factory", "closed": true, "points": [[0.2,0.8],[0.2,0.6],[0.32,0.6],[0.32,0.8]]},
 {"kind": "path", "in": "factory", "points": [[0.56,0.86],[1,0.86]]},
 {"kind": "path", "in": "factory", "points": [[0.56,0.94],[1,0.94]]},
 {"kind": "path", "in": "factory", "closed": true, "fill": true, "tone": "accent", "word": 306, "points": [[0.57,0.75],[0.65,0.75],[0.65,0.85],[0.57,0.85]], "motion": {"type": "slide", "dx": 0.32, "delay": 0}},
 {"kind": "path", "in": "factory", "closed": true, "fill": true, "tone": "accent", "word": 306, "points": [[0.57,0.75],[0.65,0.75],[0.65,0.85],[0.57,0.85]], "motion": {"type": "slide", "dx": 0.32, "delay": 0.8}},
 {"kind": "path", "in": "factory", "closed": true, "fill": true, "tone": "accent", "word": 306, "points": [[0.57,0.75],[0.65,0.75],[0.65,0.85],[0.57,0.85]], "motion": {"type": "slide", "dx": 0.32, "delay": 1.6}},
 {"kind": "text", "x": 0.26, "y": 0.88, "text": "x1,000", "word": 308},
 {"kind": "group", "id": "lab", "x": 0.54, "y": 0.2, "w": 0.42, "h": 0.62, "word": 312},
 {"kind": "path", "in": "lab", "points": [[0,0.72],[1,0.72]], "weight": 5},
 {"kind": "icon", "in": "lab", "icon": "flask", "x": 0.06, "y": 0.48, "w": 0.2, "tone": "accent", "motion": {"type": "bubble"}},
 {"kind": "person", "in": "lab", "pose": "work", "x": 0.68, "y": 0.66, "h": 0.6, "word": 315, "motion": {"type": "gesture"}},
 {"kind": "path", "in": "lab", "curve": true, "dashed": true, "points": [[0.2,0.44],[0.32,0.22],[0.5,0.3],[0.68,0.1]]},
 {"kind": "icon", "in": "lab", "icon": "bulb", "x": 0.72, "y": 0, "w": 0.13, "tone": "warn", "word": 319, "motion": {"type": "pulse"}}]
\`\`\`
Two words of text; the rest is the picture.

### Example: debt that snowballs, no icons
"Miss one payment and the debt starts rolling downhill." Hill, a small ball at the top, a big one at the bottom, the track between.
\`\`\`json
[{"kind": "path", "closed": true, "fill": true, "points": [[0.06,0.3],[0.3,0.42],[0.6,0.66],[0.94,0.78],[0.94,0.86],[0.06,0.86]], "word": 410},
 {"kind": "circle", "x": 0.13, "y": 0.25, "w": 0.04, "word": 412},
 {"kind": "path", "curve": true, "dashed": true, "points": [[0.16,0.27],[0.4,0.4],[0.62,0.56],[0.76,0.6]], "word": 415},
 {"kind": "circle", "x": 0.82, "y": 0.6, "w": 0.16, "fill": true, "tone": "bad", "word": 418, "motion": {"type": "pulse", "times": 3}},
 {"kind": "text", "x": 0.82, "y": 0.42, "text": "$4,000", "tone": "bad", "word": 420}]
\`\`\``;
