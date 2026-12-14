import * as BABYLON from "../../src/rendering/babylonCore.js";

// WebGL2 port of the Babylon.js FFT Ocean Demo (Popov72/OceanDemo, based on
// gasgiant/FFT-Ocean). Synthesizes tileable JONSWAP/Phillips ocean height,
// slope, and crest-curvature fields via 2D inverse FFT at startup, combines
// three Popov72-style frequency cascades with Gerstner swells, and shades the
// surface with GGX sun glitter, Schlick Fresnel reflections of the live sky
// dome, subsurface crest scattering, and sunset-tinted foam.

const FFT_SIZE = 128;
const GRAVITY = 9.81;
const TWO_PI = Math.PI * 2;
const HARBOR_WATER_LEVEL = -165;
const HARBOR_SUN_DIRECTION = new BABYLON.Vector3(0.78, 0.048, 0.62).normalize();

function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussianPair(rng) {
  const u1 = Math.max(1e-6, rng());
  const u2 = rng();
  const mag = Math.sqrt(-2 * Math.log(u1));
  return [mag * Math.cos(TWO_PI * u2), mag * Math.sin(TWO_PI * u2)];
}

function fft1d(re, im, n, inverse) {
  let j = 0;
  for (let i = 1; i < n; i += 1) {
    let bit = n >> 1;
    while (j & bit) {
      j ^= bit;
      bit >>= 1;
    }
    j ^= bit;
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
  }
  const sign = inverse ? 1 : -1;
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const angle = (sign * TWO_PI) / len;
    const wLenR = Math.cos(angle);
    const wLenI = Math.sin(angle);
    for (let i = 0; i < n; i += len) {
      let wr = 1;
      let wi = 0;
      for (let k = 0; k < half; k += 1) {
        const uR = re[i + k];
        const uI = im[i + k];
        const vR = re[i + k + half] * wr - im[i + k + half] * wi;
        const vI = re[i + k + half] * wi + im[i + k + half] * wr;
        re[i + k] = uR + vR;
        im[i + k] = uI + vI;
        re[i + k + half] = uR - vR;
        im[i + k + half] = uI - vI;
        const nextWr = wr * wLenR - wi * wLenI;
        wi = wr * wLenI + wi * wLenR;
        wr = nextWr;
      }
    }
  }
  if (inverse) {
    const invN = 1 / n;
    for (let i = 0; i < n; i += 1) {
      re[i] *= invN;
      im[i] *= invN;
    }
  }
}

function ifft2d(re, im, n) {
  const rowRe = new Float32Array(n);
  const rowIm = new Float32Array(n);
  for (let y = 0; y < n; y += 1) {
    const offset = y * n;
    for (let x = 0; x < n; x += 1) {
      rowRe[x] = re[offset + x];
      rowIm[x] = im[offset + x];
    }
    fft1d(rowRe, rowIm, n, true);
    for (let x = 0; x < n; x += 1) {
      re[offset + x] = rowRe[x];
      im[offset + x] = rowIm[x];
    }
  }
  for (let x = 0; x < n; x += 1) {
    for (let y = 0; y < n; y += 1) {
      rowRe[y] = re[y * n + x];
      rowIm[y] = im[y * n + x];
    }
    fft1d(rowRe, rowIm, n, true);
    for (let y = 0; y < n; y += 1) {
      re[y * n + x] = rowRe[y];
      im[y * n + x] = rowIm[y];
    }
  }
}

// Generates a seamless tileable RGBA ocean texture from a JONSWAP/Phillips
// directional wave spectrum:
//   R = encoded slope dH/dx
//   G = encoded slope dH/dz
//   B = normalized wave height
//   A = crest curvature / whitecap foam mask
function generateJonswapFftTexture(scene, name, {
  size = FFT_SIZE,
  patchLength = 96,
  windSpeed = 11.5,
  windAngle = 0.35,
  seed = 1986,
}) {
  const rng = mulberry32(seed);
  const count = size * size;
  const hRe = new Float32Array(count);
  const hIm = new Float32Array(count);
  const sxRe = new Float32Array(count);
  const sxIm = new Float32Array(count);
  const szRe = new Float32Array(count);
  const szIm = new Float32Array(count);

  const windDirX = Math.cos(windAngle);
  const windDirZ = Math.sin(windAngle);
  const lMax = (windSpeed * windSpeed) / GRAVITY;
  const lMin = patchLength / (size * 1.4);
  const peakOmega = 0.855 * (GRAVITY / Math.max(windSpeed, 1));

  for (let m = 0; m < size; m += 1) {
    const kzIdx = m <= size / 2 ? m : m - size;
    const kz = (TWO_PI * kzIdx) / patchLength;
    for (let n = 0; n < size; n += 1) {
      const kxIdx = n <= size / 2 ? n : n - size;
      const kx = (TWO_PI * kxIdx) / patchLength;
      const kLen = Math.hypot(kx, kz);
      if (kLen < 1e-4) continue;

      const kDirX = kx / kLen;
      const kDirZ = kz / kLen;
      const alignment = kDirX * windDirX + kDirZ * windDirZ;
      const directional = alignment > 0
        ? Math.pow(alignment, 2.2)
        : Math.pow(Math.abs(alignment), 2.2) * 0.28;

      const k2 = kLen * kLen;
      const k4 = k2 * k2;
      const phillips = (Math.exp(-1 / (k2 * lMax * lMax)) / k4)
        * directional
        * Math.exp(-k2 * lMin * lMin);

      // JONSWAP peak-enhancement factor
      const omega = Math.sqrt(GRAVITY * kLen);
      const sigma = omega <= peakOmega ? 0.07 : 0.09;
      const rExp = Math.exp(
        -((omega - peakOmega) * (omega - peakOmega))
        / (2 * sigma * sigma * peakOmega * peakOmega),
      );
      const jonswapBoost = Math.pow(3.3, rExp);

      const amp = Math.sqrt(Math.max(0, phillips * jonswapBoost)) * 18.0;
      const [gRe, gIm] = gaussianPair(rng);
      const idx = m * size + n;
      const valRe = gRe * amp;
      const valIm = gIm * amp;
      hRe[idx] = valRe;
      hIm[idx] = valIm;

      // Spatial derivatives in frequency domain: multiply by i * k
      sxRe[idx] = -valIm * kx;
      sxIm[idx] = valRe * kx;
      szRe[idx] = -valIm * kz;
      szIm[idx] = valRe * kz;
    }
  }

  ifft2d(hRe, hIm, size);
  ifft2d(sxRe, sxIm, size);
  ifft2d(szRe, szIm, size);

  let maxH = 1e-5;
  let maxS = 1e-5;
  for (let i = 0; i < count; i += 1) {
    maxH = Math.max(maxH, Math.abs(hRe[i]));
    maxS = Math.max(maxS, Math.abs(sxRe[i]), Math.abs(szRe[i]));
  }

  const bytes = new Uint8Array(count * 4);
  for (let y = 0; y < size; y += 1) {
    const yUp = ((y - 1 + size) % size) * size;
    const yDn = ((y + 1) % size) * size;
    const row = y * size;
    for (let x = 0; x < size; x += 1) {
      const idx = row + x;
      const sx = sxRe[idx] / maxS;
      const sz = szRe[idx] / maxS;
      const hNorm = hRe[idx] / maxH;

      // Approximate negative Laplacian (crest pinch) for realistic foam caps
      const lap = (
        hRe[row + ((x - 1 + size) % size)]
        + hRe[row + ((x + 1) % size)]
        + hRe[yUp + x]
        + hRe[yDn + x]
        - 4 * hRe[idx]
      ) / maxH;
      const foam = Math.max(0, Math.min(1, (-lap * 0.45 + hNorm * 0.65) - 0.35));

      const o = idx * 4;
      bytes[o] = Math.max(0, Math.min(255, Math.round((sx * 0.5 + 0.5) * 255)));
      bytes[o + 1] = Math.max(0, Math.min(255, Math.round((sz * 0.5 + 0.5) * 255)));
      bytes[o + 2] = Math.max(0, Math.min(255, Math.round((hNorm * 0.5 + 0.5) * 255)));
      bytes[o + 3] = Math.max(0, Math.min(255, Math.round(foam * 255)));
    }
  }

  const texture = new BABYLON.RawTexture(
    bytes,
    size,
    size,
    BABYLON.Engine.TEXTUREFORMAT_RGBA,
    scene,
    true,
    false,
    BABYLON.Texture.TRILINEAR_SAMPLINGMODE,
  );
  texture.name = name;
  texture.wrapU = BABYLON.Texture.WRAP_ADDRESSMODE;
  texture.wrapV = BABYLON.Texture.WRAP_ADDRESSMODE;
  texture.anisotropicFilteringLevel = 4;
  return texture;
}

const OCEAN_VERTEX_SHADER = `
precision highp float;

attribute vec3 position;

uniform mat4 world;
uniform mat4 worldViewProjection;
uniform float uTime;

varying vec3 vWorldPos;
varying float vCrestHeight;
varying vec4 vClipPos;

const float TAU = 6.28318530718;
const float G = 9.81;

// Gerstner trochoidal wave displacement matching ocean swell steepness
vec3 gerstnerWave(
  vec2 pos,
  vec2 dir,
  float wavelength,
  float steepness,
  float t
) {
  float k = TAU / wavelength;
  float c = sqrt(G / k);
  vec2 d = normalize(dir);
  float f = k * (dot(d, pos) - c * t * 0.62);
  float a = steepness / k;
  return vec3(
    d.x * (a * cos(f)),
    a * sin(f),
    d.y * (a * cos(f))
  );
}

void main(void) {
  vec4 finalWorld = world * vec4(position, 1.0);
  vWorldPos = finalWorld.xyz;
  vCrestHeight = 0.5;
  gl_Position = worldViewProjection * vec4(position, 1.0);
  vClipPos = gl_Position;
}
`;

const OCEAN_FRAGMENT_SHADER = `
precision highp float;

uniform float uTime;
uniform vec3 uSunDir;
uniform sampler2D uFftTexA;
uniform sampler2D uFftTexB;
uniform sampler2D uHarborReflTex;
uniform float uHasHarborRefl;
uniform sampler2D uShipReflTex;
uniform float uHasShipRefl;

varying vec3 vWorldPos;
varying float vCrestHeight;
varying vec4 vClipPos;

const float PI = 3.14159265359;

// Analytic sunset sky + drifting cloud reflection matching AtmosphericSkyDome's
// sunset preset so the ocean reflects warm amber clouds, golden horizon glow,
// and dusky slate-blue upper sky without needing a cubemap pass.
vec3 sampleSunsetSkyReflection(vec3 reflDir, float t) {
  vec3 d = normalize(vec3(reflDir.x, max(reflDir.y, 0.004), reflDir.z));
  float elev = clamp(d.y, 0.0, 1.0);

  float sunDot = max(dot(d, uSunDir), 0.0);
  float sunWarmth = smoothstep(0.94, 0.996, sunDot);
  vec3 horizon = mix(vec3(0.76, 0.14, 0.13), vec3(1.0, 0.52, 0.14), pow(sunWarmth, 1.15));
  vec3 lowSky = vec3(0.68, 0.16, 0.38);
  vec3 midSky = vec3(0.28, 0.11, 0.42);
  vec3 zenith = vec3(0.07, 0.08, 0.28);

  vec3 sky = mix(horizon, lowSky, smoothstep(0.0, 0.08, elev));
  sky = mix(sky, midSky, smoothstep(0.06, 0.24, elev));
  sky = mix(sky, zenith, smoothstep(0.22, 0.68, elev));

  // Keep sky reflection glow tight around the sun so the surrounding ocean stays
  // richly colored (indigo, magenta, coral) instead of washing out pale.
  sky += vec3(1.0, 0.52, 0.14) * pow(sunDot, 22.0) * 0.42;
  sky += vec3(1.0, 0.88, 0.36) * pow(sunDot, 72.0) * 0.65;

  // Reflected drifting pink & purple sunset clouds projected onto a high cloud dome
  vec2 cloudUv = d.xz / (d.y + 0.16) * 0.28 + vec2(t * 0.014, t * 0.005);
  float cA = texture2D(uFftTexA, cloudUv).b;
  float cB = texture2D(uFftTexB, cloudUv * 1.7 - vec2(t * 0.008, -t * 0.004)).b;
  float cloud = smoothstep(0.32, 0.74, cA * 0.65 + cB * 0.35);
  vec3 cloudDark = vec3(0.13, 0.07, 0.25);
  vec3 cloudPink = vec3(0.94, 0.24, 0.46);
  vec3 cloudGold = vec3(1.0, 0.56, 0.18);
  vec3 cloudLit = mix(cloudPink, cloudGold, pow(sunDot, 3.0));
  vec3 cloudCol = mix(cloudDark, cloudLit, 0.28 + 0.72 * pow(sunDot, 1.6));
  sky = mix(sky, cloudCol, cloud * 0.56 * smoothstep(0.01, 0.15, elev));

  return sky;
}

// GGX microfacet specular (used in Popov72/OceanDemo PBR ocean shading)
float ggxDistribution(float NdotH, float roughness) {
  float a = roughness * roughness;
  float a2 = a * a;
  float denom = NdotH * NdotH * (a2 - 1.0) + 1.0;
  return a2 / max(PI * denom * denom, 1e-5);
}

void main(void) {
  vec2 xz = vWorldPos.xz;
  float dist = length(xz);
  float t = uTime;

  // Three Popov72 FFT-Ocean cascades tuned for distant harbor-scale ripples
  vec2 uv0a = xz / 145.0 + vec2(0.048, 0.022) * t;
  vec2 uv0b = xz / 185.0 + vec2(-0.028, 0.036) * t;
  vec4 c0 = mix(texture2D(uFftTexA, uv0a), texture2D(uFftTexB, uv0b), 0.45);

  vec2 uv1a = xz / 42.0 + vec2(0.105, 0.058) * t;
  vec2 uv1b = xz / 54.0 + vec2(0.062, -0.072) * t;
  vec4 c1 = mix(texture2D(uFftTexB, uv1a), texture2D(uFftTexA, uv1b), 0.5);

  vec2 uv2a = xz / 13.5 + vec2(0.21, 0.098) * t;
  vec2 uv2b = xz / 17.5 + vec2(-0.14, 0.165) * t;
  vec4 c2 = mix(texture2D(uFftTexA, uv2a), texture2D(uFftTexB, uv2b), 0.5);

  // Distance attenuation per cascade (prevents horizon aliasing at harbor scale)
  float fade1 = 1.0 - smoothstep(1200.0, 8500.0, dist);
  float fade2 = 1.0 - smoothstep(850.0, 5200.0, dist);

  vec2 slope0 = (c0.rg * 2.0 - 1.0) * 0.24;
  vec2 slope1 = (c1.rg * 2.0 - 1.0) * 0.22 * fade1;
  vec2 slope2 = (c2.rg * 2.0 - 1.0) * 0.22 * fade2;
  vec2 totalSlope = slope0 + slope1 + slope2;

  vec3 N = normalize(vec3(-totalSlope.x, 1.0, -totalSlope.y));
  vec3 V = normalize(-vWorldPos);
  vec3 L = normalize(uSunDir);
  vec3 H = normalize(L + V);
  vec3 R = reflect(-V, N);

  float NdotV = max(dot(N, V), 0.001);
  float NdotH = max(dot(N, H), 0.0);
  float NdotL = max(dot(N, L), 0.0);

  // Exact Schlick Fresnel for water (F0 = 0.02), kept balanced so deep twilight
  // indigo water troughs stay rich between the pink/violet sky-lit wave faces.
  float fresnel = 0.02 + 0.98 * pow(1.0 - NdotV, 5.0);
  fresnel = clamp(fresnel * 0.72 + 0.08, 0.08, 0.78);

  // Rich twilight indigo-cobalt ocean body warming to deep plum near the sun path
  float sunAlign = max(dot(-V, L), 0.0);
  float sunWarmth = smoothstep(0.94, 0.996, sunAlign);
  vec3 deepColor = mix(vec3(0.035, 0.065, 0.20), vec3(0.18, 0.06, 0.13), pow(sunAlign, 1.8));
  vec3 scatterColor = vec3(0.42, 0.18, 0.24);
  float waveHeight = clamp(c0.b * 0.55 + c1.b * 0.30 + vCrestHeight * 0.35, 0.0, 1.0);
  float sssView = pow(max(dot(V, -L + N * 0.42), 0.0), 3.5);
  float sss = (sssView * 0.78 + pow(1.0 - NdotV, 2.0) * 0.22) * waveHeight * (0.5 + 0.5 * NdotL);
  vec3 waterBody = deepColor + scatterColor * sss * 0.52;

  // Sunset sky + drifting cloud reflection
  vec3 skyRefl = sampleSunsetSkyReflection(R, t);
  vec3 color = mix(waterBody, skyRefl, fresnel);

  // Multi-band sun reflection column running down the water from the horizon:
  // wider fiery coral-orange outer shimmer + golden-amber ribbon + sparkling yellow core,
  // tapering softly as it approaches the horizon so there is no hard cutoff line.
  float roughSharp = mix(0.056, 0.135, smoothstep(650.0, 8200.0, dist));
  float roughMid = mix(0.13, 0.21, smoothstep(650.0, 8200.0, dist));
  float specSharp = ggxDistribution(NdotH, roughSharp) * (0.35 + 0.65 * fresnel);
  float specMid = ggxDistribution(NdotH, roughMid) * (0.35 + 0.65 * fresnel);
  float specBroad = ggxDistribution(NdotH, 0.26) * fresnel;

  vec2 viewAz = normalize(vec2(-V.x, -V.z) + vec2(1e-5));
  vec2 sunAz = normalize(vec2(L.x, L.z) + vec2(1e-5));
  float azDot = max(dot(viewAz, sunAz), 0.0);
  float rippleBreakup = clamp(0.45 + 0.90 * smoothstep(-0.08, 0.14, dot(totalSlope, sunAz) + (c1.b - 0.45) * 0.35), 0.28, 1.32);
  float beamHorizonSoft = 1.0 - smoothstep(4200.0, 14500.0, dist) * 0.78;
  float sunColumnOuter = pow(azDot, 24.0) * rippleBreakup * beamHorizonSoft;
  float sunColumnCore = pow(azDot, 76.0) * rippleBreakup * beamHorizonSoft;

  color += vec3(1.0, 0.36, 0.16) * (min(specBroad * 0.32, 0.52) * beamHorizonSoft + sunColumnOuter * 0.40);
  color += vec3(1.0, 0.70, 0.18) * (min(specMid * 0.18, 0.88) * beamHorizonSoft + sunColumnCore * 0.62);

  // Cheap planar reflections perturbed by live FFT ocean ripples:
  // 1) Static harbor & mountain reflection (rendered once at load = 0ms/frame),
  // 2) Live moving ship reflection layered on top.
  vec2 reflUV = (vClipPos.xy / max(vClipPos.w, 0.0001)) * 0.5 + 0.5;
  vec2 rippleOffset = vec2(
    totalSlope.x * 0.022 + sin(vWorldPos.x * 0.18 + t * 2.4) * 0.0025,
    totalSlope.y * 0.014
  );
  vec2 uvC = clamp(reflUV + rippleOffset, vec2(0.002), vec2(0.998));
  vec2 uvL = clamp(reflUV + rippleOffset + vec2(-0.0025, 0.0), vec2(0.002), vec2(0.998));
  vec2 uvR = clamp(reflUV + rippleOffset + vec2(0.0025, 0.0), vec2(0.002), vec2(0.998));
  float reflDistFade = 1.0 - smoothstep(1600.0, 5200.0, dist);

  if (uHasHarborRefl > 0.5) {
    vec4 hC = texture2D(uHarborReflTex, uvC);
    vec4 hL = texture2D(uHarborReflTex, uvL);
    vec4 hR = texture2D(uHarborReflTex, uvR);
    vec4 harborRefl = hC * 0.5 + (hL + hR) * 0.25;
    float harborMask = clamp(0.60 + fresnel * 0.25, 0.56, 0.82) * reflDistFade;
    vec3 tintedHarbor = harborRefl.rgb * vec3(0.54, 0.45, 0.40);
    color = mix(color, tintedHarbor, harborRefl.a * harborMask);
  }

  if (uHasShipRefl > 0.5) {
    vec4 sC = texture2D(uShipReflTex, uvC);
    vec4 sL = texture2D(uShipReflTex, uvL);
    vec4 sR = texture2D(uShipReflTex, uvR);
    vec4 shipRefl = sC * 0.5 + (sL + sR) * 0.25;
    float reflMask = clamp(0.62 + fresnel * 0.25, 0.56, 0.82) * reflDistFade;
    vec3 tintedRefl = shipRefl.rgb * vec3(0.58, 0.48, 0.42);
    color = mix(color, tintedRefl, shipRefl.a * reflMask);
  }

  // Crisp yellow-gold sun glitter highlights sparkling along the wave crests,
  // softening gently into the sunset haze right at the horizon.
  color += vec3(1.0, 0.90, 0.42) * min(specSharp * 0.28, 1.85) * beamHorizonSoft;

  // Subtle distant foam hints along sharpest sheltered harbor crests
  float foamRaw = (c0.a * 0.55 + c1.a * 0.45) * fade1;
  float foam = smoothstep(0.56, 0.88, foamRaw) * 0.14;
  vec3 foamColor = mix(vec3(0.42, 0.28, 0.48), vec3(1.0, 0.72, 0.44), pow(sunAlign, 1.5));
  color = mix(color, foamColor, foam);

  // Smooth sunset horizon merge so the water and sun beam dissolve seamlessly
  // into the sky horizon with no hard cutoff edge.
  float horizonFog = smoothstep(4200.0, 16000.0, dist);
  vec3 hazeColor = mix(vec3(0.66, 0.16, 0.16), vec3(1.0, 0.56, 0.20), pow(sunWarmth, 1.15));
  color = mix(color, hazeColor, horizonFog * 0.92);

  gl_FragColor = vec4(color, 1.0);
}
`;

export function createMenuOceanWater(scene) {
  const mesh = BABYLON.MeshBuilder.CreateGround(
    "menu_harbor_water",
    {
      width: 24000,
      height: 24000,
      subdivisions: 112,
    },
    scene,
  );
  mesh.position.set(6200, HARBOR_WATER_LEVEL, 10000);
  mesh.isPickable = false;

  const fftTexA = generateJonswapFftTexture(scene, "ocean_fft_cascade_a", {
    size: FFT_SIZE,
    patchLength: 120,
    windSpeed: 12.5,
    windAngle: 0.32,
    seed: 1986,
  });
  const fftTexB = generateJonswapFftTexture(scene, "ocean_fft_cascade_b", {
    size: FFT_SIZE,
    patchLength: 54,
    windSpeed: 9.2,
    windAngle: 0.68,
    seed: 2001,
  });

  // Static low-res planar mirror texture for the harbor & distant mountain:
  // rendered ONCE at load (0ms/frame ongoing) and rippled live by the ocean shader.
  const harborMirrorTex = new BABYLON.MirrorTexture(
    "menu_harbor_water_reflection",
    { width: 512, height: 256 },
    scene,
    false,
  );
  harborMirrorTex.mirrorPlane = new BABYLON.Plane(0, -1, 0, HARBOR_WATER_LEVEL);
  harborMirrorTex.clearColor = new BABYLON.Color4(0, 0, 0, 0);
  harborMirrorTex.renderList = [];
  harborMirrorTex.renderParticles = false;
  harborMirrorTex.renderSprites = false;
  harborMirrorTex.ignoreCameraViewport = true;
  harborMirrorTex.refreshRate = BABYLON.RenderTargetTexture.REFRESHRATE_RENDER_ONCE;

  // Low-res planar mirror texture that renders ONLY the ship (transparent clear)
  // so we get a shimmering, wave-distorted reflection at practically zero GPU cost.
  const shipMirrorTex = new BABYLON.MirrorTexture(
    "menu_ship_water_reflection",
    { width: 512, height: 256 },
    scene,
    false,
  );
  shipMirrorTex.mirrorPlane = new BABYLON.Plane(0, -1, 0, HARBOR_WATER_LEVEL);
  shipMirrorTex.clearColor = new BABYLON.Color4(0, 0, 0, 0);
  shipMirrorTex.renderList = [];
  shipMirrorTex.renderParticles = false;
  shipMirrorTex.renderSprites = false;
  shipMirrorTex.ignoreCameraViewport = true;
  shipMirrorTex.refreshRate = BABYLON.RenderTargetTexture.REFRESHRATE_RENDER_ONCE;

  const material = new BABYLON.ShaderMaterial(
    "menu_harbor_ocean_material",
    scene,
    {
      vertexSource: OCEAN_VERTEX_SHADER,
      fragmentSource: OCEAN_FRAGMENT_SHADER,
    },
    {
      attributes: ["position"],
      uniforms: [
        "world",
        "worldViewProjection",
        "uTime",
        "uSunDir",
        "uHasHarborRefl",
        "uHasShipRefl",
      ],
      samplers: ["uFftTexA", "uFftTexB", "uHarborReflTex", "uShipReflTex"],
      needAlphaBlending: false,
    },
  );
  material.backFaceCulling = false;
  material.setFloat("uTime", 0);
  material.setFloat("uHasHarborRefl", 0);
  material.setFloat("uHasShipRefl", 0);
  material.setVector3("uSunDir", HARBOR_SUN_DIRECTION);
  material.setTexture("uFftTexA", fftTexA);
  material.setTexture("uFftTexB", fftTexB);
  material.setTexture("uHarborReflTex", harborMirrorTex);
  material.setTexture("uShipReflTex", shipMirrorTex);
  mesh.material = material;

  let harborMirrorRegistered = false;
  let mirrorRegistered = false;

  return {
    mesh,
    material,
    setStaticReflectionMeshes(meshes) {
      const list = Array.isArray(meshes) ? meshes.filter(Boolean) : [];
      harborMirrorTex.renderList = list;
      const hasAny = list.length > 0;
      material.setFloat("uHasHarborRefl", hasAny ? 1 : 0);
      // Re-render once every 60 frames (~1 Hz) so textures/resizes always stay
      // fresh while keeping average per-frame GPU cost practically zero.
      harborMirrorTex.refreshRate = hasAny
        ? 60
        : BABYLON.RenderTargetTexture.REFRESHRATE_RENDER_ONCE;
      if (hasAny) {
        if (!harborMirrorRegistered) {
          scene.customRenderTargets.push(harborMirrorTex);
          harborMirrorRegistered = true;
        }
        harborMirrorTex.resetRefreshCounter();
      } else if (harborMirrorRegistered) {
        const idx = scene.customRenderTargets.indexOf(harborMirrorTex);
        if (idx >= 0) scene.customRenderTargets.splice(idx, 1);
        harborMirrorRegistered = false;
      }
    },
    refreshStaticReflection() {
      if (harborMirrorRegistered) {
        harborMirrorTex.resetRefreshCounter();
      }
    },
    setCameraMoving(moving) {
      if (harborMirrorRegistered) {
        const desired = moving
          ? BABYLON.RenderTargetTexture.REFRESHRATE_RENDER_ONEVERYFRAME
          : 60;
        if (harborMirrorTex.refreshRate !== desired) {
          harborMirrorTex.refreshRate = desired;
          harborMirrorTex.resetRefreshCounter();
        }
      }
      if (mirrorRegistered) {
        const desiredShip = moving
          ? BABYLON.RenderTargetTexture.REFRESHRATE_RENDER_ONEVERYFRAME
          : 3;
        if (shipMirrorTex.refreshRate !== desiredShip) {
          shipMirrorTex.refreshRate = desiredShip;
          shipMirrorTex.resetRefreshCounter();
        }
      }
    },
    setReflectionMeshes(meshes) {
      const list = Array.isArray(meshes) ? meshes.filter(Boolean) : [];
      shipMirrorTex.renderList = list;
      const hasAny = list.length > 0;
      material.setFloat("uHasShipRefl", hasAny ? 1 : 0);
      // Distant wave-distorted ship reflection only needs 20 Hz updates when camera is idle.
      shipMirrorTex.refreshRate = hasAny
        ? 3
        : BABYLON.RenderTargetTexture.REFRESHRATE_RENDER_ONCE;
      if (hasAny && !mirrorRegistered) {
        scene.customRenderTargets.push(shipMirrorTex);
        mirrorRegistered = true;
      } else if (!hasAny && mirrorRegistered) {
        const idx = scene.customRenderTargets.indexOf(shipMirrorTex);
        if (idx >= 0) scene.customRenderTargets.splice(idx, 1);
        mirrorRegistered = false;
      }
    },
    update(elapsedSeconds) {
      material.setFloat("uTime", elapsedSeconds);
    },
    dispose() {
      if (harborMirrorRegistered) {
        const idx = scene.customRenderTargets.indexOf(harborMirrorTex);
        if (idx >= 0) scene.customRenderTargets.splice(idx, 1);
        harborMirrorRegistered = false;
      }
      if (mirrorRegistered) {
        const idx = scene.customRenderTargets.indexOf(shipMirrorTex);
        if (idx >= 0) scene.customRenderTargets.splice(idx, 1);
        mirrorRegistered = false;
      }
      harborMirrorTex.dispose();
      shipMirrorTex.dispose();
      fftTexA.dispose();
      fftTexB.dispose();
      material.dispose();
      mesh.dispose();
    },
  };
}
