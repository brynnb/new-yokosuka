const prefix = "new-yokosuka.cutscene-review.comments.v1:";
const keyFor = sceneId => prefix + sceneId;
const reviewerKey = "new-yokosuka.cutscene-review.reviewer.v1";
let sessionReviewerId;

export function getReviewReviewerId(storage) {
  try {
    storage ??= globalThis.localStorage;
    const saved = storage.getItem(reviewerKey);
    if (/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(saved)) return saved;
    const id = crypto.randomUUID();
    storage.setItem(reviewerKey, id);
    return id;
  } catch {
    return sessionReviewerId ??= crypto.randomUUID();
  }
}

export function hasReviewDeletionReceipt({ receiptId, deleteToken }) {
  return Number.isSafeInteger(receiptId) && receiptId > 0
    && typeof deleteToken === "string" && /^[a-f0-9]{64}$/.test(deleteToken);
}

export function readReviewComments(sceneId, storage) {
  try {
    const records = JSON.parse((storage ?? globalThis.localStorage).getItem(keyFor(sceneId)) ?? "[]");
    return Array.isArray(records) ? records.filter(record =>
      typeof record?.id === "string" && typeof record.comment === "string"
      && Number.isInteger(record.positionMs) && record.positionMs >= 0
      && record.positionMs <= 86_400_000) : [];
  } catch {
    return [];
  }
}

export function storeReviewComment(sceneId, note, storage = globalThis.localStorage) {
  const comments = [...readReviewComments(sceneId, storage), note]
    .sort((a, b) => a.positionMs - b.positionMs);
  storage.setItem(keyFor(sceneId), JSON.stringify(comments));
  return comments;
}

export function removeReviewComment(sceneId, id, storage = globalThis.localStorage) {
  const comments = readReviewComments(sceneId, storage).filter(note => note.id !== id);
  storage.setItem(keyFor(sceneId), JSON.stringify(comments));
}
