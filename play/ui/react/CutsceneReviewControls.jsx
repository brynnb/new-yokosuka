import { useRef, useState } from "react";
import { AlertDialog, Button, Card, Flex, TextArea } from "@radix-ui/themes";
import { formatReviewTime, useCutsceneReview } from "./cutsceneReviewStore.js";
import { getReviewReviewerId, hasReviewDeletionReceipt, readReviewComments, removeReviewComment, storeReviewComment } from "./cutsceneReviewComments.js";
import "../../styles/cutscene-review.css";

const feedbackURL = "/api/cutscene-review/feedback";

function ReviewToolbar({ session, transport, onCommentSent, deleting }) {
  const [note, setNote] = useState(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState("");
  const ready = Boolean(transport && Number.isFinite(transport.elapsedSeconds));
  const time = ready ? Math.round(transport.elapsedSeconds * 1000) : 0;
  const busy = Boolean(transport?.seeking);
  const canComment = ready && !busy && (transport.canPause || transport.canSeekForward);

  function startNote() {
    // Read the live frame clock instead of the last throttled UI update.
    const current = session.readTransport();
    if (!current?.active || current.seeking || !Number.isFinite(current.elapsedSeconds)
      || !(current.canPause || current.canSeekForward)) return;
    const positionMs = Math.max(0, Math.round(current.elapsedSeconds * 1000));
    if (current.canPause !== false && !current.paused) session.setPaused(true);
    setNote({ positionMs, comment: "", cue: session.captureCue() });
    setReceipt("");
    setError("");
  }

  async function submit(event) {
    event.preventDefault();
    if (!note?.comment.trim() || sending) return;
    setSending(true);
    setError("");
    try {
      const response = await fetch(feedbackURL, {
        method: "POST",
        credentials: "omit",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sceneId: session.id, positionMs: note.positionMs, comment: note.comment.trim(), reviewerId: getReviewReviewerId(),
        }),
        signal: AbortSignal.timeout(12_000),
      });
      if (response.status === 429) throw Error("Too many comments. Wait a minute and try again.");
      if (!response.ok) throw Error("Could not send your comment. Your draft is still here.");
      const receipt = await response.json().catch(() => null);
      const deletionReceipt = { receiptId: receipt?.id, deleteToken: receipt?.deleteToken };
      const savedLocally = onCommentSent({
        ...note, id: crypto.randomUUID(), comment: note.comment.trim(),
        ...(hasReviewDeletionReceipt(deletionReceipt) ? deletionReceipt : {}),
      });
      setReceipt(`Comment sent at ${formatReviewTime(note.positionMs)}.${savedLocally ? " Thanks!" : " Browser storage is unavailable."}`);
      setNote(null);
    } catch (failure) {
      setError(failure instanceof TypeError || failure.name === "TimeoutError"
        ? "Could not reach the feedback server. Your draft is still here." : failure.message);
    } finally {
      setSending(false);
    }
  }

  return (
    <Card className="cutscene-review-controls" aria-label="Cutscene review controls">
      <div className="cutscene-review-title">
        <strong>
          <span className="cutscene-reference-number">#{session.reviewNumber}</span>
          <span>{session.label}</span>
        </strong>
        <span className="cutscene-review-clock" data-review-time-ms={ready ? time : undefined}>
          {ready ? formatReviewTime(time) : "Loading…"}
          {ready && Number.isFinite(transport.durationSeconds) ? ` / ${formatReviewTime(transport.durationSeconds * 1000)}` : ""}
        </span>
      </div>
      <div className="cutscene-review-actions">
        <Button variant="outline" color="gray" disabled={!transport?.canSeekBackward || busy || time < 100}
          title={transport?.backwardStep === "cue" ? "Rewind to the nearest earlier dialogue cue" : undefined}
          onClick={() => session.seek(-5)}>−5 seconds</Button>
        <Button variant="outline" color="gray" disabled={!ready || transport.canPause === false || busy} onClick={() => session.setPaused(!transport.paused)}>
          {transport?.paused ? "Resume" : "Pause"}
        </Button>
        <Button variant="outline" color="gray" disabled={!transport?.canSeekForward || busy} onClick={() => session.seek(5)}>
          {transport?.forwardStep === "line" ? "Next line" : "+5 seconds"}
        </Button>
        <Button disabled={!canComment || Boolean(note)} onClick={startNote}>Add comment</Button>
        <Button variant="outline" color="gray" disabled={sending || deleting || Boolean(note?.comment.trim())} onClick={session.exit}>Back to list</Button>
      </div>
      {busy ? <p role="status">Finding frame…</p> : null}
      {receipt ? <p role="status">{receipt}</p> : null}
      {note ? (
        <form className="cutscene-review-note" onSubmit={submit}>
          <label htmlFor="cutscene-review-comment">Feedback at {formatReviewTime(note.positionMs)}</label>
          <TextArea
            id="cutscene-review-comment"
            placeholder="What should we fix at this point?"
            maxLength={2000}
            required
            value={note.comment}
            onChange={event => setNote({ ...note, comment: event.target.value })}
          />
          <small>Your note is private to the New Yokosuka team. We save a random browser ID and your IP address for spam moderation. No account is needed.</small>
          <div className="cutscene-review-actions">
            <Button type="submit" disabled={sending || !note.comment.trim()}>{sending ? "Sending…" : "Send comment"}</Button>
            <Button type="button" variant="outline" color="gray" disabled={sending} onClick={() => { setNote(null); setError(""); }}>Discard comment</Button>
          </div>
          {error ? <p role="alert">{error}</p> : null}
        </form>
      ) : null}
    </Card>
  );
}

function ReviewScene({ session, transport }) {
  const [comments, setComments] = useState(() => readReviewComments(session.id));
  const [jumpError, setJumpError] = useState("");
  const [jumping, setJumping] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const commentsSummary = useRef(null);
  const deleteButton = useRef(null);
  const canDeleteOnServer = deleteTarget && hasReviewDeletionReceipt(deleteTarget);

  async function confirmDelete() {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    setDeleteError("");
    try {
      if (canDeleteOnServer) {
        const response = await fetch(feedbackURL, {
          method: "DELETE",
          credentials: "omit",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: deleteTarget.receiptId, deleteToken: deleteTarget.deleteToken }),
          signal: AbortSignal.timeout(12_000),
        });
        if (response.status === 429) throw Error("Too many requests. Wait a minute and try again.");
        if (response.status !== 204) throw Error("Could not delete this comment. Please try again.");
      }
      try {
        removeReviewComment(session.id, deleteTarget.id);
      } catch {
        throw Error(canDeleteOnServer
          ? "The server marked this comment as deleted, but browser storage could not be updated. You can retry."
          : "Could not update browser storage. Please try again.");
      }
      setComments(current => current.filter(comment => comment.id !== deleteTarget.id));
      setDeleteTarget(null);
    } catch (error) {
      setDeleteError(error instanceof TypeError || error.name === "TimeoutError"
        ? "Could not reach the feedback server. You can retry safely." : error.message);
    } finally {
      setDeleting(false);
    }
  }

  function remember(comment) {
    try {
      setComments(storeReviewComment(session.id, comment));
      return true;
    } catch {
      setComments(current => [...current, comment].sort((a, b) => a.positionMs - b.positionMs));
      return false;
    }
  }

  async function jump(comment) {
    if (jumping) return;
    setJumping(true);
    setJumpError("");
    try {
      if (!await session.jumpTo(comment.positionMs, comment.cue)) throw Error();
    } catch {
      setJumpError("Could not jump to this comment’s timestamp.");
    } finally {
      setJumping(false);
    }
  }

  return (
    <div className="cutscene-review-hud">
      <ReviewToolbar session={session} transport={transport} onCommentSent={remember} deleting={deleting} />
      <Card className="cutscene-review-comments" aria-label="Local comments">
        <details>
          <summary ref={commentsSummary}>My comments ({comments.length})</summary>
          <p>Saved in this browser for this cutscene.</p>
          {comments.length ? (
            <ul>
              {comments.map(comment => (
                <li key={comment.id}>
                  <button className="cutscene-review-comment-jump" type="button" disabled={!transport?.canPause || transport.seeking || jumping} onClick={() => void jump(comment)}>
                    <strong className="cutscene-review-clock">{formatReviewTime(comment.positionMs)}</strong>
                    <span>{comment.comment}</span>
                  </button>
                  <Button type="button" color="red" variant="soft" size="1"
                    aria-label={`${hasReviewDeletionReceipt(comment) ? "Delete" : "Remove local copy of"} comment at ${formatReviewTime(comment.positionMs)}`}
                    onClick={event => {
                      deleteButton.current = event.currentTarget;
                      setDeleteError("");
                      setDeleteTarget(comment);
                    }}>
                    {hasReviewDeletionReceipt(comment) ? "Delete" : "Remove"}
                  </Button>
                </li>
              ))}
            </ul>
          ) : <p>No comments on this scene yet.</p>}
          {jumping ? <p role="status">Finding comment timestamp…</p> : null}
          {jumpError ? <p role="alert">{jumpError}</p> : null}
        </details>
      </Card>
      <AlertDialog.Root open={Boolean(deleteTarget)} onOpenChange={open => {
        if (!open && !deleting) setDeleteTarget(null);
      }}>
        <AlertDialog.Content maxWidth="420px" onCloseAutoFocus={event => {
          event.preventDefault();
          (deleteButton.current?.isConnected ? deleteButton.current : commentsSummary.current)?.focus();
        }}>
          <AlertDialog.Title>{canDeleteOnServer ? "Delete this comment?" : "Remove this local copy?"}</AlertDialog.Title>
          <AlertDialog.Description size="2">
            {canDeleteOnServer
              ? "This removes the comment from your list and marks it as deleted on the server. The review team can still see the retained record."
              : "This older comment has no deletion receipt. You can remove it from this browser, but the server copy will stay active."}
          </AlertDialog.Description>
          {deleteError ? <p role="alert">{deleteError}</p> : null}
          <Flex gap="3" mt="5" justify="end">
            <AlertDialog.Cancel><Button type="button" color="gray" variant="soft" disabled={deleting}>Cancel</Button></AlertDialog.Cancel>
            <Button type="button" color="red" disabled={deleting} onClick={() => void confirmDelete()}>
              {deleting ? "Removing…" : canDeleteOnServer ? "Delete comment" : "Remove local copy"}
            </Button>
          </Flex>
        </AlertDialog.Content>
      </AlertDialog.Root>
    </div>
  );
}

export function CutsceneReviewControls() {
  const { session, transport } = useCutsceneReview();
  return session ? <ReviewScene key={session.id} session={session} transport={transport} /> : null;
}
