// Tree-shakeable Babylon.js 9.18.0 barrel for New Yokosuka.
// Re-exports only the @babylonjs/core submodules actually used across src/ and play/,
// plus required runtime side-effect components, excluding unused heavy modules
// (GaussianSplatting, FlowGraph, OpenPBR, SubSurfaceScattering, VolumetricLighting, XR/VR).

// Side-effect scene/engine components & loaders required at runtime
import "@babylonjs/core/Animations/animatable.js";
import "@babylonjs/core/Audio/audioSceneComponent.js";
import "@babylonjs/core/Collisions/collisionCoordinator.js";
import "@babylonjs/core/Culling/Octrees/octreeSceneComponent.js";
import "@babylonjs/core/Engines/Extensions/engine.dynamicTexture.js";
import "@babylonjs/core/Engines/Extensions/engine.videoTexture.js";
import "@babylonjs/core/Layers/effectLayerSceneComponent.js";
import "@babylonjs/core/Lights/Clustered/clusteredLightingSceneComponent.js";
import "@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent.js";
import "@babylonjs/core/Materials/Textures/Loaders/ddsTextureLoader.js";
import "@babylonjs/core/Materials/Textures/Loaders/envTextureLoader.js";
import "@babylonjs/core/Materials/Textures/Loaders/ktxTextureLoader.js";
import "@babylonjs/core/Meshes/thinInstanceMesh.js";
import "@babylonjs/core/Particles/particleSystemComponent.js";
import "@babylonjs/core/Physics/v2/physicsEngineComponent.js";
import "@babylonjs/core/PostProcesses/RenderPipeline/postProcessRenderPipelineManagerSceneComponent.js";
import "@babylonjs/core/Rendering/boundingBoxRenderer.js";
import "@babylonjs/core/Rendering/depthRendererSceneComponent.js";

// Core Engine & Scene
export { AbstractEngine } from "@babylonjs/core/Engines/abstractEngine.js";
export { Constants } from "@babylonjs/core/Engines/constants.js";
export { Engine } from "@babylonjs/core/Engines/engine.js";
export { Scene } from "@babylonjs/core/scene.js";

// Maths
export { Axis } from "@babylonjs/core/Maths/math.axis.js";
export { Color3, Color4 } from "@babylonjs/core/Maths/math.color.js";
export { Frustum } from "@babylonjs/core/Maths/math.frustum.js";
export { Angle } from "@babylonjs/core/Maths/math.path.js";
export { Plane } from "@babylonjs/core/Maths/math.plane.js";
export { Scalar } from "@babylonjs/core/Maths/math.scalar.js";
export { Matrix, Quaternion, Vector2, Vector3 } from "@babylonjs/core/Maths/math.vector.js";
export { Viewport } from "@babylonjs/core/Maths/math.viewport.js";

// Meshes, Geometry & Buffers
export { VertexBuffer } from "@babylonjs/core/Buffers/buffer.js";
export { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh.js";
export { Geometry } from "@babylonjs/core/Meshes/geometry.js";
export { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh.js";
export { Mesh } from "@babylonjs/core/Meshes/mesh.js";
export { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData.js";
export { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder.js";
export { SubMesh } from "@babylonjs/core/Meshes/subMesh.js";
export { TransformNode } from "@babylonjs/core/Meshes/transformNode.js";

// Bones & Skeletons
export { Bone } from "@babylonjs/core/Bones/bone.js";
export { Skeleton } from "@babylonjs/core/Bones/skeleton.js";

// Cameras
export { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera.js";
export { Camera } from "@babylonjs/core/Cameras/camera.js";
export { FreeCamera } from "@babylonjs/core/Cameras/freeCamera.js";
export { UniversalCamera } from "@babylonjs/core/Cameras/universalCamera.js";

// Lights & Shadows
export { DirectionalLight } from "@babylonjs/core/Lights/directionalLight.js";
export { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight.js";
export { PointLight } from "@babylonjs/core/Lights/pointLight.js";
export { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator.js";
export { SpotLight } from "@babylonjs/core/Lights/spotLight.js";

// Materials & Shaders
export { BindClipPlane } from "@babylonjs/core/Materials/clipPlaneMaterialHelper.js";
export { ColorCurves } from "@babylonjs/core/Materials/colorCurves.js";
export { Effect } from "@babylonjs/core/Materials/effect.js";
export { EffectFallbacks } from "@babylonjs/core/Materials/effectFallbacks.js";
export { ImageProcessingConfiguration } from "@babylonjs/core/Materials/imageProcessingConfiguration.js";
export { Material } from "@babylonjs/core/Materials/material.js";
export { MaterialDefines } from "@babylonjs/core/Materials/materialDefines.js";
export { MaterialHelper } from "@babylonjs/core/Materials/materialHelper.js";
export { MaterialPluginBase } from "@babylonjs/core/Materials/materialPluginBase.js";
export { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial.js";
export { PushMaterial } from "@babylonjs/core/Materials/pushMaterial.js";
export { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial.js";
export { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial.js";

// Textures & Probes
export { BaseTexture } from "@babylonjs/core/Materials/Textures/baseTexture.js";
export { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture.js";
export { EquiRectangularCubeTexture } from "@babylonjs/core/Materials/Textures/equiRectangularCubeTexture.js";
export { MirrorTexture } from "@babylonjs/core/Materials/Textures/mirrorTexture.js";
export { RawTexture } from "@babylonjs/core/Materials/Textures/rawTexture.js";
export { RawTexture2DArray } from "@babylonjs/core/Materials/Textures/rawTexture2DArray.js";
export { RawTexture3D } from "@babylonjs/core/Materials/Textures/rawTexture3D.js";
export { RenderTargetTexture } from "@babylonjs/core/Materials/Textures/renderTargetTexture.js";
export { Texture } from "@babylonjs/core/Materials/Textures/texture.js";
export { VideoTexture } from "@babylonjs/core/Materials/Textures/videoTexture.js";
export { ReflectionProbe } from "@babylonjs/core/Probes/reflectionProbe.js";

// Layers, Particles & Post-Processing
export { GlowLayer } from "@babylonjs/core/Layers/glowLayer.js";
export { Layer } from "@babylonjs/core/Layers/layer.js";
export { ParticleSystem } from "@babylonjs/core/Particles/particleSystem.js";
export { PostProcess } from "@babylonjs/core/PostProcesses/postProcess.js";
export { DefaultRenderingPipeline } from "@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/defaultRenderingPipeline.js";

// Collisions, Culling, Events & Input
export { Collider } from "@babylonjs/core/Collisions/collider.js";
export { PickingInfo } from "@babylonjs/core/Collisions/pickingInfo.js";
export { Ray } from "@babylonjs/core/Culling/ray.js";
export { DeviceType } from "@babylonjs/core/DeviceInput/InputDevices/deviceEnums.js";
export { DeviceSourceManager } from "@babylonjs/core/DeviceInput/InputDevices/deviceSourceManager.js";
export { PointerEventTypes } from "@babylonjs/core/Events/pointerEvents.js";

// Physics v2 (Havok)
export { HavokPlugin } from "@babylonjs/core/Physics/v2/Plugins/havokPlugin.js";
export {
  PhysicsConstraintAxis,
  PhysicsConstraintMotorType,
  PhysicsEventType,
  PhysicsMotionType,
} from "@babylonjs/core/Physics/v2/IPhysicsEnginePlugin.js";
export { PhysicsAggregate } from "@babylonjs/core/Physics/v2/physicsAggregate.js";
export { Physics6DoFConstraint } from "@babylonjs/core/Physics/v2/physicsConstraint.js";
export {
  PhysicsShapeBox,
  PhysicsShapeContainer,
  PhysicsShapeMesh,
} from "@babylonjs/core/Physics/v2/physicsShape.js";

// Loading & Misc
export { SceneLoader } from "@babylonjs/core/Loading/sceneLoader.js";
export { GetEnvironmentBRDFTexture } from "@babylonjs/core/Misc/brdfTextureTools.js";
export { HDRTools } from "@babylonjs/core/Misc/HighDynamicRange/hdr.js";
export { Logger } from "@babylonjs/core/Misc/logger.js";
export { Tools } from "@babylonjs/core/Misc/tools.js";
