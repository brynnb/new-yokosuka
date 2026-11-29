import { create } from "zustand";

export const useCutsceneReview = create(() => ({ session: null, transport: null }));

export function setCutsceneReviewSession(session) {
  useCutsceneReview.setState({ session, transport: null });
}

export function updateCutsceneReviewTransport(state) {
  if (!useCutsceneReview.getState().session) return;
  useCutsceneReview.setState({ transport: state?.active ? state : null });
}

export function formatReviewTime(milliseconds) {
  const tenths = Math.max(0, Math.floor(milliseconds / 100));
  const minutes = Math.floor(tenths / 600);
  const seconds = String(Math.floor(tenths / 10) % 60).padStart(2, "0");
  return `${minutes}:${seconds}.${tenths % 10}`;
}
