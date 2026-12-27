import * as THREE from 'three';

/** How much of the shadow light's own shadow falls on the desk: 0 = none, 1 = all of it. */
const SHADOW_STRENGTH = 0.8;

interface Options {
  /** The surface's colours with the room's light already in them. */
  map: THREE.Texture | null;
  /**
   * How much light arrives from every direction (spherical harmonics). Given, the surface
   * gets lighter or darker as it turns away from how it was when its light was baked.
   */
  light?: THREE.Vector3[];
  /** Darkens where something moving casts its shadow, on the desk and what's on it. */
  shadows?: boolean;
  /** The map only has strands of hair in it, brightness and gaps; the colour is per corner. */
  strands?: boolean;
  /** Multiplies with a colour per corner. */
  vertexColors?: boolean;
  /** Below 1 it's see-through, like the net of the chair's back. */
  opacity?: number;
  side?: THREE.Side;
}

/**
 * A material whose light was calculated beforehand, in Blender, so it's drawn as it is: without lights, and without tone mapping, which the map already has.
 */
export function createBakedMaterial({
  map,
  light,
  shadows = false,
  strands = false,
  vertexColors = strands,
  opacity = 1,
  side = THREE.FrontSide,
}: Options) {
  const defines: Record<string, string> = {};
  if (map) defines.BAKED_MAP = '';
  if (light) defines.RELIGHT = '';
  if (shadows) defines.SHADOWS = '';
  if (strands) defines.STRANDS = '';

  const material = new THREE.ShaderMaterial({
    defines,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.lights,
      {
        shadowStrength: { value: SHADOW_STRENGTH },
        light: { value: light ?? [] },
        opacity: { value: opacity },
      },
    ]),
    vertexShader,
    fragmentShader,
    lights: true,
    vertexColors,
    transparent: opacity < 1,
    side,
    // Strands are cut out by multisampling, which needs no sorting.
    alphaToCoverage: strands,
  });
  // Set afterwards: `merge` would have copied the texture.
  material.uniforms.map = { value: map };
  return material;
}

const vertexShader = /* glsl */ `
#include <common>
#include <color_pars_vertex>
#include <skinning_pars_vertex>
#include <shadowmap_pars_vertex>

varying vec2 vMapUv;
varying float vHeight;
#ifdef RELIGHT
  /** Which way the surface faced when its light was baked, in the scene's axes. */
  attribute vec3 _bakednormal;
  varying vec3 vBakedNormal;
  varying vec3 vNormalNow;
#endif

void main() {
  vMapUv = uv;
  #include <color_vertex>

  #include <beginnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <defaultnormal_vertex>
  #ifdef RELIGHT
    vBakedNormal = _bakednormal;
    vNormalNow = mat3(modelMatrix) * objectNormal;
  #endif

  #include <begin_vertex>
  #include <skinning_vertex>
  #include <project_vertex>
  vec4 worldPosition = modelMatrix * vec4(transformed, 1.0);
  vHeight = worldPosition.y;
  #include <shadowmap_vertex>
}
`;

const fragmentShader = /* glsl */ `
uniform float shadowStrength;
uniform float opacity;
#ifdef BAKED_MAP
  uniform sampler2D map;
#endif

#include <common>
#include <color_pars_fragment>
#include <bsdfs>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>

varying vec2 vMapUv;
varying float vHeight;
#ifdef RELIGHT
  uniform vec3 light[9];
  varying vec3 vBakedNormal;
  varying vec3 vNormalNow;
#endif

void main() {
  vec4 diffuseColor = vec4(1.0);
  #ifdef BAKED_MAP
    diffuseColor = texture2D(map, vMapUv);
  #endif
  #ifdef STRANDS
    // An average strand leaves the corners' colour as it is.
    diffuseColor.rgb = sqrt(diffuseColor.rgb) * 1.6;
  #endif
  #include <color_fragment>

  #ifdef STRANDS
    // Sharpen the edges to about a pixel, so hair stays crisp at any size.
    diffuseColor.a = clamp((diffuseColor.a - 0.4) / max(fwidth(diffuseColor.a), 0.001) + 0.5, 0.0, 1.0);
    if (diffuseColor.a < 0.02) discard;
  #endif

  #ifdef RELIGHT
    vec3 before = shGetIrradianceAt(normalize(vBakedNormal), light);
    vec3 now = shGetIrradianceAt(normalize(vNormalNow), light);
    // Mostly the brightness: with all of the lamps' colours, white cloth looks dyed.
    vec3 change = now / max(before, vec3(0.01));
    change = mix(vec3(luminance(now) / max(luminance(before), 0.01)), change, 0.25);
    diffuseColor.rgb *= clamp(change, 0.5, 1.5);
  #endif

  #ifdef SHADOWS
    // The light of the floor and the chair was baked with the figure's legs in place.
    float onDesk = smoothstep(0.62, 0.67, vHeight);
    diffuseColor.rgb *= 1.0 - shadowStrength * onDesk * (1.0 - getShadowMask());
  #endif

  gl_FragColor = vec4(diffuseColor.rgb, diffuseColor.a * opacity);
  #include <colorspace_fragment>
}
`;
