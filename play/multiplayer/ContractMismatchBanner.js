import { evaluateServerContract } from "../../src/multiplayer/ServerContract.js";

const BANNER_ID = "dev-server-contract-mismatch-banner";

export class ContractMismatchMonitor {
  constructor({
    clientContract,
    localDebug = false,
    fetchImpl = globalThis.fetch?.bind(globalThis),
    documentRoot = globalThis.document,
    logger = console,
  } = {}) {
    this.clientContract = clientContract;
    this.localDebug = Boolean(localDebug);
    this.fetchImpl = fetchImpl;
    this.documentRoot = documentRoot;
    this.logger = logger;
    this.dismissedSignature = null;
    this.lastResult = null;
  }

  checkWelcome(serverContract, welcomeCharacter = null) {
    const result = evaluateServerContract({
      clientContract: this.clientContract,
      serverContract,
      welcomeCharacter,
    });
    this.#report(result, { source: "welcome", serverContract });
    if (this.localDebug) {
      // Also run the dev endpoint so stale local Go binaries are caught too.
      void this.checkLocalDevServer();
    }
    return result;
  }

  async checkLocalDevServer() {
    if (!this.localDebug || typeof this.fetchImpl !== "function") return null;
    try {
      const response = await this.fetchImpl("/__dev/server-contract-status", {
        cache: "no-store",
      });
      if (!response.ok) return null;
      const payload = await response.json();
      if (payload?.unreachable) return null;
      const result = {
        ok: Boolean(payload?.ok),
        issues: Array.isArray(payload?.issues) ? payload.issues : [],
      };
      this.#report(result, {
        source: "dev-health",
        serverContract: payload?.serverContract || null,
      });
      return result;
    } catch {
      return null;
    }
  }

  #report(result, { source, serverContract }) {
    this.lastResult = result;
    if (result.ok) {
      this.dismissedSignature = null;
      this.#removeBanner();
      return;
    }
    const signature = JSON.stringify(result.issues.map(i => [i.code, i.summary]));
    this.logger.error(
      `[ServerContract] Client/server mismatch (${source}):`,
      result.issues.map(i => `${i.code}: ${i.summary}`).join(" | "),
      { serverContract, issues: result.issues },
    );
    if (!this.localDebug) return;
    if (this.dismissedSignature === signature) return;
    this.#renderBanner(result.issues, signature);
  }

  #removeBanner() {
    const existing = this.documentRoot?.getElementById?.(BANNER_ID);
    existing?.remove();
  }

  #renderBanner(issues, signature) {
    const doc = this.documentRoot;
    if (!doc?.body) return;
    let banner = doc.getElementById(BANNER_ID);
    if (!banner) {
      banner = doc.createElement("div");
      banner.id = BANNER_ID;
      banner.setAttribute("role", "alert");
      Object.assign(banner.style, {
        position: "fixed",
        top: "0",
        left: "0",
        right: "0",
        zIndex: "10000",
        background: "#991b1b",
        color: "#fff",
        borderBottom: "2px solid #fca5a5",
        padding: "10px 14px",
        fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
        fontSize: "12px",
        lineHeight: "1.45",
        boxShadow: "0 4px 16px rgba(0, 0, 0, 0.45)",
        display: "flex",
        alignItems: "flex-start",
        justifyContent: "space-between",
        gap: "12px",
      });
      doc.body.appendChild(banner);
    }
    banner.textContent = "";

    const body = doc.createElement("div");
    const title = doc.createElement("div");
    title.textContent = "CLIENT / SERVER VERSION MISMATCH DETECTED";
    Object.assign(title.style, {
      fontWeight: "700",
      letterSpacing: "0.04em",
      marginBottom: "4px",
      color: "#fef08a",
    });
    body.appendChild(title);

    for (const issue of issues) {
      const row = doc.createElement("div");
      row.textContent = `• ${issue.summary}${issue.detail ? ` — ${issue.detail}` : ""}`;
      body.appendChild(row);
    }

    const dismiss = doc.createElement("button");
    dismiss.type = "button";
    dismiss.textContent = "Dismiss";
    Object.assign(dismiss.style, {
      background: "rgba(255,255,255,0.16)",
      color: "#fff",
      border: "1px solid rgba(255,255,255,0.45)",
      borderRadius: "4px",
      padding: "4px 10px",
      cursor: "pointer",
      fontFamily: "inherit",
      fontSize: "12px",
      flexShrink: "0",
    });
    dismiss.addEventListener("click", () => {
      this.dismissedSignature = signature;
      banner.remove();
    });

    banner.appendChild(body);
    banner.appendChild(dismiss);
  }
}
