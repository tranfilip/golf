/**
 * One film for the whole game. Every course, every hour and every weather is taken with it: the light of a scene may be as
 * bright as it likes, in the end it goes through the same curve. That gives deep shadows, soft highlights and full colours.
 * Marks that only help the player are not a part of the scene, they are left as they are, see `UNTOUCHED`.
 */
import * as THREE from "three";

/**
 * How bright the picture is taken, and how much the brightest light is lifted: a plain white in full sun has to come out
 * white. Contrast and full colours come from the curve itself.
 */
const FILM = { exposure: 0.75, white: 1.2 };

type Row = readonly [number, number, number];
/** A matrix for the shader, given row by row. */
const matrix = (k: number, ...rows: readonly [Row, Row, Row]) =>
  `mat3(${[0, 1, 2].flatMap((c) => rows.map((r) => (r[c] * k).toFixed(6))).join(", ")})`;

// The curve is the ACES fit that three.js has too. The exposure and the lift are a part of its matrices already, so the
// whole film costs no more than two of them for each pixel.
THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(
  "vec3 CustomToneMapping( vec3 color ) { return color; }",
  `vec3 CustomToneMapping( vec3 color ) {
    vec3 v = ${matrix(FILM.exposure / 0.6, [0.59719, 0.35458, 0.04823], [0.076, 0.90834, 0.01566], [0.0284, 0.13383, 0.83777])} * color;
    v = ( v * ( v + 0.0245786 ) - 0.000090537 ) / ( v * ( 0.983729 * v + 0.4329510 ) + 0.238081 );
    return clamp( ${matrix(FILM.white, [1.60475, -0.53108, -0.07367], [-0.10208, 1.10813, -0.00605], [-0.00327, -0.07276, 1.07602])} * v, 0.0, 1.0 );
  }`,
);
// From light to the numbers of the screen it is a power, which three square roots come as close to as anybody can see. They pay for the film.
THREE.ShaderChunk.colorspace_fragment = `#ifdef TONE_MAPPING
  {
    vec3 light = max( gl_FragColor.rgb, vec3( 0.0 ) );
    vec3 root = sqrt( light );
    vec3 fourth = sqrt( root );
    gl_FragColor.rgb = max( 0.662002687 * root + 0.684122060 * fourth - 0.323583601 * sqrt( fourth ) - 0.0225411470 * light, vec3( 0.0 ) );
  }
#else
  gl_FragColor = linearToOutputTexel( gl_FragColor );
#endif`;

/** Loads the film into the renderer of the game. The dressing room has a renderer of its own and shows clothes as they are. */
export function load(gl: THREE.WebGLRenderer): void {
  gl.toneMapping = THREE.CustomToneMapping;
}

/** For the materials of lines, rings and arrows that belong to the game and not to the scene: their colours are those of its buttons. */
export const UNTOUCHED = { toneMapped: false } as const;
