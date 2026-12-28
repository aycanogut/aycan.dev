import * as THREE from 'three';

/** How much of the shadow light's own shadow falls on the desk: 0 = none, 1 = all of it. */
const SHADOW_STRENGTH = 0.8;

/** How bright the room's lamps are, from 0 (out) to 1; shared by all baked surfaces. */
export const roomLight = { value: 1 };

/** A picture of something up close, which can be projected on the room's surfaces. */
export const closeUp = {
  map: { value: null as THREE.Texture | null },
  /** From the room to the picture: the camera that took it. */
  camera: { value: new THREE.Matrix4() },
  /** How much of it is seen, 0…1. */
  share: { value: 0 },
  /** How wide its edges are that fade into the room's own colours, as a part of the picture. */
  softEdge: { value: 0 },
};

interface Options {
  /** Shines by itself, like a screen: stays as it is with the lamps out. */
  glows?: boolean;
  /** The surface's colours with the room's light already in them. */
  map: THREE.Texture | null;
  /**
   * How much light arrives from every direction (spherical harmonics). Given, the surface
   * gets lighter or darker as it turns away from how it was when its light was baked.
   */
  light?: THREE.Vector3[];
  /** Can have the picture of something up close projected on it, or has nothing else. */
  closeUps?: 'too' | 'only';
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
  glows = false,
  closeUps,
}: Options) {
  const defines: Record<string, string> = {};
  if (map) defines.BAKED_MAP = '';
  if (light) defines.RELIGHT = '';
  if (shadows) defines.SHADOWS = '';
  if (strands) defines.STRANDS = '';
  if (closeUps) defines.CLOSE_UP = '';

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
  material.uniforms.roomLight = glows ? { value: 1 } : roomLight;
  // Set afterwards: `merge` would have copied the texture.
  material.uniforms.map = { value: map };
  if (closeUps) {
    material.uniforms.closeUp = closeUp.map;
    material.uniforms.closeUpCamera = closeUp.camera;
    material.uniforms.closeUpSoftEdge = closeUp.softEdge;
    material.uniforms.closeUpShare = closeUps === 'only' ? { value: 1 } : closeUp.share;
  }
  return material;
}

const vertexShader = /* glsl */ `
#include <common>
#include <color_pars_vertex>
#include <skinning_pars_vertex>
#include <shadowmap_pars_vertex>

varying vec2 vMapUv;
varying float vHeight;
#ifdef CLOSE_UP
  uniform mat4 closeUpCamera;
  varying vec4 vOnPicture;
#endif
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
  #ifdef CLOSE_UP
    vOnPicture = closeUpCamera * worldPosition;
  #endif
  #include <shadowmap_vertex>
}
`;

const fragmentShader = /* glsl */ `
uniform float shadowStrength;
uniform float roomLight;
uniform float opacity;
#ifdef BAKED_MAP
  uniform sampler2D map;
#endif
#ifdef CLOSE_UP
  uniform sampler2D closeUp;
  uniform float closeUpShare;
  uniform float closeUpSoftEdge;
  varying vec4 vOnPicture;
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
  #ifdef CLOSE_UP
    vec2 onPicture = vOnPicture.xy / vOnPicture.w * 0.5 + 0.5;
    vec2 toEdge = 0.5 - abs(onPicture - 0.5);
    float isInside = closeUpSoftEdge > 0.0 ? smoothstep(0.0, closeUpSoftEdge, min(toEdge.x, toEdge.y)) : 1.0;
    diffuseColor.rgb = mix(diffuseColor.rgb, texture2D(closeUp, onPicture).rgb, closeUpShare * isInside);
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

  // Night comes in through the window when the lamps are out.
  diffuseColor.rgb *= mix(vec3(0.035, 0.045, 0.11), vec3(1.0), roomLight);

  gl_FragColor = vec4(diffuseColor.rgb, diffuseColor.a * opacity);
  #include <colorspace_fragment>
}
`;
