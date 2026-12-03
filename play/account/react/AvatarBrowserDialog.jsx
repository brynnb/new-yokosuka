import { useEffect, useMemo, useRef, useState } from "react";
import {
  Button,
  Dialog,
  ScrollArea,
} from "@radix-ui/themes";

export const AVATAR_FILTER_CATEGORIES = Object.freeze([
  Object.freeze({ id: "all", label: "All" }),
  Object.freeze({ id: "main", label: "Main" }),
  Object.freeze({ id: "men", label: "Men" }),
  Object.freeze({ id: "women", label: "Women" }),
  Object.freeze({ id: "kids", label: "Kids" }),
  Object.freeze({ id: "animals", label: "Animals" }),
]);

export function avatarPortraitUrl(id) {
  return `/images/character-avatars/${encodeURIComponent(id)}.webp`;
}

export function categoryForCharacter(character) {
  return character?.category || "main";
}

export function filterPlayableCharacters(
  characters,
  { query = "", category = "all" } = {},
) {
  const normalizedQuery = String(query || "").trim().toLowerCase();
  const normalizedCategory = String(category || "all").toLowerCase();
  return (characters || []).filter((character) => {
    const charCategory = categoryForCharacter(character);
    if (normalizedCategory !== "all" && charCategory !== normalizedCategory) {
      return false;
    }
    if (!normalizedQuery) return true;
    const label = String(character.label || "").toLowerCase();
    return label.includes(normalizedQuery);
  });
}

function CharacterPreview({ character, motion = "idle", yawDegrees = 0 }) {
  const hostRef = useRef(null);
  const previewRef = useRef(null);
  const characterRef = useRef(character);
  characterRef.current = character;

  useEffect(() => {
    let disposed = false;
    let preview;
    void import("../CharacterPreview.js").then(({ CharacterPreview: Preview }) => {
      if (disposed || !hostRef.current) return;
      preview = new Preview(hostRef.current, { motion, yawDegrees });
      previewRef.current = preview;
      if (characterRef.current) preview.show(characterRef.current);
    });
    return () => {
      disposed = true;
      preview?.dispose();
      previewRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (character) previewRef.current?.show(character);
  }, [character]);

  return <div className="character-preview" ref={hostRef} />;
}

export function AvatarBrowserDialog({
  characters,
  selectedId,
  open,
  onOpenChange,
  onCloseAutoFocus,
  onSelect,
  dark = false,
  title = "Browse All Characters",
  description = "Choose a Shenmue character model for your new character.",
}) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");

  const choices = useMemo(() => {
    const filtered = filterPlayableCharacters(characters, { query, category });
    return [...filtered].sort((left, right) => (
      left.label.localeCompare(right.label, "en")
    ));
  }, [characters, query, category]);

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Content
        className={[
          "avatar-browser-dialog menu-framed-surface",
          dark ? "avatar-browser-dialog-dark dark-theme" : "",
        ].filter(Boolean).join(" ")}
        aria-describedby="avatar-browser-description"
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <header className="avatar-browser-header">
          <div>
            <Dialog.Title>{title}</Dialog.Title>
            <Dialog.Description id="avatar-browser-description">
              {description}
            </Dialog.Description>
          </div>
          <Dialog.Close>
            <Button
              type="button"
              color="gray"
              variant="soft"
              className="account-control avatar-browser-close"
            >
              Close
            </Button>
          </Dialog.Close>
        </header>
        <div className="ny-avatar-filter-bar avatar-browser-filters">
          <div className="ny-avatar-search-row">
            <input
              type="search"
              className="ny-avatar-search-input"
              placeholder="Search by name"
              aria-label="Search by name"
              autoComplete="off"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <span className="ny-avatar-filter-status" role="status" aria-live="polite">
              {choices.length} / {characters.length}
            </span>
          </div>
          <div className="ny-avatar-category-tabs" role="tablist" aria-label="Character categories">
            {AVATAR_FILTER_CATEGORIES.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={category === item.id}
                className="ny-avatar-category-chip"
                onClick={() => setCategory(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
        <ScrollArea
          className="avatar-browser-scroll"
          type="auto"
          scrollbars="vertical"
        >
          <div className="avatar-browser-grid">
            {choices.map((character) => (
              <Button
                type="button"
                variant="surface"
                color="gray"
                key={character.id}
                className={[
                  "account-control",
                  "avatar-browser-card",
                  character.id === selectedId ? "selected" : "",
                ].filter(Boolean).join(" ")}
                aria-pressed={character.id === selectedId}
                onClick={() => onSelect(character)}
              >
                <div className="avatar-browser-preview">
                  <img
                    className="ny-avatar-portrait"
                    src={avatarPortraitUrl(character.id)}
                    alt=""
                    loading="lazy"
                    decoding="async"
                  />
                </div>
                <strong>{character.label}</strong>
              </Button>
            ))}
          </div>
        </ScrollArea>
      </Dialog.Content>
    </Dialog.Root>
  );
}

export { CharacterPreview };
