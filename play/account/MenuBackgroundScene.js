import * as BABYLON from "@babylonjs/core";
import phoenixLogoUrl from "../assets/account/phoenix-logo.png?url";
import newYokosukaLogoUrl from "../assets/account/new-yokosuka-logo.png?url";
import {
  UE_SKY_TEXTURES,
  createAtmosphericSkyDome,
} from "../../src/rendering/AtmosphericSkyDome.js";
import {
  MENU_BACKGROUND_COLOR,
  MENU_NIGHT_BACKGROUND_COLOR,
  menuBackgroundLayout,
} from "./menuBackgroundLayout.js";
import {
  ACCOUNT_MENU_FADE_SECONDS,
  ACCOUNT_MENU_VISIBILITY_EVENT,
  ENTRY_THEME_CHANGE_EVENT,
  accountMenuIsVisible,
  getEntryTheme,
  readStoredEntryTheme,
} from "./AccountMenuPresentation.js";

const WORDMARK_ASPECT_RATIO = 926 / 350;
const THEME_TRANSITION_SECONDS = 0.35;

function createCloudMaterial(scene, starTexture) {
  const material = new BABYLON.ShaderMaterial(
    "menu_cloud_material",
    scene,
    {
      vertexSource: `
        precision highp float;
        attribute vec3 position;
        attribute vec2 uv;
        uniform mat4 worldViewProjection;
        varying vec2 vUV;

        void main(void) {
          vUV = uv;
          gl_Position = worldViewProjection * vec4(position, 1.0);
        }
      `,
      fragmentSource: `
        precision highp float;
        varying vec2 vUV;
        uniform float time;
        uniform float aspect;
        uniform float darkMode;
        uniform sampler2D starTex;

        const float TWO_PI = 6.28318530718;

        float hash(vec2 point) {
          point = fract(point * vec2(123.34, 456.21));
          point += dot(point, point + 45.32);
          return fract(point.x * point.y);
        }

        float noise(vec2 point) {
          vec2 cell = floor(point);
          vec2 fraction = fract(point);
          fraction = fraction * fraction * (3.0 - 2.0 * fraction);
          return mix(
            mix(hash(cell), hash(cell + vec2(1.0, 0.0)), fraction.x),
            mix(
              hash(cell + vec2(0.0, 1.0)),
              hash(cell + vec2(1.0, 1.0)),
              fraction.x
            ),
            fraction.y
          );
        }

        float fbm(vec2 point) {
          float value = 0.0;
          float amplitude = 0.54;
          for (int octave = 0; octave < 5; octave++) {
            value += amplitude * noise(point);
            point = point * 2.03 + vec2(17.1, 9.2);
            amplitude *= 0.5;
          }
          return value;
        }

        float cloudLayer(vec2 point, float scale, float drift, float depth) {
          vec2 samplePoint = point * scale;
          samplePoint.x += time * drift;
          samplePoint.y += sin(time * drift * 0.45 + depth) * 0.08;
          float body = fbm(samplePoint + depth * vec2(7.3, 3.9));
          float detail = fbm(samplePoint * 2.2 - depth * vec2(2.1, 5.4));
          return smoothstep(0.50, 0.77, body * 0.82 + detail * 0.28);
        }

        void main(void) {
          vec2 centered = vUV - 0.5;
          vec2 point = centered;
          point.x *= aspect;
          point += vec2(13.7, -8.4);

          float distant = cloudLayer(point + vec2(0.0, 0.08), 1.45, 0.010, 0.7);
          float middle = cloudLayer(point - vec2(0.0, 0.12), 2.05, 0.018, 2.4);
          float near = cloudLayer(point + vec2(0.0, 0.20), 2.75, 0.027, 4.8);
          float volume = distant * 0.32 + middle * 0.42 + near * 0.34;
          float density = 0.9 * (
            1.0 - exp(-volume * 3.0)
          );
          float illumination = smoothstep(
            0.24,
            0.82,
            fbm(point * 3.4 + vec2(-time * 0.006, 12.8))
          );

          // Day sky (classic Shenmue blue + sunlit white clouds)
          vec3 daySky = vec3(76.0 / 255.0, 115.0 / 255.0, 241.0 / 255.0);
          vec3 dayCloudShadow = vec3(0.70, 0.82, 0.98);
          vec3 dayCloudColor = mix(
            dayCloudShadow,
            vec3(1.0),
            0.28 + illumination * 0.72
          );
          vec3 dayFinal = mix(daySky, dayCloudColor, density);

          if (darkMode <= 0.001) {
            gl_FragColor = vec4(dayFinal, 1.0);
            return;
          }

          // Night sky matching AtmosphericSkyDome night preset (indigo zenith -> slate horizon)
          float elev = clamp(vUV.y, 0.0, 1.0);
          vec3 nightZenith = vec3(0.036, 0.056, 0.150);
          vec3 nightMid = vec3(0.058, 0.088, 0.212);
          vec3 nightHorizon = vec3(0.095, 0.138, 0.270);
          vec3 nightSky = mix(
            nightHorizon,
            nightMid,
            smoothstep(0.0, 0.48, elev)
          );
          nightSky = mix(
            nightSky,
            nightZenith,
            smoothstep(0.42, 1.0, elev)
          );

          // Dual-layer twinkling starfield using the in-game UE T_Sky_Stars texture
          vec2 starPlane = centered;
          starPlane.x *= aspect;
          vec2 drift = vec2(time * 0.00055, time * 0.00018);
          vec2 starUV1 = starPlane * 1.45 + vec2(0.13, 0.27) + drift;
          vec2 starUV2 = vec2(
            starPlane.x * 0.86 - starPlane.y * 0.51,
            starPlane.x * 0.51 + starPlane.y * 0.86
          ) * 2.15 + vec2(0.41, 0.19) + drift * 0.7;
          float s1 = texture2D(starTex, starUV1).r;
          float s2 = texture2D(starTex, starUV2).r;
          float stars = max(pow(s1, 2.15), pow(s2, 2.55) * 0.62);

          float starHash = fract(
            sin(dot(floor(starUV1 * 512.0), vec2(127.1, 311.7))) * 43758.5453
          );
          float twinkle = 0.82 + 0.18 * sin(time * (1.2 + starHash * 1.4) + starHash * TWO_PI);
          vec3 starTint = mix(vec3(0.84, 0.90, 1.0), vec3(1.0, 0.94, 0.82), starHash);
          float starHorizonFade = smoothstep(0.02, 0.26, elev);

          // Sparse moonlit wisps of night cloud gently veiling stars behind them
          float sparseVolume = smoothstep(0.34, 0.88, volume);
          float nightCloudAlpha = 0.42 * (1.0 - exp(-sparseVolume * 1.85));
          vec3 nightCloudShadow = vec3(0.045, 0.072, 0.165);
          vec3 nightCloudLit = vec3(0.145, 0.205, 0.350);
          vec3 nightCloudColor = mix(
            nightCloudShadow,
            nightCloudLit,
            0.22 + illumination * 0.78
          );

          vec3 nightFinal = nightSky;
          nightFinal += starTint * stars * twinkle * starHorizonFade * 1.15 * (1.0 - nightCloudAlpha * 0.88);
          nightFinal = mix(nightFinal, nightCloudColor, nightCloudAlpha);

          gl_FragColor = vec4(mix(dayFinal, nightFinal, darkMode), 1.0);
        }
      `,
    },
    {
      attributes: ["position", "uv"],
      uniforms: ["worldViewProjection", "time", "aspect", "darkMode"],
      samplers: ["starTex"],
      needAlphaBlending: false,
    },
  );
  material.backFaceCulling = false;
  if (starTexture) {
    material.setTexture("starTex", starTexture);
  }
  return material;
}

const HARBOR_WATER_LEVEL = -42;
const HARBOR_WATER_SUN_DIRECTION = new BABYLON.Vector3(0.76, 0.14, 0.63).normalize();

function createMenuHarborWater(scene) {
  const mesh = BABYLON.MeshBuilder.CreateGround(
    "menu_harbor_water",
    {
      width: 5600,
      height: 5600,
      subdivisions: 96,
    },
    scene,
  );
  mesh.position.set(1350, HARBOR_WATER_LEVEL, 2150);

  const material = new BABYLON.ShaderMaterial(
    "menu_harbor_water_material",
    scene,
    {
      vertexSource: `
        precision highp float;

        attribute vec3 position;

        uniform mat4 world;
        uniform mat4 worldViewProjection;
        uniform float uTime;

        varying vec3 vWorldPos;

        const float TAU = 6.28318530718;
        const float GRAVITY = 9.81;

        float waveHeight(vec2 pos, vec2 dir, float wavelength, float amp, float t) {
          float k = TAU / wavelength;
          float w = sqrt(GRAVITY * k);
          return amp * sin(k * dot(dir, pos) - w * t * 0.55);
        }

        void main(void) {
          vec4 wp = world * vec4(position, 1.0);
          float dist = length(wp.xz);
          float dispFade = 1.0 - smoothstep(140.0, 900.0, dist);
          float h =
            waveHeight(wp.xz, vec2(0.96, 0.28), 22.0, 0.24, uTime) +
            waveHeight(wp.xz, vec2(0.72, 0.69), 13.0, 0.14, uTime) +
            waveHeight(wp.xz, vec2(0.88, -0.47), 8.5, 0.08, uTime);
          vec3 displaced = position;
          displaced.y += h * dispFade;
          vec4 finalWorld = world * vec4(displaced, 1.0);
          vWorldPos = finalWorld.xyz;
          gl_Position = worldViewProjection * vec4(displaced, 1.0);
        }
      `,
      fragmentSource: `
        precision highp float;

        uniform float uTime;
        uniform vec3 uSunDir;

        varying vec3 vWorldPos;

        const float TAU = 6.28318530718;
        const float GRAVITY = 9.81;

        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }

        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
            mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }

        vec2 waveSlope(vec2 pos, vec2 dir, float wavelength, float amp, float t) {
          float k = TAU / wavelength;
          float w = sqrt(GRAVITY * k);
          float phase = k * dot(dir, pos) - w * t * 0.55;
          return dir * (amp * k * cos(phase));
        }

        vec3 sunsetSkySample(vec3 dir) {
          float elev = clamp(dir.y, 0.0, 1.0);
          vec3 horizon = vec3(0.66, 0.36, 0.22);
          vec3 mid = vec3(0.36, 0.25, 0.25);
          vec3 zenith = vec3(0.15, 0.18, 0.26);
          vec3 sky = mix(horizon, mid, smoothstep(0.0, 0.24, elev));
          sky = mix(sky, zenith, smoothstep(0.18, 0.72, elev));
          float sunDot = max(dot(normalize(dir), uSunDir), 0.0);
          sky += vec3(0.85, 0.48, 0.20) * pow(sunDot, 12.0) * 0.45;
          return sky;
        }

        void main(void) {
          vec3 p = vWorldPos;
          float dist = length(p.xz);
          float t = uTime * 1.15;

          // Combine directional swells with layered surface ripples (matching GlobalWater.js)
          vec2 slope =
            waveSlope(p.xz, vec2(0.96, 0.28), 22.0, 0.28, uTime) +
            waveSlope(p.xz, vec2(0.72, 0.69), 13.0, 0.18, uTime) +
            waveSlope(p.xz, vec2(0.88, -0.47), 8.5, 0.12, uTime);

          float detailFade = 1.0 - smoothstep(220.0, 2600.0, dist);
          float scale = 0.11;
          float n1 = noise(p.xz * scale + vec2(t * 0.42, t * 0.16))
            + noise(p.xz * scale * 2.9 - vec2(t * 0.55, -t * 0.24)) * 0.55;
          float n2 = noise(p.xz * scale * 1.45 - vec2(t * 0.30, t * 0.38))
            + noise(p.xz * scale * 3.8 + vec2(-t * 0.48, t * 0.35)) * 0.5;

          float rippleStrength = mix(0.06, 0.20, detailFade);
          vec3 normal = normalize(vec3(
            -slope.x * 0.85 + (n1 - 0.775) * rippleStrength,
            1.0,
            -slope.y * 0.85 + (n2 - 0.75) * rippleStrength
          ));

          vec3 eye = normalize(p);
          vec3 reflDir = reflect(eye, normal);
          reflDir.y = max(reflDir.y, 0.008);

          float fresnel = 1.0 - max(dot(normal, -eye), 0.0);
          fresnel = clamp(0.16 + pow(fresnel, 2.5) * 0.72, 0.0, 0.88);

          vec3 reflected = sunsetSkySample(reflDir);
          vec3 deepWater = vec3(0.06, 0.07, 0.10);
          vec3 warmScatter = vec3(0.19, 0.12, 0.10);
          float sunAlign = max(dot(eye, uSunDir), 0.0);
          vec3 baseWater = mix(deepWater, warmScatter, pow(sunAlign, 2.0));
          vec3 color = mix(baseWater, reflected, fresnel);

          // Warm dusk sun path across the animated harbor waves (kept rich, not blown-out)
          float sunSpecBroad = pow(max(dot(reflDir, uSunDir), 0.0), 28.0);
          float sunSpecSharp = pow(max(dot(reflDir, uSunDir), 0.0), 160.0);
          color += vec3(0.95, 0.54, 0.22) * sunSpecBroad * 0.42;
          color += vec3(1.0, 0.78, 0.44) * sunSpecSharp * 0.72;

          // Subtle moving wave-crest highlight
          float sparkle = smoothstep(0.96, 1.46, n1 + n2 * 0.5) * detailFade;
          color += vec3(0.68, 0.42, 0.24) * sparkle * 0.08;

          // Blend distant water cleanly into the dusky sunset horizon haze
          float horizonFog = smoothstep(900.0, 3800.0, dist);
          vec3 hazeColor = mix(vec3(0.32, 0.24, 0.26), vec3(0.68, 0.39, 0.22), pow(sunAlign, 1.6));
          color = mix(color, hazeColor, horizonFog * 0.76);

          gl_FragColor = vec4(color, 1.0);
        }
      `,
    },
    {
      attributes: ["position"],
      uniforms: ["world", "worldViewProjection", "uTime", "uSunDir"],
      needAlphaBlending: false,
    },
  );
  material.backFaceCulling = false;
  material.setFloat("uTime", 0);
  material.setVector3("uSunDir", HARBOR_WATER_SUN_DIRECTION);
  mesh.material = material;
  mesh.isPickable = false;
  return { mesh, material };
}

export class MenuBackgroundScene {
  constructor({
    engine,
    canvas,
    reducedInterfaceMotion = window.matchMedia?.(
      "(prefers-reduced-motion: reduce)",
    )?.matches ?? false,
  }) {
    this.engine = engine;
    this.canvas = canvas;
    this.reducedInterfaceMotion = reducedInterfaceMotion;
    this.elapsedSeconds = 0;
    this.previousTime = performance.now();
    this.darkModeTarget = getEntryTheme() === "dark" ? 1 : 0;
    this.darkModeBlend = this.darkModeTarget;
    this.scene = new BABYLON.Scene(engine);
    this.scene.clearColor = new BABYLON.Color4(
      MENU_BACKGROUND_COLOR.red,
      MENU_BACKGROUND_COLOR.green,
      MENU_BACKGROUND_COLOR.blue,
      1,
    );
    this.scene.autoClear = true;

    this.camera = new BABYLON.FreeCamera(
      "menu_background_camera",
      new BABYLON.Vector3(0, 0, -4),
      this.scene,
    );
    this.camera.mode = BABYLON.Camera.ORTHOGRAPHIC_CAMERA;
    this.camera.setTarget(BABYLON.Vector3.Zero());
    this.scene.activeCamera = this.camera;

    this.starTexture = new BABYLON.Texture(
      UE_SKY_TEXTURES.stars,
      this.scene,
      false,
      false,
      BABYLON.Texture.TRILINEAR_SAMPLINGMODE,
    );
    this.starTexture.wrapU = BABYLON.Texture.WRAP_ADDRESSMODE;
    this.starTexture.wrapV = BABYLON.Texture.WRAP_ADDRESSMODE;

    this.cloudPlane = BABYLON.MeshBuilder.CreatePlane(
      "menu_clouds",
      { width: 2, height: 2 },
      this.scene,
    );
    this.cloudPlane.position.z = 0;
    this.cloudMaterial = createCloudMaterial(this.scene, this.starTexture);
    this.cloudMaterial.setFloat("darkMode", this.darkModeBlend);
    this.cloudPlane.material = this.cloudMaterial;

    this.logoRoot = new BABYLON.TransformNode(
      "menu_phoenix_logo_root",
      this.scene,
    );
    this.logoRoot.position.z = -0.5;
    this.logoPlane = BABYLON.MeshBuilder.CreatePlane(
      "menu_phoenix_logo",
      { width: 1, height: 1 },
      this.scene,
    );
    this.logoPlane.parent = this.logoRoot;
    this.logoPlane.alphaIndex = 2;
    this.logoMaterial = new BABYLON.StandardMaterial(
      "menu_phoenix_logo_material",
      this.scene,
    );
    this.logoMaterial.disableLighting = true;
    this.logoMaterial.diffuseColor = BABYLON.Color3.White();
    this.logoMaterial.emissiveColor = BABYLON.Color3.White();
    this.logoMaterial.specularColor = BABYLON.Color3.Black();
    this.logoMaterial.backFaceCulling = false;
    this.logoMaterial.transparencyMode =
      BABYLON.Material.MATERIAL_ALPHABLEND;
    this.logoTexture = new BABYLON.Texture(
      phoenixLogoUrl,
      this.scene,
      true,
      false,
      BABYLON.Texture.TRILINEAR_SAMPLINGMODE,
    );
    this.logoTexture.hasAlpha = true;
    this.logoMaterial.opacityTexture = this.logoTexture;
    this.logoPlane.material = this.logoMaterial;
    this.logoDepthPlanes = [1, 2, 3].map((layer) => {
      const plane = BABYLON.MeshBuilder.CreatePlane(
        `menu_phoenix_logo_depth_${layer}`,
        { width: 1, height: 1 },
        this.scene,
      );
      plane.parent = this.logoRoot;
      plane.position.set(0.0045 * layer, -0.006 * layer, 0.018 * layer);
      plane.alphaIndex = 1;
      const material = this.logoMaterial.clone(
        `menu_phoenix_logo_depth_material_${layer}`,
      );
      const depthColor = new BABYLON.Color3(0.16, 0.3, 0.5);
      material.diffuseColor = depthColor;
      material.emissiveColor = depthColor;
      material.alpha = 0.24;
      plane.material = material;
      return plane;
    });
    this.logoGlow = new BABYLON.GlowLayer(
      "menu_phoenix_logo_glow",
      this.scene,
      {
        blurKernelSize: 48,
        mainTextureSamples: 2,
      },
    );
    this.logoGlow.intensity = 0.2;
    this.logoGlow.addIncludedOnlyMesh(this.logoPlane);

    this.wordmarkScene = new BABYLON.Scene(engine);
    this.wordmarkScene.autoClear = false;
    this.wordmarkScene.autoClearDepthAndStencil = true;
    this.wordmarkCamera = new BABYLON.FreeCamera(
      "menu_wordmark_camera",
      new BABYLON.Vector3(0, 0, -4),
      this.wordmarkScene,
    );
    this.wordmarkCamera.mode = BABYLON.Camera.ORTHOGRAPHIC_CAMERA;
    this.wordmarkCamera.setTarget(BABYLON.Vector3.Zero());
    this.wordmarkScene.activeCamera = this.wordmarkCamera;
    this.wordmarkPlane = BABYLON.MeshBuilder.CreatePlane(
      "menu_new_yokosuka_wordmark",
      { width: 1, height: 1 },
      this.wordmarkScene,
    );
    this.wordmarkPlane.position.set(0, -0.04, 0);
    this.wordmarkMaterial = new BABYLON.StandardMaterial(
      "menu_new_yokosuka_wordmark_material",
      this.wordmarkScene,
    );
    this.wordmarkMaterial.disableLighting = true;
    this.wordmarkMaterial.diffuseColor = BABYLON.Color3.Black();
    this.wordmarkMaterial.emissiveColor = BABYLON.Color3.Black();
    this.wordmarkMaterial.specularColor = BABYLON.Color3.Black();
    this.wordmarkMaterial.alpha = 0.9;
    this.wordmarkMaterial.backFaceCulling = false;
    this.wordmarkMaterial.transparencyMode =
      BABYLON.Material.MATERIAL_ALPHABLEND;
    this.wordmarkTexture = new BABYLON.Texture(
      newYokosukaLogoUrl,
      this.wordmarkScene,
      true,
      true,
      BABYLON.Texture.TRILINEAR_SAMPLINGMODE,
    );
    this.wordmarkTexture.hasAlpha = true;
    this.wordmarkMaterial.opacityTexture = this.wordmarkTexture;
    this.wordmarkPlane.alphaIndex = 2;
    this.wordmarkPlane.material = this.wordmarkMaterial;

    // Dark-mode backdrop shadow planes behind the wordmark so bright white
    // script stays crisp over both the starry sky and Phoenix filigree.
    this.wordmarkShadowMaterial = new BABYLON.StandardMaterial(
      "menu_new_yokosuka_wordmark_shadow_material",
      this.wordmarkScene,
    );
    this.wordmarkShadowMaterial.disableLighting = true;
    this.wordmarkShadowMaterial.diffuseColor = new BABYLON.Color3(0.01, 0.02, 0.06);
    this.wordmarkShadowMaterial.emissiveColor = new BABYLON.Color3(0.01, 0.02, 0.06);
    this.wordmarkShadowMaterial.specularColor = BABYLON.Color3.Black();
    this.wordmarkShadowMaterial.backFaceCulling = false;
    this.wordmarkShadowMaterial.transparencyMode =
      BABYLON.Material.MATERIAL_ALPHABLEND;
    this.wordmarkShadowMaterial.opacityTexture = this.wordmarkTexture;
    this.wordmarkShadowMaterial.alpha = 0;

    const shadowOffsets = [
      [0.0, -0.008],
      [-0.006, 0.004],
      [0.006, 0.004],
      [0.0, -0.014],
    ];
    this.wordmarkShadowPlanes = shadowOffsets.map(([dx, dy], idx) => {
      const plane = BABYLON.MeshBuilder.CreatePlane(
        `menu_new_yokosuka_wordmark_shadow_${idx}`,
        { width: 1, height: 1 },
        this.wordmarkScene,
      );
      plane.position.set(dx, -0.04 + dy, 0.02 + idx * 0.002);
      plane.alphaIndex = 1;
      plane.material = this.wordmarkShadowMaterial;
      return plane;
    });

    this.accountMenuVisible = accountMenuIsVisible();
    this.wordmarkTargetAlpha = this.accountMenuVisible ? 0 : 0.9;
    this.wordmarkMaterial.alpha = this.wordmarkTargetAlpha;

    // Live 3D in-game atmospheric sky dome shown behind the transparent-sky
    // Yokosuka harbor foreground once the account/character menu is open.
    this.skyDomeScene = new BABYLON.Scene(engine);
    this.skyDomeScene.autoClear = true;
    this.skyDomeScene.clearColor = new BABYLON.Color4(0.18, 0.10, 0.06, 1);
    this.skyDomeCamera = new BABYLON.FreeCamera(
      "menu_sky_dome_camera",
      BABYLON.Vector3.Zero(),
      this.skyDomeScene,
    );
    this.skyDomeCamera.fov = 0.85;
    this.skyDomeCamera.minZ = 0.1;
    this.skyDomeCamera.maxZ = 12000;
    // Slight downward pitch aligns the 3D sky horizon (~39.3% from top) with
    // the harbor sea horizon and centers the sunset sun above the water glint.
    this.skyDomeCamera.setTarget(new BABYLON.Vector3(0.525, -0.096, 0.846));
    this.skyDomeScene.activeCamera = this.skyDomeCamera;
    this.skyDome = createAtmosphericSkyDome(this.skyDomeScene);
    this.skyDome.metadata?.atmosphericSky?.setMode("sunset", 1);
    this.harborWater = createMenuHarborWater(this.skyDomeScene);

    this.applyThemeBlend(this.darkModeBlend);

    this.onAccountMenuVisibility = (event) => {
      this.accountMenuVisible = Boolean(event.detail?.visible);
      this.wordmarkTargetAlpha = this.accountMenuVisible ? 0 : 0.9;
    };
    window.addEventListener(
      ACCOUNT_MENU_VISIBILITY_EVENT,
      this.onAccountMenuVisibility,
    );

    this.onEntryThemeChange = (event) => {
      const nextTheme = event.detail?.theme || getEntryTheme();
      this.darkModeTarget = nextTheme === "dark" ? 1 : 0;
    };
    window.addEventListener(
      ENTRY_THEME_CHANGE_EVENT,
      this.onEntryThemeChange,
    );

    this.colorSchemeMedia = window.matchMedia?.("(prefers-color-scheme: dark)") || null;
    this.onColorSchemeChange = (event) => {
      if (readStoredEntryTheme()) return;
      this.darkModeTarget = event.matches ? 1 : 0;
    };
    this.colorSchemeMedia?.addEventListener?.("change", this.onColorSchemeChange);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas.parentElement);
    this.renderLoop = () => this.render();
    this.readinessRevision = 0;
    this.resize();
  }

  applyThemeBlend(t) {
    this.cloudMaterial.setFloat("darkMode", t);
    this.scene.clearColor.r = MENU_BACKGROUND_COLOR.red
      + (MENU_NIGHT_BACKGROUND_COLOR.red - MENU_BACKGROUND_COLOR.red) * t;
    this.scene.clearColor.g = MENU_BACKGROUND_COLOR.green
      + (MENU_NIGHT_BACKGROUND_COLOR.green - MENU_BACKGROUND_COLOR.green) * t;
    this.scene.clearColor.b = MENU_BACKGROUND_COLOR.blue
      + (MENU_NIGHT_BACKGROUND_COLOR.blue - MENU_BACKGROUND_COLOR.blue) * t;

    // Soften the spinning Phoenix emblem into a moody, translucent moonlit
    // watermark at night so the title script reads effortlessly over it.
    const logoR = 1.0 + (0.48 - 1.0) * t;
    const logoG = 1.0 + (0.62 - 1.0) * t;
    const logoB = 1.0 + (0.86 - 1.0) * t;
    this.logoMaterial.diffuseColor.set(logoR, logoG, logoB);
    this.logoMaterial.emissiveColor.set(logoR, logoG, logoB);
    this.logoMaterial.alpha = 1.0 + (0.34 - 1.0) * t;
    this.logoGlow.intensity = 0.2 + (0.08 - 0.2) * t;

    const depthR = 0.16 + (0.03 - 0.16) * t;
    const depthG = 0.3 + (0.06 - 0.3) * t;
    const depthB = 0.5 + (0.16 - 0.5) * t;
    const depthAlpha = 0.24 + (0.09 - 0.24) * t;
    for (const plane of this.logoDepthPlanes) {
      plane.material.diffuseColor.set(depthR, depthG, depthB);
      plane.material.emissiveColor.set(depthR, depthG, depthB);
      plane.material.alpha = depthAlpha;
    }

    // Crisp luminous white wordmark with dark backdrop shadow in night mode;
    // classic black wordmark with no shadow in day mode.
    const wordmarkR = 0.97 * t;
    const wordmarkG = 0.98 * t;
    const wordmarkB = 1.0 * t;
    this.wordmarkMaterial.diffuseColor.set(wordmarkR, wordmarkG, wordmarkB);
    this.wordmarkMaterial.emissiveColor.set(wordmarkR, wordmarkG, wordmarkB);
    this.wordmarkShadowMaterial.alpha =
      (this.wordmarkMaterial.alpha / 0.9) * 0.62 * t;
  }

  resize() {
    this.engine.resize(true);
    const { width, height } = this.canvas.getBoundingClientRect();
    const layout = menuBackgroundLayout(width, height);
    this.camera.orthoLeft = layout.orthoLeft;
    this.camera.orthoRight = layout.orthoRight;
    this.camera.orthoBottom = layout.orthoBottom;
    this.camera.orthoTop = layout.orthoTop;
    this.wordmarkCamera.orthoLeft = layout.orthoLeft;
    this.wordmarkCamera.orthoRight = layout.orthoRight;
    this.wordmarkCamera.orthoBottom = layout.orthoBottom;
    this.wordmarkCamera.orthoTop = layout.orthoTop;
    this.cloudPlane.scaling.set(layout.aspect, 1, 1);
    this.logoRoot.scaling.set(layout.logoSize, layout.logoSize, 1);
    const wordmarkHeight = layout.wordmarkWidth / WORDMARK_ASPECT_RATIO;
    this.wordmarkPlane.scaling.set(
      layout.wordmarkWidth,
      wordmarkHeight,
      1,
    );
    for (const plane of this.wordmarkShadowPlanes) {
      plane.scaling.set(layout.wordmarkWidth, wordmarkHeight, 1);
    }
    this.cloudMaterial.setFloat("aspect", layout.aspect);
  }

  start() {
    this.engine.runRenderLoop(this.renderLoop);
    const revision = ++this.readinessRevision;
    void Promise.all([
      this.scene.whenReadyAsync(),
      this.wordmarkScene.whenReadyAsync(),
    ]).then(() => {
      if (revision !== this.readinessRevision) return;
      window.requestAnimationFrame(() => {
        if (revision !== this.readinessRevision) return;
        document.body.classList.add("menu-scene-ready");
      });
    });
  }

  render() {
    const now = performance.now();
    const frameSeconds = Math.min(100, now - this.previousTime) / 1000;
    // The slow cloud drift and phoenix rotation are part of the game scene,
    // not navigational UI motion. Keep that ambient world alive while still
    // honoring reduced motion for the account-interface fade below.
    this.elapsedSeconds += frameSeconds;
    this.previousTime = now;
    const alphaDifference =
      this.wordmarkTargetAlpha - this.wordmarkMaterial.alpha;
    const alphaStep = this.reducedInterfaceMotion
      ? Math.abs(alphaDifference)
      : (0.9 / ACCOUNT_MENU_FADE_SECONDS) * frameSeconds;
    this.wordmarkMaterial.alpha += Math.sign(alphaDifference)
      * Math.min(Math.abs(alphaDifference), alphaStep);
    this.wordmarkShadowMaterial.alpha =
      (this.wordmarkMaterial.alpha / 0.9) * 0.62 * this.darkModeBlend;

    const themeDifference = this.darkModeTarget - this.darkModeBlend;
    if (Math.abs(themeDifference) > 1e-4) {
      const themeStep = this.reducedInterfaceMotion
        ? Math.abs(themeDifference)
        : (1 / THEME_TRANSITION_SECONDS) * frameSeconds;
      this.darkModeBlend += Math.sign(themeDifference)
        * Math.min(Math.abs(themeDifference), themeStep);
      this.applyThemeBlend(this.darkModeBlend);
    }

    if (this.accountMenuVisible) {
      this.skyDome.metadata?.atmosphericSky?.setTime(this.elapsedSeconds * 12.0);
      this.harborWater?.material?.setFloat("uTime", this.elapsedSeconds);
      this.skyDomeScene.render();
      return;
    }

    this.cloudMaterial.setFloat("time", this.elapsedSeconds);
    this.logoRoot.rotation.z = -this.elapsedSeconds * Math.PI / 120;
    this.scene.render();
    this.wordmarkScene.render();
  }

  dispose() {
    this.readinessRevision += 1;
    document.body.classList.remove("menu-scene-ready");
    this.engine.stopRenderLoop(this.renderLoop);
    this.resizeObserver.disconnect();
    window.removeEventListener(
      ACCOUNT_MENU_VISIBILITY_EVENT,
      this.onAccountMenuVisibility,
    );
    window.removeEventListener(
      ENTRY_THEME_CHANGE_EVENT,
      this.onEntryThemeChange,
    );
    this.colorSchemeMedia?.removeEventListener?.("change", this.onColorSchemeChange);
    this.skyDomeScene.dispose();
    this.wordmarkScene.dispose();
    this.scene.dispose();
  }
}
