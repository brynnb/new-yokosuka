import * as BABYLON from "./rendering/babylonCore.js";
import {
    DEFAULT_THIRD_PERSON_CONTROLLER_OPTIONS,
    actorTurningSince,
    actorYawForMovement,
    boundedTerrainRayOrigin,
    cameraRelativeMovement,
    cameraZoomState,
    constrainCollisionDisplacement,
    controllerMovementSpeed,
    defaultCameraBlockerPredicate,
    defaultStepSurfacePredicate,
    defaultTerrainPredicate,
    exponentialResponse,
    findNativeBoundaryTrap,
    firstPersonMovement,
    firstPersonTurnInput,
    hasCommandModifier,
    keyboardBackwardActive,
    keyboardForwardActive,
    movementKeysForController,
    nativeCollisionDisplacementAllowed,
    nativeCollisionEscapeAllowed,
    nativeCollisionPositionClear,
    nearestWalkableRaySurface,
    normalizedTouchInput,
    orbitPitch,
    orbitYaw,
    shortestAngleDelta,
    targetRelativeMovement,
    targetRelativeMovementDirection,
    terrainTransitionAllowed,
    trailCameraYaw,
} from "./ThirdPersonControllerRules.js";
import {
    resolveCameraPosition as resolveThirdPersonCameraPosition,
    updateControllerCamera,
} from "./ThirdPersonCamera.js";
import {
    RECOVERY_MINIMUM_DISTANCE,
    RECOVERY_REPEAT_WINDOW_MS,
    recoveryVolumeClear,
} from "./PlayerRecoveryCollision.js";
import { nativeAlternateFieldAtPosition } from "./NativeCollisionFieldHandoffs.js";

// Shenmue collision boundaries and some extracted visual meshes contain
// opposite-winding copies of the same face. Have Babylon choose the face
// opposing movement so its separation epsilon cannot pull the actor into the
// wall when the other copy is encountered.
BABYLON.Collider.DoubleSidedCheck = true;

export * from "./ThirdPersonControllerRules.js";

export class ThirdPersonController {
    constructor(scene, camera, actorRoot, options = {}) {
        if (!scene || !camera || !actorRoot) {
            throw new Error(
                "ThirdPersonController requires a scene, camera, and actor root.",
            );
        }
        this.scene = scene;
        this.camera = camera;
        this.actorRoot = actorRoot;
        this.options = {
            ...DEFAULT_THIRD_PERSON_CONTROLLER_OPTIONS,
            ...options,
        };
        this.terrainPredicate = options.terrainPredicate
            || defaultTerrainPredicate;
        this.cameraBlockerPredicate = options.cameraBlockerPredicate
            || defaultCameraBlockerPredicate;
        this.stepSurfacePredicate = options.stepSurfacePredicate
            || defaultStepSurfacePredicate;
        this.raycastIndex = options.raycastIndex || null;
        this.nativeCollisionHandoffs = this.raycastIndex?.nativeCollisionHandoffs || [];
        this.keys = new Set();
        this.cameraYaw = actorRoot.rotation.y + Math.PI;
        this.lastActorYaw = actorRoot.rotation.y;
        this.stationaryTurnRemainingSeconds = 0;
        this.stationaryTurnDirection = 0;
        this.cameraPitch = this.options.cameraPitch;
        this.cameraDistance = this.options.cameraDistance;
        this.thirdPersonCameraDistance = this.cameraDistance;
        this.cameraResolvedDistance = this.cameraDistance;
        this.firstPerson = false;
        this.vignetteCameraDetour = null;
        this._applyingVignetteDetour = false;
        this.cameraTarget = actorRoot.position.add(
            new BABYLON.Vector3(0, this.options.cameraTargetHeight, 0),
        );
        this.pointerLocked = false;
        this.rightMouseDown = false;
        this.touchLookPointerId = null;
        this.touchLookLastX = 0;
        this.touchLookLastY = 0;
        this.touchPointers = new Map();
        this.touchPinchDistance = null;
        this.touchPinchAccumulator = 0;
        this.noClip = false;
        this.airborne = false;
        this.verticalVelocity = 0;
        this.runToggled = false;
        this.autoRun = false;
        this.movementLocked = false;
        this.manualMovementLocked = false;
        this.movementLockOwners = new Set();
        this.touchInput = { x: 0, y: 0, magnitude: 0 };
        this.touchRunning = false;
        this.gamepadLookActive = false;
        this.lastMouseX = 0;
        this.lastMouseY = 0;
        this.disposed = false;
        this.listeners = [];
        this.safePositionHistory = [];
        this.safePositionSampleSeconds = 0;
        this.lastRecoveryRequestAt = null;

        this.scene.collisionsEnabled = true;
        this.collider = BABYLON.MeshBuilder.CreateCylinder(
            `${actorRoot.name || "actor"}_controller_collider`,
            {
                diameter: this.options.playerRadius * 2,
                height: this.options.playerHeight,
                tessellation: 16,
            },
            scene,
        );
        this.collider.isVisible = false;
        this.collider.isPickable = false;
        this.collider.checkCollisions = true;
        this.collider.metadata = {
            ...(this.collider.metadata || {}),
            controllerCollider: true,
            controllerColliderShape: "cylinder",
        };
        this.collider.ellipsoid.set(
            this.options.playerRadius,
            this.options.playerHeight / 2,
            this.options.playerRadius,
        );
        this.collider.ellipsoidOffset.set(
            0,
            this.options.playerHeight / 2,
            0,
        );
        this.collider.position.copyFrom(actorRoot.position);
        this.combatProbeCollider = null;

        this.camera.inputs.clear();
        this.camera.detachControl();

        this.bindInputs();
        this.snapToTerrain(true);
        this.recordSafePosition(0, true);
        this.updateCamera(1);
    }

    listen(target, event, handler, options) {
        target?.addEventListener?.(event, handler, options);
        this.listeners.push(() => (
            target?.removeEventListener?.(event, handler, options)
        ));
    }

    bindingMatches(code, action) {
        const binding = this.options.getKeyBinding?.(action);
        if (!binding) return false;
        if (binding === "ShiftLeft") {
            return code === "ShiftLeft" || code === "ShiftRight";
        }
        return code === binding;
    }

    canonicalInputCode(code) {
        const bindings = [
            ["moveForward", "KeyW"],
            ["moveLeft", "KeyA"],
            ["moveBackward", "KeyS"],
            ["moveRight", "KeyD"],
            ["run", "ShiftLeft"],
        ];
        if (this.options.inputContext === "forklift") {
            bindings.push(
                ["cameraMode", "KeyR"],
                ["forkliftLower", "KeyF"],
                ["forkliftRaise", "KeyE"],
                ["forkliftHorn", "KeyH"],
            );
        } else {
            bindings.push(
                ["autoRun", "KeyQ"],
                ["noClip", "KeyZ"],
                ["cameraMode", "KeyR"],
            );
        }
        const rebound = bindings.find(
            ([action]) => this.bindingMatches(code, action),
        );
        if (rebound) return rebound[1];

        // Once an action has been rebound, its former physical key must stop
        // producing the canonical command. Arrow keys remain independent
        // movement aliases because they are not configurable bindings.
        const formerDefault = bindings.find(([action, canonicalCode]) => (
            Boolean(this.options.getKeyBinding?.(action))
            && (
                code === canonicalCode
                || (canonicalCode === "ShiftLeft" && code === "ShiftRight")
            )
        ));
        return formerDefault ? null : code;
    }

    bindInputs() {
        const canvas = this.scene.getEngine().getRenderingCanvas();
        this.listen(window, "keydown", (event) => {
            const tag = event.target?.tagName;
            if (
                tag === "INPUT"
                || tag === "TEXTAREA"
                || tag === "SELECT"
                || tag === "BUTTON"
            ) return;
            // Browser and OS commands must take precedence over gameplay keys.
            // In particular, Ctrl/Cmd+R should refresh without toggling the
            // first-person camera or being captured as movement input.
            if (hasCommandModifier(event)) return;
            const code = this.canonicalInputCode(event.code);
            if (!code) return;
            if (
                this.options.runEnabled !== false
                &&
                this.options.toggleRun
                && code === "ShiftLeft"
                && !event.repeat
            ) {
                this.toggleRun();
            }
            if (
                this.options.toggleNoClipKey
                && code === this.options.toggleNoClipKey
                && !event.repeat
            ) {
                this.setNoClip(!this.noClip);
            }
            if (
                this.options.toggleFirstPersonKey
                && code === this.options.toggleFirstPersonKey
                && !event.repeat
            ) {
                this.setFirstPerson(!this.firstPerson, {
                    resetThirdPersonView:
                        this.options.resetThirdPersonViewOnFirstPersonExit,
                });
                event.preventDefault();
            }
            if (
                this.options.toggleAutoRunKey
                && code === this.options.toggleAutoRunKey
                && !event.repeat
            ) {
                this.autoRun = !this.autoRun;
                event.preventDefault();
            }
            if (
                this.autoRun
                && [
                    "KeyW",
                    "ArrowUp",
                    "KeyS",
                    "ArrowDown",
                ].includes(code)
            ) {
                this.autoRun = false;
            }
            this.keys.add(code);
            if (
                code !== event.code
                ||
                code.startsWith("Arrow")
                || [
                    "KeyW",
                    "KeyA",
                    "KeyS",
                    "KeyD",
                    "Space",
                    this.options.toggleAutoRunKey,
                ].includes(code)
            ) {
                event.preventDefault();
            }
        });
        this.listen(window, "keyup", (event) => {
            const code = this.canonicalInputCode(event.code);
            if (code) this.keys.delete(code);
        });
        this.listen(window, "blur", () => {
            this.keys.clear();
            this.autoRun = false;
            this.touchLookPointerId = null;
            this.touchPointers.clear();
            this.touchPinchDistance = null;
            this.touchPinchAccumulator = 0;
        });
        this.listen(canvas, "wheel", (event) => {
            event.preventDefault();
            this.applyCameraZoom(event.deltaY);
        }, { passive: false });
        this.listen(canvas, "contextmenu", (event) => event.preventDefault());
        this.listen(canvas, "pointerdown", (event) => {
            if (event.pointerType === "touch") {
                this.touchPointers.set(event.pointerId, {
                    x: event.clientX,
                    y: event.clientY,
                });
                canvas.setPointerCapture?.(event.pointerId);
                if (this.touchPointers.size === 1) {
                    this.touchLookPointerId = event.pointerId;
                    this.touchLookLastX = event.clientX;
                    this.touchLookLastY = event.clientY;
                    this.touchPinchDistance = null;
                    this.touchPinchAccumulator = 0;
                } else {
                    this.touchLookPointerId = null;
                    const [first, second] = [...this.touchPointers.values()];
                    this.touchPinchDistance = Math.hypot(
                        second.x - first.x,
                        second.y - first.y,
                    );
                    this.touchPinchAccumulator = 0;
                }
                event.preventDefault();
                return;
            }
            if (event.button === 2) {
                this.rightMouseDown = true;
                this.lastMouseX = event.clientX;
                this.lastMouseY = event.clientY;
                event.preventDefault();
                return;
            }
            if (
                event.button === 0
                && this.options.requestPointerLockOnClick
                && document.pointerLockElement !== canvas
            ) {
                canvas.requestPointerLock?.();
            }
        });
        this.listen(document, "pointerup", (event) => {
            if (event.button === 2) this.rightMouseDown = false;
            if (this.touchPointers.has(event.pointerId)) {
                this.touchPointers.delete(event.pointerId);
                if (canvas.hasPointerCapture?.(event.pointerId)) {
                    canvas.releasePointerCapture(event.pointerId);
                }
                if (this.touchPointers.size === 1) {
                    const [[pointerId, point]] = this.touchPointers;
                    this.touchLookPointerId = pointerId;
                    this.touchLookLastX = point.x;
                    this.touchLookLastY = point.y;
                } else {
                    this.touchLookPointerId = null;
                }
                this.touchPinchDistance = null;
                this.touchPinchAccumulator = 0;
            }
        }, true);
        this.listen(document, "pointercancel", (event) => {
            if (this.touchPointers.has(event.pointerId)) {
                this.touchPointers.delete(event.pointerId);
                if (this.touchPointers.size === 1) {
                    const [[pointerId, point]] = this.touchPointers;
                    this.touchLookPointerId = pointerId;
                    this.touchLookLastX = point.x;
                    this.touchLookLastY = point.y;
                } else {
                    this.touchLookPointerId = null;
                }
                this.touchPinchDistance = null;
                this.touchPinchAccumulator = 0;
            }
        }, true);
        this.listen(document, "pointermove", (event) => {
            if (this.touchPointers.has(event.pointerId)) {
                this.touchPointers.set(event.pointerId, {
                    x: event.clientX,
                    y: event.clientY,
                });
                if (this.touchPointers.size >= 2) {
                    const [first, second] = [...this.touchPointers.values()];
                    const distance = Math.hypot(
                        second.x - first.x,
                        second.y - first.y,
                    );
                    if (Number.isFinite(this.touchPinchDistance)) {
                        this.touchPinchAccumulator += (
                            this.touchPinchDistance - distance
                        );
                    }
                    this.touchPinchDistance = distance;
                    const threshold = Math.max(
                        1,
                        this.options.touchPinchStepPixels,
                    );
                    while (
                        Math.abs(this.touchPinchAccumulator) >= threshold
                    ) {
                        const direction = Math.sign(
                            this.touchPinchAccumulator,
                        );
                        this.applyCameraZoom(direction);
                        this.touchPinchAccumulator -= direction * threshold;
                    }
                    event.preventDefault();
                    return;
                }
            }
            if (event.pointerId === this.touchLookPointerId) {
                const deltaX = event.clientX - this.touchLookLastX;
                const deltaY = event.clientY - this.touchLookLastY;
                this.touchLookLastX = event.clientX;
                this.touchLookLastY = event.clientY;
                this.orbitBy(
                    deltaX * this.options.touchCameraSensitivity,
                    deltaY * this.options.touchCameraSensitivity,
                );
                event.preventDefault();
                return;
            }
            if (this.pointerLocked) {
                this.orbitBy(
                    event.movementX * this.options.cameraSensitivity,
                    event.movementY * this.options.cameraSensitivity,
                );
                return;
            }
            if (!this.rightMouseDown) return;
            const deltaX = event.clientX - this.lastMouseX;
            const deltaY = event.clientY - this.lastMouseY;
            this.lastMouseX = event.clientX;
            this.lastMouseY = event.clientY;
            this.orbitBy(
                deltaX * this.options.cameraSensitivity,
                deltaY * this.options.cameraSensitivity,
            );
        }, true);
        this.listen(document, "pointerlockchange", () => {
            this.pointerLocked = document.pointerLockElement === canvas;
        });
    }

    applyCameraZoom(deltaY) {
        this.vignetteCameraDetour = null;
        const wasFirstPerson = this.firstPerson;
        const previousDistance = this.cameraDistance;
        const zoom = cameraZoomState(
            this.cameraDistance,
            this.firstPerson,
            deltaY,
            this.options,
            this.thirdPersonCameraDistance,
        );
        this.cameraDistance = zoom.cameraDistance;
        this.firstPerson = zoom.firstPerson;
        if ((wasFirstPerson || this.firstPerson) && !this.movementLocked) {
            this.alignActorToFirstPersonView();
        }
        if (!zoom.firstPerson) {
            this.thirdPersonCameraDistance = zoom.cameraDistance;
            this.cameraPitch = Math.max(
                this.options.cameraMinPitch,
                Math.min(this.options.cameraMaxPitch, this.cameraPitch),
            );
        } else if (!wasFirstPerson) {
            this.thirdPersonCameraDistance = previousDistance;
        }
        return zoom;
    }

    effectiveMinPitch() {
        if (this.firstPerson && Number.isFinite(this.options.firstPersonMinPitch)) {
            return this.options.firstPersonMinPitch;
        }
        return this.options.cameraMinPitch;
    }

    setFirstPersonMinPitch(minPitch) {
        this.options.firstPersonMinPitch = Number.isFinite(minPitch) ? minPitch : null;
        this.cameraPitch = Math.max(
            this.effectiveMinPitch(),
            Math.min(this.options.cameraMaxPitch, this.cameraPitch),
        );
        if (this.firstPerson) this.updateCamera(1);
    }

    orbitBy(deltaYaw, deltaPitch) {
        this.cameraYaw = orbitYaw(this.cameraYaw, deltaYaw);
        if (this.firstPerson && !this.movementLocked) {
            this.alignActorToFirstPersonView();
        }
        this.cameraPitch = orbitPitch(
            this.cameraPitch,
            deltaPitch,
            this.effectiveMinPitch(),
            this.options.cameraMaxPitch,
        );
    }

    pickWalkableSurface(
        ray,
        predicate,
        referenceY,
        { maxDrop = null } = {},
    ) {
        const selectionOptions = { maxDrop };
        const nearest = nearestWalkableRaySurface(
            [this.pickWithRay(ray, predicate)],
            referenceY,
            this.options,
            selectionOptions,
        );
        if (nearest) return nearest;
        return nearestWalkableRaySurface(
            this.multiPickWithRay(ray, predicate),
            referenceY,
            this.options,
            selectionOptions,
        );
    }

    setRaycastIndex(raycastIndex) {
        this.raycastIndex = raycastIndex || null;
        this._cameraBlockerCache = null;
        this.nativeCollisionHandoffs = this.raycastIndex?.nativeCollisionHandoffs
            || this.scene?.meshes?.find(mesh => mesh.metadata?.nativeCollisionHandoffs?.length)
                ?.metadata.nativeCollisionHandoffs || [];
    }

    collisionCandidates(start, end = start, padding = this.options.playerRadius, footY = start.y) {
        const candidates = this.raycastIndex
            ? this.raycastIndex.collisionCandidates(start, end, padding)
            : this.scene?.meshes || [];
        if (!this.nativeCollisionHandoffs?.length) return candidates;
        const field = nativeAlternateFieldAtPosition(
            this.nativeCollisionHandoffs, start, this.options.playerRadius, footY,
        ) ? "alternate" : "base";
        return candidates.filter(mesh => !mesh.metadata?.nativeCollisionFieldRole
            || mesh.metadata.nativeCollisionFieldRole === field);
    }

    ensureCombatProbeCollider() {
        if (this.combatProbeCollider) return this.combatProbeCollider;
        const probe = BABYLON.MeshBuilder.CreateCylinder(
            `${this.actorRoot?.name || "actor"}_combat_probe_collider`,
            {
                diameter: this.options.playerRadius * 2,
                height: this.options.playerHeight,
                tessellation: 12,
            },
            this.scene,
        );
        probe.isVisible = false;
        probe.isPickable = false;
        probe.checkCollisions = false;
        probe.metadata = {
            controllerCollider: true,
            controllerColliderShape: "cylinder",
            combatProbe: true,
        };
        probe.ellipsoid.set(
            this.options.playerRadius,
            this.options.playerHeight / 2,
            this.options.playerRadius,
        );
        probe.ellipsoidOffset.set(0, this.options.playerHeight / 2, 0);
        this.combatProbeCollider = probe;
        return probe;
    }

    /**
     * Collision-safe horizontal displacement for any fighter (player or NPC)
     * during combat locomotion, root motion, or knockback without mutating
     * the player's singleton collider or airborne state.
     */
    resolveHorizontalMove(position, deltaX, deltaZ, { bounds = null } = {}) {
        const startX = Number(position?.x) || 0;
        const startY = Number(position?.y) || 0;
        const startZ = Number(position?.z) || 0;
        const reqX = Number(deltaX) || 0;
        const reqZ = Number(deltaZ) || 0;
        const reqLen = Math.hypot(reqX, reqZ);
        let nextX = startX + reqX;
        let nextZ = startZ + reqZ;
        let hitWall = false;
        let wallNormalX = 0;
        let wallNormalZ = 0;

        if (reqLen > 1e-6 && this.scene && !this.disposed) {
            const probe = this.ensureCombatProbeCollider();
            probe.position.set(startX, startY, startZ);
            probe.computeWorldMatrix(true);
            const displacement = new BABYLON.Vector3(reqX, 0, reqZ);
            const radius = probe.ellipsoid;
            const reach = (displacement.divide(radius).length()
                + BABYLON.AbstractEngine.CollisionsEpsilon * 10)
                * Math.max(radius.x, radius.y, radius.z)
                + Math.max(radius.x, radius.z);
            const center = new BABYLON.Vector3(
                startX,
                startY + probe.ellipsoidOffset.y,
                startZ,
            );
            const candidates = this.collisionCandidates(center, center, reach, startY)
                .filter((mesh) => !mesh?.metadata?.controllerCollider);
            const previousSurrounding = probe.surroundingMeshes;
            probe.surroundingMeshes = candidates;
            try {
                probe.moveWithCollisions(displacement);
            } finally {
                probe.surroundingMeshes = previousSurrounding;
            }
            const actualX = probe.position.x - startX;
            const actualZ = probe.position.z - startZ;
            const startVec = new BABYLON.Vector3(startX, startY, startZ);
            const allowed = nativeCollisionDisplacementAllowed(
                candidates,
                startVec,
                new BABYLON.Vector3(actualX, 0, actualZ),
                this.options.playerRadius,
                this.options.playerHeight,
            );
            if (allowed) {
                nextX = startX + actualX;
                nextZ = startZ + actualZ;
            } else {
                nextX = startX;
                nextZ = startZ;
            }
            const actualLen = Math.hypot(nextX - startX, nextZ - startZ);
            const lostX = (startX + reqX) - nextX;
            const lostZ = (startZ + reqZ) - nextZ;
            const lostLen = Math.hypot(lostX, lostZ);
            if (lostLen > Math.max(0.015, reqLen * 0.35) && actualLen < reqLen * 0.8) {
                hitWall = true;
                wallNormalX = -lostX / lostLen;
                wallNormalZ = -lostZ / lostLen;
            }
        }

        if (bounds) {
            if (Number.isFinite(bounds.minX) && nextX < bounds.minX) {
                nextX = bounds.minX;
                hitWall = true;
                wallNormalX = 1;
                wallNormalZ = 0;
            } else if (Number.isFinite(bounds.maxX) && nextX > bounds.maxX) {
                nextX = bounds.maxX;
                hitWall = true;
                wallNormalX = -1;
                wallNormalZ = 0;
            }
            if (Number.isFinite(bounds.minZ) && nextZ < bounds.minZ) {
                nextZ = bounds.minZ;
                hitWall = true;
                wallNormalX = 0;
                wallNormalZ = 1;
            } else if (Number.isFinite(bounds.maxZ) && nextZ > bounds.maxZ) {
                nextZ = bounds.maxZ;
                hitWall = true;
                wallNormalX = 0;
                wallNormalZ = -1;
            }
        }

        return { x: nextX, z: nextZ, hitWall, wallNormalX, wallNormalZ };
    }

    moveColliderWithCollisions(displacement) {
        const collider = this.collider;
        const previousCandidates = collider.surroundingMeshes;
        if (this.raycastIndex) {
            // A wall can redirect the sliding ellipsoid away from the
            // straight-line sweep. Bound its whole possible travel in scaled
            // collision space, including Babylon's contact epsilon.
            const radius = collider.ellipsoid;
            const reach = (displacement.divide(radius).length()
                + BABYLON.AbstractEngine.CollisionsEpsilon * 10)
                * Math.max(radius.x, radius.y, radius.z)
                + Math.max(radius.x, radius.z);
            const feet = collider.getAbsolutePosition();
            const center = feet.add(collider.ellipsoidOffset);
            collider.surroundingMeshes = this.collisionCandidates(center, center, reach, feet.y);
        }
        try {
            collider.moveWithCollisions(displacement);
        } finally {
            // Never retain candidates across a warp, step-up, or world load.
            collider.surroundingMeshes = previousCandidates;
        }
    }

    pickWithRay(ray, predicate, fastCheck = false, trianglePredicate = null) {
        if (this.raycastIndex) {
            return this.raycastIndex.pickWithRay(
                ray,
                predicate,
                fastCheck,
                trianglePredicate,
            );
        }
        return this.scene.pickWithRay(
            ray,
            predicate,
            fastCheck,
            trianglePredicate,
        );
    }

    multiPickWithRay(ray, predicate, trianglePredicate = null) {
        if (this.raycastIndex) {
            return this.raycastIndex.multiPickWithRay(
                ray,
                predicate,
                trianglePredicate,
            );
        }
        return this.scene.multiPickWithRay(ray, predicate, trianglePredicate);
    }

    sampleTerrain(x, z, referenceY = this.collider.position.y) {
        // Prefer the nearest walkable collision surface around the actor's
        // feet. This keeps the actor supported by short porches, stairs, and
        // other structural meshes after the initial step-up collision has
        // finished. A short ray is important here: using the broad terrain
        // ray for every surface would allow roofs above the actor to win.
        const supportOriginY = boundedTerrainRayOrigin(
            referenceY
                + this.options.maxStepUp
                + this.options.stepClearance,
            this.options.terrainMaxHeight,
        );
        const supportRay = new BABYLON.Ray(
            new BABYLON.Vector3(x, supportOriginY, z),
            BABYLON.Vector3.Down(),
            this.options.maxStepUp
                + this.options.stepClearance
                + this.options.maxDrop,
        );
        const support = this.pickWalkableSurface(
            supportRay,
            this.stepSurfacePredicate,
            referenceY,
        );
        if (support) {
            return support;
        }

        // The authored terrain-only ray is the fallback for spawning,
        // teleporting, or recovering when there is no nearby support. Inspect
        // every hit rather than accepting the first one: interior ceilings are
        // often encountered before the floor but are not walkable terrain.
        const origin = new BABYLON.Vector3(
            x,
            boundedTerrainRayOrigin(
                referenceY + this.options.terrainRayUp,
                this.options.terrainMaxHeight,
            ),
            z,
        );
        const ray = new BABYLON.Ray(
            origin,
            BABYLON.Vector3.Down(),
            this.options.terrainRayUp + this.options.terrainRayDown,
        );
        return this.pickWalkableSurface(
            ray,
            this.terrainPredicate,
            referenceY,
            // Keep distant terrain visible to falling/void logic while still
            // rejecting ceilings, undersides, steep faces, and floors above
            // the actor's authored step-up allowance.
            { maxDrop: Number.POSITIVE_INFINITY },
        );
    }

    sampleStepSurface(x, z, currentY) {
        const originY = boundedTerrainRayOrigin(
            currentY
                + this.options.maxStepUp
                + this.options.stepClearance,
            this.options.terrainMaxHeight,
        );
        const ray = new BABYLON.Ray(
            new BABYLON.Vector3(x, originY, z),
            BABYLON.Vector3.Down(),
            this.options.maxStepUp
                + this.options.stepClearance
                + this.options.stepProgressEpsilon,
        );
        return this.pickWalkableSurface(
            ray,
            this.stepSurfacePredicate,
            currentY,
            { maxDrop: this.options.stepProgressEpsilon },
        );
    }

    snapToTerrain(force = false) {
        const pos = this.collider.position;
        const cached = this._stationaryTerrainCache;
        if (
            !force
            && !this.airborne
            && !this.noClip
            && cached
            && cached.raycastIndex === this.raycastIndex
            && cached.mesh?.isWorldMatrixFrozen === true
            && !cached.mesh.isDisposed?.()
            && cached.mesh.isEnabled?.()
            && Math.abs(pos.x - cached.x) < 1e-5
            && Math.abs(pos.y - cached.y) < 1e-5
            && Math.abs(pos.z - cached.z) < 1e-5
        ) {
            this.actorRoot.position.copyFrom(pos);
            return cached.sample;
        }
        const sample = this.sampleTerrain(
            pos.x,
            pos.z,
        );
        if (
            sample
            && (
                force
                || this.noClip
                || terrainTransitionAllowed(
                    pos.y,
                    sample,
                    this.options,
                )
            )
        ) {
            pos.y = sample.height;
            this.airborne = false;
            this.verticalVelocity = 0;
            this._stationaryTerrainCache = sample.mesh?.isWorldMatrixFrozen === true
                ? {
                    x: pos.x,
                    y: pos.y,
                    z: pos.z,
                    mesh: sample.mesh,
                    raycastIndex: this.raycastIndex,
                    sample,
                }
                : null;
        } else {
            this._stationaryTerrainCache = null;
            if (!this.noClip) {
                this.airborne = true;
            }
        }
        this.actorRoot.position.copyFrom(pos);
        return sample;
    }

    nativeCollisionPositionClear(position, margin = 0.035) {
        return nativeCollisionPositionClear(
            this.collisionCandidates(position, position, this.options.playerRadius + margin),
            position,
            this.options.playerRadius,
            margin,
        );
    }

    recoveryHeadroomClear(position) {
        if (!this.scene?.pickWithRay) return true;
        const clearance = Math.max(
            0.05,
            this.options.playerHeight - this.options.stepClearance * 2,
        );
        const ray = new BABYLON.Ray(
            new BABYLON.Vector3(
                position.x,
                position.y + this.options.stepClearance * 2,
                position.z,
            ),
            BABYLON.Vector3.Up(),
            clearance,
        );
        const hit = this.pickWithRay(ray, (mesh) => (
            mesh !== this.collider
            && !mesh?.metadata?.controllerCollider
            && !mesh?.metadata?.collisionDebug
            && !mesh?.metadata?.nativeCollision
            && this.stepSurfacePredicate(mesh)
        ));
        return !hit?.hit;
    }

    recoveryCandidateAt(x, z, referenceY, {
        constrainHeight = true,
    } = {}) {
        if (![x, z, referenceY].every(Number.isFinite)) return null;
        const terrain = this.sampleTerrain(x, z, referenceY);
        if (!terrain || !Number.isFinite(terrain.height)) return null;
        if (
            constrainHeight
            && (
                terrain.height > referenceY + this.options.maxStepUp
                || terrain.height < referenceY - this.options.maxDrop
            )
        ) return null;
        const position = new BABYLON.Vector3(x, terrain.height, z);
        // Validate at the resolved floor height, and include visual props even
        // when native wall geometry owns normal horizontal movement.
        const candidates = this.raycastIndex
            ? this.raycastIndex.candidatesForBounds(position, position, this.options.playerRadius + 0.035)
            : this.scene.meshes;
        if (!recoveryVolumeClear(candidates, position, this.options, this.collider)) return null;
        // Center-only support can put the player on the edge of a void. Sample
        // the footprint too, using the same terrain/step rules as walking.
        const radius = this.options.playerRadius;
        for (const [dx, dz] of [[radius, 0], [-radius, 0], [0, radius], [0, -radius]]) {
            const support = this.sampleTerrain(x + dx, z + dz, terrain.height);
            if (!support || !Number.isFinite(support.height)
                || support.height > terrain.height + this.options.maxStepUp
                || support.height < terrain.height - this.options.maxDrop) return null;
        }
        return position;
    }

    setWorldSpawn(position) {
        this.worldSpawn = position
            ? new BABYLON.Vector3(position.x, position.y, position.z)
            : null;
    }

    isPositionInPlayableBounds(position, referenceSafePoint = this.worldSpawn) {
        if (!position || ![position.x, position.y, position.z].every(Number.isFinite)) {
            return false;
        }
        if (!this.nativeCollisionPositionClear(position)) return false;
        if (referenceSafePoint) {
            const candidates = this.collisionCandidates(
                position,
                position,
                this.options.playerRadius + 0.05,
            );
            const trap = findNativeBoundaryTrap(candidates, position, referenceSafePoint);
            if (trap) return false;
        }
        return true;
    }

    findNearestClearPosition(position, {
        fallbackPosition = this.worldSpawn,
        maxRadius = 6,
    } = {}) {
        const refSafe = fallbackPosition || this.worldSpawn || null;
        const validatePoint = (x, z, refY) => {
            const candidate = this.recoveryCandidateAt(x, z, refY, { constrainHeight: false });
            if (!candidate) return null;
            if (refSafe) {
                const candidates = this.collisionCandidates(
                    candidate,
                    candidate,
                    this.options.playerRadius + 0.05,
                );
                if (findNativeBoundaryTrap(candidates, candidate, refSafe)) return null;
            }
            return candidate;
        };

        const searchRings = (center, radii, stepsPerRing) => {
            if (!center) return null;
            const direct = validatePoint(center.x, center.z, center.y ?? 0);
            if (direct) return direct;
            for (const r of radii) {
                if (r > maxRadius) continue;
                for (let i = 0; i < stepsPerRing; i += 1) {
                    const angle = (i / stepsPerRing) * Math.PI * 2;
                    const hit = validatePoint(
                        center.x + Math.cos(angle) * r,
                        center.z + Math.sin(angle) * r,
                        center.y ?? 0,
                    );
                    if (hit) return hit;
                }
            }
            return null;
        };

        const nearTarget = searchRings(position, [0.75, 1.5, 2.5, 4.0, 6.0], 12);
        if (nearTarget) return nearTarget;

        if (fallbackPosition) {
            const nearSpawn = searchRings(fallbackPosition, [0.75, 1.5, 2.5, 4.0], 8);
            if (nearSpawn) return nearSpawn;
            const terrain = this.sampleTerrain(fallbackPosition.x, fallbackPosition.z, fallbackPosition.y ?? 0);
            return new BABYLON.Vector3(
                fallbackPosition.x,
                terrain && Number.isFinite(terrain.height) ? terrain.height : (fallbackPosition.y ?? 0),
                fallbackPosition.z,
            );
        }

        return position;
    }

    recordSafePosition(deltaSeconds = 0, force = false) {
        if (!Array.isArray(this.safePositionHistory)) {
            this.safePositionHistory = [];
        }
        this.safePositionSampleSeconds = (
            Number(this.safePositionSampleSeconds) || 0
        ) + Math.max(0, deltaSeconds);
        if (!force && this.safePositionSampleSeconds < 0.5) return false;
        this.safePositionSampleSeconds = 0;
        const position = this.collider.position.clone();
        if (
            this.noClip
            || this.airborne
            || !this.isPositionInPlayableBounds(position)
            || !this.recoveryHeadroomClear(position)
        ) return false;
        const previous = this.safePositionHistory.at(-1);
        if (
            previous
            && BABYLON.Vector3.DistanceSquared(previous, position) < 0.01
        ) return false;
        this.safePositionHistory.push(position);
        if (this.safePositionHistory.length > 16) {
            this.safePositionHistory.shift();
        }
        return true;
    }

    applyRecoveryPosition(position) {
        this.cancelApproach();
        this.keys.clear();
        this.clearTouchMovement();
        this.autoRun = false;
        this.collider.position.copyFrom(position);
        this.collider.computeWorldMatrix(true);
        this.actorRoot.position.copyFrom(position);
        this.airborne = false;
        this.verticalVelocity = 0;
        this.safePositionHistory.push(position.clone());
        if (this.safePositionHistory.length > 16) {
            this.safePositionHistory.shift();
        }
        this.updateCamera(1);
    }

    recoverFromCollision({ fallbackPosition = null, now = performance.now() } = {}) {
        const origin = this.collider.position.clone();
        const effectiveFallback = fallbackPosition || this.worldSpawn || null;
        const repeated = Number.isFinite(this.lastRecoveryRequestAt)
            && now >= this.lastRecoveryRequestAt
            && now - this.lastRecoveryRequestAt < RECOVERY_REPEAT_WINDOW_MS;
        this.lastRecoveryRequestAt = now;

        // /stuck is a deliberate teleport, not wall sliding. Prefer a previous
        // walking position well away from the trap; do not require a clear
        // path from inside the obstacle. A repeat request means that failed.
        for (let index = this.safePositionHistory.length - 1; !repeated && index >= 0; index -= 1) {
            const saved = this.safePositionHistory[index];
            if (Math.hypot(saved.x - origin.x, saved.z - origin.z) < RECOVERY_MINIMUM_DISTANCE) continue;
            const candidate = this.recoveryCandidateAt(
                saved.x,
                saved.z,
                saved.y,
                { constrainHeight: false },
            );
            if (!candidate || !this.isPositionInPlayableBounds(candidate, effectiveFallback)) continue;
            this.applyRecoveryPosition(candidate);
            return { recovered: true, source: "recent-safe" };
        }

        if (effectiveFallback) {
            const direct = this.recoveryCandidateAt(
                effectiveFallback.x,
                effectiveFallback.z,
                effectiveFallback.y,
                { constrainHeight: false },
            );
            if (direct) {
                this.applyRecoveryPosition(direct);
                return { recovered: true, source: "world-spawn" };
            }
            // Search expanding rings around the entrance so a nearby NPC or open
            // door never causes Unstuck to give up.
            for (const r of [0.75, 1.5, 2.5, 4.0]) {
                for (let i = 0; i < 8; i += 1) {
                    const angle = (i / 8) * Math.PI * 2;
                    const candidate = this.recoveryCandidateAt(
                        effectiveFallback.x + Math.cos(angle) * r,
                        effectiveFallback.z + Math.sin(angle) * r,
                        effectiveFallback.y,
                        { constrainHeight: false },
                    );
                    if (candidate && this.isPositionInPlayableBounds(candidate, effectiveFallback)) {
                        this.applyRecoveryPosition(candidate);
                        return { recovered: true, source: "world-spawn-ring" };
                    }
                }
            }
            // Ultimate hard fallback: place at the area's entrance spawn itself.
            const terrain = this.sampleTerrain(effectiveFallback.x, effectiveFallback.z, effectiveFallback.y ?? 0);
            const hardPos = new BABYLON.Vector3(
                effectiveFallback.x,
                terrain && Number.isFinite(terrain.height) ? terrain.height : (effectiveFallback.y ?? 0),
                effectiveFallback.z,
            );
            this.applyRecoveryPosition(hardPos);
            return { recovered: true, source: "world-spawn-fallback" };
        }

        return { recovered: false, source: "none" };
    }

    advanceVertical(deltaSeconds) {
        if (this.noClip || !this.airborne) return null;
        const dt = Math.max(0, Math.min(0.05, deltaSeconds));
        if (dt <= 0) return null;
        const previousY = this.collider.position.y;
        this.verticalVelocity = Math.max(
            this.options.terminalFallSpeed,
            this.verticalVelocity + this.options.gravity * dt,
        );
        const nextY = previousY + this.verticalVelocity * dt;
        const landing = this.sampleTerrain(
            this.collider.position.x,
            this.collider.position.z,
            previousY,
        );
        if (
            landing
            && landing.height <= previousY + this.options.maxStepUp
            && landing.height >= nextY - this.options.stepClearance
            && terrainTransitionAllowed(landing.height, landing, {
                ...this.options,
                maxStepUp: Number.POSITIVE_INFINITY,
                maxDrop: Number.POSITIVE_INFINITY,
            })
        ) {
            this.collider.position.y = landing.height;
            this.verticalVelocity = 0;
            this.airborne = false;
            this.actorRoot.position.copyFrom(this.collider.position);
            return landing;
        }
        this.collider.position.y = nextY;
        this.actorRoot.position.copyFrom(this.collider.position);
        return null;
    }

    moveHorizontal(displacement) {
        if (displacement.lengthSquared() <= 1e-12) {
            return this.sampleTerrain(
                this.collider.position.x,
                this.collider.position.z,
            );
        }
        if (this.noClip) {
            this.collider.position.addInPlace(displacement);
            const terrain = this.sampleTerrain(
                this.collider.position.x,
                this.collider.position.z,
            );
            // Free flight must preserve altitude instead of following terrain.
            this.airborne = false;
            this.verticalVelocity = 0;
            return terrain;
        }
        const previous = this.collider.position.clone();
        // The controller collider is intentionally invisible, so Babylon does
        // not necessarily refresh its world matrix during active-mesh
        // evaluation. Keep collision queries anchored to the current authored
        // position after spawns, warps, and terrain snaps.
        this.collider.computeWorldMatrix(true);
        const candidatesBefore = this.collisionCandidates(previous, previous.add(displacement));
        const boundaryTrap = this.worldSpawn
            ? findNativeBoundaryTrap(candidatesBefore, previous, this.worldSpawn)
            : null;
        let collisionDisplacement;
        if (boundaryTrap) {
            const startDistSq = (previous.x - this.worldSpawn.x) ** 2
                + (previous.z - this.worldSpawn.z) ** 2;
            const endDistSq = (previous.x + displacement.x - this.worldSpawn.x) ** 2
                + (previous.z + displacement.z - this.worldSpawn.z) ** 2;
            if (boundaryTrap.kind === "inside-obstacle" || endDistSq < startDistSq) {
                collisionDisplacement = displacement.clone();
            }
        }
        if (!collisionDisplacement) {
            this.moveColliderWithCollisions(displacement);
            collisionDisplacement = constrainCollisionDisplacement(
                this.collider.position.subtract(previous),
                displacement,
            );
            if (!nativeCollisionDisplacementAllowed(
                this.collisionCandidates(previous, previous.add(collisionDisplacement)),
                previous,
                collisionDisplacement,
                this.options.playerRadius,
                1e-4,
                { referenceSafePoint: this.worldSpawn },
            )) {
                collisionDisplacement.setAll(0);
            }
        }
        this.collider.position.copyFrom(
            previous.add(collisionDisplacement),
        );
        const requestedDistance = Math.hypot(
            displacement.x,
            displacement.z,
        );
        const collisionDistance = Math.hypot(
            collisionDisplacement.x,
            collisionDisplacement.z,
        );
        let escapedPenetration = false;
        if (
            requestedDistance - collisionDistance
            > this.options.stepProgressEpsilon
        ) {
            escapedPenetration = nativeCollisionEscapeAllowed(
                this.collisionCandidates(previous, previous.add(displacement)),
                previous,
                displacement,
                this.options.playerRadius,
            );
            if (escapedPenetration) {
                collisionDisplacement = displacement.clone();
                this.collider.position.copyFrom(previous.add(displacement));
                this.collider.computeWorldMatrix(true);
            }
        }
        const collidedPosition = this.collider.position.clone();
        if (
            !escapedPenetration
            && requestedDistance - collisionDistance
                > this.options.stepProgressEpsilon
        ) {
            const steppedTerrain = this.tryStepUp(previous, displacement);
            if (steppedTerrain) return steppedTerrain;
            this.collider.position.copyFrom(collidedPosition);
        }
        const terrain = this.sampleTerrain(
            this.collider.position.x,
            this.collider.position.z,
            previous.y,
        );
        if (
            !terrain
            || (
                Number.isFinite(terrain.height)
                && terrain.height < previous.y - this.options.maxDrop
            )
        ) {
            this.collider.position.y = previous.y;
            this.airborne = true;
            return null;
        }
        if (!terrainTransitionAllowed(previous.y, terrain, this.options)) {
            this.collider.position.copyFrom(previous);
            return this.sampleTerrain(previous.x, previous.z, previous.y);
        }
        this.collider.position.y = terrain.height;
        this.airborne = false;
        this.verticalVelocity = 0;
        return terrain;
    }

    tryStepUp(previous, displacement) {
        const targetX = previous.x + displacement.x;
        const targetZ = previous.z + displacement.z;
        const stepSurface = this.sampleStepSurface(
            targetX,
            targetZ,
            previous.y,
        );
        if (!terrainTransitionAllowed(previous.y, stepSurface, {
            ...this.options,
            maxDrop: this.options.stepProgressEpsilon,
        })) {
            this.collider.position.copyFrom(previous);
            return null;
        }
        const stepHeight = stepSurface.height - previous.y;
        if (stepHeight <= this.options.stepProgressEpsilon) {
            this.collider.position.copyFrom(previous);
            return null;
        }

        this.collider.position.copyFrom(previous);
        this.collider.position.y = stepSurface.height
            + this.options.stepClearance;
        this.moveColliderWithCollisions(displacement);
        const steppedDisplacement = constrainCollisionDisplacement(
            this.collider.position.subtract(
                new BABYLON.Vector3(
                    previous.x,
                    this.collider.position.y,
                    previous.z,
                ),
            ),
            displacement,
        );
        const steppedDistance = Math.hypot(
            steppedDisplacement.x,
            steppedDisplacement.z,
        );
        if (
            steppedDistance
            <= this.options.stepProgressEpsilon
        ) {
            this.collider.position.copyFrom(previous);
            return null;
        }

        this.collider.position.x = previous.x + steppedDisplacement.x;
        this.collider.position.z = previous.z + steppedDisplacement.z;
        const landing = this.sampleStepSurface(
            this.collider.position.x,
            this.collider.position.z,
            previous.y,
        );
        if (!terrainTransitionAllowed(previous.y, landing, this.options)) {
            this.collider.position.copyFrom(previous);
            return null;
        }
        this.collider.position.y = landing.height;
        this.airborne = false;
        this.verticalVelocity = 0;
        return landing;
    }

    resolveCameraPosition(target, desired) {
        const cache = this._cameraBlockerCache;
        const now = performance.now();
        if (
            cache
            && (now - cache.timestamp) < 120
            && Math.abs(target.x - cache.tx) < 1e-4
            && Math.abs(target.y - cache.ty) < 1e-4
            && Math.abs(target.z - cache.tz) < 1e-4
            && Math.abs(desired.x - cache.dx) < 1e-4
            && Math.abs(desired.y - cache.dy) < 1e-4
            && Math.abs(desired.z - cache.dz) < 1e-4
        ) {
            this.cameraResolvedDistance = cache.distance;
            return cache.position.clone();
        }
        const resolved = resolveThirdPersonCameraPosition({
            scene: this.scene,
            pickWithRay: (ray, predicate) => this.pickWithRay(ray, predicate),
            blockerPredicate: this.cameraBlockerPredicate,
            options: this.options,
            target,
            desired,
        });
        this.cameraResolvedDistance = resolved.distance;
        this._cameraBlockerCache = {
            timestamp: now,
            tx: target.x,
            ty: target.y,
            tz: target.z,
            dx: desired.x,
            dy: desired.y,
            dz: desired.z,
            distance: resolved.distance,
            position: resolved.position.clone(),
        };
        return resolved.position;
    }

    updateCamera(deltaSeconds, combatFraming = null) {
        this.updateVignetteCameraDetour(deltaSeconds);
        updateControllerCamera(this, deltaSeconds, combatFraming);
    }

    update(deltaSeconds, {
        lockMovement = false,
        updateCamera = true,
        movementTargetYaw = null,
        actorFacingYaw = null,
        directionalDash = false,
        targetRelativeBackwardMultiplier = 1,
        inputSnapshot = null,
    } = {}) {
        const totalDt = Math.max(0, Math.min(0.25, deltaSeconds));
        if (totalDt > 0.05) {
            const substeps = Math.ceil(totalDt / 0.05);
            const stepDt = totalDt / substeps;
            let lastResult = null;
            for (let i = 0; i < substeps; i++) {
                lastResult = this.update(stepDt, {
                    lockMovement,
                    updateCamera: updateCamera && i === substeps - 1,
                    movementTargetYaw,
                    actorFacingYaw,
                    directionalDash,
                    targetRelativeBackwardMultiplier,
                    inputSnapshot,
                });
            }
            return lastResult;
        }
        const dt = totalDt;
        if (this.approach) {
            if (lockMovement) this.cancelApproach(new Error("The player is busy."));
            else return this.updateApproach(dt, updateCamera);
        }
        const movementLocked = this.movementLocked || Boolean(lockMovement);
        const targetRelative = (
            Number.isFinite(movementTargetYaw)
        );
        if (targetRelative && this.firstPerson && !movementLocked) {
            this.cameraYaw = movementTargetYaw + Math.PI;
        }
        const keyboardTurn = movementLocked ? 0 : inputSnapshot
            ? inputSnapshot.value("turn")
            : firstPersonTurnInput(this.keys);
        const resolvedMovementInput = inputSnapshot && !movementLocked
            ? normalizedTouchInput(
                inputSnapshot.value("moveX") + (targetRelative ? keyboardTurn : 0),
                inputSnapshot.value("moveY"),
                0,
            )
            : null;
        const touchActive = (
            !movementLocked
            && (resolvedMovementInput || this.touchInput).magnitude > 0
        );
        const movementInput = resolvedMovementInput || this.touchInput;
        const movementKeys = inputSnapshot
            ? new Set()
            : new Set(movementKeysForController(
                this.keys,
                this.autoRun,
                movementLocked,
            ));
        const keyboardForward = inputSnapshot
            ? movementInput.y > this.options.touchDeadZone
            : keyboardForwardActive(movementKeys);
        const touchStickActive = (
            !movementLocked
            && this.touchInput.magnitude > 0
        );
        const backpedaling = (
            !keyboardForward
            && (
                (
                    touchActive
                    && (!touchStickActive || this.firstPerson)
                    && movementInput.y < -this.options.touchDeadZone
                )
                || (
                    !touchActive
                    && keyboardBackwardActive(movementKeys)
                )
            )
        );
        // Keyboard A/D turns during exploration; analog sticks remain directional.
        if (!targetRelative && (this.firstPerson || keyboardTurn !== 0)) {
            const turnInput = Math.max(
                -1,
                Math.min(
                    1,
                    keyboardTurn
                        + (this.firstPerson && touchActive ? movementInput.x : 0),
                ),
            );
            const turnSpeed = keyboardForward
                ? this.options.firstPersonKeyboardTurnSpeed
                : this.options.stationaryKeyboardTurnSpeed;
            this.cameraYaw += turnInput
                * turnSpeed
                * dt;
            if (!movementLocked) this.alignActorToFirstPersonView();
        }
        if (!inputSnapshot && !targetRelative) {
            for (const key of ["KeyA", "KeyD", "ArrowLeft", "ArrowRight"]) {
                movementKeys.delete(key);
            }
        }
        let movement = targetRelative
            ? targetRelativeMovement(movementKeys, movementTargetYaw)
            : this.firstPerson
                ? firstPersonMovement(movementKeys, this.cameraYaw)
                : cameraRelativeMovement(movementKeys, this.cameraYaw);
        if (touchActive) {
            let touchMovement;
            if (this.firstPerson && !targetRelative) {
                const forwardAngle = this.cameraYaw + Math.PI;
                touchMovement = new BABYLON.Vector3(
                    Math.sin(forwardAngle) * Math.sign(movementInput.y),
                    0,
                    Math.cos(forwardAngle) * Math.sign(movementInput.y),
                );
            } else {
                const forwardAngle = targetRelative
                    ? movementTargetYaw
                    : this.cameraYaw + Math.PI;
                const forward = new BABYLON.Vector3(
                    Math.sin(forwardAngle),
                    0,
                    Math.cos(forwardAngle),
                );
                const right = new BABYLON.Vector3(
                    Math.sin(forwardAngle + Math.PI / 2),
                    0,
                    Math.cos(forwardAngle + Math.PI / 2),
                );
                touchMovement = forward.scale(movementInput.y)
                    .add(right.scale(movementInput.x));
                if (touchMovement.lengthSquared() > 0) {
                    touchMovement.normalize();
                }
            }
            movement = movement.add(touchMovement);
            if (movement.lengthSquared() > 1) movement.normalize();
        }
        const moving = movement.lengthSquared() > 1e-10;
        const combatDirection = targetRelative
            ? targetRelativeMovementDirection(
                movementKeys,
                touchActive ? movementInput : null,
            )
            : null;
        const dashHeld = inputSnapshot
            ? inputSnapshot.held("run")
            : (
                this.keys.has("ShiftLeft")
                || this.keys.has("ShiftRight")
            );
        const resolvedContinuousRun = inputSnapshot
            ? this.options.toggleRun
                && inputSnapshot.held("runModifier")
                ? !this.runToggled
                : (
                    inputSnapshot.held("run")
                    || (
                        this.options.toggleRun
                        && this.runToggled
                        && keyboardForward
                    )
                )
            : this.touchRunning;
        const running = this.options.runEnabled !== false
            && moving && (
            directionalDash
                ? (
                    (touchActive && (
                        inputSnapshot ? dashHeld : this.touchRunning
                    ))
                    || (!touchActive && dashHeld)
                )
                : !backpedaling && (
                    (touchActive && resolvedContinuousRun)
                    || (
                        !touchActive && keyboardForward
                        && (
                            this.options.toggleRun
                                ? this.runToggled
                                : dashHeld
                        )
                    )
                )
        );
        const baseSpeed = controllerMovementSpeed(
            running,
            touchActive,
            movementKeys,
            this.options,
        );
        const speed = baseSpeed * (
            combatDirection === "backward"
                ? Math.max(0, targetRelativeBackwardMultiplier)
                : 1
        );
        let terrain = null;
        if (moving) {
            terrain = this.moveHorizontal(movement.scale(speed * dt));
            const targetYaw = Number.isFinite(actorFacingYaw)
                ? actorFacingYaw
                : actorYawForMovement(
                    movement,
                    this.cameraYaw,
                    this.firstPerson,
                    backpedaling,
                    backpedaling ? firstPersonTurnInput(movementKeys) : 0,
                    this.options.backpedalTurnAngle,
                );
            if (Number.isFinite(actorFacingYaw)) {
                this.actorRoot.rotation.y = targetYaw;
            } else {
                this.actorRoot.rotation.y += shortestAngleDelta(
                    this.actorRoot.rotation.y,
                    targetYaw,
                ) * exponentialResponse(this.options.turnResponse, dt);
            }
        } else if (!this.noClip) {
            terrain = this.snapToTerrain();
        }
        if (this.noClip && !movementLocked) {
            const verticalInput = Number(this.keys.has("KeyE"))
                - Number(this.keys.has("KeyC"));
            const multiplier = Number.isFinite(this.options.runSpeedMultiplier)
                ? Math.max(0, this.options.runSpeedMultiplier) : 1;
            this.collider.position.y += verticalInput * this.options.walkSpeed * multiplier * dt;
        }
        const landing = this.advanceVertical(dt);
        if (landing) terrain = landing;
        this.actorRoot.position.copyFrom(this.collider.position);
        this.recordSafePosition(dt);
        const cameraFollowing = moving
            && !targetRelative
            && !this.firstPerson
            && !this.rightMouseDown
            && !this.gamepadLookActive
            && this.touchLookPointerId === null
            && !this.pointerLocked;
        if (cameraFollowing) {
            this.cameraYaw = trailCameraYaw(
                this.cameraYaw,
                this.actorRoot.rotation.y,
                this.options.cameraTrailSpeed,
                dt,
            );
        }
        if (updateCamera) this.updateCamera(dt);
        const actorYawChanged = actorTurningSince(
            this.lastActorYaw,
            this.actorRoot.rotation.y,
            this.firstPerson || (!targetRelative && keyboardTurn !== 0),
        );
        if (actorYawChanged) {
            this.stationaryTurnDirection = Math.sign(shortestAngleDelta(
                this.lastActorYaw,
                this.actorRoot.rotation.y,
            ));
            this.stationaryTurnRemainingSeconds = (
                this.options.stationaryTurnHoldSeconds
            );
        } else {
            this.stationaryTurnRemainingSeconds = Math.max(
                0,
                this.stationaryTurnRemainingSeconds - dt,
            );
        }
        this.lastActorYaw = this.actorRoot.rotation.y;
        const turning = (this.firstPerson || !moving)
            && this.stationaryTurnRemainingSeconds > 0;
        return {
            moving,
            backpedaling,
            turning,
            turnDirection: turning ? this.stationaryTurnDirection : 0,
            running,
            speed: moving ? speed : 0,
            movement,
            terrain,
            pointerLocked: this.pointerLocked,
            cameraFollowing,
            cameraDistance: this.cameraDistance,
            cameraResolvedDistance: this.cameraResolvedDistance,
            firstPerson: this.firstPerson,
            noClip: this.noClip,
            runToggled: this.runToggled,
            autoRun: this.autoRun,
            movementLocked,
            combatDirection,
        };
    }

    approachTo(position, yaw, { signal } = {}) {
        if (![position?.x, position?.y, position?.z, yaw].every(Number.isFinite)) {
            return Promise.reject(new Error("Invalid interaction position."));
        }
        if (signal?.aborted) return Promise.reject(signal.reason);
        this.cancelApproach();
        return new Promise((resolve, reject) => {
            const onAbort = () => this.cancelApproach(signal.reason);
            this.approach = {
                position: position.clone(), yaw, resolve, reject,
                elapsed: 0, stalled: 0,
                cleanup: () => signal?.removeEventListener("abort", onAbort),
            };
            signal?.addEventListener("abort", onAbort, { once: true });
        });
    }

    cancelApproach(error = new DOMException("Interaction cancelled", "AbortError")) {
        const approach = this.approach;
        if (!approach) return;
        this.approach = null;
        approach.cleanup();
        approach.reject(error);
    }

    updateApproach(dt, updateCamera) {
        const approach = this.approach;
        const delta = approach.position.subtract(this.collider.position);
        delta.y = 0;
        const distance = delta.length();
        const arriving = distance <= 0.01;
        const yaw = arriving ? approach.yaw : Math.atan2(delta.x, delta.z);
        const turn = shortestAngleDelta(this.actorRoot.rotation.y, yaw);
        const yawStep = Math.sign(turn) * Math.min(Math.abs(turn), Math.PI * dt);
        this.actorRoot.rotation.y += yawStep;
        const speed = this.options.walkSpeed;
        const walking = !arriving && Math.abs(turn) < Math.PI / 6;
        const before = this.collider.position.clone();
        // Reuse ordinary terrain, step and wall collision checks. Never snap
        // through an obstruction to complete an interaction.
        const terrain = walking
            ? this.moveHorizontal(delta.scale(Math.min(distance, speed * dt) / distance))
            : this.snapToTerrain();
        this.advanceVertical(dt);
        this.actorRoot.position.copyFrom(this.collider.position);
        const travelled = Math.hypot(before.x - this.collider.position.x, before.z - this.collider.position.z);
        approach.elapsed += dt;
        approach.stalled = walking && travelled < speed * dt * 0.1
            ? approach.stalled + dt : 0;
        const finished = arriving && Math.abs(turn) <= Math.PI * dt
            && Math.abs(this.collider.position.y - approach.position.y) < this.options.maxStepUp;
        if (finished) {
            this.actorRoot.rotation.y = approach.yaw;
            this.approach = null;
            approach.cleanup();
            approach.resolve();
        } else if (approach.stalled > 1 || approach.elapsed > 12) {
            this.cancelApproach(new Error("Couldn't reach the interaction point. Move closer and try again."));
        }
        if (this.firstPerson) this.cameraYaw = this.actorRoot.rotation.y + Math.PI;
        this.lastActorYaw = this.actorRoot.rotation.y;
        this.stationaryTurnRemainingSeconds = 0;
        this.recordSafePosition(dt);
        if (updateCamera) this.updateCamera(dt);
        return {
            moving: travelled > 1e-6, running: false, backpedaling: false,
            turning: !walking && Math.abs(yawStep) > 1e-6,
            turnDirection: Math.sign(yawStep), speed: walking ? speed : 0,
            movement: walking ? delta.normalize() : BABYLON.Vector3.Zero(), terrain,
            movementLocked: true, cameraFollowing: false,
            firstPerson: this.firstPerson, noClip: this.noClip,
            pointerLocked: this.pointerLocked, runToggled: this.runToggled, autoRun: false,
        };
    }

    setMovementLocked(locked) {
        this.manualMovementLocked = Boolean(locked);
        return this.refreshMovementLock();
    }

    acquireMovementLock() {
        const owner = {};
        this.movementLockOwners.add(owner);
        this.refreshMovementLock();
        return () => {
            if (!this.movementLockOwners.delete(owner)) return false;
            this.refreshMovementLock();
            return true;
        };
    }

    refreshMovementLock() {
        // Scoped work must not snapshot another owner's derived boolean and
        // later restore it. Releasing a token only removes that token; manual
        // gameplay locks and newer owners remain independently effective.
        this.movementLocked = this.manualMovementLocked || this.movementLockOwners.size > 0;
        if (this.movementLocked) {
            this.autoRun = false;
            this.keys.clear();
            this.clearTouchMovement();
        }
        return this.movementLocked;
    }

    setTouchMovement(x, y, { running = null } = {}) {
        this.touchInput = normalizedTouchInput(
            x,
            y,
            this.options.touchDeadZone,
        );
        if (typeof running === "boolean") {
            this.touchRunning = running;
        } else if (
            this.touchInput.magnitude >= this.options.touchRunThreshold
        ) {
            this.touchRunning = true;
        } else if (
            this.touchInput.magnitude
            <= this.options.touchRunReleaseThreshold
        ) {
            this.touchRunning = false;
        }
        if (this.touchInput.y < -this.options.touchDeadZone) {
            this.autoRun = false;
        }
        return { ...this.touchInput, running: this.touchRunning };
    }

    clearTouchMovement() {
        this.touchInput = { x: 0, y: 0, magnitude: 0 };
        this.touchRunning = false;
    }

    setGamepadLookActive(active) {
        this.gamepadLookActive = Boolean(active);
    }

    captureTravelState() {
        return {
            runToggled: this.runToggled,
            autoRun: this.autoRun,
            noClip: this.noClip,
            firstPerson: this.firstPerson,
            cameraDistance: this.cameraDistance,
            thirdPersonCameraDistance: this.thirdPersonCameraDistance,
            cameraPitch: this.cameraPitch,
        };
    }

    restoreTravelState(snapshot) {
        if (!snapshot) return;
        const minimum = this.options.cameraMinDistance;
        const maximum = this.options.cameraMaxDistance;
        const clampDistance = (value, fallback) => Math.max(
            minimum,
            Math.min(maximum, Number.isFinite(value) ? value : fallback),
        );
        this.runToggled = snapshot.runToggled === true;
        this.autoRun = snapshot.autoRun === true;
        this.setNoClip(snapshot.noClip === true);
        this.thirdPersonCameraDistance = clampDistance(
            snapshot.thirdPersonCameraDistance,
            this.options.cameraDistance,
        );
        this.firstPerson = (
            snapshot.firstPerson === true
            && this.options.firstPersonEnabled
        );
        this.cameraDistance = this.firstPerson
            ? minimum
            : clampDistance(
                snapshot.cameraDistance,
                this.thirdPersonCameraDistance,
            );
        this.cameraPitch = Math.max(
            this.effectiveMinPitch(),
            Math.min(
                this.options.cameraMaxPitch,
                Number.isFinite(snapshot.cameraPitch)
                    ? snapshot.cameraPitch
                    : this.options.cameraPitch,
            ),
        );
        this.updateCamera(1);
    }

    setNoClip(enabled) {
        this.noClip = this.options.noClipEnabled !== false
            && Boolean(enabled);
        this.collider.checkCollisions = !this.noClip;
        if (this.noClip) {
            this.airborne = false;
            this.verticalVelocity = 0;
        }
        return this.noClip;
    }

    setFirstPerson(enabled, {
        resetThirdPersonView =
            this.options.resetThirdPersonViewOnFirstPersonExit,
    } = {}) {
        if (!this._applyingVignetteDetour) {
            this.vignetteCameraDetour = null;
        }
        const wasFirstPerson = this.firstPerson;
        const firstPerson = Boolean(enabled) && this.options.firstPersonEnabled;
        if (firstPerson) {
            if (!this.firstPerson) {
                this.thirdPersonCameraDistance = this.cameraDistance;
            }
            this.cameraDistance = this.options.cameraMinDistance;
        } else if (this.firstPerson) {
            this.cameraDistance = Math.max(
                this.options.cameraMinDistance,
                Math.min(
                    this.options.cameraMaxDistance,
                    this.thirdPersonCameraDistance,
                ),
            );
            if (resetThirdPersonView) {
                this.cameraYaw = this.actorRoot.rotation.y + Math.PI;
                this.cameraPitch = this.options.cameraPitch;
            } else {
                this.cameraPitch = Math.max(
                    this.options.cameraMinPitch,
                    Math.min(this.options.cameraMaxPitch, this.cameraPitch),
                );
            }
        }
        this.firstPerson = firstPerson;
        if (firstPerson && !this.movementLocked) {
            this.alignActorToFirstPersonView();
        }
        this.updateCamera(1);
        if (wasFirstPerson !== firstPerson) {
            this.options.onFirstPersonChanged?.(firstPerson, wasFirstPerson);
        }
        return this.firstPerson;
    }

    /**
     * Temporarily zooms out from first-person to third-person for a short
     * character vignette, returning a one-shot release callback that smoothly
     * zooms back into first-person once all overlapping leases end.
     * Returns a no-op callback if the player is already in third-person.
     */
    acquireThirdPersonVignetteView({
        durationSeconds = 0.24,
        thirdPersonDistance = null,
    } = {}) {
        if (this.disposed) return () => {};
        const duration = Math.max(0.05, Number(durationSeconds) || 0.24);
        const makeRelease = () => {
            let released = false;
            return () => {
                if (released) return;
                released = true;
                const activeDetour = this.vignetteCameraDetour;
                if (this.disposed || !activeDetour) return;
                activeDetour.activeCount = Math.max(0, activeDetour.activeCount - 1);
                if (activeDetour.activeCount > 0) return;
                if (this.firstPerson) {
                    this.vignetteCameraDetour = null;
                    return;
                }
                activeDetour.phase = "zoomIn";
                activeDetour.elapsed = 0;
                activeDetour.duration = duration;
                activeDetour.startDistance = this.cameraDistance;
                activeDetour.targetDistance = 0.35;
            };
        };

        if (this.vignetteCameraDetour) {
            const detour = this.vignetteCameraDetour;
            detour.activeCount += 1;
            if (detour.phase === "zoomIn") {
                detour.phase = "zoomOut";
                detour.elapsed = 0;
                detour.duration = duration;
                detour.startDistance = this.cameraDistance;
                detour.targetDistance = detour.zoomOutTargetDistance;
            }
            return makeRelease();
        }

        if (!this.firstPerson) return () => {};

        const savedThirdPersonDistance = Math.max(
            this.options.cameraMinDistance,
            Math.min(
                this.options.cameraMaxDistance,
                this.thirdPersonCameraDistance,
            ),
        );
        const zoomOutTargetDistance = Number.isFinite(thirdPersonDistance)
            ? Math.max(
                this.options.cameraMinDistance,
                Math.min(this.options.cameraMaxDistance, thirdPersonDistance),
            )
            : Math.max(
                Math.min(2.4, this.options.cameraMaxDistance),
                savedThirdPersonDistance,
            );
        const savedFirstPersonPitch = this.cameraPitch;

        this.firstPerson = false;
        this.cameraPitch = Math.max(
            this.options.cameraMinPitch,
            Math.min(this.options.cameraMaxPitch, this.cameraPitch),
        );
        this.cameraDistance = 0.35;
        this.vignetteCameraDetour = {
            activeCount: 1,
            savedThirdPersonDistance,
            savedFirstPersonPitch,
            zoomOutTargetDistance,
            phase: "zoomOut",
            elapsed: 0,
            duration,
            startDistance: 0.35,
            targetDistance: zoomOutTargetDistance,
        };
        this.options.onFirstPersonChanged?.(false, true);
        updateControllerCamera(this, 0);
        return makeRelease();
    }

    updateVignetteCameraDetour(deltaSeconds) {
        const detour = this.vignetteCameraDetour;
        if (!detour || this.firstPerson) {
            if (detour && this.firstPerson) this.vignetteCameraDetour = null;
            return;
        }
        if (detour.phase === "hold") return;
        detour.elapsed += Math.max(0, Number(deltaSeconds) || 0);
        const t = detour.duration > 0
            ? Math.min(1, detour.elapsed / detour.duration)
            : 1;
        if (detour.phase === "zoomOut") {
            const eased = 1 - Math.pow(1 - t, 3);
            this.cameraDistance = detour.startDistance
                + (detour.targetDistance - detour.startDistance) * eased;
            if (t >= 1) {
                this.cameraDistance = detour.targetDistance;
                detour.phase = "hold";
            }
            return;
        }
        if (detour.phase === "zoomIn") {
            const eased = t < 0.5
                ? 2 * t * t
                : 1 - Math.pow(-2 * t + 2, 2) / 2;
            this.cameraDistance = detour.startDistance
                + (detour.targetDistance - detour.startDistance) * eased;
            if (t >= 1) {
                this.vignetteCameraDetour = null;
                this._applyingVignetteDetour = true;
                try {
                    this.cameraPitch = Math.max(
                        this.options.cameraMinPitch,
                        Math.min(
                            this.options.cameraMaxPitch,
                            detour.savedFirstPersonPitch,
                        ),
                    );
                    this.setFirstPerson(true);
                    this.thirdPersonCameraDistance = detour.savedThirdPersonDistance;
                    this.cameraPitch = Math.max(
                        this.effectiveMinPitch(),
                        Math.min(
                            this.options.cameraMaxPitch,
                            detour.savedFirstPersonPitch,
                        ),
                    );
                    updateControllerCamera(this, 1);
                } finally {
                    this._applyingVignetteDetour = false;
                }
            }
        }
    }

    toggleRun() {
        if (this.options.runEnabled === false) return this.runToggled;
        this.runToggled = !this.runToggled;
        this.options.onRunToggleChanged?.(this.runToggled);
        return this.runToggled;
    }

    alignActorToFirstPersonView() {
        this.actorRoot.rotation.y = this.cameraYaw + Math.PI;
        return this.actorRoot.rotation.y;
    }

    reset(
        position = BABYLON.Vector3.Zero(),
        yaw = 0,
        { snapToTerrain = true } = {},
    ) {
        this._cameraBlockerCache = null;
        this.cancelApproach();
        this.runToggled = false;
        this.autoRun = false;
        this.gamepadLookActive = false;
        this.clearTouchMovement();
        this.safePositionHistory = [];
        this.safePositionSampleSeconds = 0;
        this.lastRecoveryRequestAt = null;
        this.collider.position.copyFrom(position);
        this.airborne = false;
        this.verticalVelocity = 0;
        this.actorRoot.position.copyFrom(position);
        // Native cutscenes can leave a quaternion on the shared actor root.
        // Babylon gives it precedence over Euler yaw, which gameplay updates.
        this.actorRoot.rotationQuaternion = null;
        this.actorRoot.rotation.set(0, yaw, 0);
        this.lastActorYaw = yaw;
        this.stationaryTurnRemainingSeconds = 0;
        this.stationaryTurnDirection = 0;
        this.cameraYaw = yaw + Math.PI;
        this.cameraPitch = this.options.cameraPitch;
        this.cameraDistance = this.options.cameraDistance;
        this.thirdPersonCameraDistance = this.cameraDistance;
        this.firstPerson = false;
        this.vignetteCameraDetour = null;
        this.cameraTarget = position.add(
            new BABYLON.Vector3(0, this.options.cameraTargetHeight, 0),
        );
        if (snapToTerrain) this.snapToTerrain(true);
        this.recordSafePosition(0, true);
        this.updateCamera(1);
    }

    requestPointerLock() {
        this.scene.getEngine().getRenderingCanvas()?.requestPointerLock?.();
    }

    dispose() {
        if (this.disposed) return;
        this.cancelApproach();
        this.vignetteCameraDetour = null;
        this.disposed = true;
        for (const remove of this.listeners.splice(0)) remove();
        this.keys.clear();
        this.clearTouchMovement();
        this.touchLookPointerId = null;
        this.touchPointers.clear();
        this.touchPinchDistance = null;
        this.touchPinchAccumulator = 0;
        this.collider.dispose();
        this.combatProbeCollider?.dispose?.();
        this.combatProbeCollider = null;
        if (document.pointerLockElement) document.exitPointerLock?.();
    }
}
