const GENERATED_FUNCTION_PROLOGUE = Object.freeze([
  0x2de6, // mov.l r14,@-r13
  0x4d22, // sts.l pr,@-r13
]);

function offsetHex(value) {
  return `0x${value.toString(16)}`;
}

function requireBytes(bytes) {
  if (
    !bytes
    || typeof bytes.length !== "number"
    || typeof bytes.readUInt16LE !== "function"
    || typeof bytes.readUInt32LE !== "function"
  ) {
    throw new TypeError("native ASEQ ownership requires a Node.js byte buffer");
  }
  return bytes;
}

function requireOffset(bytes, value, label) {
  if (!Number.isSafeInteger(value) || value < 0 || value + 2 > bytes.length) {
    throw new RangeError(`${label} is outside the native program`);
  }
  return value;
}

function signedByte(value) {
  return value < 0x80 ? value : value - 0x100;
}

function pcRelativeLong(bytes, instructionOffset, register) {
  const instruction = bytes.readUInt16LE(instructionOffset);
  if ((instruction & 0xff00) !== (0xd000 | (register << 8))) {
    throw new Error(
      `expected a PC-relative r${register} load at ${offsetHex(instructionOffset)}`,
    );
  }
  const literalOffset = ((instructionOffset + 4) & ~3) + (instruction & 0xff) * 4;
  if (literalOffset < 0 || literalOffset + 4 > bytes.length) {
    throw new Error(
      `PC-relative load at ${offsetHex(instructionOffset)} leaves the native program`,
    );
  }
  return {
    literalOffset,
    value: bytes.readUInt32LE(literalOffset),
  };
}

function isGeneratedFunctionPrologue(bytes, offset) {
  return (
    offset >= 0
    && offset + 8 <= bytes.length
    && bytes.readUInt16LE(offset) === GENERATED_FUNCTION_PROLOGUE[0]
    && bytes.readUInt16LE(offset + 2) === GENERATED_FUNCTION_PROLOGUE[1]
    && (bytes.readUInt16LE(offset + 4) & 0xff00) === 0x7d00
    && bytes.readUInt16LE(offset + 6) === 0x6ed3
  );
}

export function nativeAseqGeneratedFunctionBounds(bytesValue, functionOffsetValue) {
  const bytes = requireBytes(bytesValue);
  const functionOffset = requireOffset(bytes, functionOffsetValue, "native function offset");
  if (!isGeneratedFunctionPrologue(bytes, functionOffset)) {
    throw new Error(
      `native ASEQ function ${offsetHex(functionOffset)} has no generated SH-4 prologue`,
    );
  }
  let functionEndOffset = bytes.length;
  for (let offset = functionOffset + 2; offset + 8 <= bytes.length; offset += 2) {
    if (isGeneratedFunctionPrologue(bytes, offset)) {
      functionEndOffset = offset;
      break;
    }
  }
  return Object.freeze({ functionOffset, functionEndOffset });
}

export function nativeAseqGoverningActivityFrame(
  bytesValue,
  functionOffsetValue,
  callFileOffsetValue,
) {
  const bytes = requireBytes(bytesValue);
  const callFileOffset = requireOffset(bytes, callFileOffsetValue, "native call offset");
  const { functionOffset, functionEndOffset } = nativeAseqGeneratedFunctionBounds(
    bytes,
    functionOffsetValue,
  );
  if (callFileOffset < functionOffset || callFileOffset >= functionEndOffset) {
    throw new Error(
      `native call ${offsetHex(callFileOffset)} is outside function `
      + `${offsetHex(functionOffset)}..${offsetHex(functionEndOffset)}`,
    );
  }

  const candidates = [];
  for (
    let offset = functionOffset;
    offset < callFileOffset && offset + 18 <= functionEndOffset;
    offset += 2
  ) {
    // Generated callbacks use a disp4 load, or an immediate r0 index when
    // their frame field exceeds that encoding's range. Word loads sign-extend
    // in SH-4; neither form needs an invented per-scene clock/offset override.
    // Keep compare/branch offsets relative to the final load into r4.
    const wordLoad = (bytes.readUInt16LE(offset) & 0xfff0) === 0x85e0
      && bytes.readUInt16LE(offset + 2) === 0x6403;
    const indexedLoad = (bytes.readUInt16LE(offset) & 0xff00) === 0xe000
      && [0x04ed, 0x04ee].includes(bytes.readUInt16LE(offset + 2));
    const compareOffset = offset + (wordLoad || indexedLoad ? 2 : 0);
    if (
      (!wordLoad && !indexedLoad && (bytes.readUInt16LE(offset) & 0xfff0) !== 0x54e0)
      || compareOffset + 18 > functionEndOffset
      || bytes.readUInt16LE(compareOffset + 4) !== 0x3450
      || bytes.readUInt16LE(compareOffset + 6) !== 0x344a
      || bytes.readUInt16LE(compareOffset + 8) !== 0x6043
      || bytes.readUInt16LE(compareOffset + 10) !== 0x8800
    ) continue;
    const frameInstruction = bytes.readUInt16LE(compareOffset + 2);
    let frame = null;
    if ((frameInstruction & 0xff00) === 0xe500) {
      frame = signedByte(frameInstruction & 0xff);
    } else if ((frameInstruction & 0xff00) === 0xd500) {
      frame = pcRelativeLong(bytes, compareOffset + 2, 5).value;
    }
    const branch = bytes.readUInt16LE(compareOffset + 12);
    const blockStart = (
      (branch & 0xff00) === 0x8b00
      || (branch & 0xff00) === 0x8900
    ) ? compareOffset + 16 + signedByte(branch & 0xff) * 2 : null;
    const skipLoad = bytes.readUInt16LE(compareOffset + 14);
    const blockEnd = (
      (skipLoad & 0xff00) === 0xd100
      && bytes.readUInt16LE(compareOffset + 16) === 0x0123
    ) ? compareOffset + 20 + (pcRelativeLong(bytes, compareOffset + 14, 1).value | 0) : null;
    if (
      Number.isInteger(frame)
      && Number.isInteger(blockStart)
      && Number.isInteger(blockEnd)
      && blockStart <= callFileOffset
      && callFileOffset < blockEnd
      && blockEnd <= functionEndOffset
    ) candidates.push({ offset, frame });
  }
  const result = candidates.at(-1);
  if (!result || result.frame < 0) {
    throw new Error(
      `native call ${offsetHex(callFileOffset)} has no governing ASEQ frame`,
    );
  }
  return result.frame;
}

function matchFrameFieldLoad(bytes, offset, endOffset, register) {
  if (offset + 2 > endOffset) return null;
  const first = bytes.readUInt16LE(offset);
  if ((first & 0xfff0) === (0x50e0 | (register << 8))) {
    return { size: 2, key: `disp4:${first & 0xf}` };
  }
  if (offset + 4 > endOffset) return null;
  const second = bytes.readUInt16LE(offset + 2);
  if ((first & 0xfff0) === 0x85e0 && second === (0x6003 | (register << 8))) {
    return { size: 4, key: `word:${first & 0xf}` };
  }
  if (
    (first & 0xff00) === 0xe000
    && (
      second === (0x00ed | (register << 8))
      || second === (0x00ee | (register << 8))
    )
  ) {
    return { size: 4, key: `idx:${first & 0xff}:${second & 0xf}` };
  }
  return null;
}

function matchConstantLoad(bytes, offset, register) {
  const instruction = bytes.readUInt16LE(offset);
  if ((instruction & 0xff00) === (0xe000 | (register << 8))) {
    return signedByte(instruction & 0xff);
  }
  if ((instruction & 0xff00) === (0xd000 | (register << 8))) {
    return pcRelativeLong(bytes, offset, register).value;
  }
  return null;
}

export function nativeAseqGoverningActivityRange(
  bytesValue,
  functionOffsetValue,
  callFileOffsetValue,
) {
  const bytes = requireBytes(bytesValue);
  const callFileOffset = requireOffset(bytes, callFileOffsetValue, "native call offset");
  const { functionOffset, functionEndOffset } = nativeAseqGeneratedFunctionBounds(
    bytes,
    functionOffsetValue,
  );
  const candidates = [];
  for (
    let offset = functionOffset;
    offset < callFileOffset && offset + 28 <= functionEndOffset;
    offset += 2
  ) {
    const lowLoad = matchFrameFieldLoad(bytes, offset, functionEndOffset, 4);
    if (!lowLoad) continue;
    const lowConstOffset = offset + lowLoad.size;
    if (lowConstOffset + 6 > functionEndOffset) continue;
    const lowBound = matchConstantLoad(bytes, lowConstOffset, 5);
    if (!Number.isInteger(lowBound)) continue;
    const lowCmp = bytes.readUInt16LE(lowConstOffset + 2);
    if (
      (lowCmp !== 0x3457 && lowCmp !== 0x3453)
      || bytes.readUInt16LE(lowConstOffset + 4) !== 0x344a
    ) continue;

    const highLoadOffset = lowConstOffset + 6;
    const highLoad = matchFrameFieldLoad(bytes, highLoadOffset, functionEndOffset, 5);
    if (!highLoad || highLoad.key !== lowLoad.key) continue;
    const highConstOffset = highLoadOffset + highLoad.size;
    if (highConstOffset + 18 > functionEndOffset) continue;
    const highBound = matchConstantLoad(bytes, highConstOffset, 6);
    if (!Number.isInteger(highBound)) continue;
    const highCmp = bytes.readUInt16LE(highConstOffset + 2);
    if (
      (highCmp !== 0x3657 && highCmp !== 0x3653)
      || bytes.readUInt16LE(highConstOffset + 4) !== 0x355a
      || bytes.readUInt16LE(highConstOffset + 6) !== 0x2459
      || bytes.readUInt16LE(highConstOffset + 8) !== 0x6043
      || bytes.readUInt16LE(highConstOffset + 10) !== 0x8800
    ) continue;
    const branchOffset = highConstOffset + 12;
    const branch = bytes.readUInt16LE(branchOffset);
    const skipLoad = bytes.readUInt16LE(branchOffset + 2);
    if (
      (branch & 0xff00) !== 0x8b00
      || (skipLoad & 0xff00) !== 0xd100
      || bytes.readUInt16LE(branchOffset + 4) !== 0x0123
    ) continue;
    const blockStart = branchOffset + 4 + signedByte(branch & 0xff) * 2;
    const blockEnd = branchOffset + 8 + (pcRelativeLong(bytes, branchOffset + 2, 1).value | 0);
    if (
      blockStart <= callFileOffset
      && callFileOffset < blockEnd
      && blockEnd <= functionEndOffset
    ) candidates.push({
      offset,
      firstFrame: lowCmp === 0x3457 ? lowBound + 1 : lowBound,
      lastFrame: highCmp === 0x3657 ? highBound - 1 : highBound,
    });
  }
  const result = candidates.at(-1);
  if (
    !result
    || result.firstFrame < 0
    || result.lastFrame < result.firstFrame
  ) throw new Error(
    `native call ${offsetHex(callFileOffset)} has no governing ASEQ range`,
  );
  return Object.freeze({
    firstFrame: result.firstFrame,
    lastFrame: result.lastFrame,
  });
}

export function deriveNativeAseqCallOwnership({
  bytes: bytesValue,
  trackFunctions,
  callFileOffset: callFileOffsetValue,
} = {}) {
  const bytes = requireBytes(bytesValue);
  const callFileOffset = requireOffset(bytes, callFileOffsetValue, "native call offset");
  if (!Array.isArray(trackFunctions) || trackFunctions.length === 0) {
    throw new TypeError("native ASEQ ownership requires track functions");
  }

  const owners = [];
  const seenTracks = new Set();
  const seenFunctions = new Set();
  for (const entry of trackFunctions) {
    if (!Number.isSafeInteger(entry?.trackIndex) || entry.trackIndex < 0) {
      throw new TypeError("native ASEQ track index must be non-negative");
    }
    if (seenTracks.has(entry.trackIndex)) {
      throw new Error(`native ASEQ track ${entry.trackIndex} has duplicate functions`);
    }
    seenTracks.add(entry.trackIndex);
    if (!Number.isSafeInteger(entry.functionOffset)) continue;
    if (seenFunctions.has(entry.functionOffset)) {
      throw new Error(
        `native ASEQ function ${offsetHex(entry.functionOffset)} has duplicate tracks`,
      );
    }
    seenFunctions.add(entry.functionOffset);
    const bounds = nativeAseqGeneratedFunctionBounds(bytes, entry.functionOffset);
    if (
      bounds.functionOffset <= callFileOffset
      && callFileOffset < bounds.functionEndOffset
    ) owners.push({ trackIndex: entry.trackIndex, ...bounds });
  }
  if (owners.length !== 1) {
    throw new Error(
      `native call ${offsetHex(callFileOffset)} expected one ASEQ track owner; `
      + `found ${owners.length}`,
    );
  }
  const owner = owners[0];
  return Object.freeze({
    trackIndex: owner.trackIndex,
    frame: nativeAseqGoverningActivityFrame(
      bytes,
      owner.functionOffset,
      callFileOffset,
    ),
    functionOffset: owner.functionOffset,
    functionEndOffset: owner.functionEndOffset,
  });
}
// A call reached only through the "ASEQ finished" postlude is cleanup, not a frame-zero
// command merely because it has no frame comparison of its own.
export function isNativeAseqTerminalCall(nativeFunction, callFileOffset) {
  const blocks = new Map((nativeFunction?.blocks || []).map(block => [block.id, block]));
  const trace = start => {
    const pending = [start];
    const seen = new Set();
    let found = false, invalid = false, activityBoundary = false;
    while (pending.length) {
      const id = pending.pop();
      if (seen.has(id)) continue;
      seen.add(id);
      const block = blocks.get(id);
      if (!block) { invalid = true; break; }
      if (block.actions.some(value => value.operationId === 0x50)) {
        activityBoundary = true;
        continue;
      }
      if (block.actions.some(value => value.callFileOffset === callFileOffset)) {
        found = true;
        // Only prove the path up to this command. A later coroutine-deactivate
        // request can still have a syntactic CFG edge back into the scheduler;
        // that does not turn an already-proven cleanup into a playback command.
        continue;
      }
      // Fades/countdowns can yield or loop after playback finishes. They may
      // not re-enter a playback poll or start another activity: that would
      // make this command's phase ambiguous rather than prove cleanup.
      pending.push(...block.successors);
    }
    return { found, invalid, activityBoundary };
  };
  for (const action of [...blocks.values()].flatMap(block => block.actions)) {
    if (action.semanticId !== "native-operation-0050-aseq-activity-control"
      || action.arguments[0]?.value !== 0xffffffff
      || action.resultComparison?.comparison !== "equal"
      || action.resultComparison.constant !== 0) continue;
    const branch = action.resultComparison.resolvedBranch;
    const finished = trace(branch?.comparisonTrueSuccessor);
    if (!finished.found || finished.invalid || finished.activityBoundary) continue;
    // Reachability from completion alone is insufficient: a common block may
    // also run during playback. Stop at the next ASEQ poll when checking the
    // unfinished branch, otherwise every ordinary loop eventually finishes.
    const playing = trace(branch?.comparisonFalseSuccessor);
    const entry = trace(nativeFunction.entryBlock);
    if (!playing.found && !playing.invalid && !entry.found && !entry.invalid) return true;
  }
  return false;
}

// A selected activity may be guarded by a room flag or the delayed-stop latch.
// Do not emulate the predicate: prove one branch is a return without visual state changes and the
// other reaches this callback's ASEQ start synchronously. This conditions setup
// on the activity actually playing, not on an invented room-state value.
function normalPlaybackEntry(nativeFunction, branch, functions) {
  if (branch.successors.length !== 2 || !["bf", "bt", "bf/s", "bt/s"].includes(branch.terminator?.mnemonic)) return null;
  const classify = (id, seen = new Set(), empty = true) => {
    const block = nativeFunction.blocks.find(block => block.id === id);
    if (!block || seen.has(id)) return null;
    for (const action of block.actions) {
      // Audio-only cleanup does not change hand/prop state or start a movie.
      // Keep it outside this visual-data extraction; other side effects reject
      // the non-playing branch rather than inventing an initial pose.
      if (action.semanticId === "sound-command-dispatch") continue;
      empty = false;
      const arg = action.arguments?.[0];
      if (action.operationId === 0x50 && ((arg?.kind === "frame-field" && arg.offset === nativeFunction.frameArgumentBase)
        || (arg?.kind === "constant" && arg.value >= 0 && arg.value < 70))) return "start";
      if (["runtimeInterfaceCall", "coroutineContinuationTransfer", "childCoroutineLaunch"].includes(action.kind)
        || (action.kind === "directCall" && !isSynchronousHelper(
          functions.find(fn => fn.id === action.targetFileOffset), functions,
        ))) return null;
    }
    if (!block.successors.length) return empty ? "return" : null;
    const paths = block.successors.map(next => classify(next, new Set([...seen, id]), empty));
    return paths.every(kind => kind === paths[0]) ? paths[0] : null;
  };
  const kinds = branch.successors.map(id => classify(id));
  return kinds.includes("start") && kinds.includes("return")
    ? branch.successors[kinds.indexOf("start")] : null;
}

export function isSynchronousHelper(fn, functions, ancestors = new Set()) {
  if (!fn || ancestors.has(fn.id) || fn.unresolvedControlTransfers?.length) return false;
  const walk = (id, seen = new Set()) => {
    const block = fn.blocks.find(block => block.id === id);
    if (!block || seen.has(id) || (block.terminator
      && !["bra", "braf", "bf", "bt", "bf/s", "bt/s"].includes(block.terminator.mnemonic))) return false;
    if (block.actions.some(action => ["runtimeInterfaceCall", "coroutineContinuationTransfer", "childCoroutineLaunch"].includes(action.kind)
      || (action.kind === "directCall" && !isSynchronousHelper(
        functions.find(child => child.id === action.targetFileOffset), functions, new Set([...ancestors, fn.id]),
      )))) return false;
    return block.successors.every(next => walk(next, new Set([...seen, id])));
  };
  return walk(fn.entryBlock);
}

// Stop at other control flow or scheduler boundaries: missing gates fail.
export function nativeAseqCallbackFrame(bytes, callbackFunction, nativeFunction, operation, functions = []) {
  const seen = new Set();
  let id = nativeFunction.entryBlock;
  let activityStarted = false;
  while (id && !seen.has(id)) {
    seen.add(id);
    const block = nativeFunction.blocks.find(block => block.id === id);
    if (!block) break;
    for (const action of block.actions) {
      if (action === operation) return 0;
      if (action.operationId === 0x50 && (action.arguments?.[0]?.kind === "frame-field"
        || (action.arguments?.[0]?.kind === "constant" && (action.arguments[0].value | 0) >= 0))) activityStarted = true;
      if (action.kind === "directCall" && isSynchronousHelper(
        functions.find(fn => fn.id === action.targetFileOffset), functions,
      )) continue;
      if (["directCall", "runtimeInterfaceCall", "coroutineContinuationTransfer"].includes(action.kind)) {
        return nativeAseqGoverningActivityFrame(bytes, callbackFunction, Number(operation.callFileOffset));
      }
    }
    const entryAfterGuard = !activityStarted && normalPlaybackEntry(nativeFunction, block, functions);
    if (entryAfterGuard) { id = entryAfterGuard; continue; }
    if ((block.terminator && !["bra", "braf"].includes(block.terminator.mnemonic))
      || block.successors.length !== 1) break;
    id = block.successors[0];
  }
  return nativeAseqGoverningActivityFrame(bytes, callbackFunction, Number(operation.callFileOffset));
}
