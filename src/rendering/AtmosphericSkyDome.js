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

  uniform sampler2D cloudMaskTex;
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

  // Seamless triangle-wave wrap keeping V strictly inside [0.16, 0.84] so
  // planar overhead cloud lookups never hit T_Sky_Clouds_M's bottom black strip.
  float safeCloudPlaneV(float y) {
    float tri = abs(fract(y * 0.5) * 2.0 - 1.0);
    return mix(0.16, 0.84, tri);
  }

  // Evaluate combined UE T_Sky_Clouds_M panoramic bank + curved perspective
  // overhead cloud shell modulated by UE CloudWeatherTexture.
  float sampleCloudDensity(vec3 dir, float elev) {
    float clampedElev = max(elev, 0.0);

    // 1. Panoramic UE M_Sky_Panning_Clouds2 horizon-to-mid stratocumulus bank
    float azimuth = atan(dir.z, dir.x) / TWO_PI + 0.5;
    // Clamp V >= 0.065 to skip the dark border row at the bottom of T_Sky_Clouds_M
    float panoV = mix(0.065, 0.94, pow(clampedElev, 0.74));
    // All azimuth multipliers MUST be exact integers (1.0, 2.0) so textures wrap
    // seamlessly across the atan(-PI -> +PI) branch cut with zero vertical seam.
    vec2 panoUV1 = vec2(azimuth + uTime * uCloudSpeed, panoV);
    vec2 panoUV2 = vec2(
      azimuth * 2.0 + uTime * uCloudSpeed * 1.16 + 0.37,
      clamp(panoV * 0.90 + 0.06, 0.065, 0.94)
    );
    float panoSample1 = texture2D(cloudMaskTex, panoUV1).r;
    float panoSample2 = texture2D(cloudMaskTex, panoUV2).r;
    float panoDensity = mix(panoSample1, panoSample1 * 0.62 + panoSample2 * 0.44, 0.45);

    // Macro variation from UE VolumetricClouds/CloudWeatherTexture (integer wrap)
    vec2 panoWeatherUV = vec2(azimuth + uTime * uCloudSpeed * 0.92, clamp(clampedElev * 1.15 + 0.08, 0.02, 0.98));
    vec3 panoWeather = texture2D(cloudWeatherTex, panoWeatherUV).rgb;
    float macroPano = mix(0.76, 1.18, clamp(panoWeather.b * 0.75 + panoWeather.g * 0.45, 0.0, 1.0));
    panoDensity *= macroPano;

    // 2. Curved spherical cloud-shell projection (prevents zenith UV pinching)
    float planetR = 6371.0;
    float cloudAlt = 2.6;
    float b = planetR * max(clampedElev, 0.025);
    float shellDist = sqrt(b * b + 2.0 * planetR * cloudAlt + cloudAlt * cloudAlt) - b;
    vec2 shellPos = dir.xz * shellDist * uCloudScale;

    vec2 weatherUV = shellPos * 0.24 + vec2(uTime * uCloudSpeed * 0.42, uTime * uCloudSpeed * 0.14);
    vec3 weatherMap = texture2D(cloudWeatherTex, weatherUV).rgb;
    float weatherFactor = clamp(weatherMap.b * 0.78 + weatherMap.g * 0.52, 0.0, 1.0);

    // Correct for T_Sky_Clouds_M's 2:1 aspect ratio and safeCloudPlaneV's [0.16, 0.84]
    // span so overhead clouds sample square texels instead of stretching diagonally.
    // Keep both overhead octaves aligned with the same wind direction.
    vec2 planeUV1 = vec2(
      shellPos.x * 0.24 + uTime * uCloudSpeed * 0.55,
      safeCloudPlaneV(shellPos.y * 0.66 + uTime * uCloudSpeed * 0.18)
    );
    vec2 planeUV2 = vec2(
      shellPos.x * 0.44 + uTime * uCloudSpeed * 0.64 + 0.29,
      safeCloudPlaneV(shellPos.y * 1.18 + uTime * uCloudSpeed * 0.21 + 0.61)
    );
    float planeDetail1 = texture2D(cloudMaskTex, planeUV1).r;
    float planeDetail2 = texture2D(cloudMaskTex, planeUV2).r;
    float planeDensity = planeDetail1 * 0.76 + planeDetail2 * 0.32;
    planeDensity *= mix(0.66, 1.26, weatherFactor);

    // Blend horizon bank smoothly into curved overhead cloud plane
    float overheadWeight = smoothstep(0.18, 0.52, clampedElev);
    float rawDensity = mix(panoDensity, planeDensity, overheadWeight);

    // Cluster clouds slightly thicker toward the lower sky band (matching air00/air18)
    float horizonCluster = uCloudHorizonBoost * exp(-clampedElev * 4.2);
    float coverage = clamp(uCloudCoverage + horizonCluster, 0.0, 0.995);

    // Remap density by coverage threshold: crisper cumulus puffs at medium coverage,
    // soft continuous stratus decks at high overcast/storm coverage.
    float threshold = 1.0 - coverage;
    float softness = mix(0.24, 0.46, smoothstep(0.45, 0.88, uCloudCoverage));
    float shaped = smoothstep(threshold - softness * 0.38, threshold + softness * 0.68, rawDensity);
    return pow(clamp(shaped, 0.0, 1.0), 1.0 / max(0.35, uCloudDetailContrast));
  }

  // Lightweight 2-tap density lookup used along the sun shadow ray so
  // directional self-shadowing stays fast on mobile/integrated GPUs.
  float sampleCloudShadowDensity(vec3 dir, float elev) {
    float clampedElev = max(elev, 0.0);
    float azimuth = atan(dir.z, dir.x) / TWO_PI + 0.5;
    float panoV = mix(0.065, 0.94, pow(clampedElev, 0.74));
    float panoSample = texture2D(cloudMaskTex, vec2(azimuth + uTime * uCloudSpeed, panoV)).r;

    float planetR = 6371.0;
    float cloudAlt = 2.6;
    float b = planetR * max(clampedElev, 0.025);
    float shellDist = sqrt(b * b + 2.0 * planetR * cloudAlt + cloudAlt * cloudAlt) - b;
    vec2 shellPos = dir.xz * shellDist * uCloudScale;
    vec2 planeUV = vec2(
      shellPos.x * 0.24 + uTime * uCloudSpeed * 0.55,
      safeCloudPlaneV(shellPos.y * 0.66 + uTime * uCloudSpeed * 0.18)
    );
    float planeSample = texture2D(cloudMaskTex, planeUV).r;

    float overheadWeight = smoothstep(0.18, 0.52, clampedElev);
    float rawDensity = mix(panoSample, planeSample, overheadWeight);
    float horizonCluster = uCloudHorizonBoost * exp(-clampedElev * 4.2);
    float coverage = clamp(uCloudCoverage + horizonCluster, 0.0, 0.995);
    float threshold = 1.0 - coverage;
    float softness = mix(0.24, 0.46, smoothstep(0.45, 0.88, uCloudCoverage));
    return smoothstep(threshold - softness * 0.38, threshold + softness * 0.68, rawDensity);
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

    // --- 4. Volumetric-Style Multi-Layer Clouds (UE Clouds + Dual-Lobe Lighting) ---
    if (uCloudOpacity > 0.001 && elev > -0.01) {
      float cloudDensity = sampleCloudDensity(dir, elev);

      // Light source for clouds: sun in daytime/twilight, moon at night
      vec3 cloudLightDir = uMoonIntensity > 0.35 && uSunDiscIntensity < 0.05
        ? normalize(uMoonDirection)
        : sunDir;

      // 3-tap directional optical-depth estimate toward light (UE VolumetricCloud self-shadowing)
      vec3 sDir1 = normalize(dir + (cloudLightDir - dir) * 0.045 + vec3(0.0, 0.015, 0.0));
      vec3 sDir2 = normalize(dir + (cloudLightDir - dir) * 0.105 + vec3(0.0, 0.035, 0.0));
      vec3 sDir3 = normalize(dir + (cloudLightDir - dir) * 0.185 + vec3(0.0, 0.060, 0.0));
      float d1 = sampleCloudShadowDensity(sDir1, max(0.01, sDir1.y));
      float d2 = sampleCloudShadowDensity(sDir2, max(0.01, sDir2.y));
      float d3 = sampleCloudShadowDensity(sDir3, max(0.01, sDir3.y));
      float opticalDepth = (d1 * 0.45 + d2 * 0.35 + d3 * 0.20) * uCloudShadowStrength;

      // Beer-Lambert transmittance + multi-scattering floor + powder brightening
      float beer = exp(-opticalDepth * 1.45);
      float multiScatter = 0.24 * exp(-opticalDepth * 0.32);
      float directLight = max(beer, multiScatter);
      float powder = 1.0 - 0.55 * exp(-cloudDensity * 2.6);

      float cloudCosTheta = dot(dir, cloudLightDir);
      float phase = dualLobeCloudPhase(cloudCosTheta);
      float silverLining = clamp(phase * 1.55, 0.0, 2.2) * uCloudSilverLining * (0.35 + 0.65 * beer);

      // Height-based subtle vertical gradient (brighter cloud tops, richer shadowed bases)
      float litFactor = clamp(directLight * (0.68 + 0.32 * powder) + (1.0 - cloudDensity) * 0.18, 0.0, 1.0);
      vec3 cloudColor = mix(uCloudShadowColor, uCloudLitColor, litFactor);
      cloudColor += uCloudRimColor * silverLining * (0.35 + 0.65 * (1.0 - cloudDensity * 0.45));

      // Distance aerial-perspective haze fades clouds smoothly into horizon color
      float cloudHorizonFade = smoothstep(0.0, 0.13, elev);
      float alpha = clamp(cloudDensity * uCloudOpacity * cloudHorizonFade, 0.0, 1.0);

      // Clouds softly attenuate the sun/moon/stars behind them
      vec3 cloudWithHaze = mix(uHorizonColor, cloudColor, smoothstep(0.0, 0.24, elev));
      color = mix(color, cloudWithHaze, alpha);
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
    && !cached.clouds.isDisposed
    && !cached.stars.isDisposed
    && !cached.weather.isDisposed
    && !cached.moon.isDisposed
  ) {
    return cached;
  }

  // Disable mipmaps on panoramically sampled cloud/weather maps so GPU LOD
  // selection never picks a 1x1 mip across the atan(dir.z, dir.x) wrap edge.
  const clouds = new BABYLON.Texture(
    UE_SKY_TEXTURES.clouds,
    scene,
    true,
    true,
    BABYLON.Texture.BILINEAR_SAMPLINGMODE,
  );
  clouds.wrapU = BABYLON.Texture.WRAP_ADDRESSMODE;
  clouds.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE;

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

  cached = { clouds, weather, stars, moon };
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
      samplers: ["cloudMaskTex", "cloudWeatherTex", "starTex", "moonTex"],
    },
  );

  const textures = getSceneSkyTextures(scene);
  material.setTexture("cloudMaskTex", textures.clouds);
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
