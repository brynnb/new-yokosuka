import * as BABYLON from "@babylonjs/core";
import { seasonPresets } from "../constants.js";

// Sky textures:
// - ue-sky-clouds.webp:    UE 5.8.4 T_Sky_Clouds_M (2048x1024 panoramic cloud mask)
// - ue-sky-stars.png:      UE 5.8.4 T_Sky_Stars (512x512 seamless starfield)
// - ue-cloud-weather.webp: UE 5.8.4 VolumetricClouds/CloudWeatherTexture (512x512)
// - moon-disc.webp:        Eternal Sagas / Vanguard MoonColor (512x512 textured lunar disc)
export const UE_SKY_TEXTURES = Object.freeze({
  clouds: "/textures/sky/ue/ue-sky-clouds.webp",
  stars: "/textures/sky/ue/ue-sky-stars.png",
  weather: "/textures/sky/ue/ue-cloud-weather.webp",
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
    gl_Position = worldViewProjection * vec4(position, 1.0);
    vDir = normalize(position);
  }
`;

// Hybrid Unreal Engine 5.8.4 SkyAtmosphere + M_Sky_Panning_Clouds2 +
// VolumetricCloud shading:
// - Rayleigh & Henyey-Greenstein phase functions from ParticipatingMediaCommon.ush
// - Soft-edged solar disc from SkyAtmosphereCommon.ush (GetLightDiskLuminance)
// - Dual-lobe HG forward/back cloud scattering from VolumetricCloud.usf
// - Panning two-octave horizon clouds from T_Sky_Clouds_M + curved perspective
//   overhead cloud plane modulated by VolumetricClouds/CloudWeatherTexture
// - Pole-free starfield from T_Sky_Stars occluded naturally by drifting clouds
const ATMOSPHERIC_SKY_FRAGMENT_SHADER = `
  precision highp float;

  const float PI = 3.14159265359;
  const float TWO_PI = 6.28318530718;

  varying vec3 vDir;

  uniform sampler2D cloudWeatherTex;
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

  // Interleaved gradient noise for banding-free smooth sky gradients
  float interleavedGradientNoise(vec2 pixelCoord) {
    return fract(52.9829189 * fract(dot(pixelCoord, vec2(0.06711056, 0.00583715))));
  }

  // Sin-free hashes (Dave Hoskins) prevent GPU precision banding at large coords
  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  vec2 hash22(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.xx + p3.yz) * p3.zy);
  }

  float valueNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    float a = hash12(i);
    float b = hash12(i + vec2(1.0, 0.0));
    float c = hash12(i + vec2(0.0, 1.0));
    float d = hash12(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  // Cellular Worley billow produces rounded cumulus cauliflower shapes
  float worleyBillow(vec2 p) {
    vec2 n = floor(p);
    vec2 f = fract(p);
    float minDist = 1.0;
    for (int j = -1; j <= 1; j++) {
      for (int i = -1; i <= 1; i++) {
        vec2 g = vec2(float(i), float(j));
        vec2 o = hash22(n + g);
        vec2 r = g + o - f;
        minDist = min(minDist, dot(r, r));
      }
    }
    return clamp(1.0 - sqrt(minDist), 0.0, 1.0);
  }

  vec2 rotFbm(vec2 p) {
    return vec2(0.80 * p.x - 0.60 * p.y, 0.60 * p.x + 0.80 * p.y);
  }

  // Macro Perlin-Worley cumulus shape (resolution-independent, zero seams)
  float cloudShapeFbm(vec2 p, float midFade) {
    float n1 = valueNoise(p);
    float w1 = worleyBillow(p * 1.15 + vec2(3.7, 1.9));
    float base = mix(n1, w1, 0.42);

    vec2 p2 = rotFbm(p * 2.04) + vec2(11.3, 5.7);
    float n2 = valueNoise(p2);
    float w2 = worleyBillow(p2 * 1.18 + vec2(2.1, 8.4));
    base += mix(n2, w2, 0.48) * 0.46 * midFade;

    vec2 p3 = rotFbm(p2 * 2.08) + vec2(7.1, 13.9);
    base += valueNoise(p3) * 0.22 * midFade;

    return base / (1.0 + 0.68 * midFade);
  }

  // High-frequency wispy cloud edge erosion (UE5 VolumetricCloud style)
  float cloudDetailFbm(vec2 p, float detailFade) {
    if (detailFade <= 0.01) return 0.5;
    float sum = 0.0;
    float amp = 0.52;
    float norm = 0.0;
    vec2 q = p;
    for (int i = 0; i < 4; i++) {
      float w = amp * detailFade;
      sum += valueNoise(q) * w;
      norm += w;
      q = rotFbm(q * 2.11) + vec2(17.3, 9.2);
      amp *= 0.52;
      detailFade *= 0.86;
    }
    return mix(0.5, sum / max(0.001, norm), clamp(norm * 1.6, 0.0, 1.0));
  }

  // Intersect ray with curved atmospheric cloud layer around Earth (R = 6371 km)
  float cloudShellDistance(float clampedElev, float cloudAltKm) {
    float planetR = 6371.0;
    float b = planetR * clampedElev;
    return sqrt(b * b + 2.0 * planetR * cloudAltKm + cloudAltKm * cloudAltKm) - b;
  }

  // High-resolution UE5-style curved-shell cumulus & stratus cloud density:
  // - Curved Earth shell naturally transitions from crisp puffy clouds overhead
  //   to receding horizon cloud banks with zero atan wrap seams and zero pixelation.
  // - UE CloudWeatherTexture supplies organic macro cloud clusters.
  // - Multi-octave Perlin-Worley FBM + high-frequency erosion keeps edges crisp at 4K.
  float sampleCloudDensityFull(vec2 worldKm, float shellDist, float clampedElev, bool includeFineDetail) {
    // Wind drift (all layers share one coherent wind direction with tiny evolution differential)
    vec2 wind = vec2(uTime * uCloudSpeed * 28.0, uTime * uCloudSpeed * 9.5);
    vec2 p = worldKm * (uCloudScale * 4.2) + wind;

    // Anti-aliasing fades for distant horizon clouds so they stay smooth without shimmer
    float midFade = exp(-shellDist * 0.016);
    float fineFade = exp(-shellDist * 0.042);

    // Macro weather cluster variation from UE VolumetricClouds/CloudWeatherTexture
    vec2 weatherUV = p * 0.055 + wind * 0.015;
    vec3 weatherMap = texture2D(cloudWeatherTex, weatherUV).rgb;
    float weatherCluster = clamp(weatherMap.b * 0.72 + weatherMap.g * 0.55, 0.0, 1.0);

    // Primary billowy cloud mass
    float shape = cloudShapeFbm(p * 0.42, midFade);
    // Subtle large-scale billowing modulation
    float macro = mix(shape, shape * (0.68 + 0.58 * weatherCluster), 0.55);

    // Cluster slightly denser toward the lower sky band (matching Shenmue's air00/air18 vibe)
    float horizonCluster = uCloudHorizonBoost * exp(-clampedElev * 4.5);
    float coverage = clamp(uCloudCoverage + horizonCluster, 0.0, 0.995);

    float threshold = 1.0 - coverage;
    float softness = mix(0.22, 0.44, smoothstep(0.45, 0.88, uCloudCoverage));
    float baseDensity = smoothstep(threshold - softness * 0.35, threshold + softness * 0.65, macro);

    if (!includeFineDetail || baseDensity <= 0.001) {
      return pow(clamp(baseDensity, 0.0, 1.0), 1.0 / max(0.35, uCloudDetailContrast));
    }

    // UE5 VolumetricCloud edge erosion: carve crisp wispy detail mainly near edges
    float erosion = cloudDetailFbm(p * 2.15 + wind * 0.14, fineFade);
    float edgeMask = 1.0 - baseDensity * 0.72;
    float erosionStrength = mix(0.34, 0.20, smoothstep(0.50, 0.90, uCloudCoverage)) * fineFade;
    float sculpted = clamp(baseDensity - (1.0 - erosion) * erosionStrength * edgeMask, 0.0, 1.0);
    // Subtle wispy bright puffs inside thick cloud cores for cauliflower richness
    sculpted = clamp(sculpted + (erosion - 0.5) * 0.16 * baseDensity * fineFade, 0.0, 1.0);

    return pow(clamp(sculpted, 0.0, 1.0), 1.0 / max(0.35, uCloudDetailContrast));
  }

  // High-altitude delicate cirrus veil for clear / dawn / sunset skies
  float sampleCirrusDensity(vec3 dir, float clampedElev) {
    float cirrusDist = cloudShellDistance(clampedElev, 7.8);
    vec2 wind = vec2(uTime * uCloudSpeed * 38.0, uTime * uCloudSpeed * 12.0);
    vec2 cp = dir.xz * cirrusDist * 0.085 + wind * 0.32;
    // Gently elongated high-altitude jet-stream streaks
    vec2 stretched = vec2(cp.x * 0.55 + cp.y * 0.25, cp.y * 1.45 - cp.x * 0.18);
    float fade = exp(-cirrusDist * 0.012);
    float n1 = valueNoise(stretched);
    float n2 = valueNoise(rotFbm(stretched * 2.4) + vec2(4.2, 7.8));
    float n3 = valueNoise(rotFbm(stretched * 5.2) + vec2(9.1, 2.6));
    float wisp = n1 * 0.52 + n2 * 0.32 * fade + n3 * 0.16 * fade;
    return smoothstep(0.60, 0.86, wisp) * smoothstep(0.06, 0.28, clampedElev) * fade;
  }

  void main(void) {
    vec3 dir = normalize(vDir);
    float elev = dir.y;
    float h = max(elev, 0.0);

    // --- 1. Base Sky Gradient (matched to Shenmue sky palette) ---
    float horizonCurve = pow(1.0 - h, uHorizonFalloff);
    float zenithCurve = smoothstep(0.16, 0.88, h);
    vec3 skyColor = mix(uMidSkyColor, uZenithColor, zenithCurve);
    skyColor = mix(skyColor, uHorizonColor, horizonCurve);

    // Low atmospheric horizon glow band (dawn peach-mist / sunset ember)
    float horizonBand = exp(-abs(elev - 0.045) * uHorizonBandSharpness);
    skyColor += uHorizonBandColor * horizonBand;

    // --- 2. Unreal SkyAtmosphere Rayleigh + Mie Scattering & Soft Sun Disc ---
    vec3 sunDir = normalize(uSunDirection);
    float viewDotSun = dot(dir, sunDir);
    float rayleighBoost = 0.90 + 0.18 * (rayleighPhase(viewDotSun) / (3.0 / (16.0 * PI)));
    skyColor *= mix(1.0, rayleighBoost, smoothstep(0.0, 0.35, h));

    // Two-band UE Mie atmospheric scatter + smooth inner solar aura so the sun
    // blooms naturally into the sky without looking like a hard cutout or washing out.
    float mieBroad = min(henyeyGreensteinPhase(uSunHaloG * 0.82, viewDotSun) * 0.42, 0.62);
    float mieCorona = min(henyeyGreensteinPhase(0.955, viewDotSun) * 0.026, 0.95);
    float sunInnerAura = pow(max(0.0, viewDotSun), 180.0) * 0.55 * clamp(uSunDiscIntensity, 0.0, 1.0)
      + pow(max(0.0, viewDotSun), 28.0) * 0.14 * clamp(uSunDiscIntensity, 0.0, 1.0);
    float horizonScatterBoost = 1.0 + 0.52 * pow(1.0 - h, 2.4);
    float aboveHorizon = smoothstep(-0.06, 0.06, elev);
    vec3 sunHalo = uSunHaloColor * ((mieBroad + mieCorona) * uSunHaloStrength * horizonScatterBoost + sunInnerAura) * aboveHorizon;
    skyColor += sunHalo;

    // UE SkyAtmosphereCommon.ush GetLightDiskLuminance soft-edge sun disc
    float sunDiscMask = clamp(
      2.0 * (viewDotSun - uSunCosHalfApex) / max(1e-5, 1.0 - uSunCosHalfApex),
      0.0,
      1.0
    );
    vec3 sunDisc = uSunDiscColor * sunDiscMask * uSunDiscIntensity * smoothstep(-0.02, 0.05, elev);

    // --- 3. Night Starfield (UE T_Sky_Stars) + Textured Moon ---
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
    if (uMoonIntensity > 0.001 && elev > -0.02) {
      float moonVis = smoothstep(-0.02, 0.06, elev);
      float rawMoonAura = pow(max(0.0, viewDotMoon), 220.0) * 0.32
        + pow(max(0.0, viewDotMoon), 34.0) * 0.12
        + pow(max(0.0, viewDotMoon), 8.0) * 0.035;
      float moonAura = rawMoonAura / (1.0 + rawMoonAura * 1.2);
      celestialColor += uMoonColor * moonAura * uMoonIntensity * moonVis;

      // Project textured moon billboard around moonDir (~2.4 deg angular radius)
      if (viewDotMoon > 0.985) {
        vec3 moonRight = normalize(cross(vec3(0.0, 1.0, 0.0), moonDir));
        vec3 moonUp = cross(moonDir, moonRight);
        float moonAngularRadius = 0.042;
        vec2 moonLocal = vec2(dot(dir, moonRight), dot(dir, moonUp)) / moonAngularRadius;
        float r2 = dot(moonLocal, moonLocal);
        if (r2 < 1.04) {
          vec2 moonUV = moonLocal * 0.48 + 0.5;
          vec4 moonSample = texture2D(moonTex, moonUV);
          float r = sqrt(clamp(r2, 0.0, 1.0));
          float limb = mix(0.74, 1.12, sqrt(max(0.0, 1.0 - r * r)));
          vec3 moonAlbedo = pow(clamp(moonSample.rgb, 0.0, 1.0), vec3(0.86)) * 1.24 * limb;
          moonDiscColor = moonAlbedo * uMoonColor * uMoonIntensity;
          moonDiscAlpha = moonSample.a * smoothstep(1.01, 0.92, r) * moonVis;
        }
      }
    }

    vec3 color = skyColor + celestialColor;
    if (moonDiscAlpha > 0.001) {
      // Blend textured lunar surface over night sky while preserving subtle
      // atmospheric foreground scattering over darker maria.
      color = mix(color, moonDiscColor + skyColor * 0.24, moonDiscAlpha);
    }

    // --- 4. High-Resolution Curved-Shell Volumetric Clouds (UE5 Style) ---
    if (uCloudOpacity > 0.001 && elev > -0.01) {
      float clampedElev = max(elev, 0.005);

      // Subtle high-altitude cirrus veil on partly cloudy / clear skies
      float cirrusStrength = (1.0 - smoothstep(0.55, 0.82, uCloudCoverage)) * 0.26 * uCloudOpacity;
      if (cirrusStrength > 0.005) {
        float cirrus = sampleCirrusDensity(dir, clampedElev);
        vec3 cirrusColor = mix(uCloudLitColor, uHorizonColor, 0.18);
        color = mix(color, cirrusColor, cirrus * cirrusStrength);
      }

      // Main cumulus / stratus cloud layer on curved Earth shell (2.8 km altitude)
      float shellDist = cloudShellDistance(clampedElev, 2.8);
      vec2 cloudPosKm = dir.xz * shellDist;
      float cloudDensity = sampleCloudDensityFull(cloudPosKm, shellDist, clampedElev, true);

      if (cloudDensity > 0.001) {
        // Light source for clouds: sun in daytime/twilight, moon at night
        vec3 cloudLightDir = uMoonIntensity > 0.35 && uSunDiscIntensity < 0.05
          ? moonDir
          : sunDir;

        // 3-tap directional sun-march on the cloud shell for crisp 3D cauliflower
        // self-shadowing (lit tops & edges, deep sculpted undersides)
        vec2 lightStepXZ = normalize(cloudLightDir.xz + vec2(1e-4, 0.0));
        float lightSlope = clamp(1.0 - max(0.15, cloudLightDir.y), 0.25, 1.0);
        float d1 = sampleCloudDensityFull(cloudPosKm + lightStepXZ * (0.45 * lightSlope), shellDist, clampedElev, false);
        float d2 = sampleCloudDensityFull(cloudPosKm + lightStepXZ * (1.25 * lightSlope), shellDist, clampedElev, false);
        float d3 = sampleCloudDensityFull(cloudPosKm + lightStepXZ * (2.60 * lightSlope), shellDist, clampedElev, false);
        float opticalDepth = (d1 * 0.48 + d2 * 0.34 + d3 * 0.18) * uCloudShadowStrength;

        // Beer-Lambert transmittance + multi-scattering floor + powder brightening
        float beer = exp(-opticalDepth * 1.55);
        float multiScatter = 0.24 * exp(-opticalDepth * 0.32);
        float directLight = max(beer, multiScatter);
        float powder = 1.0 - 0.55 * exp(-cloudDensity * 2.8);

        float cloudCosTheta = dot(dir, cloudLightDir);
        float phase = dualLobeCloudPhase(cloudCosTheta);
        float silverLining = clamp(phase * 1.55, 0.0, 2.2) * uCloudSilverLining * (0.35 + 0.65 * beer);

        // Bright sunlit crests + sculpted cool/warm undersides
        float litFactor = clamp(directLight * (0.66 + 0.34 * powder) + (1.0 - cloudDensity) * 0.16, 0.0, 1.0);
        vec3 cloudColor = mix(uCloudShadowColor, uCloudLitColor, litFactor);
        cloudColor += uCloudRimColor * silverLining * (0.35 + 0.65 * (1.0 - cloudDensity * 0.45));

        // Real aerial perspective fades distant horizon clouds smoothly into horizon haze
        float aerialHaze = exp(-shellDist * 0.014);
        float cloudHorizonFade = smoothstep(0.0, 0.09, elev);
        float alpha = clamp(cloudDensity * uCloudOpacity * cloudHorizonFade, 0.0, 1.0);

        vec3 cloudWithHaze = mix(uHorizonColor, cloudColor, mix(0.28, 1.0, aerialHaze));
        color = mix(color, cloudWithHaze, alpha);
      }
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
    color = color / (1.0 + max(vec3(0.0), color - vec3(0.92)) * 0.55);

    // Subtle dithering prevents 8-bit sky gradient banding
    float dither = (interleavedGradientNoise(gl_FragCoord.xy) - 0.5) / 255.0;
    gl_FragColor = vec4(clamp(color + dither, 0.0, 1.0), 1.0);
  }
`;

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

function getSceneSkyTextures(scene) {
  let cached = sharedTexturesByScene.get(scene);
  if (
    cached
    && !cached.stars.isDisposed
    && !cached.weather.isDisposed
    && !cached.moon.isDisposed
  ) {
    return cached;
  }

  const weather = new BABYLON.Texture(
    UE_SKY_TEXTURES.weather,
    scene,
    true,
    true,
    BABYLON.Texture.BILINEAR_SAMPLINGMODE,
  );
  weather.wrapU = BABYLON.Texture.WRAP_ADDRESSMODE;
  weather.wrapV = BABYLON.Texture.WRAP_ADDRESSMODE;

  const stars = new BABYLON.Texture(UE_SKY_TEXTURES.stars, scene, false, true);
  stars.wrapU = BABYLON.Texture.WRAP_ADDRESSMODE;
  stars.wrapV = BABYLON.Texture.WRAP_ADDRESSMODE;

  const moon = new BABYLON.Texture(
    UE_SKY_TEXTURES.moon,
    scene,
    false,
    true,
    BABYLON.Texture.TRILINEAR_SAMPLINGMODE,
  );
  moon.wrapU = BABYLON.Texture.CLAMP_ADDRESSMODE;
  moon.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE;

  cached = { weather, stars, moon };
  sharedTexturesByScene.set(scene, cached);
  return cached;
}

function setVec3Uniform(material, name, vec) {
  material.setVector3(name, new BABYLON.Vector3(vec[0], vec[1], vec[2]));
}

export function applyAtmosphericSkyUniforms(skyDome, skyState) {
  const material = skyDome?.material;
  const params = skyState?.params;
  if (!material || !params) return;

  material.setFloat("uBrightness", skyState.brightness ?? 1);

  setVec3Uniform(material, "uZenithColor", params.zenithColor);
  setVec3Uniform(material, "uMidSkyColor", params.midSkyColor);
  setVec3Uniform(material, "uHorizonColor", params.horizonColor);
  setVec3Uniform(material, "uHorizonBandColor", params.horizonBandColor);
  setVec3Uniform(material, "uNadirColor", params.nadirColor);
  material.setFloat("uHorizonFalloff", params.horizonFalloff);
  material.setFloat("uHorizonBandSharpness", params.horizonBandSharpness);

  setVec3Uniform(material, "uSunDirection", params.sunDirection);
  setVec3Uniform(material, "uSunDiscColor", params.sunDiscColor);
  setVec3Uniform(material, "uSunHaloColor", params.sunHaloColor);
  material.setFloat("uSunDiscIntensity", params.sunDiscIntensity);
  material.setFloat("uSunHaloStrength", params.sunHaloStrength);
  material.setFloat("uSunHaloG", params.sunHaloG);
  material.setFloat("uSunCosHalfApex", params.sunCosHalfApex);

  setVec3Uniform(material, "uMoonDirection", params.moonDirection);
  setVec3Uniform(material, "uMoonColor", params.moonColor);
  material.setFloat("uMoonIntensity", params.moonIntensity);

  setVec3Uniform(material, "uCloudLitColor", params.cloudLitColor);
  setVec3Uniform(material, "uCloudShadowColor", params.cloudShadowColor);
  setVec3Uniform(material, "uCloudRimColor", params.cloudRimColor);
  material.setFloat("uCloudCoverage", params.cloudCoverage);
  material.setFloat("uCloudOpacity", params.cloudOpacity);
  material.setFloat("uCloudHorizonBoost", params.cloudHorizonBoost);
  material.setFloat("uCloudShadowStrength", params.cloudShadowStrength);
  material.setFloat("uCloudSilverLining", params.cloudSilverLining);
  material.setFloat("uCloudSpeed", params.cloudSpeed);
  material.setFloat("uCloudScale", params.cloudScale);
  material.setFloat("uCloudDetailContrast", params.cloudDetailContrast);

  material.setFloat("uStarIntensity", params.starIntensity);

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

  const material = new BABYLON.ShaderMaterial(
    "atmosphericSkyMaterial",
    scene,
    {
      vertexSource: ATMOSPHERIC_SKY_VERTEX_SHADER,
      fragmentSource: ATMOSPHERIC_SKY_FRAGMENT_SHADER,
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
      samplers: ["cloudWeatherTex", "starTex", "moonTex"],
    },
  );

  const textures = getSceneSkyTextures(scene);
  material.setTexture("cloudWeatherTex", textures.weather);
  material.setTexture("starTex", textures.stars);
  material.setTexture("moonTex", textures.moon);
  material.setFloat("uTime", 0);
  material.backFaceCulling = false;
  material.disableDepthWrite = true;

  skyDome.material = material;
  skyDome.renderingGroupId = 0;
  skyDome.infiniteDistance = true;
  skyDome.isPickable = false;
  skyDome.applyFog = false;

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
