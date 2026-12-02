import { readFile, writeFile } from "node:fs/promises";

// Version-guarded Babylon 9.18 performance patches (ported from TerraSunder):
// 1. Replace `for (const child of this._children)` in TransformNode.markAsDirty
//    with an indexed loop so moving NPCs, bones, and attachments do not
//    allocate an ArrayIterator on every dirty propagation step.
// 2. Cache prototype property name lists in DeepCopier.GetAllPropertyNames
//    so cloning character/prop hierarchies avoids repeated O(P^2) walks.
const transformNodeFile = new URL(
  import.meta.resolve("@babylonjs/core/Meshes/transformNode.pure.js"),
);
const deepCopierFile = new URL(
  import.meta.resolve("@babylonjs/core/Misc/deepCopier.js"),
);
const { version } = JSON.parse(
  await readFile(new URL("../package.json", transformNodeFile), "utf8"),
);
if (version !== "9.18.0") {
  throw new Error(
    `Review Babylon performance patches when upgrading @babylonjs/core (found ${version}).`,
  );
}

async function patchRegex(file, original, replacement, installed) {
  const source = await readFile(file, "utf8");
  if (installed.test(source)) return false;
  if ([...source.matchAll(original)].length !== 1) {
    throw new Error(`Unexpected Babylon implementation in ${file.pathname}`);
  }
  await writeFile(file, source.replace(original, replacement));
  return true;
}

async function patchExact(file, before, after) {
  const source = await readFile(file, "utf8");
  if (source.includes(after)) return false;
  if (source.split(before).length !== 2) {
    throw new Error(`Unexpected Babylon implementation in ${file.pathname}`);
  }
  await writeFile(file, source.replace(before, after));
  return true;
}

await patchRegex(
  transformNodeFile,
  /for \(const child of this\._children\) \{(\s+)child\.markAsDirty\(property\);/g,
  "for (let i = 0, children = this._children; i < children.length; i++) {$1children[i].markAsDirty(property);",
  /for \(let i = 0, children = this\._children; i < children\.length; i\+\+\) \{\s+children\[i\]\.markAsDirty\(property\);/,
);

await patchExact(
  deepCopierFile,
  `function GetAllPropertyNames(obj) {
    const props = [];
    do {
        const propNames = Object.getOwnPropertyNames(obj);
        for (const prop of propNames) {
            if (props.indexOf(prop) === -1) {
                props.push(prop);
            }
        }
    } while ((obj = Object.getPrototypeOf(obj)));
    return props;
}`,
  `const _protoPropertyCache = new WeakMap();
function GetProtoPropertyNames(proto) {
    if (!proto) {
        return [];
    }
    let cached = _protoPropertyCache.get(proto);
    if (!cached) {
        const seen = new Set();
        let cur = proto;
        while (cur) {
            const propNames = Object.getOwnPropertyNames(cur);
            for (let i = 0; i < propNames.length; i++) {
                seen.add(propNames[i]);
            }
            cur = Object.getPrototypeOf(cur);
        }
        cached = Array.from(seen);
        _protoPropertyCache.set(proto, cached);
    }
    return cached;
}
function GetAllPropertyNames(obj) {
    const protoProps = GetProtoPropertyNames(Object.getPrototypeOf(obj));
    const ownNames = Object.getOwnPropertyNames(obj);
    if (!ownNames.length) {
        return protoProps;
    }
    const seen = new Set(protoProps);
    const props = protoProps.slice();
    for (let i = 0; i < ownNames.length; i++) {
        const prop = ownNames[i];
        if (!seen.has(prop)) {
            seen.add(prop);
            props.push(prop);
        }
    }
    return props;
}`,
);
