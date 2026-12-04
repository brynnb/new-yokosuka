import * as BABYLON from "../../src/rendering/babylonCore.js";

// Animated harbor dock forklift bot stacking wooden shipping crates from one
// side of the Forklift Playground concrete yard (MFSY y = 0) to the other and
// back in a continuous, natural-looking loop.

const DOCK_Y = 0.0;
const CRATE_SIZE = 1.55;
const FORKLIFT_SCALE = 1.42;

// Keep both stacks and the turning arc well inland from the concrete dock edge.
const LEFT_X = -11.5;
const RIGHT_X = -1.5;
const LANE_Z = [24.2, 26.4];

// Natural smoothstep & angle helpers
function smoothstep(t) {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function lerpAngle(a, b, t) {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

function quadBezier(p0, p1, p2, t) {
  const u = 1 - t;
  return {
    x: u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x,
    z: u * u * p0.z + 2 * u * t * p1.z + t * t * p2.z,
  };
}

function quadBezierTangent(p0, p1, p2, t) {
  const u = 1 - t;
  return {
    x: 2 * u * (p1.x - p0.x) + 2 * t * (p2.x - p1.x),
    z: 2 * u * (p1.z - p0.z) + 2 * t * (p2.z - p1.z),
  };
}

function makeMat(scene, name, { diffuse, emissive, specular, specularPower = 28 }) {
  const mat = new BABYLON.StandardMaterial(name, scene);
  mat.diffuseColor = diffuse;
  mat.emissiveColor = emissive || new BABYLON.Color3(0.015, 0.015, 0.02);
  mat.ambientColor = new BABYLON.Color3(0.22, 0.22, 0.26);
  mat.specularColor = specular || new BABYLON.Color3(0.22, 0.16, 0.10);
  mat.specularPower = specularPower;
  return mat;
}

function createCrateMesh(scene, index, parent, woodMat, trimMat) {
  const root = new BABYLON.TransformNode(`menu_dock_crate_${index}`, scene);
  root.parent = parent;
  const body = BABYLON.MeshBuilder.CreateBox(
    `menu_dock_crate_body_${index}`,
    { size: CRATE_SIZE },
    scene,
  );
  body.position.y = CRATE_SIZE * 0.5;
  body.material = woodMat;
  body.parent = root;
  body.isPickable = false;
  body.receiveShadows = true;

  // Horizontal & vertical dark wooden frame battens for crisp crate readability
  const battenH = BABYLON.MeshBuilder.CreateBox(
    `menu_dock_crate_band_${index}`,
    { width: CRATE_SIZE * 1.03, height: CRATE_SIZE * 0.16, depth: CRATE_SIZE * 1.03 },
    scene,
  );
  battenH.position.y = CRATE_SIZE * 0.5;
  battenH.material = trimMat;
  battenH.parent = root;
  battenH.isPickable = false;

  const capTop = BABYLON.MeshBuilder.CreateBox(
    `menu_dock_crate_top_${index}`,
    { width: CRATE_SIZE * 1.04, height: CRATE_SIZE * 0.12, depth: CRATE_SIZE * 1.04 },
    scene,
  );
  capTop.position.y = CRATE_SIZE * 0.94;
  capTop.material = trimMat;
  capTop.parent = root;
  capTop.isPickable = false;

  return { root, meshes: [body, battenH, capTop] };
}

export function createHarborForkliftActivity(scene, harborRoot) {
  const activityRoot = new BABYLON.TransformNode("menu_harbor_forklift_activity", scene);
  activityRoot.parent = harborRoot;

  // Materials tuned to blend naturally into the dusk harbor exposure
  const yellowMat = makeMat(scene, "menu_fl_yellow", {
    diffuse: new BABYLON.Color3(0.56, 0.39, 0.11),
    emissive: new BABYLON.Color3(0.02, 0.014, 0.004),
    specular: new BABYLON.Color3(0.30, 0.22, 0.12),
    specularPower: 38,
  });
  const darkMetalMat = makeMat(scene, "menu_fl_metal", {
    diffuse: new BABYLON.Color3(0.12, 0.13, 0.14),
    emissive: new BABYLON.Color3(0.01, 0.01, 0.015),
    specular: new BABYLON.Color3(0.18, 0.14, 0.10),
    specularPower: 40,
  });
  const steelMat = makeMat(scene, "menu_fl_steel", {
    diffuse: new BABYLON.Color3(0.34, 0.35, 0.38),
    emissive: new BABYLON.Color3(0.02, 0.02, 0.025),
    specular: new BABYLON.Color3(0.32, 0.25, 0.16),
    specularPower: 44,
  });
  const tireMat = makeMat(scene, "menu_fl_tire", {
    diffuse: new BABYLON.Color3(0.07, 0.07, 0.08),
    emissive: new BABYLON.Color3(0.008, 0.008, 0.01),
    specular: new BABYLON.Color3(0.08, 0.06, 0.05),
    specularPower: 18,
  });
  const beaconMat = makeMat(scene, "menu_fl_beacon", {
    diffuse: new BABYLON.Color3(0.75, 0.45, 0.08),
    emissive: new BABYLON.Color3(0.55, 0.28, 0.04),
    specular: new BABYLON.Color3(0.5, 0.35, 0.18),
    specularPower: 40,
  });
  const jacketMat = makeMat(scene, "menu_fl_driver_jacket", {
    diffuse: new BABYLON.Color3(0.14, 0.25, 0.42),
    emissive: new BABYLON.Color3(0.01, 0.02, 0.03),
    specular: new BABYLON.Color3(0.10, 0.10, 0.10),
  });
  const skinMat = makeMat(scene, "menu_fl_driver_skin", {
    diffuse: new BABYLON.Color3(0.58, 0.44, 0.34),
    emissive: new BABYLON.Color3(0.02, 0.015, 0.01),
    specular: new BABYLON.Color3(0.10, 0.08, 0.06),
  });
  const capMat = makeMat(scene, "menu_fl_driver_cap", {
    diffuse: new BABYLON.Color3(0.58, 0.56, 0.52),
    emissive: new BABYLON.Color3(0.02, 0.02, 0.02),
    specular: new BABYLON.Color3(0.12, 0.10, 0.08),
  });
  const woodMat = makeMat(scene, "menu_dock_crate_wood", {
    diffuse: new BABYLON.Color3(0.48, 0.36, 0.22),
    emissive: new BABYLON.Color3(0.02, 0.015, 0.01),
    specular: new BABYLON.Color3(0.12, 0.09, 0.06),
    specularPower: 28,
  });
  const trimMat = makeMat(scene, "menu_dock_crate_trim", {
    diffuse: new BABYLON.Color3(0.32, 0.22, 0.13),
    emissive: new BABYLON.Color3(0.012, 0.01, 0.006),
    specular: new BABYLON.Color3(0.08, 0.06, 0.04),
    specularPower: 28,
  });

  const materials = [
    yellowMat, darkMetalMat, steelMat, tireMat, beaconMat,
    jacketMat, skinMat, capMat, woodMat, trimMat,
  ];
  const meshes = [];
  const addPart = (mesh, parent, mat) => {
    mesh.parent = parent;
    mesh.material = mat;
    mesh.isPickable = false;
    mesh.receiveShadows = true;
    meshes.push(mesh);
    return mesh;
  };

  // Forklift root (+Z is forward, matching forks direction)
  const forkliftRoot = new BABYLON.TransformNode("menu_harbor_forklift", scene);
  forkliftRoot.parent = activityRoot;
  forkliftRoot.scaling.setAll(FORKLIFT_SCALE);

  // Main chassis & rounded-look rear counterweight
  const body = addPart(
    BABYLON.MeshBuilder.CreateBox("fl_body", { width: 1.24, height: 0.72, depth: 1.95 }, scene),
    forkliftRoot,
    yellowMat,
  );
  body.position.set(0, 0.62, -0.18);

  const counterweight = addPart(
    BABYLON.MeshBuilder.CreateBox("fl_counterweight", { width: 1.26, height: 0.86, depth: 0.62 }, scene),
    forkliftRoot,
    yellowMat,
  );
  counterweight.position.set(0, 0.72, -1.02);

  const bumper = addPart(
    BABYLON.MeshBuilder.CreateBox("fl_bumper", { width: 1.30, height: 0.22, depth: 2.08 }, scene),
    forkliftRoot,
    darkMetalMat,
  );
  bumper.position.set(0, 0.30, -0.22);

  // Overhead safety roll cage (4 pillars + roof)
  const pillarCoords = [
    [-0.54, 1.48, 0.56],
    [0.54, 1.48, 0.56],
    [-0.54, 1.48, -0.82],
    [0.54, 1.48, -0.82],
  ];
  pillarCoords.forEach(([px, py, pz], i) => {
    const p = addPart(
      BABYLON.MeshBuilder.CreateBox(`fl_pillar_${i}`, { width: 0.08, height: 1.18, depth: 0.08 }, scene),
      forkliftRoot,
      darkMetalMat,
    );
    p.position.set(px, py, pz);
  });
  const roof = addPart(
    BABYLON.MeshBuilder.CreateBox("fl_roof", { width: 1.18, height: 0.08, depth: 1.48 }, scene),
    forkliftRoot,
    darkMetalMat,
  );
  roof.position.set(0, 2.06, -0.13);

  // Flashing amber roof safety beacon
  const beacon = addPart(
    BABYLON.MeshBuilder.CreateCylinder("fl_beacon", { diameter: 0.20, height: 0.22, tessellation: 10 }, scene),
    forkliftRoot,
    beaconMat,
  );
  beacon.position.set(0, 2.20, -0.52);

  // Seated dock worker inside the cab
  const torso = addPart(
    BABYLON.MeshBuilder.CreateBox("fl_driver_torso", { width: 0.44, height: 0.52, depth: 0.28 }, scene),
    forkliftRoot,
    jacketMat,
  );
  torso.position.set(0, 1.24, -0.22);

  const head = addPart(
    BABYLON.MeshBuilder.CreateSphere("fl_driver_head", { diameter: 0.28, segments: 8 }, scene),
    forkliftRoot,
    skinMat,
  );
  head.position.set(0, 1.64, -0.18);

  const cap = addPart(
    BABYLON.MeshBuilder.CreateCylinder("fl_driver_cap", { diameter: 0.30, height: 0.11, tessellation: 10 }, scene),
    forkliftRoot,
    capMat,
  );
  cap.position.set(0, 1.76, -0.17);

  // Steering column
  const steeringCol = addPart(
    BABYLON.MeshBuilder.CreateCylinder("fl_steer_col", { diameter: 0.07, height: 0.62, tessellation: 8 }, scene),
    forkliftRoot,
    darkMetalMat,
  );
  steeringCol.position.set(0, 1.12, 0.34);
  steeringCol.rotation.x = -0.35;

  // Front drive wheels + rear steering wheels
  const wheelMeshes = [];
  const rearWheelPivots = [];
  const wheelSpecs = [
    { x: -0.66, y: 0.34, z: 0.56, d: 0.68, w: 0.24, rear: false },
    { x: 0.66, y: 0.34, z: 0.56, d: 0.68, w: 0.24, rear: false },
    { x: -0.58, y: 0.27, z: -0.92, d: 0.54, w: 0.20, rear: true },
    { x: 0.58, y: 0.27, z: -0.92, d: 0.54, w: 0.20, rear: true },
  ];
  wheelSpecs.forEach((ws, i) => {
    const pivot = new BABYLON.TransformNode(`fl_wheel_pivot_${i}`, scene);
    pivot.parent = forkliftRoot;
    pivot.position.set(ws.x, ws.y, ws.z);
    const wheel = addPart(
      BABYLON.MeshBuilder.CreateCylinder(`fl_wheel_${i}`, { diameter: ws.d, height: ws.w, tessellation: 12 }, scene),
      pivot,
      tireMat,
    );
    wheel.rotation.z = Math.PI / 2;
    wheelMeshes.push(wheel);
    if (ws.rear) rearWheelPivots.push(pivot);
  });

  // Hydraulic vertical mast rails
  [-0.36, 0.36].forEach((mx, i) => {
    const rail = addPart(
      BABYLON.MeshBuilder.CreateBox(`fl_mast_${i}`, { width: 0.11, height: 2.35, depth: 0.14 }, scene),
      forkliftRoot,
      darkMetalMat,
    );
    rail.position.set(mx, 1.32, 0.94);
  });

  // Sliding fork carriage + twin steel forks
  const carriage = new BABYLON.TransformNode("fl_carriage", scene);
  carriage.parent = forkliftRoot;
  carriage.position.set(0, 0.12, 1.02);

  const backrest = addPart(
    BABYLON.MeshBuilder.CreateBox("fl_backrest", { width: 0.96, height: 0.72, depth: 0.08 }, scene),
    carriage,
    darkMetalMat,
  );
  backrest.position.set(0, 0.36, 0);

  [-0.32, 0.32].forEach((fx, i) => {
    const tine = addPart(
      BABYLON.MeshBuilder.CreateBox(`fl_tine_${i}`, { width: 0.13, height: 0.06, depth: 1.12 }, scene),
      carriage,
      steelMat,
    );
    tine.position.set(fx, 0.03, 0.56);
  });

  // Crate carry anchor on the forks (in unscaled dock coords relative to carriage)
  const carryAnchor = new BABYLON.TransformNode("fl_carry_anchor", scene);
  carryAnchor.parent = carriage;
  carryAnchor.position.set(0, 0.06, 0.62);
  carryAnchor.scaling.setAll(1 / FORKLIFT_SCALE);

  // Build 4 wooden shipping crates stacked 2x2 on the left side initially
  const slotPos = (side, slotIdx) => {
    const x = side === "left" ? LEFT_X : RIGHT_X;
    const lane = slotIdx % 2;
    const layer = Math.floor(slotIdx / 2);
    return {
      x,
      y: DOCK_Y + layer * CRATE_SIZE,
      z: LANE_Z[lane],
      layer,
      lane,
    };
  };

  const crates = [];
  for (let i = 0; i < 4; i++) {
    const c = createCrateMesh(scene, i, activityRoot, woodMat, trimMat);
    const sp = slotPos("left", i);
    c.root.position.set(sp.x, sp.y, sp.z);
    crates.push(c);
    meshes.push(...c.meshes);
  }

  // Stack state: each side holds crate indices in slot order [0, 1, 2, 3]
  const stacks = {
    left: [0, 1, 2, 3],
    right: [],
  };

  let sourceSide = "left";
  let destSide = "right";
  let activeCrateIdx = -1;
  let activePickupSlot = 3;
  let activeDropSlot = 0;

  // Forklift world-in-harbor pose
  const pose = {
    x: -6.5,
    z: 27.5,
    yaw: -Math.PI / 2,
    lift: 0.04,
    steer: 0,
  };
  let wheelSpin = 0;

  // Phase machine for natural driving, pausing, lifting, backing out, turning, stacking
  let phase = "plan_next";
  let phaseElapsed = 0;
  let phaseDuration = 1;
  let startPose = { ...pose };
  let curveP0 = { x: pose.x, z: pose.z };
  let curveP1 = { x: pose.x, z: pose.z };
  let curveP2 = { x: pose.x, z: pose.z };
  let targetPos = { x: pose.x, z: pose.z, yaw: pose.yaw, lift: pose.lift };

  const enterPhase = (nextPhase, duration, opts = {}) => {
    phase = nextPhase;
    phaseElapsed = 0;
    phaseDuration = Math.max(0.15, duration);
    startPose = { ...pose };
    if (opts.target) targetPos = { ...pose, ...opts.target };
    if (opts.curve) {
      curveP0 = opts.curve[0];
      curveP1 = opts.curve[1];
      curveP2 = opts.curve[2];
    }
  };

  const faceYawForSide = (side) => (side === "left" ? -Math.PI / 2 : Math.PI / 2);
  // Distance from crate center to forklift center when forks are fully slid under
  const ENGAGE_OFFSET = 2.45;
  const STAGING_OFFSET = 4.2;

  const approachX = (side, dist) => (side === "left" ? LEFT_X + dist : RIGHT_X - dist);

  const planNextTrip = () => {
    if (stacks[sourceSide].length === 0) {
      const tmp = sourceSide;
      sourceSide = destSide;
      destSide = tmp;
    }
    // Always pick the top-most crate first so nothing ever floats
    activePickupSlot = stacks[sourceSide].length - 1;
    activeCrateIdx = stacks[sourceSide][activePickupSlot];
    activeDropSlot = stacks[destSide].length;

    const pSlot = slotPos(sourceSide, activePickupSlot);
    const stageX = approachX(sourceSide, STAGING_OFFSET);
    const midX = (pose.x + stageX) * 0.5;
    // Always swing inland (+Z) so the forklift never crosses the waterfront edge.
    const midZ = Math.max(pSlot.z, pose.z) + 2.2;
    const dist = Math.hypot(stageX - pose.x, pSlot.z - pose.z);
    enterPhase("drive_to_pickup_stage", Math.max(2.6, dist * 0.52), {
      curve: [
        { x: pose.x, z: pose.z },
        { x: midX, z: midZ },
        { x: stageX, z: pSlot.z },
      ],
      target: {
        x: stageX,
        z: pSlot.z,
        yaw: faceYawForSide(sourceSide),
        lift: (pSlot.layer * CRATE_SIZE) / FORKLIFT_SCALE + 0.02,
      },
    });
  };

  const applyPose = (dt, elapsedSeconds) => {
    forkliftRoot.position.set(pose.x, DOCK_Y, pose.z);
    forkliftRoot.rotation.set(0, pose.yaw, 0);
    carriage.position.y = 0.12 + pose.lift;
    for (const pivot of rearWheelPivots) {
      pivot.rotation.y = pose.steer;
    }
    for (const w of wheelMeshes) {
      w.rotation.x = wheelSpin;
    }
    // Gentle pulsing amber safety beacon
    const pulse = 0.55 + 0.45 * Math.sin(elapsedSeconds * 5.2);
    beaconMat.emissiveColor.set(0.60 * pulse, 0.30 * pulse, 0.04 * pulse);
  };

  planNextTrip();
  applyPose(0, 0);

  return {
    root: activityRoot,
    meshes,
    update(dt, elapsedSeconds) {
      if (dt <= 0) return;
      const prevX = pose.x;
      const prevZ = pose.z;
      phaseElapsed += dt;
      const rawT = Math.min(1, phaseElapsed / phaseDuration);
      const t = smoothstep(rawT);

      if (phase === "drive_to_pickup_stage" || phase === "drive_to_drop_stage") {
        const pt = quadBezier(curveP0, curveP1, curveP2, t);
        const tan = quadBezierTangent(curveP0, curveP1, curveP2, t);
        pose.x = pt.x;
        pose.z = pt.z;
        const travelYaw = Math.atan2(tan.x, tan.z);
        // Smoothly align into the final dock heading at a slow, realistic forklift turn rate
        const alignT = smoothstep((rawT - 0.55) / 0.45);
        const desiredYaw = lerpAngle(travelYaw, targetPos.yaw, alignT);
        const yawDelta = lerpAngle(pose.yaw, desiredYaw, 1) - pose.yaw;
        pose.yaw = lerpAngle(pose.yaw, desiredYaw, Math.min(1, dt * 2.0));
        pose.steer = Math.max(-0.45, Math.min(0.45, -yawDelta * 2.2));
        pose.lift = lerp(startPose.lift, targetPos.lift, smoothstep(rawT));
      } else if (
        phase === "slide_in_pickup"
        || phase === "back_out_loaded"
        || phase === "slide_in_drop"
        || phase === "back_out_empty"
      ) {
        pose.x = lerp(startPose.x, targetPos.x, t);
        pose.z = lerp(startPose.z, targetPos.z, t);
        pose.yaw = lerpAngle(startPose.yaw, targetPos.yaw, t);
        pose.lift = lerp(startPose.lift, targetPos.lift, t);
        pose.steer = lerp(pose.steer, 0, Math.min(1, dt * 8));
      } else if (
        phase === "lift_pickup"
        || phase === "lower_drop"
        || phase === "pause_before_reverse"
        || phase === "pause_after_drop"
      ) {
        pose.lift = lerp(startPose.lift, targetPos.lift, t);
        pose.steer = lerp(pose.steer, 0, Math.min(1, dt * 8));
      }

      // Spin wheels proportional to signed forward/reverse movement
      const dx = pose.x - prevX;
      const dz = pose.z - prevZ;
      const moveDist = Math.hypot(dx, dz);
      if (moveDist > 1e-5) {
        const fwdX = Math.sin(pose.yaw);
        const fwdZ = Math.cos(pose.yaw);
        const sign = dx * fwdX + dz * fwdZ >= 0 ? 1 : -1;
        wheelSpin += sign * (moveDist / (0.34 * FORKLIFT_SCALE));
      }

      if (rawT >= 1) {
        const pSlot = slotPos(sourceSide, activePickupSlot);
        const dSlot = slotPos(destSide, activeDropSlot);

        if (phase === "drive_to_pickup_stage") {
          enterPhase("slide_in_pickup", 1.15, {
            target: {
              x: approachX(sourceSide, ENGAGE_OFFSET),
              z: pSlot.z,
              yaw: faceYawForSide(sourceSide),
              lift: (pSlot.layer * CRATE_SIZE) / FORKLIFT_SCALE + 0.02,
            },
          });
        } else if (phase === "slide_in_pickup") {
          // Attach crate onto forks and lift slightly off the stack
          stacks[sourceSide].pop();
          const crate = crates[activeCrateIdx];
          crate.root.parent = carryAnchor;
          crate.root.position.set(0, 0, 0);
          crate.root.rotation.set(0, 0, 0);
          enterPhase("lift_pickup", 0.95, {
            target: {
              lift: (pSlot.layer * CRATE_SIZE + 0.42) / FORKLIFT_SCALE,
            },
          });
        } else if (phase === "lift_pickup") {
          enterPhase("back_out_loaded", 1.35, {
            target: {
              x: approachX(sourceSide, STAGING_OFFSET + 0.8),
              z: pSlot.z,
              yaw: faceYawForSide(sourceSide),
              lift: 0.30,
            },
          });
        } else if (phase === "back_out_loaded") {
          enterPhase("pause_before_reverse", 0.45, { target: { lift: 0.28 } });
        } else if (phase === "pause_before_reverse") {
          const dropStageX = approachX(destSide, STAGING_OFFSET);
          // Always swing inland (+Z) through the open yard so we stay well on concrete
          const swingZ = dSlot.lane === 0 ? 28.6 : 30.2;
          const midX = (pose.x + dropStageX) * 0.5;
          const dist = Math.hypot(dropStageX - pose.x, dSlot.z - pose.z) + 3.0;
          enterPhase("drive_to_drop_stage", Math.max(5.8, dist * 0.56), {
            curve: [
              { x: pose.x, z: pose.z },
              { x: midX, z: swingZ },
              { x: dropStageX, z: dSlot.z },
            ],
            target: {
              x: dropStageX,
              z: dSlot.z,
              yaw: faceYawForSide(destSide),
              lift: (dSlot.layer * CRATE_SIZE + 0.28) / FORKLIFT_SCALE,
            },
          });
        } else if (phase === "drive_to_drop_stage") {
          enterPhase("slide_in_drop", 1.25, {
            target: {
              x: approachX(destSide, ENGAGE_OFFSET),
              z: dSlot.z,
              yaw: faceYawForSide(destSide),
              lift: (dSlot.layer * CRATE_SIZE + 0.24) / FORKLIFT_SCALE,
            },
          });
        } else if (phase === "slide_in_drop") {
          enterPhase("lower_drop", 0.85, {
            target: {
              lift: (dSlot.layer * CRATE_SIZE) / FORKLIFT_SCALE + 0.01,
            },
          });
        } else if (phase === "lower_drop") {
          // Detach crate neatly onto the destination stack slot
          const crate = crates[activeCrateIdx];
          crate.root.parent = activityRoot;
          crate.root.position.set(dSlot.x, dSlot.y, dSlot.z);
          crate.root.rotation.set(0, 0, 0);
          stacks[destSide].push(activeCrateIdx);
          activeCrateIdx = -1;
          enterPhase("pause_after_drop", 0.35, { target: { lift: pose.lift } });
        } else if (phase === "pause_after_drop") {
          enterPhase("back_out_empty", 1.3, {
            target: {
              x: approachX(destSide, STAGING_OFFSET + 0.5),
              z: dSlot.z,
              yaw: faceYawForSide(destSide),
              lift: 0.08,
            },
          });
        } else if (phase === "back_out_empty") {
          planNextTrip();
        }
      }

      applyPose(dt, elapsedSeconds);
    },
    dispose() {
      for (const m of meshes) m.dispose();
      for (const mat of materials) mat.dispose();
      activityRoot.dispose();
    },
  };
}
