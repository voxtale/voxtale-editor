// Fonts shipped in apps/editor-mcp/fonts (tools/fetch-fonts.py; licences
// beside the files). Captions, text cards and graphics can use them on any
// machine; any other font must be installed on the machine that renders.

/** A bundled family: its faces by weight (the name libass knows each face by, and the bold flag), and a note for the agent. */
export interface BundledFont {family:string;faces:Record<number,[name:string,bold:boolean]>;note:string}

const ramp=(family:string,weights:number[]):BundledFont['faces']=>Object.fromEntries(weights.map(w=>[w,
  w===400?[family,false]:w===700?[family,true]:[`${family} ${({500:'Medium',600:'SemiBold',800:'ExtraBold',900:'Black'} as Record<number,string>)[w]}`,false]]));
const one=(family:string):BundledFont['faces']=>({400:[family,false]});

/**
 * libass matches a font by its own family name, so each heavy face has its
 * own: Inter Black is "Inter Black", not Inter at weight 900 (that draws Inter Bold).
 */
export const BUNDLED_FONTS:BundledFont[]=[
  {family:'Inter',faces:ramp('Inter',[400,500,600,700,800,900]),note:'clean sans; titles and cards'},
  {family:'Montserrat',faces:ramp('Montserrat',[600,700,800,900]),note:'wide geometric sans; the caption default'},
  {family:'Poppins',faces:ramp('Poppins',[600,700,800,900]),note:'round geometric sans'},
  {family:'Oswald',faces:ramp('Oswald',[600,700]),note:'condensed sans'},
  {family:'Bebas Neue',faces:one('Bebas Neue'),note:'tall condensed caps, one weight'},
  {family:'Anton',faces:one('Anton'),note:'heavy condensed, one weight'},
  {family:'Bangers',faces:one('Bangers'),note:'comic caps, one weight'},
  {family:'Permanent Marker',faces:one('Permanent Marker'),note:'hand marker, one weight'},
  {family:'Kalam',faces:ramp('Kalam',[400,700]),note:'calm handwriting; the sketch board look'},
  {family:'Abril Fatface',faces:one('Abril Fatface'),note:'high-contrast display serif, one weight'},
  {family:'Pixelify Sans',faces:one('Pixelify Sans'),note:'pixel art, one weight'},
];

/** The bundled family by name, any case. */
export function bundledFont(family:string):BundledFont|undefined {
  const k=family.trim().toLowerCase();
  return BUNDLED_FONTS.find(f=>f.family.toLowerCase()===k);
}

/** One line per font for tool text: "Montserrat 600-900 (wide geometric sans)". */
export function bundledFontList():string {
  return BUNDLED_FONTS.map(f=>{
    const ws=Object.keys(f.faces).map(Number);
    return `${f.family}${ws.length>1?` ${ws[0]}-${ws.at(-1)}`:''} (${f.note})`;
  }).join('; ');
}
