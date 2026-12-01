#!/usr/bin/env node

import { createHash } from "node:crypto";
import {
  copyFileSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import op00Inventory from "../../play/assets/introduction/op00/asset-inventory.generated.json" with {
  type: "json",
};
import tgmaManifest from "../../play/assets/hazuki/tgma/manifest.json" with {
  type: "json",
};

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const sourceDirectory = path.join(
  root,
  "extracted_files/data/SCENE/01/MODEL/FACE",
);
const outputDirectory = path.join(root, "play/assets/cutscenes/native-faces");
const posePath = path.join(
  root,
  "play/assets/cutscenes/native-faces/native-talk-poses.generated.json",
);
const jakrPosePath = path.join(
  root,
  "play/assets/cutscenes/native-faces/jakr-talk-poses.generated.json",
);
const sinfPosePath = path.join(
  root,
  "play/assets/cutscenes/native-faces/sinf-talk-poses.generated.json",
);
const jkbPosePath = path.join(
  root,
  "play/assets/cutscenes/native-faces/jkb-talk-poses.generated.json",
);
const storyPosePath = path.join(
  root,
  "play/assets/cutscenes/native-faces/story-talk-poses.generated.json",
);
const bikPosePath = path.join(
  root,
  "play/assets/cutscenes/native-faces/bik-talk-poses.generated.json",
);
const expected = Object.freeze({
  IWAO: Object.freeze({
    bodyModelCode: "IWA_M",
    faceCode: "IWA",
    modelSha256: "3843ab19cc4b70ee3ce0b1eadc3b1847c5d9c7cf9229ff474484d91f1288f29f",
    tableSha256: "406ceb8399fba2ef989af0871b47c42ad62e2a1aadf536eba39f2af4c78501c3",
  }),
  JAKR: Object.freeze({
    bodyModelCode: "JKA_M",
    faceCode: "JKA",
    modelSha256: "7af0756726e5dee137c27f4fe6774be6309c246d033b7890d3d8f39a6ced27a4",
    tableSha256: "37caf2b88d92a32607418fbcc63607e7c4a70f23a851e34e3d494a2928a12988",
    posePath: jakrPosePath,
  }),
  SINF: Object.freeze({
    bodyModelCode: "SIN_M",
    faceCode: "SIN",
    modelSha256: "384e70b147fd0ea6b25ef34f28af80afe1658236f98cb18b468656e6700a7682",
    tableSha256: "9ce6c79f85666df9d19bdce9210d975aa60ad3b6e68bd97f5770a56b090bb9e7",
    posePath: sinfPosePath,
  }),
  INE_: Object.freeze({
    bodyModelCode: "INE_M",
    faceCode: "INE",
    modelSha256: "0e4b50d8926ba3d2c53ba82955c825c6a806ae12725482d659592fe6e1d418a1",
    tableSha256: "5116ef74d03b22381cb4e440de3493b54629fe3afce619dc87fa7689a6aedd7e",
  }),
  FUKU: Object.freeze({
    bodyModelCode: "FUK_M",
    faceCode: "FUK",
    modelSha256: "91d7ea39451d3f45c6c7b4a8536d3f0a349be274df9581df64f5177c17dcf1ed",
    tableSha256: "0da346204075039870a014ed304b2c77af9a410f3a07e2a1f8f4196743725047",
  }),
  SMTH: Object.freeze({
    bodyModelCode: "GIB_M",
    faceCode: "GIB",
    modelSha256: "c71ccb15d1b29621a1d539c8cc89c97def6a97c480169a81313220c4405f2a4b",
    tableSha256: "71e25c250f7cac26eaadd36e87c5bac72eda5baf3ab557eed6a48741285a5bdd",
  }),
  TONY: Object.freeze({
    bodyModelCode: "GIJ_M",
    faceCode: "GIJ",
    modelSha256: "4a70a5d5049d004e2440511acb07ab25b2756c6b06a5795bab2b64dde9dd5732",
    tableSha256: "13dd495f35dcd2454fd61c211c5f933f27baa32be04f02b9b5ad8ff30d51d330",
  }),
  HRSK: Object.freeze({
    bodyModelCode: "NZM_L",
    faceCode: "NZM",
    modelSha256: "3fa8edf09120105297480f18ec86390aa6a6418884acfcdc115040c64d239ef0",
    tableSha256: "5fcf97d48be6863fda3f3d91ab128aa3a23283af0249275d91a3c0866470b95c",
  }),
  YAMA: Object.freeze({
    bodyModelCode: "YMG_L",
    faceCode: "YMG",
    modelSha256: "17e98b42752469c6ea80fb105ed570e3cbdefc280104ca29098327b1c0bced28",
    tableSha256: "feff5238a1ddd09f9a1368067157d9149ede9dc65c49a0afa7d8c136cd82b7f0",
  }),
  KISY: Object.freeze({
    bodyModelCode: "KIS_M",
    faceCode: "KIS",
    modelSha256: "1c3d7af0feefec70746dbb887257c4adb0c2ef3971a3889d1768f6406a4c9639",
    tableSha256: "406779572b41f7432de473b177762901ffe10a56effddba4ac2f23ec8273cd6c",
    posePath: storyPosePath,
  }),
  TAIJ: Object.freeze({
    bodyModelCode: "SYU_M",
    faceCode: "SYU",
    modelSha256: "2452a00d85865f4393fc6eec0c284b3204588ec6c300345a5d8609878a4f9f63",
    tableSha256: "03f5e59373b83a5ee8aaac3dcdccada228b0b8d3fef33d82eda094005e2f1ba6",
    posePath: storyPosePath,
  }),
  JIMY: Object.freeze({
    bodyModelCode: "JIM_M",
    faceCode: "JIM",
    modelSha256: "cd3745f0013755393fddc119f89365b1cfb68e2522626d34530c422c387aedf1",
    tableSha256: "6f289a2dea03c347485a0504afd92af28b0a5591d95675f2d78297423b0bd3d0",
    posePath: storyPosePath,
  }),
  HORS: Object.freeze({
    bodyModelCode: "TAT_M",
    faceCode: "TAT",
    modelSha256: "6c8584dbead4218d9b6f5c993cee1a303dc457dcfcbb8bca7e839f621fd323b9",
    tableSha256: "c8cef6d0d674f90313c27e170c7611db761c3eaaf368afa3b0184be02c1782d5",
    posePath: storyPosePath,
  }),
  CHRL: Object.freeze({
    bodyModelCode: "BIS_L",
    faceCode: "BIS",
    modelSha256: "71f93a590becbc04eea6a0d22ba3516a107d3b732c4861ebe31112730e7ff085",
    tableSha256: "53e8538c3fb03e678d76e46679ffc45b8a0a2c41686e3e355cddebfcdf499060",
    posePath: storyPosePath,
  }),
  CHAI: Object.freeze({
    bodyModelCode: "CHA_M",
    faceCode: "CHA",
    modelSha256: "541462eec5ce4ce35ad154ae5dcc8430d296821ec4712431ca5d48144d71d275",
    tableSha256: "d2a46017ce913e1b3ea2b275b92b6a6d6b6016d5e6dae9e9f162a9d9d3a16da5",
    posePath: storyPosePath,
  }),
  MARK: Object.freeze({
    bodyModelCode: "GIC_L",
    faceCode: "GIC",
    modelSha256: "27caec3cacea637e910ec92afb3e1cfc1a93a719087506c5e229b353bd61cf42",
    tableSha256: "42dc3a45270504f41598cedefeb2ace7ca3eb762ea20c31a87e3743f0da56a80",
    posePath: storyPosePath,
  }),
  TERY: Object.freeze({
    bodyModelCode: "ACS_M",
    faceCode: "ACS",
    modelSha256: "a3f1f6671999e0e0f815d95f9027530610090ebadb806748df7e5856ddc3b426",
    tableSha256: "8cb0ad733df0d093bea52fb5388c1a9d17c50f6c8b6ee0cd049bf95a84e4d0be",
    posePath: storyPosePath,
  }),
  GORO: Object.freeze({
    bodyModelCode: "KMB_L",
    faceCode: "KMB",
    modelSha256: "f42e297d0dc3ac1b07a9d918f11ae9bf0cf0396cf95d843df440be548b871606",
    tableSha256: "3e7ee20e4bc9dda2868de6265176e892682a0561f587625bae1035a0a6084cb8",
    posePath: storyPosePath,
  }),
  TMRA: Object.freeze({
    bodyModelCode: "KWD_L",
    faceCode: "KWD",
    modelSha256: "91b25d71ecf08c79189efe0a7ad395a6d8f6ee8376ff012d9a03c399cc1173a1",
    tableSha256: "5aa6b6d37ee06dfd8666f5f673c2cbebfe1e6c54c17e01dc760f17a2bec765e8",
    posePath: storyPosePath,
  }),
  HINA: Object.freeze({
    bodyModelCode: "MIB_L",
    faceCode: "MIB",
    modelSha256: "58584dfa6e450d4370248e965291e1f7609d87e954c3f22cc20d259b71fe1746",
    tableSha256: "94f41010b0be51e180ccc6f5bb132139376b18ceff3de620b9f269ecf0adb9c2",
    posePath: storyPosePath,
  }),
  STSI: Object.freeze({
    bodyModelCode: "KMA_L",
    faceCode: "KMA",
    modelSha256: "1189ee1c40633266345bfc647c478ea769edbc588588cce896d1dd9175364bc4",
    tableSha256: "11fffd78c47c43c93c60d50705134375e38256e09cf8e937c0a0ebad873128bb",
    posePath: storyPosePath,
  }),
  SYZU: Object.freeze({
    bodyModelCode: "KOG_L",
    faceCode: "KOG",
    modelSha256: "10c42f179ce5940a0e8721e633ecdf28efc3b93251133ab9c1caa7a26833c89d",
    tableSha256: "8fb2497cf87f2aa3fd914a2bc4f05fafdfe2cb8c2dacb464857a77f02ce61598",
    posePath: storyPosePath,
  }),
  OISI: Object.freeze({
    bodyModelCode: "KOT_L",
    faceCode: "KOT",
    modelSha256: "284f109c9595fcd1a585b13647816fd7421c8f17f847dbcc2ca8f98f8e331b52",
    tableSha256: "129214bf17cd9bba03a6e79dae64278d7730fe2340128ca1007a1a4aeaaf36d2",
    posePath: storyPosePath,
  }),
  ASDA: Object.freeze({
    bodyModelCode: "KAS_L",
    faceCode: "KAS",
    modelSha256: "5bab0e06eb5f03cca6f0b8c09270b0a111f9d6416a48a649f8d1f06d7199c6ea",
    tableSha256: "7a93faeaca855f02fbd97a502bed81293a1f993441623679505142ca9aa034d3",
    posePath: storyPosePath,
  }),
  CATM: Object.freeze({
    bodyModelCode: "KC1_M",
    faceCode: "KC1",
    modelSha256: "d50630135c1a818fdee975c216cd861f7e010dae10243f0c2bc8faf9af7da8f9",
    tableSha256: "947cb29bd29079170cd47acd1dd25dd56425a7e41ea5e73a44fd0fbb50e037a1",
    posePath: storyPosePath,
  }),
  ETKO: Object.freeze({
    bodyModelCode: "JOJ_L",
    faceCode: "JOJ",
    modelSha256: "6e60de0f13546b7dd430529f8317277fb1090a30983003ddefb2e251fabb165d",
    tableSha256: "42e9fc43a449bb5d4c77ab211f4ce4a3e7433c83e423efa8152867b29a26e848",
    posePath: storyPosePath,
  }),
  HISA: Object.freeze({
    bodyModelCode: "FRO_L",
    faceCode: "FRO",
    modelSha256: "07fe1115df76a2330f2100dea6e8cd6bce541497170bc624647be54313445ed5",
    tableSha256: "edc760766b24ca838bb5e267d8426874ad48b419843ab475bd334dffc890abaf",
    posePath: storyPosePath,
  }),
  MEGM: Object.freeze({
    bodyModelCode: "SIA_L",
    faceCode: "SIA",
    modelSha256: "cdf8e86c8081cc367b6f60f516f9c403fccae0a67e1641886992ed1efca9f5e5",
    tableSha256: "96e80d642a2426f08826669f34619334d82c8ef25d1e6eed42d5f29b6a6f8e3e",
    posePath: storyPosePath,
  }),
});
const expectedVariants = Object.freeze({
  // JAKR normally resolves to the adult JKA face. SAKR authors the same actor
  // tag with the archive-local young-Ryo JKB body and therefore selects this
  // exact named presentation variant at the package boundary.
  JKB: Object.freeze({
    actorTag: "JAKR",
    bodyModelCode: "JKB_M",
    faceCode: "JKB",
    modelSha256: "311a4f734f2f5f4e28156a2b8ccdfd04429711ee8592721653e3e892bcdafb9f",
    tableSha256: "ca13ce45c2c5e1829c87c9144d5e5f8f2e1fc0a43f3a5fd186821f71bcedc8ff",
    posePath: jkbPosePath,
  }),
  // Both exact NZM bodies use the NZM FACE shell, but are independent entries:
  // do not generalize this into automatic _L/_M body compatibility.
  NZM_M: Object.freeze({
    ...expected.HRSK,
    actorTag: "HRSK",
    bodyModelCode: "NZM_M",
  }),
  // Charlie uses BIS_L in Dobuita and BIK_L in harbor interrogation (MBQC.PKS).
  BIK: Object.freeze({
    actorTag: "CHRL",
    bodyModelCode: "BIK_L",
    faceCode: "BIK",
    modelSha256: "4223b3fad6a510fca4d8075bd464c832a332096da72e6c5b20c40b6a316f502d",
    tableSha256: "53e1e787a425b8f7187f13d99867ee371b65f420dd51726d6e65cdb116904dfd",
    posePath: bikPosePath,
  }),
});

const sha256 = value => createHash("sha256").update(value).digest("hex");
const relative = filename => path.relative(root, filename).replaceAll(path.sep, "/");

function exactAsset(source, destination, expectedHash) {
  const value = readFileSync(source);
  const actualHash = sha256(value);
  if (actualHash !== expectedHash) {
    throw new Error(`${relative(source)} changed: ${actualHash}`);
  }
  copyFileSync(source, destination);
  return Object.freeze({
    path: relative(destination),
    sourcePath: relative(source),
    byteLength: value.byteLength,
    sha256: actualHash,
  });
}

mkdirSync(outputDirectory, { recursive: true });
const poses = (actorTag, actorPosePath = posePath) => {
  const poseBytes = readFileSync(actorPosePath);
  return Object.freeze({
  path: relative(actorPosePath),
  byteLength: poseBytes.byteLength,
  sha256: sha256(poseBytes),
  generatedBy: "tools/animation/extract_native_face_poses.py",
  actorTag,
  });
};
function buildFacialAsset(actorTag, definition) {
  const modelName = `${definition.faceCode}_F.MT5`;
  const tableName = `${definition.faceCode}_FTBL.BIN`;
  return Object.freeze({
    actorTag,
    bodyModelCode: definition.bodyModelCode,
    faceCode: definition.faceCode,
    attachmentRenderKey: -67,
    faceRootRenderKey: 3,
    eyeRenderKeys: Object.freeze([77, 78]),
    model: exactAsset(
      path.join(sourceDirectory, modelName),
      path.join(outputDirectory, modelName),
      definition.modelSha256,
    ),
    table: exactAsset(
      path.join(sourceDirectory, tableName),
      path.join(outputDirectory, tableName),
      definition.tableSha256,
    ),
    poses: poses(actorTag, definition.posePath),
  });
}

const facialAssets = {
  AKIR: {
    ...op00Inventory.facialAssets.AKIR,
    poses: poses("AKIR"),
  },
};
for (const [actorTag, definition] of Object.entries(expected)) {
  facialAssets[actorTag] = buildFacialAsset(actorTag, definition);
}
const facialVariants = Object.fromEntries(Object.entries(expectedVariants).map(
  ([variantId, definition]) => [
    variantId,
    buildFacialAsset(definition.actorTag, definition),
  ],
));
// TGMA already publishes this exact alternate Fuku body/face pair and native
// TALK output. Reuse it across scenes (including GMCT), not another copy or
// the incompatible FUK face selected by the actor's logical name.
const fub = tgmaManifest.facialAssets.FUKU;
if (fub.bodyModelCode !== "FUB_M" || fub.faceCode !== "FUB") {
  throw new Error("TGMA no longer supplies the exact FUB facial variant");
}
for (const record of [fub.model, fub.table, fub.poses]) {
  if (sha256(readFileSync(path.join(root, record.path))) !== record.sha256) {
    throw new Error(`Shared FUB asset changed: ${record.path}`);
  }
}
facialVariants.FUB = fub;

const manifest = {
  schema: "new-yokosuka-native-face-pack-v1",
  generatedBy: "tools/cutscenes/build_native_face_pack.mjs",
  evidenceBoundary: "Ryo reuses the exact OP00 FACE/FTBL assets. Declared body variants use pinned original FACE/FTBL pairs; TALK poses are evaluated by the original SH-4 function. Speech follows matching SRF mouth cues when present. Asset binding alone does not verify every scene's expressions, camera shots or speech coverage.",
  facialAssets,
  facialVariants,
};
writeFileSync(
  path.join(outputDirectory, "manifest.generated.json"),
  `${JSON.stringify(manifest, null, 2)}\n`,
);
console.log(`Wrote exact native face pack to ${relative(outputDirectory)}`);
