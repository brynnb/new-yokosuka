import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import "../../../src/fonts.css";
import "@radix-ui/themes/styles.css";
import "../../styles/radix-theme.css";
import "../../audio/UserActivation.js";

import { queryPlayDom } from "../../ui/dom.js";
import {
  initializeSharedMusicControls,
} from "../../ui/SharedMusicControls.js";
import { UiRoot } from "./UiRoot.jsx";

const root = document.getElementById("react-ui-root");
let mountedReactRoot = null;
async function initializeUi() {
  if (!root) return;
  const accountRoot = document.getElementById("account-ui-root");
  accountRoot?.replaceChildren();
  mountedReactRoot = createRoot(root);
  flushSync(() => {
    mountedReactRoot.render(<UiRoot />);
  });
  await initializeSharedMusicControls(queryPlayDom());
  accountRoot?.classList.remove("account-ui-booting");
}

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    mountedReactRoot?.unmount();
    mountedReactRoot = null;
  });
}

void initializeUi();
