import assert from "node:assert/strict";
import test from "node:test";

import * as BABYLON from "@babylonjs/core";
import { BinaryReader } from "../src/BinaryReader.js";
import { repairYoungRyoFootRoute, weldCharacterRigSeamPositions } from "../src/Mt5CharacterRig.js";
import {
    Mt5AlphaToCoverageMaterial,
    Mt5Loader,
} from "../src/Mt5Loader.js";

test("repairs only Young Ryo's duplicated foot route under its matching leg", () => {
    const fixture = (secondLeg = 22, secondFoot = 18) => [
        { addr: 1, flag: 17 },
        { addr: 2, flag: 18, parentAddr: 1, model: {} },
        { addr: 3, flag: secondLeg },
        { addr: 4, flag: 0x81230000 + secondFoot, parentAddr: 3, model: {} },
    ];
    const original = fixture();
    repairYoungRyoFootRoute(original, "SCENE_02_MODEL_CHARA_JKA_M.MT5");
    assert.equal(original[1].flag, 18);
    assert.equal(original[3].flag, 0x81230017);
    for (const [nodes, identity] of [
        [fixture(), "JKB_M.CHRM"],
        [fixture(24), "JKA_M.CHRM"],
        [fixture(22, 23), "JKA_M"],
    ]) {
        const expected = structuredClone(nodes);
        repairYoungRyoFootRoute(nodes, identity);
        assert.deepEqual(nodes, expected);
    }
});

function assertVectorClose(actual, expected, epsilon = 1e-6) {
    for (let index = 0; index < expected.length; index++) {
        assert.ok(
            Math.abs(actual[index] - expected[index]) <= epsilon,
            `axis ${index}: expected ${expected[index]}, received ${actual[index]}`,
        );
    }
}

test("preserves yaw-only MT5 transforms when reflecting into browser space", () => {
    const yaw = 140.9490966796875 * Math.PI / 180;
    const matrix = BABYLON.Matrix.FromArray(Mt5Loader.browserTransformMatrix({
        rot: { x: 0, y: yaw, z: 0 },
        scl: { x: 1, y: 1, z: 1 },
        pos: { x: -39.0079689, y: 2.504884, z: 61.9965439 },
    }));
    const scaling = new BABYLON.Vector3();
    const rotation = new BABYLON.Quaternion();
    const position = new BABYLON.Vector3();

    matrix.decompose(scaling, rotation, position);

    assertVectorClose(position.asArray(), [39.0079689, 2.504884, 61.9965439]);
    assertVectorClose(scaling.asArray(), [1, 1, 1]);
    const forward = BABYLON.Vector3.TransformNormal(
        BABYLON.Axis.Z,
        BABYLON.Matrix.Compose(scaling, rotation, position),
    ).normalize();
    assertVectorClose(
        forward.asArray(),
        [-Math.sin(yaw), 0, Math.cos(yaw)],
    );
});

test("uses native X-Y-Z order for the multi-axis Yamanose rail transform", () => {
    const toRadians = (degrees) => degrees * Math.PI / 180;
    const matrix = BABYLON.Matrix.FromArray(Mt5Loader.browserTransformMatrix({
        rot: {
            x: toRadians(120.0201416015625),
            y: toRadians(102.293701171875),
            z: toRadians(125.6396484375),
        },
        scl: { x: 1, y: 1, z: 1 },
        pos: { x: -32.9479752, y: 4.1322432, z: 73.1695251 },
    }));
    const scaling = new BABYLON.Vector3();
    const rotation = new BABYLON.Quaternion();
    const position = new BABYLON.Vector3();

    matrix.decompose(scaling, rotation, position);

    const up = BABYLON.Vector3.TransformNormal(
        BABYLON.Axis.Y,
        BABYLON.Matrix.Compose(scaling, rotation, position),
    ).normalize();
    assertVectorClose(up.asArray(), [0.086353, 0.979058, -0.184359], 1e-4);
    const tilt = Math.acos(up.y) * 180 / Math.PI;
    assert.ok(tilt > 11 && tilt < 13);
});

test("builds placed-model quaternions in explicit source rotation order", () => {
    const toRadians = (degrees) => degrees * Math.PI / 180;
    const rotation = Mt5Loader.sourceOrderQuaternion(
        toRadians(120.0201416015625),
        toRadians(-102.293701171875),
        toRadians(-125.6396484375),
    );
    const up = BABYLON.Vector3.TransformNormal(
        BABYLON.Axis.Y,
        BABYLON.Matrix.Compose(
            BABYLON.Vector3.One(),
            rotation,
            BABYLON.Vector3.Zero(),
        ),
    ).normalize();

    assertVectorClose(up.asArray(), [0.086353, 0.979058, -0.184359], 1e-4);
});

test("finds cross-node character seam vertices within source-space tolerance", () => {
    const vertices = [
        { nodeIndex: 0, sourcePosition: [1, 2, 3], id: "a" },
        { nodeIndex: 0, sourcePosition: [1, 2, 3], id: "a-duplicate" },
        { nodeIndex: 1, sourcePosition: [1.000004, 2, 3], id: "b" },
        { nodeIndex: 2, sourcePosition: [4, 5, 6], id: "unrelated" },
        { nodeIndex: 2, sourcePosition: [4, 5, 6], id: "same-node-only" },
    ];

    const groups = Mt5Loader.findCharacterRigSeamGroups(vertices, 1e-5);

    assert.equal(groups.length, 1);
    assert.deepEqual(groups[0].map((vertex) => vertex.id), [
        "a",
        "a-duplicate",
        "b",
    ]);
});

test("does not weld coincident vertices on sibling character limbs", () => {
    const vertices = [
        { nodeIndex: 1, sourcePosition: [0, -1, 0], id: "left-leg" },
        { nodeIndex: 2, sourcePosition: [0, -1, 0], id: "right-leg" },
    ];
    const parentByNode = [null, 0, 0];
    const groups = Mt5Loader.findCharacterRigSeamGroups(
        vertices,
        1e-5,
        (left, right) => (
            parentByNode[left] === right || parentByNode[right] === left
        ),
    );

    assert.deepEqual(groups, []);
});

test("shared seam position welding gives each node one vote and preserves lining normals", () => {
    const leftPositions = [0, 0, 0, 0, 0, 0];
    const rightPositions = [2, 0, 0];
    const leftNormals = [0, 0, 1, 0, 0, 1];
    const rightNormals = [0, 0, -1];
    const child = (positions, normals) => ({
        getVerticesData: kind => kind === "position" ? positions : normals,
    });
    const left = child(leftPositions, leftNormals);
    const right = child(rightPositions, rightNormals);
    const updates = weldCharacterRigSeamPositions([[
        { nodeIndex: 0, child: left, vertexIndex: 0 },
        { nodeIndex: 0, child: left, vertexIndex: 1 },
        { nodeIndex: 1, child: right, vertexIndex: 0 },
    ]]);
    assert.equal(updates.size, 2);
    assert.deepEqual(leftPositions, [1, 0, 0, 1, 0, 0]);
    assert.deepEqual(rightPositions, [1, 0, 0]);
    assert.deepEqual(leftNormals, [0, 0, 1, 0, 0, 1]);
    assert.deepEqual(rightNormals, [0, 0, -1]);
});

test("welds duplicated cross-node seam positions to one blended boundary", () => {
    const engine = new BABYLON.NullEngine();
    const scene = new BABYLON.Scene(engine);
    const loader = new Mt5Loader(scene, { characterRigSeamMode: "weld" });
    const left = new BABYLON.Mesh("left", scene);
    const right = new BABYLON.Mesh("right", scene);
    left.setVerticesData(
        BABYLON.VertexBuffer.PositionKind,
        [0, 0, 0, 0, 1, 0, 0, 0, 1],
    );
    right.setVerticesData(
        BABYLON.VertexBuffer.PositionKind,
        [2, 0, 0, 2, 1, 0, 2, 0, 1],
    );
    left.setVerticesData(
        BABYLON.VertexBuffer.NormalKind,
        [0, 0, 1, 0, 0, 1, 0, 0, 1],
    );
    right.setVerticesData(
        BABYLON.VertexBuffer.NormalKind,
        [0, 1, 0, 0, 1, 0, 0, 1, 0],
    );
    left.setIndices([0, 1, 2]);
    right.setIndices([0, 1, 2]);
    const modelRoot = {
        _mt5CharacterRigSeamGroups: [[
            { nodeIndex: 0, child: left, vertexIndex: 0 },
            { nodeIndex: 1, child: right, vertexIndex: 0 },
        ]],
    };

    loader.weldCharacterRigSeams(modelRoot, []);

    assert.deepEqual(
        left.getVerticesData(BABYLON.VertexBuffer.PositionKind).slice(0, 3),
        [1, 0, 0],
    );
    assert.deepEqual(
        right.getVerticesData(BABYLON.VertexBuffer.PositionKind).slice(0, 3),
        [1, 0, 0],
    );
    const blendedNormal = Math.SQRT1_2;
    for (const mesh of [left, right]) {
        const normal = mesh
            .getVerticesData(BABYLON.VertexBuffer.NormalKind)
            .slice(0, 3);
        assert.ok(Math.abs(normal[0]) < 1e-12);
        assert.ok(Math.abs(normal[1] - blendedNormal) < 1e-12);
        assert.ok(Math.abs(normal[2] - blendedNormal) < 1e-12);
    }
    assert.deepEqual(
        left.getVerticesData(BABYLON.VertexBuffer.NormalKind).slice(3, 6),
        [0, 0, 1],
    );
    assert.ok(
        left.getVerticesData(BABYLON.VertexBuffer.NormalKind)
            .every(Number.isFinite),
    );
    engine.dispose();
});

test("GPU character rigs deform bind vertices with controller matrices", () => {
    const engine = new BABYLON.NullEngine();
    const scene = new BABYLON.Scene(engine);
    const loader = new Mt5Loader(scene, {
        characterRigMode: "gpu",
        characterRigSeamMode: "weld",
    });
    const modelRoot = new BABYLON.TransformNode("character", scene);
    const nodeRoot = new BABYLON.TransformNode("node", scene);
    const mesh = new BABYLON.Mesh("piece", scene);
    mesh.parent = nodeRoot;
    mesh.setVerticesData(
        BABYLON.VertexBuffer.PositionKind,
        [0, 0, 0, 1, 0, 0, 0, 1, 0],
    );
    mesh.setVerticesData(
        BABYLON.VertexBuffer.NormalKind,
        [0, 0, 1, 0, 0, 1, 0, 0, 1],
    );
    mesh.setIndices([0, 1, 2]);
    mesh._mt5SourcePositions = [0, 0, 0, 1, 0, 0, 0, 1, 0];
    mesh._mt5SourceNormals = [0, 0, 1, 0, 0, 1, 0, 0, 1];
    const node = {
        addr: 1,
        parentAddr: 0,
        flag: 1,
        rot: { x: 0, y: 0, z: 0 },
        scl: { x: 1, y: 1, z: 1 },
        pos: { x: 2, y: 0, z: 0 },
        mesh: nodeRoot,
    };
    modelRoot._mt5Nodes = [node];

    loader.bakeCharacterRigSourceTransforms(modelRoot, [node]);
    loader.createCharacterGpuRig(modelRoot, [node]);
    loader.applyCharacterRigWorldMatrices(
        modelRoot,
        new Map([[1, Mt5Loader.rowTranslation(5, 0, 0)]]),
    );
    const skeleton = modelRoot._mt5CharacterGpuRig.skeleton;
    skeleton.prepare(true);
    const skinMatrix = BABYLON.Matrix.FromArray(
        skeleton.getTransformMatrices(mesh).slice(0, 16),
    );

    assert.equal(mesh.computeBonesUsingShaders, true);
    assert.equal(mesh.skeleton, skeleton);
    assert.equal(mesh.alwaysSelectAsActiveMesh, false);
    assert.deepEqual(
        BABYLON.Vector3.TransformCoordinates(
            new BABYLON.Vector3(2, 0, 0),
            skinMatrix,
        ).asArray(),
        [5, 0, 0],
    );

    loader.applyCharacterRigWorldMatrices(
        modelRoot,
        new Map([[1, Mt5Loader.rowTranslation(8, 0, 0)]]),
    );
    skeleton.prepare(true);
    const nextSkinMatrix = BABYLON.Matrix.FromArray(
        skeleton.getTransformMatrices(mesh).slice(0, 16),
    );
    assert.deepEqual(
        BABYLON.Vector3.TransformCoordinates(
            new BABYLON.Vector3(2, 0, 0),
            nextSkinMatrix,
        ).asArray(),
        [8, 0, 0],
        "a later GPU pose must invalidate and replace the uploaded matrix",
    );
    assert.deepEqual(
        loader.characterRigBoundsForWorldMatrices(
            modelRoot,
            new Map([[1, Mt5Loader.rowTranslation(8, 0, 0)]]),
        ),
        {
            minimum: [8, 0, 0],
            maximum: [9, 1, 0],
        },
    );
    assert.deepEqual(
        mesh.getBoundingInfo().boundingBox.minimum.asArray(),
        [8, 0, 0],
    );
    assert.deepEqual(
        mesh.getBoundingInfo().boundingBox.maximum.asArray(),
        [9, 1, 0],
    );

    // Applying a pose only changes bone matrices; the uploaded bind vertices
    // remain immutable.
    assert.deepEqual(
        mesh.getVerticesData(BABYLON.VertexBuffer.PositionKind),
        [2, 0, 0, 3, 0, 0, 2, 1, 0],
    );

    scene.dispose();
    engine.dispose();
});

test("GPU character rigs give both sides of a seam identical influences", () => {
    const engine = new BABYLON.NullEngine();
    const scene = new BABYLON.Scene(engine);
    const loader = new Mt5Loader(scene, {
        characterRigMode: "gpu",
        characterRigSeamMode: "weld",
    });
    const modelRoot = new BABYLON.TransformNode("character", scene);
    const nodes = [0, 1].map((index) => {
        const nodeRoot = new BABYLON.TransformNode(`node_${index}`, scene);
        const mesh = new BABYLON.Mesh(`piece_${index}`, scene);
        const sourcePositions = index === 0
            ? [0, 0, 0, 1, 0, 0, 0, 1, 0]
            : [0, 0, 0, 1, 0, 0, 0, 2, 0];
        mesh.parent = nodeRoot;
        mesh.setVerticesData(
            BABYLON.VertexBuffer.PositionKind,
            sourcePositions,
        );
        mesh.setVerticesData(
            BABYLON.VertexBuffer.NormalKind,
            [0, 0, 1, 0, 0, 1, 0, 0, 1],
        );
        mesh.setIndices([0, 1, 2]);
        mesh._mt5SourcePositions = sourcePositions;
        mesh._mt5SourceNormals = [0, 0, 1, 0, 0, 1, 0, 0, 1];
        mesh._mt5SourceVertexIndices = [index * 3, index * 3 + 1, index * 3 + 2];
        mesh._mt5NodeAddress = index + 1;
        return {
            addr: index + 1,
            parentAddr: index === 0 ? 0 : 1,
            flag: index + 1,
            rot: { x: 0, y: 0, z: 0 },
            scl: { x: 1, y: 1, z: 1 },
            pos: { x: 0, y: 0, z: 0 },
            mesh: nodeRoot,
        };
    });
    modelRoot._mt5Nodes = nodes;

    loader.bakeCharacterRigSourceTransforms(modelRoot, nodes);
    loader.buildCharacterRigSeamGroups(modelRoot, nodes);
    loader.createCharacterGpuRig(modelRoot, nodes);

    for (const node of nodes) {
        const mesh = node.mesh.getChildren()[0];
        const indices = mesh.getVerticesData(
            BABYLON.VertexBuffer.MatricesIndicesKind,
        );
        const weights = mesh.getVerticesData(
            BABYLON.VertexBuffer.MatricesWeightsKind,
        );
        assert.equal(mesh.numBoneInfluencers, 2);
        assert.deepEqual(
            Array.from(indices.slice(0, 4)),
            [0, 1, 0, 0],
        );
        assert.deepEqual(
            Array.from(weights.slice(0, 4)),
            [0.5, 0.5, 0, 0],
        );
        assert.deepEqual(Array.from(weights.slice(4, 8)), [0.5, 0.5, 0, 0]);
        assert.deepEqual(Array.from(weights.slice(8, 12)), [1, 0, 0, 0]);
    }

    const merged = loader.mergeCharacterGpuRigMeshes(modelRoot);
    assert.equal(merged.length, 1);
    assert.equal(merged[0].getTotalVertices(), 6);
    assert.deepEqual(merged[0]._mt5SourceVertexIndices, [0, 1, 2, 3, 4, 5]);
    assert.deepEqual(merged[0]._mt5SourceNodeAddresses, [1, 1, 1, 2, 2, 2]);
    assert.equal(
        merged[0].skeleton,
        modelRoot._mt5CharacterGpuRig.skeleton,
    );
    assert.equal(merged[0].numBoneInfluencers, 2);
    assert.equal(merged[0].parent, modelRoot);
    assert.deepEqual(
        Array.from(merged[0].getVerticesData(
            BABYLON.VertexBuffer.MatricesWeightsKind,
        ).slice(0, 8)),
        [0.5, 0.5, 0, 0, 0.5, 0.5, 0, 0],
    );

    scene.dispose();
    engine.dispose();
});

test("MT5 source-vertex ownership assigns 100% parent bone to borrowed seam vertices without mixing linings or siblings", () => {
    const engine = new BABYLON.NullEngine();
    const scene = new BABYLON.Scene(engine);
    try {
        const loader = new Mt5Loader(scene, {
            characterRigMode: "gpu",
            characterRigSeamMode: "weld",
        });
        // Source vertices:
        //   0 = parent exterior boundary (borrowed by both childA and childB)
        //   1 = parent interior lining at the exact same position, opposing normal (NOT borrowed)
        //   2 = parent interior vertex
        //   3..4 = childA local vertices
        //   5..6 = childB local vertices
        loader.globalVertices = [
            { sourcePos: [0, 0, 0], sourceNorm: [0, 0, 1] },
            { sourcePos: [0, 0, 0], sourceNorm: [0, 0, -1] },
            { sourcePos: [0, 1, 0], sourceNorm: [0, 0, 1] },
            { sourcePos: [1, 0, 0], sourceNorm: [0, 0, 1] },
            { sourcePos: [1, 1, 0], sourceNorm: [0, 0, 1] },
            { sourcePos: [-1, 0, 0], sourceNorm: [0, 0, 1] },
            { sourcePos: [-1, 1, 0], sourceNorm: [0, 0, 1] },
        ];
        const modelRoot = new BABYLON.TransformNode("character", scene);
        const specs = [
            {
                addr: 1,
                parentAddr: 0,
                flag: 1,
                vertexBase: 0,
                nbVertex: 3,
                positions: [0, 0, 0, 0, 0, 0, 0, 1, 0],
                normals: [0, 0, 1, 0, 0, -1, 0, 0, 1],
                sourceIds: [0, 1, 2],
            },
            {
                addr: 2,
                parentAddr: 1,
                flag: 2,
                vertexBase: 3,
                nbVertex: 2,
                positions: [0, 0, 0, 1, 0, 0, 1, 1, 0],
                normals: [0, 0, 1, 0, 0, 1, 0, 0, 1],
                sourceIds: [0, 3, 4],
            },
            {
                addr: 3,
                parentAddr: 1,
                flag: 3,
                vertexBase: 5,
                nbVertex: 2,
                positions: [0, 0, 0, -1, 0, 0, -1, 1, 0],
                normals: [0, 0, 1, 0, 0, 1, 0, 0, 1],
                sourceIds: [0, 5, 6],
            },
        ];
        const nodes = specs.map((spec) => {
            const nodeRoot = new BABYLON.TransformNode(`node_${spec.addr}`, scene);
            const mesh = new BABYLON.Mesh(`piece_${spec.addr}`, scene);
            mesh.parent = nodeRoot;
            mesh.setVerticesData(BABYLON.VertexBuffer.PositionKind, spec.positions);
            mesh.setVerticesData(BABYLON.VertexBuffer.NormalKind, spec.normals);
            mesh.setIndices([0, 1, 2]);
            mesh._mt5SourcePositions = [...spec.positions];
            mesh._mt5SourceNormals = [...spec.normals];
            mesh._mt5SourceVertexIndices = [...spec.sourceIds];
            mesh._mt5NodeAddress = spec.addr;
            return {
                addr: spec.addr,
                parentAddr: spec.parentAddr,
                flag: spec.flag,
                rot: { x: 0, y: 0, z: 0 },
                scl: { x: 1, y: 1, z: 1 },
                pos: { x: 0, y: 0, z: 0 },
                model: { vertexBase: spec.vertexBase, nbVertex: spec.nbVertex },
                mesh: nodeRoot,
            };
        });
        modelRoot._mt5Nodes = nodes;

        loader.bakeCharacterRigSourceTransforms(modelRoot, nodes);
        loader.createCharacterGpuRig(modelRoot, nodes);

        // Only source vertex 0 is shared across nodes; opposing lining vertex 1
        // must remain out of the seam group and keep its inverted normal.
        assert.equal(modelRoot._mt5CharacterRigSeamGroups.length, 1);
        assert.deepEqual(
            modelRoot._mt5CharacterRigSeamGroups[0].map((v) => v.sourceVertexIndex),
            [0, 0, 0],
        );
        const parentMesh = nodes[0].mesh.getChildren()[0];
        assert.deepEqual(
            parentMesh.getVerticesData(BABYLON.VertexBuffer.NormalKind).slice(3, 6),
            [0, 0, -1],
        );

        for (const [nodeIndex, node] of nodes.entries()) {
            const mesh = node.mesh.getChildren()[0];
            const indices = mesh.getVerticesData(BABYLON.VertexBuffer.MatricesIndicesKind);
            const weights = mesh.getVerticesData(BABYLON.VertexBuffer.MatricesWeightsKind);
            assert.equal(mesh.numBoneInfluencers, 1);
            // Vertex 0 on parent, childA, and childB all follow parent bone 0 at 100%.
            assert.deepEqual(Array.from(indices.slice(0, 4)), [0, 0, 0, 0]);
            assert.deepEqual(Array.from(weights.slice(0, 4)), [1, 0, 0, 0]);
            // Local vertices remain strictly on their own node bone.
            assert.deepEqual(Array.from(indices.slice(4, 8)), [nodeIndex, 0, 0, 0]);
            assert.deepEqual(Array.from(weights.slice(4, 8)), [1, 0, 0, 0]);
        }
    } finally {
        scene.dispose();
        engine.dispose();
    }
});

test("GPU batches preserve distinct front sides even with one shared material", () => {
    const engine = new BABYLON.NullEngine();
    const scene = new BABYLON.Scene(engine);
    try {
        const root = new BABYLON.TransformNode("character", scene);
        const material = new BABYLON.StandardMaterial("shared", scene);
        const meshes = Array.from({ length: 4 }, (_, index) => {
            const mesh = BABYLON.MeshBuilder.CreatePlane(`part_${index}`, {}, scene);
            mesh.parent = root;
            mesh.material = material;
            mesh.sideOrientation = index % 2;
            mesh._mt5NodeAddress = index;
            mesh._mt5SourceVertexIndices = [index * 4, index * 4 + 1, index * 4 + 2, index * 4 + 3];
            return mesh;
        });
        root._mt5CharacterGpuRig = { skinnedMeshes: meshes };
        const merged = new Mt5Loader(scene).mergeCharacterGpuRigMeshes(root);
        assert.equal(merged.length, 2, "both compatible groups must actually merge");
        for (const [orientation, mesh] of merged.entries()) {
            assert.equal(mesh.sideOrientation, orientation);
            assert.equal(mesh.getTotalVertices(), 8);
            assert.equal(mesh.getTotalIndices(), 12);
            assert.ok(mesh.material === material);
            assert.ok(mesh.parent === root);
            assert.deepEqual(mesh._mt5SourceNodeAddresses, [orientation, orientation, orientation, orientation,
                orientation + 2, orientation + 2, orientation + 2, orientation + 2]);
        }
        assert.equal(scene.meshes.length, 2, "source meshes are replaced without losing surfaces");
    } finally {
        scene.dispose();
        engine.dispose();
    }
});

test("keeps native UV order for HUMANS TWIDDLED_RECT textures", () => {
    const loader = new Mt5Loader(null, { textureCoordinateMode: "viewer" });
    loader.textureCache.set(3, { _pvrDataFormat: 0x0d });
    loader.textureCache.set(4, { _pvrDataFormat: 0x01 });
    const point = {
        u: 0.25,
        v: 0.75,
        mirrorU: false,
        mirrorV: false,
    };

    assert.deepEqual(loader.mapUV(point, 3, null, null), [0.25, 0.75]);
    assert.deepEqual(loader.mapUV(point, 4, null, null), [0.75, 0.25]);
});

test("preserves authored MT5 coordinates for post-interpolation sampler wrapping", () => {
    const loader = new Mt5Loader(null);
    loader.textureCache.set(0, { _pvrDataFormat: 0x01 });

    assert.deepEqual(
        loader.mapUV(
            { u: 0.25, v: 0.5, mirrorU: true, mirrorV: false },
            0,
            null,
            null,
        ),
        [0.5, 0.25],
    );
    assert.deepEqual(
        loader.mapUV(
            { u: 2, v: 1, mirrorU: true, mirrorV: false },
            0,
            null,
            null,
        ),
        [1, 2],
    );
});

test("maps MT5 mirror flags to independent GPU sampler axes", () => {
    const loader = new Mt5Loader(null, { textureAddressMode: "repeat" });
    loader.textureCache.set(0, { _pvrDataFormat: 0x01 });
    loader.textureCache.set(1, { _pvrDataFormat: 0x0d });

    assert.deepEqual(
        loader.addressModesForTexture(0, true, false),
        { u: "repeat", v: "mirror" },
    );
    assert.deepEqual(
        loader.addressModesForTexture(0, false, true),
        { u: "mirror", v: "repeat" },
    );
    assert.deepEqual(
        loader.addressModesForTexture(1, true, false),
        { u: "mirror", v: "repeat" },
    );
});

test("applies 0x000e BGRA material colour to strips without vertex colours", () => {
    const bytes = new Uint8Array(40);
    const view = new DataView(bytes.buffer);
    let offset = 0;
    const u16 = (value) => {
        view.setUint16(offset, value, true);
        offset += 2;
    };

    u16(0x000e);
    u16(8);
    bytes.set([0x00, 0xa8, 0x00, 0xff, 0, 0, 0, 0xff], offset);
    offset += 8;
    u16(0x0011);
    u16(22);
    u16(1);
    u16(3);
    for (const [index, u, v] of [[0, 0, 0], [1, 256, 0], [2, 0, 256]]) {
        u16(index);
        u16(u);
        u16(v);
    }
    u16(0x8000);

    const polygons = new Mt5Loader(null).readPolygons(
        new BinaryReader(bytes.buffer),
        0,
        3,
    );

    assert.equal(polygons.length, 1);
    assert.deepEqual(polygons[0].materialColor, [0, 168 / 255, 0, 1]);
    assert.deepEqual(polygons[0].strips[0][0].color, [0, 168 / 255, 0, 1]);
});

test("alpha-to-coverage MT5 billboards preserve alpha without blend sorting", () => {
    const engine = new BABYLON.NullEngine();
    const scene = new BABYLON.Scene(engine);
    const loader = new Mt5Loader(scene);
    const mesh = new BABYLON.Mesh("alpha_billboard", scene);
    const material = new Mt5AlphaToCoverageMaterial(
        "alpha_coverage_material",
        scene,
    );
    material.transparencyMode = BABYLON.Material.MATERIAL_ALPHABLEND;
    material._mt5PreservesAlphaForCoverage = true;
    mesh.material = material;

    assert.equal(loader.configureAlphaToCoverage(mesh, "blend"), false);
    assert.equal(loader.configureAlphaToCoverage(mesh, "alphatest"), true);
    assert.equal(material.needAlphaBlending(), false);
    assert.equal(material.needAlphaBlendingForMesh(mesh), false);
    assert.equal(material.needAlphaTestingForMesh(mesh), false);
    assert.equal(engine.getAlphaToCoverage(), false);

    mesh.onBeforeBindObservable.notifyObservers(mesh);
    assert.equal(engine.getAlphaToCoverage(), true);
    mesh.onAfterRenderObservable.notifyObservers(mesh);
    assert.equal(engine.getAlphaToCoverage(), false);

    const fallback = new BABYLON.Mesh("fallback_billboard", scene);
    fallback.material = new BABYLON.StandardMaterial("fallback", scene);
    assert.equal(
        loader.configureAlphaToCoverage(fallback, "alphatest"),
        false,
    );

    engine.dispose();
});

test('opaque textures retain authored vertex opacity without blending opaque strips sharing the atlas', () => {
    const engine = new BABYLON.NullEngine();
    try {
        const scene = new BABYLON.Scene(engine);
        const loader = new Mt5Loader(scene);
        const texture = BABYLON.RawTexture.CreateRGBATexture(new Uint8Array([255, 255, 255, 255]), 1, 1, scene);
        texture.hasAlpha = false;
        loader.textureCache.set(0, texture);
        loader.globalVertices = [[0, 0, 0], [1, 0, 0], [0, 1, 0]].map(pos => ({pos, norm: [0, 0, 1]}));
        const polygons = [1, 127 / 255].map(alpha => ({texId: 0, hasUV: true, strips: [[0, 1, 2].map(idx => ({
            idx, u: idx === 1 ? 1 : 0, v: idx === 2 ? 1 : 0, color: [1, 1, 1, alpha],
        }))]}));
        const root = loader.createMeshFromModel({polygons});
        const [opaque, clear] = root.getChildMeshes();
        assert.equal(opaque.material.transparencyMode, BABYLON.Material.MATERIAL_OPAQUE);
        assert.equal(opaque.hasVertexAlpha, false);
        assert.equal(clear.material.transparencyMode, BABYLON.Material.MATERIAL_ALPHABLEND);
        assert.equal(clear.hasVertexAlpha, true);
        assert.equal(clear.material.useAlphaFromDiffuseTexture, false);
        assert.ok(Math.abs(clear.getVerticesData('color')[3] - 127 / 255) < 1e-6);
        assert.notEqual(opaque.material, clear.material);
        assert.equal(texture.hasAlpha, false);
    } finally { engine.dispose(); }
});

test("untextured visual geometry requires explicit inclusion without changing map defaults", () => {
    const engine = new BABYLON.NullEngine();
    try {
        const scene = new BABYLON.Scene(engine);
        const vertices = [[0, 0, 0], [1, 0, 0], [0, 1, 0]]
            .map(pos => ({pos, norm: [0, 0, 1]}));
        const polygons = [{texId: 0, hasUV: false, strips: [[0, 1, 2].map(idx => ({
            idx, u: 0, v: 0, color: [0, 0, 0, 1],
        }))]}];
        const ordinary = new Mt5Loader(scene);
        ordinary.globalVertices = vertices;
        const skipped = ordinary.createMeshFromModel({polygons});
        assert.equal(skipped.getChildMeshes().length, 0);
        const visual = new Mt5Loader(scene, {includeUntexturedGeometry: true});
        visual.globalVertices = vertices;
        const retained = visual.createMeshFromModel({polygons});
        assert.equal(retained.getChildMeshes().length, 1);
        assert.equal(retained.getChildMeshes()[0].getTotalVertices(), 3);
        assert.deepEqual(Array.from(retained.getChildMeshes()[0].getVerticesData("color").slice(0, 4)), [0, 0, 0, 1]);
    } finally { engine.dispose(); }
});

test("alpha-to-coverage texture decoding keeps naturally filtered alpha", () => {
    const engine = new BABYLON.NullEngine();
    Object.defineProperty(engine, "currentSampleCount", { value: 4 });
    const scene = new BABYLON.Scene(engine);
    const loader = new Mt5Loader(scene);
    let decodeOptions = null;

    loader.decodePvrTexture({
        decode(_scene, options) {
            decodeOptions = options;
            return null;
        },
    });

    assert.equal(loader.supportsAlphaToCoverage(), true);
    assert.equal(decodeOptions.preserveAlphaTestCoverage, false);
    engine.dispose();
});

test("ranks later coplanar overlay textures in front of their backing surface", () => {
    const vertices = [
        { pos: [0, 0, 0] },
        { pos: [2, 0, 0] },
        { pos: [0, 2, 0] },
        { pos: [0.25, 0.25, 0] },
        { pos: [1.25, 0.25, 0] },
        { pos: [0.25, 1.25, 0] },
    ];
    const polygons = [
        { texId: 4, strips: [[{ idx: 0 }, { idx: 1 }, { idx: 2 }]] },
        { texId: 9, strips: [[{ idx: 3 }, { idx: 4 }, { idx: 5 }]] },
    ];

    const ranks = Mt5Loader.coplanarOverlayTextureRanks(polygons, vertices);

    assert.equal(ranks.get(4), 0);
    assert.equal(ranks.get(9), 1);
});

test("does not bias coplanar triangles which only share an edge", () => {
    const vertices = [
        { pos: [0, 0, 0] },
        { pos: [1, 0, 0] },
        { pos: [0, 1, 0] },
        { pos: [1, 1, 0] },
    ];
    const polygons = [
        { texId: 2, strips: [[{ idx: 0 }, { idx: 1 }, { idx: 2 }]] },
        { texId: 3, strips: [[{ idx: 1 }, { idx: 3 }, { idx: 2 }]] },
    ];

    const ranks = Mt5Loader.coplanarOverlayTextureRanks(polygons, vertices);

    assert.equal(ranks.size, 0);
});

test("does not collapse intentionally separated facade layers", () => {
    const vertices = [
        { pos: [0, 0, 0] },
        { pos: [2, 0, 0] },
        { pos: [0, 2, 0] },
        { pos: [0.25, 0.25, 0.002] },
        { pos: [1.25, 0.25, 0.002] },
        { pos: [0.25, 1.25, 0.002] },
    ];
    const polygons = [
        { texId: 3, strips: [[{ idx: 0 }, { idx: 1 }, { idx: 2 }]] },
        { texId: 17, strips: [[{ idx: 3 }, { idx: 4 }, { idx: 5 }]] },
    ];

    const ranks = Mt5Loader.coplanarOverlayTextureRanks(
        polygons,
        vertices,
        0.0005,
    );

    assert.equal(ranks.size, 0);
});

test("characterRigSourceBoundsByNode attributes borrowed seam vertices to their owning node", () => {
    const engine = new BABYLON.NullEngine();
    const scene = new BABYLON.Scene(engine);
    try {
        const loader = new Mt5Loader(scene, {
            characterRigMode: "gpu",
            characterRigSeamMode: "weld",
        });
        // Vertex 0 is owned by parent shin (0x10) high above the ankle, and
        // borrowed by child foot (0x20). When the foot rotates upside-down in
        // seiza, vertex 0 remains skinned to the shin and must not swing below
        // the floor in the foot's source bounds.
        loader.globalVertices = [
            { sourcePos: [0, 0.25, 0], sourceNorm: [0, 0, 1] },
            { sourcePos: [0, 0, 0], sourceNorm: [0, 0, 1] },
            { sourcePos: [0.1, 0, 0], sourceNorm: [0, 0, 1] },
            { sourcePos: [0, -0.05, 0], sourceNorm: [0, 0, 1] },
            { sourcePos: [0.1, -0.05, 0], sourceNorm: [0, 0, 1] },
        ];
        const modelRoot = new BABYLON.TransformNode("character", scene);
        const makePiece = (name, addr, parentAddr, flag, positions, indices, vertexBase, nbVertex) => {
            const nodeRoot = new BABYLON.TransformNode(name, scene);
            const mesh = new BABYLON.Mesh(`${name}_mesh`, scene);
            mesh.parent = nodeRoot;
            mesh.setVerticesData(BABYLON.VertexBuffer.PositionKind, positions);
            mesh.setVerticesData(BABYLON.VertexBuffer.NormalKind, [0, 0, 1, 0, 0, 1, 0, 0, 1]);
            mesh.setIndices([0, 1, 2]);
            mesh._mt5SourcePositions = positions;
            mesh._mt5SourceNormals = [0, 0, 1, 0, 0, 1, 0, 0, 1];
            mesh._mt5SourceVertexIndices = indices;
            mesh._mt5NodeAddress = addr;
            return {
                addr,
                parentAddr,
                flag,
                rot: { x: 0, y: 0, z: 0 },
                scl: { x: 1, y: 1, z: 1 },
                pos: { x: 0, y: 0, z: 0 },
                model: { vertexBase, nbVertex },
                mesh: nodeRoot,
            };
        };
        const shin = makePiece("shin", 0x10, 0, 17, [0, 0.25, 0, 0, 0, 0, 0.1, 0, 0], [0, 1, 2], 0, 3);
        const foot = makePiece("foot", 0x20, 0x10, 18, [0, 0.25, 0, 0, -0.05, 0, 0.1, -0.05, 0], [0, 3, 4], 3, 2);
        modelRoot._mt5Nodes = [shin, foot];

        loader.bakeCharacterRigSourceTransforms(modelRoot, [shin, foot]);
        loader.createCharacterGpuRig(modelRoot, [shin, foot]);

        // Rotate foot 180 degrees around X (as in seiza) at Y = 0.10 while shin stays at Y = 0.10.
        const shinWorld = Mt5Loader.rowTranslation(0, 0.1, 0);
        const footWorld = [
            1, 0, 0, 0,
            0, -1, 0, 0,
            0, 0, -1, 0,
            0, 0.1, 0, 1,
        ];
        const worldMats = new Map([[0x10, shinWorld], [0x20, footWorld]]);
        const bounds = loader.characterRigBoundsForMatrices(modelRoot, worldMats);
        // Without ownership attribution, foot would transform vertex 0 (y=0.25)
        // to 0.1 - 0.25 = -0.15; with ownership attribution, lowest Y is +0.10.
        assert.ok(bounds.minimum[1] >= 0.099, `expected minimumY >= 0.10, got ${bounds.minimum[1]}`);
    } finally {
        scene.dispose();
        engine.dispose();
    }
});

test("characterRigPoseMinimumY measures exact non-cloth GPU-skinned vertices even when modelRoot is occlusion-culled", () => {
    const engine = new BABYLON.NullEngine();
    const scene = new BABYLON.Scene(engine);
    try {
        const loader = new Mt5Loader(scene, {
            characterRigMode: "gpu",
            characterRigSeamMode: "weld",
        });
        const modelRoot = new BABYLON.TransformNode("character", scene);
        const bodyRoot = new BABYLON.TransformNode("body_node", scene);
        const bodyMesh = new BABYLON.Mesh("body_mesh", scene);
        bodyMesh.parent = bodyRoot;
        // Diagonal triangle whose 8-corner AABB reaches y=-0.10 when rotated 45 deg,
        // while actual vertices stay >= 0.0.
        const bodyPositions = [0, 0, 0, 0.2, 0.2, 0, 0.2, 0.2, 0.1];
        bodyMesh.setVerticesData(BABYLON.VertexBuffer.PositionKind, bodyPositions);
        bodyMesh.setVerticesData(BABYLON.VertexBuffer.NormalKind, [0, 0, 1, 0, 0, 1, 0, 0, 1]);
        bodyMesh.setIndices([0, 1, 2]);
        bodyMesh._mt5SourcePositions = bodyPositions;
        bodyMesh._mt5SourceNormals = [0, 0, 1, 0, 0, 1, 0, 0, 1];
        bodyMesh._mt5SourceVertexIndices = [0, 1, 2];
        bodyMesh._mt5NodeAddress = 0x10;

        const clothRoot = new BABYLON.TransformNode("cloth_node", scene);
        const clothMesh = new BABYLON.Mesh("cloth_mesh", scene);
        clothMesh.parent = clothRoot;
        const clothPositions = [0, -0.5, 0, 0.1, -0.5, 0, 0, 0, 0];
        clothMesh.setVerticesData(BABYLON.VertexBuffer.PositionKind, clothPositions);
        clothMesh.setVerticesData(BABYLON.VertexBuffer.NormalKind, [0, 0, 1, 0, 0, 1, 0, 0, 1]);
        clothMesh.setIndices([0, 1, 2]);
        clothMesh._mt5SourcePositions = clothPositions;
        clothMesh._mt5SourceNormals = [0, 0, 1, 0, 0, 1, 0, 0, 1];
        clothMesh._mt5SourceVertexIndices = [3, 4, 5];
        clothMesh._mt5NodeAddress = 0x20;
        clothMesh._mt5NativeClothOutput = true;

        const hiddenRoot = new BABYLON.TransformNode("hidden_node", scene);
        const hiddenMesh = new BABYLON.Mesh("hidden_mesh", scene);
        hiddenMesh.parent = hiddenRoot;
        const hiddenPositions = [0, -5, 0, 0.1, -5, 0, 0, -4, 0];
        hiddenMesh.setVerticesData(BABYLON.VertexBuffer.PositionKind, hiddenPositions);
        hiddenMesh.setVerticesData(BABYLON.VertexBuffer.NormalKind, [0, 0, 1, 0, 0, 1, 0, 0, 1]);
        hiddenMesh.setIndices([0, 1, 2]);
        hiddenMesh._mt5SourcePositions = hiddenPositions;
        hiddenMesh._mt5SourceNormals = [0, 0, 1, 0, 0, 1, 0, 0, 1];
        hiddenMesh._mt5SourceVertexIndices = [6, 7, 8];
        hiddenMesh._mt5NodeAddress = 0x30;

        const nodes = [
            { addr: 0x10, parentAddr: 0, flag: 1, rot: { x: 0, y: 0, z: 0 }, scl: { x: 1, y: 1, z: 1 }, pos: { x: 0, y: 0, z: 0 }, mesh: bodyRoot },
            { addr: 0x20, parentAddr: 0x10, flag: 0x56, rot: { x: 0, y: 0, z: 0 }, scl: { x: 1, y: 1, z: 1 }, pos: { x: 0, y: 0, z: 0 }, mesh: clothRoot },
            { addr: 0x30, parentAddr: 0, flag: 0xffbc, rot: { x: 0, y: 0, z: 0 }, scl: { x: 1, y: 1, z: 1 }, pos: { x: 0, y: 0, z: 0 }, mesh: hiddenRoot },
        ];
        modelRoot._mt5Nodes = nodes;
        loader.bakeCharacterRigSourceTransforms(modelRoot, nodes);
        loader.createCharacterGpuRig(modelRoot, nodes);
        hiddenRoot.setEnabled(false);

        const c = Math.SQRT1_2;
        const rot45 = [
            c, c, 0, 0,
            -c, c, 0, 0,
            0, 0, 1, 0,
            0, 0.05, 0, 1,
        ];
        const worldMats = new Map([
            [0x10, rot45],
            [0x20, Mt5Loader.rowTranslation(0, 0.05, 0)],
            [0x30, Mt5Loader.rowTranslation(0, 0, 0)],
        ]);
        loader.applyCharacterGpuResolvedWorldMatrices(modelRoot, worldMats);

        // Temporarily disable modelRoot (matching occlusion culling) to verify
        // internal enabledness is still evaluated cleanly.
        modelRoot.setEnabled(false);
        const bodyMinY = loader.characterRigPoseMinimumY(modelRoot, { includeCloth: false });
        const withClothMinY = loader.characterRigPoseMinimumY(modelRoot, { includeCloth: true });
        assert.ok(Math.abs(bodyMinY - 0.05) < 1e-5, `expected exact body minY 0.05, got ${bodyMinY}`);
        assert.ok(Math.abs(withClothMinY - (-0.45)) < 1e-5, `expected cloth-included minY -0.45, got ${withClothMinY}`);
    } finally {
        scene.dispose();
        engine.dispose();
    }
});
