import { useEffect, useRef, useState } from "react";

import {
  chatViewState,
  openPlayerDirectory,
  prefillChatMessage,
  useChatUiStore,
} from "./chatStore.js";

const CHAT_LAYOUT_STORAGE_KEY = "new-yokosuka.chat-panel-layout.v1";

function readSavedChatLayout() {
  try {
    const raw = localStorage.getItem(CHAT_LAYOUT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      Number.isFinite(parsed?.left)
      && Number.isFinite(parsed?.top)
      && Number.isFinite(parsed?.width)
      && Number.isFinite(parsed?.height)
    ) {
      return parsed;
    }
  } catch {}
  return null;
}

function clampChatLayout(layout) {
  const vw = window.innerWidth || 1280;
  const vh = window.innerHeight || 720;
  const width = Math.max(260, Math.min(Math.max(260, vw - 24), layout.width));
  const height = Math.max(130, Math.min(Math.max(130, vh - 90), layout.height));
  const left = Math.max(8, Math.min(Math.max(8, vw - width - 8), layout.left));
  const top = Math.max(8, Math.min(Math.max(8, vh - height - 8), layout.top));
  return {
    left: Math.round(left),
    top: Math.round(top),
    width: Math.round(width),
    height: Math.round(height),
  };
}

export function ChatPanel() {
  const state = useChatUiStore();
  const { connected, title, status } = chatViewState(state);
  const [text, setText] = useState("");
  const [isAtBottom, setIsAtBottom] = useState(true);
  const [layout, setLayout] = useState(() => {
    const saved = readSavedChatLayout();
    return saved ? clampChatLayout(saved) : null;
  });
  const inputRef = useRef(null);
  const listRef = useRef(null);
  const panelRef = useRef(null);
  const interactionRef = useRef(null);
  const isAtBottomRef = useRef(true);

  useEffect(() => {
    const onResize = () => {
      setLayout((prev) => (prev ? clampChatLayout(prev) : null));
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    const onKeyDown = (event) => {
      const interactiveTarget = event.target?.closest?.(
        "input, button, select, textarea, [contenteditable='true']",
      );
      if (
        event.key === "Enter"
        && document.activeElement !== inputRef.current
        && !interactiveTarget
        && !event.repeat
        && state.controller?.canFocus()
      ) {
        event.preventDefault();
        event.stopImmediatePropagation();
        document.exitPointerLock?.();
        inputRef.current?.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [state.controller]);

  useEffect(() => {
    const onPrefill = (event) => {
      const nextText = event.detail?.text ?? "";
      setText(nextText);
      document.exitPointerLock?.();
      window.requestAnimationFrame(() => {
        const input = inputRef.current;
        if (!input) return;
        input.focus({ preventScroll: true });
        try {
          input.setSelectionRange(nextText.length, nextText.length);
        } catch {}
      });
    };
    window.addEventListener("new-yokosuka:prefill-chat", onPrefill);
    return () => window.removeEventListener("new-yokosuka:prefill-chat", onPrefill);
  }, []);

  const checkAtBottom = (el) => {
    if (!el) return true;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    return distanceFromBottom <= 24;
  };

  useEffect(() => {
    const list = listRef.current;
    if (!list || !isAtBottomRef.current) return;
    list.scrollTop = list.scrollHeight;
    const raf = requestAnimationFrame(() => {
      if (listRef.current && isAtBottomRef.current) {
        listRef.current.scrollTop = listRef.current.scrollHeight;
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [state.messages]);

  useEffect(() => {
    const list = listRef.current;
    if (!list || typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(() => {
      if (list.clientHeight > 0 && isAtBottomRef.current) {
        list.scrollTop = list.scrollHeight;
      }
    });
    observer.observe(list);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const panel = panelRef.current;
    const list = listRef.current;
    if (!panel || !list) return undefined;

    const onWheel = (event) => {
      const pageHeight = Math.max(list.clientHeight, 1);
      const deltaScale = event.deltaMode === 1
        ? 16
        : event.deltaMode === 2
          ? pageHeight
          : 1;

      list.scrollTop += event.deltaY * deltaScale;
      const atBottom = checkAtBottom(list);
      isAtBottomRef.current = atBottom;
      setIsAtBottom(atBottom);
      event.preventDefault();
      event.stopPropagation();
    };

    panel.addEventListener("wheel", onWheel, { passive: false });
    return () => panel.removeEventListener("wheel", onWheel);
  }, []);

  const persistLayout = (next) => {
    try {
      localStorage.setItem(CHAT_LAYOUT_STORAGE_KEY, JSON.stringify(next));
    } catch {}
  };

  const startDrag = (event) => {
    if (event.button !== 0 || event.target.closest("button")) return;
    const rect = panelRef.current?.getBoundingClientRect();
    if (!rect) return;
    interactionRef.current = {
      kind: "drag",
      pointerId: event.pointerId,
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top,
      width: rect.width,
      height: rect.height,
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
    event.preventDefault();
  };

  const startResize = (event, corner = "br") => {
    if (event.button !== 0) return;
    const rect = panelRef.current?.getBoundingClientRect();
    if (!rect) return;
    interactionRef.current = {
      kind: corner === "tr" ? "resize-tr" : "resize-br",
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      left: rect.left,
      top: rect.top,
      startWidth: rect.width,
      startHeight: rect.height,
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
    event.preventDefault();
    event.stopPropagation();
  };

  const handlePointerMove = (event) => {
    const active = interactionRef.current;
    if (!active || event.pointerId !== active.pointerId) return;
    if (active.kind === "drag") {
      setLayout(clampChatLayout({
        left: event.clientX - active.offsetX,
        top: event.clientY - active.offsetY,
        width: active.width,
        height: active.height,
      }));
    } else if (active.kind === "resize-tr") {
      const dy = event.clientY - active.startY;
      const nextHeight = Math.max(130, active.startHeight - dy);
      const actualDy = active.startHeight - nextHeight;
      setLayout(clampChatLayout({
        left: active.left,
        top: active.top + actualDy,
        width: active.startWidth + (event.clientX - active.startX),
        height: nextHeight,
      }));
    } else {
      setLayout(clampChatLayout({
        left: active.left,
        top: active.top,
        width: active.startWidth + (event.clientX - active.startX),
        height: active.startHeight + (event.clientY - active.startY),
      }));
    }
  };

  const handlePointerEnd = (event) => {
    const active = interactionRef.current;
    if (!active || event.pointerId !== active.pointerId) return;
    interactionRef.current = null;
    setLayout((current) => {
      if (current) persistLayout(current);
      return current;
    });
  };

  const customStyle = layout
    ? {
      left: `${layout.left}px`,
      top: `${layout.top}px`,
      bottom: "auto",
      right: "auto",
      width: `${layout.width}px`,
      height: `${layout.height}px`,
    }
    : undefined;

  return (
    <section
      className="chat-panel menu-framed-surface"
      id="chat-panel"
      aria-label="Online chat"
      ref={panelRef}
      style={customStyle}
    >
      <header
        className="chat-header"
        title="Drag to move chat"
        onPointerDown={startDrag}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
      >
        <span id="chat-title">{title}</span>
        <button
          type="button"
          className="multiplayer-status"
          id="multiplayer-status"
          data-state={connected ? "online" : state.connectionState}
          disabled={!connected}
          aria-haspopup="dialog"
          aria-controls="online-players-overlay"
          onClick={openPlayerDirectory}
        >
          {status}
        </button>
      </header>
      <div
        className="chat-messages"
        id="chat-messages"
        role="log"
        aria-live="polite"
        aria-relevant="additions"
        ref={listRef}
        onScroll={(event) => {
          const atBottom = checkAtBottom(event.currentTarget);
          isAtBottomRef.current = atBottom;
          setIsAtBottom(atBottom);
        }}
      >
        {state.messages.map((message) => {
          const isTell = message.type === "tell" || message.type === "tell_echo";
          const clickableTarget = message.type === "tell_echo"
            ? message.targetName
            : message.name;
          return (
            <div
              className={[
                "chat-message",
                message.type === "system" ? "chat-message-system" : "",
                isTell ? "chat-message-tell" : "",
              ].filter(Boolean).join(" ")}
              key={message.id}
            >
              {message.type === "tell" && (
                <>
                  <button
                    type="button"
                    className="chat-message-name-btn"
                    onClick={() => prefillChatMessage(`/tell ${clickableTarget} `)}
                  >
                    {message.name}
                  </button>
                  {` tells you, '${message.text}'`}
                </>
              )}
              {message.type === "tell_echo" && (
                <>
                  {"You told "}
                  <button
                    type="button"
                    className="chat-message-name-btn"
                    onClick={() => prefillChatMessage(`/tell ${clickableTarget} `)}
                  >
                    {message.targetName}
                  </button>
                  {`, '${message.text}'`}
                </>
              )}
              {message.type === "chat" && (
                <>
                  <button
                    type="button"
                    className="chat-message-name-btn"
                    onClick={() => prefillChatMessage(`/tell ${message.name} `)}
                  >
                    {message.name}
                  </button>
                  {`: ${message.text}`}
                </>
              )}
              {message.type === "system" && message.text}
            </div>
          );
        })}
      </div>
      {!isAtBottom && (
        <button
          type="button"
          className="chat-jump-bottom"
          onClick={() => {
            const list = listRef.current;
            if (!list) return;
            list.scrollTop = list.scrollHeight;
            isAtBottomRef.current = true;
            setIsAtBottom(true);
          }}
        >
          Jump to latest ↓
        </button>
      )}
      <form
        className="chat-form"
        id="chat-form"
        onSubmit={(event) => {
          event.preventDefault();
          const trimmed = text.trim();
          if (!trimmed) {
            inputRef.current?.blur();
            return;
          }
          if (connected && state.controller?.send(trimmed)) {
            setText("");
            state.controller.setTyping(false);
            inputRef.current?.blur();
            document.getElementById("renderCanvas")?.focus({
              preventScroll: true,
            });
          }
        }}
      >
        <input
          className="chat-input"
          id="chat-input"
          type="text"
          maxLength="240"
          autoComplete="off"
          aria-label="Chat message"
          placeholder={connected ? "Press Enter to chat" : "Multiplayer offline"}
          disabled={!connected}
          value={text}
          ref={inputRef}
          onChange={(event) => setText(event.target.value)}
          onFocus={() => state.controller?.setTyping(true)}
          onBlur={() => state.controller?.setTyping(false)}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              setText("");
              inputRef.current?.blur();
            }
            event.stopPropagation();
          }}
        />
      </form>
      <div
        className="chat-resize-handle chat-resize-handle-tr"
        aria-hidden="true"
        title="Drag top-right corner to resize chat"
        onPointerDown={(event) => startResize(event, "tr")}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
      />
      <div
        className="chat-resize-handle chat-resize-handle-br"
        aria-hidden="true"
        title="Drag bottom-right corner to resize chat"
        onPointerDown={(event) => startResize(event, "br")}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
      />
    </section>
  );
}
