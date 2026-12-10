import * as BABYLON from "./babylonCore.js";
import { seasonPresets } from "../constants.js";

// Sky textures:
// - ue-sky-clouds.webp:     UE 5.8.4 T_Sky_Clouds_M (kept for compatibility)
// - ue-sky-stars.png:       UE 5.8.4 T_Sky_Stars (512x512 seamless starfield)
// - ue-cloud-weather.webp:  UE 5.8.4 VolumetricClouds/CloudWeatherTexture (512x512)
// - ue-cloud-shape-3d.webp: UE 5.8.4 VolumetricClouds/T_NoiseShape64 (64^3 8x8 atlas)
// - ue-cloud-erosion-3d.webp: UE 5.8.4 VolumetricClouds/T_NoiseErosion (32^3 8x4 atlas)
// - moon-disc.webp:         Eternal Sagas / Vanguard MoonColor (256x256 softened disc)
export const UE_SKY_TEXTURES = Object.freeze({
  clouds: "/textures/sky/ue/ue-sky-clouds.webp",
  stars: "/textures/sky/ue/ue-sky-stars.png",
  weather: "/textures/sky/ue/ue-cloud-weather.webp",
  cloudShape3D: "/textures/sky/ue/ue-cloud-shape-3d.webp",
  cloudErosion3D: "/textures/sky/ue/ue-cloud-erosion-3d.webp",
  moon: "/textures/sky/ue/moon-disc.webp",
});

// Calibrated to closely match the visual vibe of every existing Shenmue sky
// texture (air00/air61 Day, air60 Dawn, air18/air66 Sunset, air25/air63 Evening
// & Night, air65 Overcast, air07/air64 Winter & Storm) while rendering with
// Unreal-inspired atmospheric scattering, drifting multi-layer clouds, and
// night starfield + moon.
export const SKY_MODE_PRESETS = Object.freeze({
  dawn: Object.freeze({
    zenithColor: Object.freeze([0.36, 0.48, 0.86]),
    midSkyColor: Object.freeze([0.78, 0.68, 0.84]),
    horizonColor: Object.freeze([0.30, 0.33, 0.48]),
    horizonBandColor: Object.freeze([0.46, 0.28, 0.18]),
    nadirColor: Object.freeze([0.16, 0.18, 0.28]),
    horizonFalloff: 3.1,
    horizonBandSharpness: 11.5,
    sunDirection: Object.freeze([-0.74, 0.14, 0.66]),
    sunDiscColor: Object.freeze([1.0, 0.90, 0.72]),
    sunHaloColor: Object.freeze([1.0, 0.66, 0.44]),
    sunDiscIntensity: 1.35,
    sunHaloStrength: 0.22,
    sunHaloG: 0.78,
    sunCosHalfApex: 0.99972,
    moonDirection: Object.freeze([0.52, 0.46, -0.72]),
    moonColor: Object.freeze([0.72, 0.80, 0.96]),
    moonIntensity: 0.10,
    cloudLitColor: Object.freeze([1.0, 0.84, 0.72]),
    cloudShadowColor: Object.freeze([0.34, 0.36, 0.52]),
    cloudRimColor: Object.freeze([1.0, 0.76, 0.54]),
    cloudCoverage: 0.44,
    cloudOpacity: 0.78,
    cloudHorizonBoost: 0.30,
    cloudShadowStrength: 1.25,
    cloudSilverLining: 0.46,
    cloudSpeed: 0.00075,
    cloudScale: 0.064,
    cloudDetailContrast: 1.15,
    starIntensity: 0.06,
  }),
  day: Object.freeze({
    zenithColor: Object.freeze([0.075, 0.22, 0.58]),
    midSkyColor: Object.freeze([0.17, 0.38, 0.76]),
    horizonColor: Object.freeze([0.46, 0.63, 0.88]),
    horizonBandColor: Object.freeze([0.10, 0.14, 0.20]),
    nadirColor: Object.freeze([0.24, 0.34, 0.50]),
    horizonFalloff: 3.4,
    horizonBandSharpness: 9.0,
    sunDirection: Object.freeze([0.52, 0.62, 0.59]),
    sunDiscColor: Object.freeze([1.0, 0.98, 0.90]),
    sunHaloColor: Object.freeze([0.98, 0.95, 0.86]),
    sunDiscIntensity: 1.50,
    sunHaloStrength: 0.15,
    sunHaloG: 0.82,
    sunCosHalfApex: 0.99978,
    moonDirection: Object.freeze([-0.48, 0.58, -0.66]),
    moonColor: Object.freeze([0.75, 0.84, 1.0]),
    moonIntensity: 0.0,
    cloudLitColor: Object.freeze([0.99, 0.99, 1.0]),
    cloudShadowColor: Object.freeze([0.42, 0.54, 0.76]),
    cloudRimColor: Object.freeze([1.0, 0.98, 0.92]),
    cloudCoverage: 0.48,
    cloudOpacity: 0.92,
    cloudHorizonBoost: 0.38,
    cloudShadowStrength: 1.45,
    cloudSilverLining: 0.38,
    cloudSpeed: 0.00085,
    cloudScale: 0.068,
    cloudDetailContrast: 1.32,
    starIntensity: 0.0,
  }),
  sunset: Object.freeze({
    zenithColor: Object.freeze([0.82, 0.60, 0.30]),
    midSkyColor: Object.freeze([0.95, 0.55, 0.22]),
    horizonColor: Object.freeze([0.86, 0.34, 0.12]),
    horizonBandColor: Object.freeze([0.28, 0.12, 0.03]),
    nadirColor: Object.freeze([0.36, 0.15, 0.08]),
    horizonFalloff: 2.7,
    horizonBandSharpness: 7.5,
    sunDirection: Object.freeze([0.76, 0.14, 0.63]),
    sunDiscColor: Object.freeze([1.0, 0.92, 0.64]),
    sunHaloColor: Object.freeze([1.0, 0.54, 0.16]),
    sunDiscIntensity: 1.65,
    sunHaloStrength: 0.28,
    sunHaloG: 0.78,
    sunCosHalfApex: 0.99966,
    moonDirection: Object.freeze([-0.62, 0.42, -0.66]),
    moonColor: Object.freeze([0.78, 0.84, 0.96]),
    moonIntensity: 0.0,
    cloudLitColor: Object.freeze([1.0, 0.80, 0.38]),
    cloudShadowColor: Object.freeze([0.38, 0.14, 0.08]),
    cloudRimColor: Object.freeze([1.0, 0.72, 0.24]),
    cloudCoverage: 0.50,
    cloudOpacity: 0.93,
    cloudHorizonBoost: 0.34,
    cloudShadowStrength: 1.85,
    cloudSilverLining: 0.68,
    cloudSpeed: 0.00080,
    cloudScale: 0.066,
    cloudDetailContrast: 1.42,
    starIntensity: 0.0,
  }),
  menuSunset: Object.freeze({
    zenithColor: Object.freeze([0.24, 0.24, 0.56]),
    midSkyColor: Object.freeze([0.64, 0.24, 0.44]),
    horizonColor: Object.freeze([0.94, 0.35, 0.12]),
    horizonBandColor: Object.freeze([0.18, 0.05, 0.01]),
    nadirColor: Object.freeze([0.24, 0.10, 0.16]),
    horizonFalloff: 2.25,
    horizonBandSharpness: 7.5,
    sunDirection: Object.freeze([0.78, 0.052, 0.62]),
    sunDiscColor: Object.freeze([1.0, 0.94, 0.38]),
    sunHaloColor: Object.freeze([1.0, 0.68, 0.10]),
    sunDiscIntensity: 2.2,
    sunHaloStrength: 0.12,
    sunHaloG: 0.88,
    sunCosHalfApex: 0.99968,
    sunRayStrength: 0.50,
    moonDirection: Object.freeze([-0.62, 0.42, -0.66]),
    moonColor: Object.freeze([0.78, 0.84, 0.96]),
    moonIntensity: 0.0,
    cloudLitColor: Object.freeze([1.0, 0.26, 0.44]),
    cloudShadowColor: Object.freeze([0.13, 0.06, 0.26]),
    cloudRimColor: Object.freeze([1.0, 0.56, 0.16]),
    cloudCoverage: 0.58,
    cloudOpacity: 0.97,
    cloudHorizonBoost: 0.10,
    cloudShadowStrength: 2.35,
    cloudSilverLining: 0.95,
    cloudSpeed: 0.00072,
    cloudScale: 0.088,
    cloudDetailContrast: 1.85,
    starIntensity: 0.0,
  }),
  evening: Object.freeze({
    zenithColor: Object.freeze([0.015, 0.026, 0.092]),
    midSkyColor: Object.freeze([0.028, 0.050, 0.148]),
    horizonColor: Object.freeze([0.078, 0.095, 0.205]),
    horizonBandColor: Object.freeze([0.065, 0.042, 0.090]),
    nadirColor: Object.freeze([0.018, 0.024, 0.062]),
    horizonFalloff: 3.5,
    horizonBandSharpness: 10.0,
    sunDirection: Object.freeze([0.84, -0.14, 0.52]),
    sunDiscColor: Object.freeze([0.95, 0.48, 0.20]),
    sunHaloColor: Object.freeze([0.36, 0.22, 0.34]),
    sunDiscIntensity: 0.0,
    sunHaloStrength: 0.12,
    sunHaloG: 0.65,
    sunCosHalfApex: 0.9997,
    moonDirection: Object.freeze([0.56, 0.46, 0.69]),
    moonColor: Object.freeze([0.80, 0.88, 1.0]),
    moonIntensity: 0.68,
    cloudLitColor: Object.freeze([0.12, 0.16, 0.28]),
    cloudShadowColor: Object.freeze([0.020, 0.032, 0.085]),
    cloudRimColor: Object.freeze([0.28, 0.38, 0.58]),
    cloudCoverage: 0.34,
    cloudOpacity: 0.62,
    cloudHorizonBoost: 0.28,
    cloudShadowStrength: 1.0,
    cloudSilverLining: 0.26,
    cloudSpeed: 0.00065,
    cloudScale: 0.062,
    cloudDetailContrast: 1.1,
    starIntensity: 0.85,
  }),
  night: Object.freeze({
    zenithColor: Object.freeze([0.008, 0.016, 0.058]),
    midSkyColor: Object.freeze([0.014, 0.028, 0.090]),
    horizonColor: Object.freeze([0.034, 0.056, 0.130]),
    horizonBandColor: Object.freeze([0.016, 0.038, 0.065]),
    nadirColor: Object.freeze([0.008, 0.014, 0.038]),
    horizonFalloff: 3.7,
    horizonBandSharpness: 11.0,
    sunDirection: Object.freeze([0.82, -0.34, 0.46]),
    sunDiscColor: Object.freeze([0.2, 0.2, 0.3]),
    sunHaloColor: Object.freeze([0.04, 0.07, 0.14]),
    sunDiscIntensity: 0.0,
    sunHaloStrength: 0.04,
    sunHaloG: 0.60,
    sunCosHalfApex: 0.9997,
    moonDirection: Object.freeze([0.56, 0.50, 0.66]),
    moonColor: Object.freeze([0.86, 0.92, 1.0]),
    moonIntensity: 0.95,
    cloudLitColor: Object.freeze([0.068, 0.105, 0.185]),
    cloudShadowColor: Object.freeze([0.012, 0.020, 0.052]),
    cloudRimColor: Object.freeze([0.24, 0.35, 0.56]),
    cloudCoverage: 0.30,
    cloudOpacity: 0.58,
    cloudHorizonBoost: 0.26,
    cloudShadowStrength: 0.95,
    cloudSilverLining: 0.30,
    cloudSpeed: 0.00060,
    cloudScale: 0.062,
    cloudDetailContrast: 1.08,
    starIntensity: 1.25,
  }),
  overcast: Object.freeze({
    zenithColor: Object.freeze([0.58, 0.62, 0.70]),
    midSkyColor: Object.freeze([0.70, 0.73, 0.79]),
    horizonColor: Object.freeze([0.84, 0.83, 0.78]),
    horizonBandColor: Object.freeze([0.08, 0.08, 0.06]),
    nadirColor: Object.freeze([0.48, 0.50, 0.55]),
    horizonFalloff: 2.6,
    horizonBandSharpness: 8.0,
    sunDirection: Object.freeze([0.52, 0.62, 0.58]),
    sunDiscColor: Object.freeze([0.96, 0.95, 0.90]),
    sunHaloColor: Object.freeze([0.88, 0.87, 0.82]),
    sunDiscIntensity: 0.0,
    sunHaloStrength: 0.16,
    sunHaloG: 0.58,
    sunCosHalfApex: 0.9995,
    moonDirection: Object.freeze([-0.44, 0.60, -0.67]),
    moonColor: Object.freeze([0.72, 0.78, 0.88]),
    moonIntensity: 0.0,
    cloudLitColor: Object.freeze([0.91, 0.91, 0.89]),
    cloudShadowColor: Object.freeze([0.52, 0.56, 0.65]),
    cloudRimColor: Object.freeze([0.95, 0.94, 0.90]),
    cloudCoverage: 0.85,
    cloudOpacity: 0.94,
    cloudHorizonBoost: 0.22,
    cloudShadowStrength: 0.92,
    cloudSilverLining: 0.18,
    cloudSpeed: 0.0010,
    cloudScale: 0.048,
    cloudDetailContrast: 0.95,
    starIntensity: 0.0,
  }),
  storm: Object.freeze({
    zenithColor: Object.freeze([0.24, 0.26, 0.33]),
    midSkyColor: Object.freeze([0.33, 0.35, 0.42]),
    horizonColor: Object.freeze([0.44, 0.46, 0.53]),
    horizonBandColor: Object.freeze([0.03, 0.03, 0.05]),
    nadirColor: Object.freeze([0.22, 0.24, 0.30]),
    horizonFalloff: 2.8,
    horizonBandSharpness: 8.5,
    sunDirection: Object.freeze([0.48, 0.54, 0.69]),
    sunDiscColor: Object.freeze([0.72, 0.74, 0.80]),
    sunHaloColor: Object.freeze([0.52, 0.55, 0.62]),
    sunDiscIntensity: 0.0,
    sunHaloStrength: 0.08,
    sunHaloG: 0.52,
    sunCosHalfApex: 0.9995,
    moonDirection: Object.freeze([-0.44, 0.60, -0.67]),
    moonColor: Object.freeze([0.55, 0.62, 0.74]),
    moonIntensity: 0.0,
    cloudLitColor: Object.freeze([0.60, 0.62, 0.69]),
    cloudShadowColor: Object.freeze([0.20, 0.22, 0.28]),
    cloudRimColor: Object.freeze([0.66, 0.68, 0.74]),
    cloudCoverage: 0.90,
    cloudOpacity: 0.96,
    cloudHorizonBoost: 0.24,
    cloudShadowStrength: 1.38,
    cloudSilverLining: 0.12,
    cloudSpeed: 0.00135,
    cloudScale: 0.046,
    cloudDetailContrast: 1.32,
    starIntensity: 0.0,
  }),
  snow: Object.freeze({
    zenithColor: Object.freeze([0.35, 0.39, 0.47]),
    midSkyColor: Object.freeze([0.47, 0.50, 0.58]),
    horizonColor: Object.freeze([0.58, 0.61, 0.68]),
    horizonBandColor: Object.freeze([0.05, 0.06, 0.08]),
    nadirColor: Object.freeze([0.34, 0.37, 0.44]),
    horizonFalloff: 2.7,
    horizonBandSharpness: 8.0,
    sunDirection: Object.freeze([0.48, 0.54, 0.69]),
    sunDiscColor: Object.freeze([0.84, 0.87, 0.94]),
    sunHaloColor: Object.freeze([0.66, 0.70, 0.78]),
    sunDiscIntensity: 0.0,
    sunHaloStrength: 0.11,
    sunHaloG: 0.54,
    sunCosHalfApex: 0.9995,
    moonDirection: Object.freeze([-0.44, 0.60, -0.67]),
    moonColor: Object.freeze([0.68, 0.75, 0.88]),
    moonIntensity: 0.0,
    cloudLitColor: Object.freeze([0.76, 0.79, 0.85]),
    cloudShadowColor: Object.freeze([0.31, 0.34, 0.42]),
    cloudRimColor: Object.freeze([0.82, 0.85, 0.90]),
    cloudCoverage: 0.88,
    cloudOpacity: 0.95,
    cloudHorizonBoost: 0.24,
    cloudShadowStrength: 1.12,
    cloudSilverLining: 0.16,
    cloudSpeed: 0.00105,
    cloudScale: 0.048,
    cloudDetailContrast: 1.16,
    starIntensity: 0.0,
  }),
});

const WEATHER_SKY_MODES = new Set(["overcast", "storm", "snow"]);

const ATMOSPHERIC_SKY_VERTEX_SHADER = `
  precision highp float;
  attribute vec3 position;
  uniform mat4 worldViewProjection;
  varying vec3 vDir;

  void main(void) {
    vec4 clipPos = worldViewProjection * vec4(position, 1.0);
    // Pin sky dome to the far depth plane (NDC z = 1.0) so drawing it after
    // opaque scene geometry lets hardware Early-Z skip occluded sky pixels.
    gl_Position = clipPos.xyww;
    vDir = normalize(position);
  }
`;

// Hybrid Unreal Engine 5.8.4 SkyAtmosphere + VolumetricCloud shading:
// - Rayleigh & Henyey-Greenstein phase functions from ParticipatingMediaCommon.ush
// - Soft-edged solar disc from SkyAtmosphereCommon.ush (GetLightDiskLuminance)
// - Dual-lobe HG forward/back cloud scattering & 2-octave multi-scattering
//   from VolumetricCloud.usf
// - True 3D volumetric cloud raymarching using UE 5.8.4 CloudWeatherTexture +
//   T_NoiseShape64 (64^3) + T_NoiseErosion (32^3) on native WebGL2 sampler3D
//   (with automatic 2D atlas fallback on WebGL1)
// - Pole-free starfield from T_Sky_Stars + softly lit spherical moon disc
function buildAtmosphericSkyFragmentShader(useNative3DTextures, { isMobile = false } = {}) {
  const cloudRaySteps = isMobile ? 20 : 56;
  const cloudLightSteps = isMobile ? 2 : 5;
  const volumeSamplerDecls = useNative3DTextures
    ? `
  uniform highp sampler3D cloudShape3DTex;
  uniform highp sampler3D cloudErosion3DTex;
`
    : `
  uniform sampler2D cloudShape3DTex;
  uniform sampler2D cloudErosion3DTex;
`;

  const volumeSamplerFns = useNative3DTextures
    ? `
  float sampleCloudShape(vec3 uvw) {
    return texture(cloudShape3DTex, uvw).r;
  }

  float sampleCloudErosion(vec3 uvw) {
    return texture(cloudErosion3DTex, uvw).r;
  }
`
    : `
  float sampleCloudShape(vec3 uvw) {
    vec3 w = fract(uvw);
    float z = w.z * 64.0;
    float z0 = mod(floor(z), 64.0);
    float z1 = mod(z0 + 1.0, 64.0);
    float zf = fract(z);
    vec2 local = (0.5 + w.xy * 63.0) / 64.0;
    vec2 uv0 = (vec2(mod(z0, 8.0), floor(z0 / 8.0)) + local) / 8.0;
    vec2 uv1 = (vec2(mod(z1, 8.0), floor(z1 / 8.0)) + local) / 8.0;
    return mix(texture2D(cloudShape3DTex, uv0).r, texture2D(cloudShape3DTex, uv1).r, zf);
  }

  float sampleCloudErosion(vec3 uvw) {
    vec3 w = fract(uvw);
    float z = w.z * 32.0;
    float z0 = mod(floor(z), 32.0);
    float z1 = mod(z0 + 1.0, 32.0);
    float zf = fract(z);
    vec2 local = (0.5 + w.xy * 31.0) / 32.0;
    vec2 uv0 = (vec2(mod(z0, 8.0), floor(z0 / 8.0)) + local) / vec2(8.0, 4.0);
    vec2 uv1 = (vec2(mod(z1, 8.0), floor(z1 / 8.0)) + local) / vec2(8.0, 4.0);
    return mix(texture2D(cloudErosion3DTex, uv0).r, texture2D(cloudErosion3DTex, uv1).r, zf);
  }
`;

  return `
  precision highp float;

  const float PI = 3.14159265359;
  const float TWO_PI = 6.28318530718;

  varying vec3 vDir;

  uniform sampler2D cloudWeatherTex;
${volumeSamplerDecls}
  uniform sampler2D starTex;
  uniform sampler2D moonTex;

  uniform float uTime;
  uniform float uBrightness;

  uniform vec3 uZenithColor;
  uniform vec3 uMidSkyColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uHorizonBandColor;
  uniform vec3 uNadirColor;
  uniform float uHorizonFalloff;
  uniform float uHorizonBandSharpness;

  uniform vec3 uSunDirection;
  uniform vec3 uSunDiscColor;
  uniform vec3 uSunHaloColor;
  uniform float uSunDiscIntensity;
  uniform float uSunHaloStrength;
  uniform float uSunHaloG;
  uniform float uSunCosHalfApex;
  uniform float uSunRayStrength;

  uniform vec3 uMoonDirection;
  uniform vec3 uMoonColor;
  uniform float uMoonIntensity;

  uniform vec3 uCloudLitColor;
  uniform vec3 uCloudShadowColor;
  uniform vec3 uCloudRimColor;
  uniform float uCloudCoverage;
  uniform float uCloudOpacity;
  uniform float uCloudHorizonBoost;
  uniform float uCloudShadowStrength;
  uniform float uCloudSilverLining;
  uniform float uCloudSpeed;
  uniform float uCloudScale;
  uniform float uCloudDetailContrast;

  uniform float uStarIntensity;

  // UE ParticipatingMediaCommon.ush phase functions
  float rayleighPhase(float cosTheta) {
    return (3.0 / (16.0 * PI)) * (1.0 + cosTheta * cosTheta);
  }

  float henyeyGreensteinPhase(float g, float cosTheta) {
    float g2 = g * g;
    float denom = max(1e-4, 1.0 + g2 - 2.0 * g * cosTheta);
    return (1.0 - g2) / (4.0 * PI * denom * sqrt(denom));
  }

  // UE VolumetricCloud.usf SamplePhaseFunction dual-lobe Mie phase
  float dualLobeCloudPhase(float cosTheta) {
    float forwardLobe = henyeyGreensteinPhase(0.72, cosTheta);
    float backLobe = henyeyGreensteinPhase(-0.24, cosTheta);
    return mix(backLobe, forwardLobe, 0.72);
  }

  // Isotropic per-pixel hash for jittered raymarching without diagonal stripe moire
  float hash21(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

${volumeSamplerFns}

  // Ray-sphere outer intersection from inside a concentric planet atmosphere shell
  // (UE 5.8.4 VolumetricCloud.usf RayIntersectSphereSolution)
  float intersectAtmosphereShell(float camR, float dirY, float shellR) {
    float b = camR * dirY;
    float c = camR * camR - shellR * shellR;
    return -b + sqrt(max(0.0, b * b - c));
  }

  // UE5-style remap helper
  float remap01(float val, float lowIn, float highIn) {
    return clamp((val - lowIn) / max(1e-4, highIn - lowIn), 0.0, 1.0);
  }

  const float PLANET_RADIUS_KM = 6371.0;
  const float CLOUD_BOTTOM_KM = 2.05;
  const float CLOUD_TOP_KM = 3.35;

  // Wide regional UE5 CloudWeatherTexture field (sweeping sky systems, no cookie-cutter blocks)
  float sampleWeatherField(vec2 xzKm, vec2 windXZ) {
    vec2 uv1 = (xzKm + windXZ * 0.55) * 0.028 + vec2(0.22, 0.44);
    vec2 rotXZ = vec2(xzKm.x * 0.80 - xzKm.y * 0.60, xzKm.x * 0.60 + xzKm.y * 0.80);
    vec2 uv2 = (rotXZ + windXZ * 0.40) * 0.064 + vec2(0.61, 0.19);
    vec3 t1 = texture2D(cloudWeatherTex, uv1).rgb;
    vec3 t2 = texture2D(cloudWeatherTex, uv2).rgb;
    float w1 = clamp(t1.b * 0.92 + t1.g * 0.48, 0.0, 1.0);
    float w2 = clamp(t2.b * 0.92 + t2.g * 0.48, 0.0, 1.0);
    return mix(w1, w2, 0.38);
  }

  // Coarse UE5 volumetric cloud density (weather + 64^3 shape) at 3D world position (km)
  float sampleVolumetricCloudCoarse(vec3 posKm, float hFrac, float elev, vec3 wind) {
    // Graceful rounded cumulus/stratocumulus vertical profile (wide base, tapered billowy top)
    float heightProfile = smoothstep(0.0, 0.18, hFrac) * pow(1.0 - smoothstep(0.26, 1.0, hFrac), 0.78);
    if (heightProfile <= 0.002) return 0.0;

    vec3 shearPos = posKm + vec3(hFrac * 0.62, 0.0, hFrac * 0.24);

    // 1. Regional sky coverage variation + gentle horizon clustering
    float weatherRegional = sampleWeatherField(shearPos.xz, wind.xz);
    float horizonBoost = uCloudHorizonBoost * exp(-max(elev, 0.0) * 4.8) * 0.24;
    float spread = mix(0.56, 0.22, smoothstep(0.55, 0.90, uCloudCoverage));
    float localCoverage = clamp(
      uCloudCoverage + (weatherRegional - 0.34) * spread + horizonBoost,
      0.0,
      0.98
    );
    if (localCoverage <= 0.04) return 0.0;

    // 2. Primary 3D organic cloud banks + cumulus lobes from UE5 T_NoiseShape64 (64^3)
    float scaleRatio = clamp(uCloudScale / 0.068, 0.65, 1.25);
    vec3 shapePos = shearPos + wind;
    float sLow = remap01(
      sampleCloudShape(shapePos * vec3(0.068 * scaleRatio, 0.24, 0.068 * scaleRatio)),
      0.28,
      0.90
    );
    float sMid = remap01(
      sampleCloudShape(shapePos * vec3(0.185 * scaleRatio, 0.44, 0.185 * scaleRatio) + vec3(0.37, 0.19, 0.61)),
      0.26,
      0.90
    );
    float shape3D = sLow * 0.60 + sMid * 0.40;

    // Carve bold separated clouds out of the 3D field so silhouettes are naturally multi-lobed
    // without crushing overhead peak density
    float threshold = 1.0 - localCoverage * 0.85;
    float baseCloud = remap01(shape3D * mix(0.55, 1.0, heightProfile), threshold, 1.0);
    baseCloud *= smoothstep(0.0, 0.14, hFrac) * smoothstep(1.0, 0.82, hFrac);
    return baseCloud <= 0.002 ? 0.0 : baseCloud;
  }

  // Apply crisp multi-scale 3D cauliflower erosion onto an already-computed coarse density
  // (avoids re-sampling weather + sLow + sMid on every cloud hit).
  float applyVolumetricCloudErosion(float baseCloud, vec3 posKm, float hFrac, vec3 wind) {
    vec3 shearPos = posKm + vec3(hFrac * 0.62, 0.0, hFrac * 0.24);
    vec3 ePos = shearPos + wind * 1.05;
    float billowFine = remap01(sampleCloudShape(ePos * 0.54 + vec3(0.13, 0.47, 0.29)), 0.24, 0.92);
    float e1 = remap01(sampleCloudErosion(ePos * 0.82), 0.16, 0.88);
    float e2 = remap01(sampleCloudErosion(ePos * 1.95 + vec3(0.41, 0.23, 0.71)), 0.16, 0.88);
    float e3 = remap01(sampleCloudErosion(ePos * 4.10 + vec3(0.17, 0.63, 0.29)), 0.16, 0.88);
    float erosion = billowFine * 0.34 + e1 * 0.28 + e2 * 0.24 + e3 * 0.14;

    float erodeWeight = mix(0.76, 0.36, smoothstep(0.55, 0.90, uCloudCoverage));
    float erodeAmt = (1.0 - erosion) * erodeWeight * (1.0 - baseCloud * 0.28);
    return remap01(baseCloud, erodeAmt, 1.0);
  }

  void main(void) {
    vec3 dir = normalize(vDir);
    float elev = dir.y;
    float h = max(elev, 0.0);

    // --- 1. Base Sky Gradient (matched to Shenmue sky palette) ---
    vec3 sunDir = normalize(uSunDirection);
    float viewDotSun = dot(dir, sunDir);
    float horizonCurve = pow(1.0 - h, uHorizonFalloff);
    float zenithCurve = smoothstep(0.16, 0.88, h);
    vec3 skyColor = mix(uMidSkyColor, uZenithColor, zenithCurve);
    vec3 horizonBase = uHorizonColor;
    if (uSunRayStrength > 0.001) {
      // Smooth azimuthal sunset horizon gradient tuned to reach the full
      // deeper coral-salmon (#db7058) by the right edge of the viewport (~18–20°
      // from the sun) while warming to golden-apricot (#fbb96a) around the sun.
      float sunWarmth = smoothstep(0.94, 0.996, max(0.0, viewDotSun));
      horizonBase = mix(vec3(0.76, 0.14, 0.11), vec3(1.0, 0.56, 0.18), pow(sunWarmth, 1.15));
    }
    skyColor = mix(skyColor, horizonBase, horizonCurve);

    // Low atmospheric horizon glow band (dawn peach-mist / sunset ember)
    float horizonBand = uSunRayStrength > 0.001
      ? pow(1.0 - h, uHorizonBandSharpness)
      : exp(-abs(elev - 0.045) * uHorizonBandSharpness);
    skyColor += uHorizonBandColor * horizonBand;

    // --- 2. Unreal SkyAtmosphere Rayleigh + Mie Scattering & Soft Sun Disc ---
    float rayleighBoost = 0.90 + 0.18 * (rayleighPhase(viewDotSun) / (3.0 / (16.0 * PI)));
    skyColor *= mix(1.0, rayleighBoost, smoothstep(0.0, 0.35, h));

    // Two-band UE Mie atmospheric scatter + multi-scale physical solar corona & limb-darkened disc
    float mieBroad = min(henyeyGreensteinPhase(uSunHaloG * 0.82, viewDotSun) * 0.42, 0.62);
    float mieCorona = min(henyeyGreensteinPhase(0.955, viewDotSun) * 0.026, 0.95);
    float sunInnerAura = pow(max(0.0, viewDotSun), 180.0) * 0.36 * clamp(uSunDiscIntensity, 0.0, 1.0)
      + pow(max(0.0, viewDotSun), 36.0) * 0.10 * clamp(uSunDiscIntensity, 0.0, 1.0);
    float horizonScatterBoost = uSunRayStrength > 0.001
      ? 1.0
      : (1.0 + 0.52 * pow(1.0 - h, 2.4));
    float aboveHorizon = uSunRayStrength > 0.001
      ? smoothstep(-0.04, 0.005, elev)
      : smoothstep(-0.06, 0.06, elev);

    // Subtle horizontal atmospheric haze stretch when the sun sits low near the sea horizon
    // (disabled when uSunRayStrength > 0 so the low sun stays smoothly round with no almond cusp)
    float lowSunFactor = 1.0 - smoothstep(0.04, 0.34, sunDir.y);
    float dAz = dot(normalize(vec3(dir.x, 0.0, dir.z) + vec3(1e-5)), normalize(vec3(sunDir.x, 0.0, sunDir.z) + vec3(1e-5)));
    float horizGlare = uSunRayStrength > 0.001
      ? 0.0
      : pow(max(0.0, dAz), 16.0) * exp(-abs(elev - sunDir.y * 0.72) * 14.0) * lowSunFactor * 0.34;

    vec3 sunHalo = uSunHaloColor * ((mieBroad + mieCorona) * uSunHaloStrength * horizonScatterBoost + sunInnerAura + horizGlare) * aboveHorizon;
    skyColor += sunHalo;

    // Realistic limb-darkened solar disc with incandescent white-gold core & soft atmospheric bloom
    float sunAngle = acos(clamp(viewDotSun, -1.0, 1.0));
    float sunHalfApex = max(acos(clamp(uSunCosHalfApex, -1.0, 1.0)), 1e-4);
    // Slight visual expansion from atmospheric refraction near the horizon
    float effectiveApex = sunHalfApex * (1.0 + 0.10 * lowSunFactor);
    float rSun = sunAngle / effectiveApex;

    float discEdge = uSunRayStrength > 0.001
      ? (1.0 - smoothstep(0.55, 1.32, rSun))
      : (1.0 - smoothstep(0.76, 1.18, rSun));
    float mu = sqrt(max(0.0, 1.0 - min(rSun * rSun, 1.0)));
    float limb = pow(mu, 0.48);

    // Core burns incandescent white-yellow; limb transitions to vivid golden-yellow
    vec3 sunCoreColor = uSunRayStrength > 0.001
      ? mix(vec3(1.0, 0.90, 0.24), vec3(1.0, 1.0, 0.96), pow(limb, 0.65))
      : mix(uSunHaloColor * 1.12, mix(uSunDiscColor, vec3(1.0, 0.99, 0.95), 0.78), limb);
    float coreIntensity = uSunDiscIntensity * (0.72 + 1.05 * limb);

    // Smooth multi-scale radial golden-yellow corona with zero outer edge line
    float innerCorona = exp(-rSun * 1.15) * (0.46 + 0.24 * uSunRayStrength);
    float midAureole = exp(-rSun * 0.42) * 0.22;
    float outerVeil = exp(-rSun * 0.16) * 0.09 * uSunRayStrength;
    vec3 yellowGlow = mix(uSunHaloColor, vec3(1.0, 0.90, 0.22), 0.78);
    vec3 coronaColor = yellowGlow * innerCorona
      + vec3(1.0, 0.62, 0.12) * midAureole
      + vec3(1.0, 0.46, 0.10) * outerVeil;

    float discVisibility = smoothstep(-0.02, 0.028, elev);
    vec3 rawSun = (sunCoreColor * discEdge * coreIntensity + coronaColor * uSunDiscIntensity) * discVisibility;
    // Preserve HDR peak brightness on the menu sunset so ACES renders a truly
    // radiant white-to-yellow sun instead of clamping the disc to dull grey.
    vec3 sunDisc = uSunRayStrength > 0.001
      ? rawSun
      : (rawSun / (1.0 + rawSun * 0.22));

    // Radial crepuscular sun rays fanning outward from a low horizon sunset sun
    vec3 sunRaysColor = vec3(0.0);
    if (uSunRayStrength > 0.001 && elev > -0.01 && viewDotSun > 0.45) {
      vec3 sunRight = normalize(cross(vec3(0.0, 1.0, 0.0), sunDir));
      vec3 sunUp = normalize(cross(sunDir, sunRight));
      float lx = dot(dir, sunRight);
      float ly = dot(dir, sunUp);
      float rayAng = atan(ly, lx);
      float rayT = uTime * 0.08;
      float r1 = 0.5 + 0.5 * sin(rayAng * 9.0 + rayT * 0.7);
      float r2 = 0.5 + 0.5 * sin(rayAng * 17.0 - rayT * 0.5 + 1.4);
      float r3 = 0.5 + 0.5 * sin(rayAng * 29.0 + rayT * 0.3 + 2.7);
      float shafts = pow(r1 * 0.48 + r2 * 0.34 + r3 * 0.18, 2.6);
      // Fan upward & diagonally across the sky above the horizon
      float radialFade = exp(-sunAngle * 3.8) * smoothstep(0.022, 0.075, sunAngle);
      float upwardMask = smoothstep(-0.01, 0.055, elev) * (0.42 + 0.58 * smoothstep(-0.15, 0.45, ly));
      float rayVal = shafts * radialFade * upwardMask * uSunRayStrength * 0.85;
      vec3 rayTint = mix(vec3(1.0, 0.58, 0.24), vec3(1.0, 0.92, 0.38), exp(-sunAngle * 5.0));
      sunRaysColor = rayTint * rayVal;
    }

    // --- 3. Night Starfield (UE T_Sky_Stars) + Luminous Soft-Edged Moon ---
    vec3 celestialColor = sunDisc;
    vec3 moonDir = normalize(uMoonDirection);
    float viewDotMoon = dot(dir, moonDir);
    if (uStarIntensity > 0.001 && elev > 0.0) {
      // High-frequency pole-free dome projection keeps stars delicate & pinpoint
      vec2 starPlane = dir.xz / (h + 0.52);
      vec2 starUV1 = starPlane * 3.15 + vec2(0.13, 0.27);
      vec2 starUV2 = vec2(
        starPlane.x * 0.86 - starPlane.y * 0.51,
        starPlane.x * 0.51 + starPlane.y * 0.86
      ) * 4.65 + vec2(0.41, 0.19);
      float s1 = texture2D(starTex, starUV1).r;
      float s2 = texture2D(starTex, starUV2).r;
      float stars = max(pow(s1, 2.15), pow(s2, 2.55) * 0.62);

      // Gentle twinkle & subtle warm/cool star color diversity
      float starHash = fract(sin(dot(floor(starUV1 * 512.0), vec2(127.1, 311.7))) * 43758.5453);
      float twinkle = 0.82 + 0.18 * sin(uTime * (1.2 + starHash * 1.4) + starHash * TWO_PI);
      vec3 starTint = mix(vec3(0.84, 0.90, 1.0), vec3(1.0, 0.94, 0.82), starHash);
      float starHorizonFade = smoothstep(0.03, 0.28, h);
      // Suppress stars behind the moon disc and immediate lunar glare
      float moonGlareSuppress = 1.0 - smoothstep(0.992, 0.9988, viewDotMoon) * clamp(uMoonIntensity, 0.0, 1.0);
      celestialColor += starTint * stars * twinkle * uStarIntensity * starHorizonFade * moonGlareSuppress;
    }

    vec3 moonDiscColor = vec3(0.0);
    float moonDiscAlpha = 0.0;
    float moonRimGlow = 0.0;
    if (uMoonIntensity > 0.001 && elev > -0.02) {
      float moonVis = smoothstep(-0.02, 0.06, elev);
      // Soft atmospheric lunar bloom wrapping smoothly around the moon disc
      float rawMoonAura = pow(max(0.0, viewDotMoon), 700.0) * 0.58
        + pow(max(0.0, viewDotMoon), 105.0) * 0.20
        + pow(max(0.0, viewDotMoon), 18.0) * 0.055;
      float moonAura = rawMoonAura / (1.0 + rawMoonAura * 0.9);
      celestialColor += uMoonColor * moonAura * uMoonIntensity * moonVis;

      // Project softly lit spherical moon disc (~1.6 deg cinematic angular radius)
      if (viewDotMoon > 0.993) {
        vec3 moonRight = normalize(cross(vec3(0.0, 1.0, 0.0), moonDir));
        vec3 moonUp = cross(moonDir, moonRight);
        float moonAngularRadius = 0.028;
        vec2 moonLocal = vec2(dot(dir, moonRight), dot(dir, moonUp)) / moonAngularRadius;
        float r2 = dot(moonLocal, moonLocal);
        if (r2 < 1.05) {
          vec2 moonUV = moonLocal * 0.47 + 0.5;
          vec4 moonSample = texture2D(moonTex, moonUV);
          float r = sqrt(clamp(r2, 0.0, 1.0));
          // Spherical 3D lunar lighting (brightly sunlit full glow, gentle limb rolloff)
          vec3 moonNormal = vec3(moonLocal.x, moonLocal.y, sqrt(max(0.0, 1.0 - r * r)));
          vec3 moonLight = normalize(vec3(0.32, 0.22, 0.92));
          float nDotL = clamp(dot(moonNormal, moonLight), 0.0, 1.0);
          float sphereShade = mix(0.74, 1.08, pow(nDotL, 0.55));

          // Keep lunar maria subtle and luminous instead of dark noisy rock
          float mariaLuma = dot(moonSample.rgb, vec3(0.299, 0.587, 0.114));
          float softSurface = mix(0.78, 1.12, smoothstep(0.18, 0.78, mariaLuma));
          vec3 luminousTint = mix(vec3(0.92, 0.95, 1.0), vec3(1.0, 0.99, 0.94), 0.35);
          moonDiscColor = luminousTint * uMoonColor * softSurface * sphereShade * 1.18 * uMoonIntensity;
          // Feathered atmospheric edge avoids a harsh cutout rim
          moonDiscAlpha = moonSample.a * smoothstep(1.0, 0.76, r) * moonVis;
          moonRimGlow = smoothstep(0.64, 0.97, r) * smoothstep(1.05, 0.84, r) * 0.28 * uMoonIntensity * moonVis;
        }
      }
    }

    vec3 color = skyColor + celestialColor;
    if (moonDiscAlpha > 0.001) {
      color = mix(color, moonDiscColor, moonDiscAlpha);
    }
    color += uMoonColor * moonRimGlow;

    // --- 4. Real UE5 3D Volumetric Cloud Raymarching ---
    if (uCloudOpacity > 0.001 && elev > 0.012) {
      float clampedElev = max(elev, 0.012);
      float camR = PLANET_RADIUS_KM + 0.05;
      float tStart = intersectAtmosphereShell(camR, clampedElev, PLANET_RADIUS_KM + CLOUD_BOTTOM_KM);
      float tEnd = intersectAtmosphereShell(camR, clampedElev, PLANET_RADIUS_KM + CLOUD_TOP_KM);

      if (tStart < 65.0) {
        float marchDist = min(tEnd - tStart, 22.0);
        const int RAY_STEPS = ${cloudRaySteps};
        float stepLen = marchDist / float(RAY_STEPS);

        // Soft jitter scaled gently near the horizon prevents both banding and edge grain
        float jitter = hash21(gl_FragCoord.xy) * mix(0.32, 0.85, smoothstep(0.04, 0.28, elev));
        float t = tStart + stepLen * jitter;

        vec3 cloudLightDir = uMoonIntensity > 0.35 && uSunDiscIntensity < 0.05
          ? moonDir
          : sunDir;
        float cloudCosTheta = dot(dir, cloudLightDir);
        float phase = dualLobeCloudPhase(cloudCosTheta);
        float silverBase = clamp(phase * 1.45, 0.0, 2.1) * uCloudSilverLining;

        // Crisp cumulus optical extinction gives solid sunlit white cores even straight overhead
        float extinction = mix(6.80, 3.20, smoothstep(0.58, 0.90, uCloudCoverage));
        float transmittance = 1.0;
        vec3 cloudLightAccum = vec3(0.0);
        float firstHitDist = tStart;
        bool hitCloud = false;

        vec3 wind = vec3(uTime * uCloudSpeed * 10.0, 0.0, uTime * uCloudSpeed * 3.5);
        for (int i = 0; i < RAY_STEPS; i++) {
          if (transmittance < 0.02) break;
          vec3 worldPos = vec3(0.0, camR, 0.0) + dir * t;
          float altKm = length(worldPos) - PLANET_RADIUS_KM;
          float hFrac = clamp((altKm - CLOUD_BOTTOM_KM) / (CLOUD_TOP_KM - CLOUD_BOTTOM_KM), 0.0, 1.0);
          vec3 posKm = vec3(worldPos.x, altKm, worldPos.z);

          // Coarse empty-space check skips clear sky cheaply; reuse coarse directly on hit
          float coarse = sampleVolumetricCloudCoarse(posKm, hFrac, clampedElev, wind);
          if (coarse > 0.004) {
            float density = applyVolumetricCloudErosion(coarse, posKm, hFrac, wind);
            if (density > 0.004) {
              if (!hitCloud) {
                firstHitDist = t;
                hitCloud = true;
              }

              // 3D light-march scaled to the 1.3 km cloud layer for crisp 3D self-shadowing
              float lightOD = 0.0;
              float lStep = 0.09;
              for (int j = 0; j < ${cloudLightSteps}; j++) {
                vec3 lPos = posKm + cloudLightDir * lStep;
                float lH = clamp((lPos.y - CLOUD_BOTTOM_KM) / (CLOUD_TOP_KM - CLOUD_BOTTOM_KM), 0.0, 1.0);
                if (lH > 0.0 && lH < 1.0) {
                  lightOD += sampleVolumetricCloudCoarse(lPos, lH, clampedElev, wind) * lStep;
                }
                lStep *= 1.75;
              }
              lightOD *= uCloudShadowStrength * 2.10;

              // UE5 VolumetricCloud 2-octave multi-scattering (bright snowy crowns + cool blue 3D folds)
              float beer = exp(-lightOD * 1.80);
              float multiScatter = 0.68 * exp(-lightOD * 0.25);
              float powder = mix(1.0, 1.0 - 0.56 * exp(-density * 5.6), smoothstep(-0.15, 0.85, cloudCosTheta));
              float sunTerm = max(beer * powder, multiScatter);

              // Sculptural ambient shading: bright sunlit crowns + subtle tuft relief on undersides
              float heightLight = mix(0.24, 1.0, pow(hFrac, 0.58));
              float litMix = clamp(sunTerm * 0.72 + heightLight * 0.28, 0.0, 1.0);
              vec3 dynLitColor = uCloudLitColor;
              vec3 dynShadowColor = uCloudShadowColor;
              if (uSunRayStrength > 0.001) {
                // Dramatic broken-stratocumulus sunset shading: deep plum-purple
                // undersides contrasting sharply with hot coral-pink & fiery gold edges.
                litMix = smoothstep(0.16, 0.86, sunTerm * 0.78 + heightLight * 0.22);
                float sunProx = pow(max(0.0, cloudCosTheta), 2.8) * (1.0 - smoothstep(0.06, 0.36, elev));
                float highViolet = smoothstep(0.16, 0.44, elev);
                dynLitColor = mix(uCloudLitColor, vec3(0.56, 0.24, 0.58), highViolet * 0.55);
                dynLitColor = mix(dynLitColor, vec3(1.0, 0.54, 0.20), sunProx * 0.88);
                dynShadowColor = mix(uCloudShadowColor, vec3(0.10, 0.07, 0.26), highViolet * 0.65);
              }
              vec3 sampleCol = mix(dynShadowColor, dynLitColor, litMix);
              sampleCol += uCloudRimColor * silverBase * (0.24 + 0.76 * beer) * (0.45 + 0.55 * heightLight);

              // Energy-conserving transmittance step
              float stepExt = density * stepLen * extinction;
              float stepTrans = exp(-stepExt);
              cloudLightAccum += transmittance * sampleCol * (1.0 - stepTrans);
              transmittance *= stepTrans;
            }
          }
          t += stepLen;
        }

        if (hitCloud) {
          float cloudAlpha = clamp((1.0 - transmittance) * uCloudOpacity, 0.0, 1.0);
          vec3 cloudRgb = cloudLightAccum / max(1e-4, 1.0 - transmittance);

          // Distance aerial perspective blends distant clouds smoothly into horizon haze
          // (keep aerial haze much lighter on menuSunset so cloud shapes & purple/pink
          // contrast stay crisp and dramatic instead of washing out into flat orange)
          float aerialHaze = uSunRayStrength > 0.001
            ? exp(-max(0.0, firstHitDist - 12.0) * 0.020)
            : exp(-max(0.0, firstHitDist - 8.0) * 0.048);
          float hazeFloor = uSunRayStrength > 0.001 ? 0.58 : 0.20;
          // When the sun sits low beneath the clouds, keep a clean glowing band
          // above the sea horizon so the sun shines unobstructed under the cloud deck.
          float horizonFade = uSunRayStrength > 0.001
            ? smoothstep(0.055, 0.135, elev)
            : smoothstep(0.015, 0.11, elev);
          vec3 finalCloud = mix(uHorizonColor, cloudRgb, mix(hazeFloor, 1.0, aerialHaze));
          color = mix(color, finalCloud, cloudAlpha * horizonFade);
          // Let crepuscular sun shafts stream across cloud breaks & glowing undersides
          color += sunRaysColor * mix(0.32, 1.0, transmittance);
        } else {
          color += sunRaysColor;
        }
      } else {
        color += sunRaysColor;
      }
    } else {
      color += sunRaysColor;
    }

    // --- 5. Seamless Lower Hemisphere / Nadir Ground Haze ---
    if (elev < 0.0) {
      float below = smoothstep(0.0, -0.24, elev);
      vec3 lowerColor = mix(uHorizonColor, uNadirColor, below);
      color = mix(color, lowerColor, smoothstep(0.0, -0.05, elev));
    }

    // Global weather-night brightness modulation (from weatherSkyBrightness)
    color *= uBrightness;

    // Gentle shoulder roll-off keeps bright sun/sunset highlights lush without harsh clipping
    // (preserve HDR peaks when uSunRayStrength > 0 so ACES tone mapping renders an
    // incandescent white-gold sun core instead of clamping it to dull grey)
    if (uSunRayStrength <= 0.001) {
      color = color / (1.0 + max(vec3(0.0), color - vec3(0.92)) * 0.55);
    }

    // Subtle dithering prevents 8-bit sky gradient banding
    float dither = (hash21(gl_FragCoord.xy) - 0.5) / 255.0;
    float maxOut = uSunRayStrength > 0.001 ? 3.5 : 1.0;
    gl_FragColor = vec4(clamp(color + dither, 0.0, maxOut), 1.0);
  }
`;
}

function clamp01(value) {
  return Math.min(1, Math.max(0, Number(value) || 0));
}

function lerpScalar(a, b, t) {
  return a + (b - a) * t;
}

function lerpVec3(a, b, t) {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

function normalizeVec3(v) {
  const len = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / len, v[1] / len, v[2] / len];
}

export function interpolateSkyModeParams(fromMode, toMode, progress) {
  const a = SKY_MODE_PRESETS[fromMode] || SKY_MODE_PRESETS.day;
  const b = SKY_MODE_PRESETS[toMode] || SKY_MODE_PRESETS.day;
  const t = clamp01(progress);
  if (t <= 0 || a === b) return { ...a };
  if (t >= 1) return { ...b };

  return {
    zenithColor: lerpVec3(a.zenithColor, b.zenithColor, t),
    midSkyColor: lerpVec3(a.midSkyColor, b.midSkyColor, t),
    horizonColor: lerpVec3(a.horizonColor, b.horizonColor, t),
    horizonBandColor: lerpVec3(a.horizonBandColor, b.horizonBandColor, t),
    nadirColor: lerpVec3(a.nadirColor, b.nadirColor, t),
    horizonFalloff: lerpScalar(a.horizonFalloff, b.horizonFalloff, t),
    horizonBandSharpness: lerpScalar(a.horizonBandSharpness, b.horizonBandSharpness, t),
    sunDirection: normalizeVec3(lerpVec3(a.sunDirection, b.sunDirection, t)),
    sunDiscColor: lerpVec3(a.sunDiscColor, b.sunDiscColor, t),
    sunHaloColor: lerpVec3(a.sunHaloColor, b.sunHaloColor, t),
    sunDiscIntensity: lerpScalar(a.sunDiscIntensity, b.sunDiscIntensity, t),
    sunHaloStrength: lerpScalar(a.sunHaloStrength, b.sunHaloStrength, t),
    sunHaloG: lerpScalar(a.sunHaloG, b.sunHaloG, t),
    sunCosHalfApex: lerpScalar(a.sunCosHalfApex, b.sunCosHalfApex, t),
    moonDirection: normalizeVec3(lerpVec3(a.moonDirection, b.moonDirection, t)),
    moonColor: lerpVec3(a.moonColor, b.moonColor, t),
    moonIntensity: lerpScalar(a.moonIntensity, b.moonIntensity, t),
    cloudLitColor: lerpVec3(a.cloudLitColor, b.cloudLitColor, t),
    cloudShadowColor: lerpVec3(a.cloudShadowColor, b.cloudShadowColor, t),
    cloudRimColor: lerpVec3(a.cloudRimColor, b.cloudRimColor, t),
    cloudCoverage: lerpScalar(a.cloudCoverage, b.cloudCoverage, t),
    cloudOpacity: lerpScalar(a.cloudOpacity, b.cloudOpacity, t),
    cloudHorizonBoost: lerpScalar(a.cloudHorizonBoost, b.cloudHorizonBoost, t),
    cloudShadowStrength: lerpScalar(a.cloudShadowStrength, b.cloudShadowStrength, t),
    cloudSilverLining: lerpScalar(a.cloudSilverLining, b.cloudSilverLining, t),
    cloudSpeed: lerpScalar(a.cloudSpeed, b.cloudSpeed, t),
    cloudScale: lerpScalar(a.cloudScale, b.cloudScale, t),
    cloudDetailContrast: lerpScalar(a.cloudDetailContrast, b.cloudDetailContrast, t),
    starIntensity: lerpScalar(a.starIntensity, b.starIntensity, t),
  };
}

// Map legacy Shenmue texture URLs (both Free Roam presets and Story WAIR
// resources) to the matching Unreal-inspired atmospheric sky mode.
export function skyModeForTextureUrl(url, { presetIndex = 0, weather = "clear" } = {}) {
  const filename = typeof url === "string"
    ? url.split("/").pop()?.toLowerCase() || ""
    : "";
  if (filename === "air60.png") return "dawn";
  if (filename === "air18.png" || filename === "air66.png") return "sunset";
  if (filename === "air65.png") return "overcast";
  if (filename === "air07.png" || filename === "air64.png") {
    return weather === "snow" ? "snow" : "storm";
  }
  if (filename === "air25.png" || filename === "air63.png") {
    return presetIndex === 2 ? "evening" : "night";
  }
  if (filename === "air00.png" || filename === "air61.png") {
    return "day";
  }
  return null;
}

export function skyModeForPreset(
  presetIndex,
  { seasonIndex = 0, weather = "clear" } = {},
) {
  if (presetIndex === 1) return "sunset";
  if (presetIndex === 2) return "evening";
  if (presetIndex === 3) return "night";
  if (weather === "snow") return "snow";
  if (weather === "rain") return "storm";
  if (weather === "overcast") return "overcast";
  const isWinter = seasonPresets[seasonIndex]?.index === 1;
  return isWinter ? "storm" : "day";
}

// Resolve full atmospheric sky parameters for the current world/time/weather
// state. Pure function for deterministic rendering and unit testing.
export function resolveAtmosphericSkyState({
  fromIndex = 0,
  toIndex = 0,
  progress = 0,
  seasonIndex = 0,
  weather = "clear",
  skyTextureUrl = null,
  brightness = 1,
} = {}) {
  const amount = clamp01(progress);
  const clampedBrightness = clamp01(brightness);

  // Story / explicit WAIR sky resource takes precedence when provided.
  if (skyTextureUrl) {
    const activePreset = amount < 0.5 ? fromIndex : toIndex;
    const explicitMode = skyModeForTextureUrl(skyTextureUrl, {
      presetIndex: activePreset,
      weather,
    });
    if (explicitMode) {
      let params = { ...SKY_MODE_PRESETS[explicitMode] };
      let effectiveBrightness = clampedBrightness;

      // When overcast/storm/snow clouds persist into sunset or night, gently
      // tint their atmosphere toward dusk ember or deep night slate instead of
      // only multiplying a midday grey texture by a scalar.
      if (WEATHER_SKY_MODES.has(explicitMode)) {
        const sunsetWeight = (fromIndex === 1 ? (1 - amount) : 0)
          + (toIndex === 1 ? amount : 0);
        const nightWeight = (fromIndex >= 2 ? (1 - amount) : 0)
          + (toIndex >= 2 ? amount : 0);
        if (sunsetWeight > 0.01) {
          params = interpolateSkyModeParams(explicitMode, "sunset", sunsetWeight * 0.24);
          // Preserve heavy cloud ceiling during sunset overcast/storm
          params.cloudCoverage = SKY_MODE_PRESETS[explicitMode].cloudCoverage;
          params.cloudOpacity = SKY_MODE_PRESETS[explicitMode].cloudOpacity;
          params.sunDiscIntensity = 0;
        }
        if (nightWeight > 0.01) {
          params = {
            ...params,
            zenithColor: lerpVec3(params.zenithColor, [0.08, 0.11, 0.22], nightWeight * 0.45),
            horizonColor: lerpVec3(params.horizonColor, [0.14, 0.17, 0.28], nightWeight * 0.45),
            cloudShadowColor: lerpVec3(params.cloudShadowColor, [0.06, 0.08, 0.16], nightWeight * 0.5),
          };
        }
        effectiveBrightness = Math.max(0.19, clampedBrightness);
      }

      return {
        fromMode: explicitMode,
        toMode: explicitMode,
        progress: 0,
        brightness: effectiveBrightness,
        params,
      };
    }
  }

  // Free Roam / Asset Viewer / Cutscene preset blending
  const fromMode = skyModeForPreset(fromIndex, { seasonIndex, weather });
  const toMode = skyModeForPreset(toIndex, { seasonIndex, weather });

  // Free Roam sunrise blends Sunset(1) -> Day(0); route the midpoint through
  // a softer dawn vibe only when actually transitioning from night/sunset into day.
  const params = interpolateSkyModeParams(fromMode, toMode, amount);
  return {
    fromMode,
    toMode,
    progress: amount,
    brightness: clampedBrightness,
    params,
  };
}

const sharedTexturesByScene = new WeakMap();

function createPackedVolume3DTexture(url, size, cols, rows, scene) {
  const initialData = new Uint8Array(size * size * size);
  const texture = new BABYLON.RawTexture3D(
    initialData,
    size,
    size,
    size,
    BABYLON.Constants.TEXTUREFORMAT_RED,
    scene,
    false,
    false,
    BABYLON.Texture.BILINEAR_SAMPLINGMODE,
  );
  texture.wrapU = BABYLON.Texture.WRAP_ADDRESSMODE;
  texture.wrapV = BABYLON.Texture.WRAP_ADDRESSMODE;
  texture.wrapR = BABYLON.Texture.WRAP_ADDRESSMODE;
  texture.anisotropicFilteringLevel = 1;
  texture.metadata = { preserveSampling: true, volumeLoaded: false };

  if (typeof Image !== "undefined" && typeof document !== "undefined") {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      if (texture.isDisposed) return;
      const width = cols * size;
      const height = rows * size;
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return;
      ctx.drawImage(img, 0, 0, width, height);
      const rgba = ctx.getImageData(0, 0, width, height).data;
      const voxels = new Uint8Array(size * size * size);
      for (let z = 0; z < size; z++) {
        const tileX = (z % cols) * size;
        const tileY = Math.floor(z / cols) * size;
        const zOffset = z * size * size;
        for (let y = 0; y < size; y++) {
          const rowOffset = zOffset + y * size;
          const srcRow = (tileY + y) * width + tileX;
          for (let x = 0; x < size; x++) {
            voxels[rowOffset + x] = rgba[(srcRow + x) * 4];
          }
        }
      }
      texture.update(voxels);
      texture.metadata.volumeLoaded = true;
    };
    img.src = url;
  }

  return texture;
}

function getSceneSkyTextures(scene) {
  let cached = sharedTexturesByScene.get(scene);
  if (
    cached
    && !cached.stars.isDisposed
    && !cached.weather.isDisposed
    && !cached.cloudShape3D.isDisposed
    && !cached.cloudErosion3D.isDisposed
    && !cached.moon.isDisposed
  ) {
    return cached;
  }

  const engine = scene?.getEngine?.();
  const useNative3DTextures = Boolean(
    engine && engine.webGLVersion >= 2 && typeof BABYLON.RawTexture3D === "function",
  );

  const weather = new BABYLON.Texture(
    `${UE_SKY_TEXTURES.weather}?v=2`,
    scene,
    true,
    true,
    BABYLON.Texture.BILINEAR_SAMPLINGMODE,
  );
  weather.wrapU = BABYLON.Texture.WRAP_ADDRESSMODE;
  weather.wrapV = BABYLON.Texture.WRAP_ADDRESSMODE;
  weather.anisotropicFilteringLevel = 1;
  weather.metadata = { preserveSampling: true };

  let cloudShape3D;
  let cloudErosion3D;
  if (useNative3DTextures) {
    cloudShape3D = createPackedVolume3DTexture(`${UE_SKY_TEXTURES.cloudShape3D}?v=2`, 64, 8, 8, scene);
    cloudErosion3D = createPackedVolume3DTexture(`${UE_SKY_TEXTURES.cloudErosion3D}?v=2`, 32, 8, 4, scene);
  } else {
    // WebGL1 fallback using packed 2D slice atlases with anisotropy disabled
    cloudShape3D = new BABYLON.Texture(
      `${UE_SKY_TEXTURES.cloudShape3D}?v=2`,
      scene,
      true,
      false,
      BABYLON.Texture.BILINEAR_SAMPLINGMODE,
    );
    cloudShape3D.wrapU = BABYLON.Texture.CLAMP_ADDRESSMODE;
    cloudShape3D.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE;
    cloudShape3D.anisotropicFilteringLevel = 1;
    cloudShape3D.metadata = { preserveSampling: true, volumeLoaded: true };

    cloudErosion3D = new BABYLON.Texture(
      `${UE_SKY_TEXTURES.cloudErosion3D}?v=2`,
      scene,
      true,
      false,
      BABYLON.Texture.BILINEAR_SAMPLINGMODE,
    );
    cloudErosion3D.wrapU = BABYLON.Texture.CLAMP_ADDRESSMODE;
    cloudErosion3D.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE;
    cloudErosion3D.anisotropicFilteringLevel = 1;
    cloudErosion3D.metadata = { preserveSampling: true, volumeLoaded: true };
  }

  const stars = new BABYLON.Texture(`${UE_SKY_TEXTURES.stars}?v=2`, scene, false, true);
  stars.wrapU = BABYLON.Texture.WRAP_ADDRESSMODE;
  stars.wrapV = BABYLON.Texture.WRAP_ADDRESSMODE;

  const moon = new BABYLON.Texture(
    `${UE_SKY_TEXTURES.moon}?v=2`,
    scene,
    false,
    true,
    BABYLON.Texture.TRILINEAR_SAMPLINGMODE,
  );
  moon.wrapU = BABYLON.Texture.CLAMP_ADDRESSMODE;
  moon.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE;

  cached = { weather, cloudShape3D, cloudErosion3D, stars, moon, useNative3DTextures };
  sharedTexturesByScene.set(scene, cached);
  return cached;
}

function uniformCacheFor(material) {
  let cache = material._nyUniformCache;
  if (!cache) {
    cache = { floats: Object.create(null), vec3: Object.create(null) };
    material._nyUniformCache = cache;
  }
  return cache;
}

function setFloatUniform(material, cache, name, value) {
  if (cache.floats[name] === value) return;
  cache.floats[name] = value;
  material.setFloat(name, value);
}

function setVec3Uniform(material, cache, name, vec) {
  const x = vec[0];
  const y = vec[1];
  const z = vec[2];
  let cached = cache.vec3[name];
  if (cached && cached.x === x && cached.y === y && cached.z === z) return;
  if (!cached) {
    cached = new BABYLON.Vector3(x, y, z);
    cache.vec3[name] = cached;
  } else {
    cached.set(x, y, z);
  }
  material.setVector3(name, cached);
}

export function applyAtmosphericSkyUniforms(skyDome, skyState) {
  const material = skyDome?.material;
  const params = skyState?.params;
  if (!material || !params) return;

  const cache = uniformCacheFor(material);
  setFloatUniform(material, cache, "uBrightness", skyState.brightness ?? 1);

  setVec3Uniform(material, cache, "uZenithColor", params.zenithColor);
  setVec3Uniform(material, cache, "uMidSkyColor", params.midSkyColor);
  setVec3Uniform(material, cache, "uHorizonColor", params.horizonColor);
  setVec3Uniform(material, cache, "uHorizonBandColor", params.horizonBandColor);
  setVec3Uniform(material, cache, "uNadirColor", params.nadirColor);
  setFloatUniform(material, cache, "uHorizonFalloff", params.horizonFalloff);
  setFloatUniform(material, cache, "uHorizonBandSharpness", params.horizonBandSharpness);

  setVec3Uniform(material, cache, "uSunDirection", params.sunDirection);
  setVec3Uniform(material, cache, "uSunDiscColor", params.sunDiscColor);
  setVec3Uniform(material, cache, "uSunHaloColor", params.sunHaloColor);
  setFloatUniform(material, cache, "uSunDiscIntensity", params.sunDiscIntensity);
  setFloatUniform(material, cache, "uSunHaloStrength", params.sunHaloStrength);
  setFloatUniform(material, cache, "uSunHaloG", params.sunHaloG);
  setFloatUniform(material, cache, "uSunCosHalfApex", params.sunCosHalfApex);
  setFloatUniform(material, cache, "uSunRayStrength", params.sunRayStrength ?? 0);

  setVec3Uniform(material, cache, "uMoonDirection", params.moonDirection);
  setVec3Uniform(material, cache, "uMoonColor", params.moonColor);
  setFloatUniform(material, cache, "uMoonIntensity", params.moonIntensity);

  setVec3Uniform(material, cache, "uCloudLitColor", params.cloudLitColor);
  setVec3Uniform(material, cache, "uCloudShadowColor", params.cloudShadowColor);
  setVec3Uniform(material, cache, "uCloudRimColor", params.cloudRimColor);
  setFloatUniform(material, cache, "uCloudCoverage", params.cloudCoverage);
  setFloatUniform(material, cache, "uCloudOpacity", params.cloudOpacity);
  setFloatUniform(material, cache, "uCloudHorizonBoost", params.cloudHorizonBoost);
  setFloatUniform(material, cache, "uCloudShadowStrength", params.cloudShadowStrength);
  setFloatUniform(material, cache, "uCloudSilverLining", params.cloudSilverLining);
  setFloatUniform(material, cache, "uCloudSpeed", params.cloudSpeed);
  setFloatUniform(material, cache, "uCloudScale", params.cloudScale);
  setFloatUniform(material, cache, "uCloudDetailContrast", params.cloudDetailContrast);

  setFloatUniform(material, cache, "uStarIntensity", params.starIntensity);

  if (skyDome.metadata?.atmosphericSky) {
    skyDome.metadata.atmosphericSky.state = skyState;
  }
}

export function createAtmosphericSkyDome(scene) {
  const skyDome = BABYLON.MeshBuilder.CreateSphere(
    "skyDome",
    {
      // Full sphere avoids any horizon cut on hilly streets or harbor overlooks;
      // stays well inside /play's far clip plane while following activeCamera.
      diameter: 8000,
      segments: 48,
      slice: 1.0,
      sideOrientation: BABYLON.Mesh.BACKSIDE,
    },
    scene,
  );

  const textures = getSceneSkyTextures(scene);

  const isMobile = typeof window !== "undefined"
    && Boolean(window.matchMedia?.("(pointer: coarse)")?.matches);
  const material = new BABYLON.ShaderMaterial(
    "atmosphericSkyMaterial",
    scene,
    {
      vertexSource: ATMOSPHERIC_SKY_VERTEX_SHADER,
      fragmentSource: buildAtmosphericSkyFragmentShader(textures.useNative3DTextures, { isMobile }),
    },
    {
      attributes: ["position"],
      uniforms: [
        "worldViewProjection",
        "uTime",
        "uBrightness",
        "uZenithColor",
        "uMidSkyColor",
        "uHorizonColor",
        "uHorizonBandColor",
        "uNadirColor",
        "uHorizonFalloff",
        "uHorizonBandSharpness",
        "uSunDirection",
        "uSunDiscColor",
        "uSunHaloColor",
        "uSunDiscIntensity",
        "uSunHaloStrength",
        "uSunHaloG",
        "uSunCosHalfApex",
        "uSunRayStrength",
        "uMoonDirection",
        "uMoonColor",
        "uMoonIntensity",
        "uCloudLitColor",
        "uCloudShadowColor",
        "uCloudRimColor",
        "uCloudCoverage",
        "uCloudOpacity",
        "uCloudHorizonBoost",
        "uCloudShadowStrength",
        "uCloudSilverLining",
        "uCloudSpeed",
        "uCloudScale",
        "uCloudDetailContrast",
        "uStarIntensity",
      ],
      samplers: [
        "cloudWeatherTex",
        "cloudShape3DTex",
        "cloudErosion3DTex",
        "starTex",
        "moonTex",
      ],
    },
  );

  material.setTexture("cloudWeatherTex", textures.weather);
  material.setTexture("cloudShape3DTex", textures.cloudShape3D);
  material.setTexture("cloudErosion3DTex", textures.cloudErosion3D);
  material.setTexture("starTex", textures.stars);
  material.setTexture("moonTex", textures.moon);
  material.setFloat("uTime", 0);
  material.backFaceCulling = false;
  material.disableDepthWrite = true;
  material.depthFunction = BABYLON.Constants.LEQUAL;

  skyDome.material = material;
  skyDome.renderingGroupId = 0;
  skyDome.infiniteDistance = true;
  skyDome.isPickable = false;
  skyDome.applyFog = false;
  skyDome._isSkyDome = true;

  const controller = {
    elapsedSeconds: 0,
    paused: false,
    state: null,
    setTime(seconds) {
      if (!Number.isFinite(seconds)) return;
      this.elapsedSeconds = seconds;
      if (!skyDome.isDisposed()) {
        material.setFloat("uTime", this.elapsedSeconds);
      }
    },
    setMode(mode, brightness = 1) {
      if (!SKY_MODE_PRESETS[mode]) return false;
      const skyState = {
        fromMode: mode,
        toMode: mode,
        progress: 0,
        brightness: clamp01(brightness),
        params: { ...SKY_MODE_PRESETS[mode] },
      };
      applyAtmosphericSkyUniforms(skyDome, skyState);
      return true;
    },
  };

  const renderObserver = scene.onBeforeRenderObservable.add(() => {
    if (skyDome.isDisposed() || !skyDome.isEnabled() || controller.paused) return;
    const engine = scene.getEngine?.();
    const deltaMs = engine?.getDeltaTime?.() ?? 16.67;
    const deltaSeconds = Math.min(0.1, Math.max(0, deltaMs / 1000));
    controller.elapsedSeconds += deltaSeconds;
    material.setFloat("uTime", controller.elapsedSeconds);
  });

  skyDome.onDisposeObservable.add(() => {
    scene.onBeforeRenderObservable.remove(renderObserver);
  });

  skyDome.metadata = {
    ...(skyDome.metadata || {}),
    // Keep blendedSkyDome flag for compatibility with TrianglePicker,
    // ArcadeLighting, and PaddleReactionRuntime exclusions.
    blendedSkyDome: true,
    atmosphericSky: controller,
  };

  return skyDome;
}
