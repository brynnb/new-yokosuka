const DEFAULT_POLL_INTERVAL_MS = 3000;

export function accountWorldStatus(world) {
  if (!Number.isFinite(world?.gameTimeMs)) return null;
  const date = new Date(world.gameTimeMs);
  if (!Number.isFinite(date.getTime())) return null;
  const hour = date.getUTCHours();
  const time = `${hour % 12 || 12}:${String(date.getUTCMinutes()).padStart(2, '0')} ${hour < 12 ? 'am' : 'pm'}`;
  const month = ['Jan.', 'Feb.', 'Mar.', 'Apr.', 'May', 'Jun.', 'Jul.', 'Aug.', 'Sep.', 'Oct.', 'Nov.', 'Dec.'][date.getUTCMonth()];
  const day = ['Sun.', 'Mon.', 'Tue.', 'Wed.', 'Thu.', 'Fri.', 'Sat.'][date.getUTCDay()];
  const weather = { clear: 'Clear skies', overcast: 'Overcast', rain: 'Rain', snow: 'Snow' }[world.weather];
  return { time: weather ? `${time} - ${weather}` : time,
    date: `${month} ${date.getUTCDate()}, ${date.getUTCFullYear()} (${day})` };
}

export function accountConnectionStatusText(state) {
  if (state === "connected") return "Server Online";
  if (state === "checking") return "Checking Server...";
  return "Server Offline";
}

export class AccountConnectionStatus {
  constructor({
    request = async () => {
      const response = await fetch("/api/status", {
        cache: "no-store",
        credentials: "same-origin",
      });
      if (!response.ok) throw new Error(`status returned ${response.status}`);
      const result = await response.json();
      try {
        const world = await fetch('/api/world-state', {
          cache: 'no-store', credentials: 'same-origin', signal: AbortSignal.timeout(5000),
        });
        if (world.ok) result.world = accountWorldStatus(await world.json());
      } catch { /* Availability remains valid when the clock request fails. */ }
      return result;
    },
    pollIntervalMs = DEFAULT_POLL_INTERVAL_MS,
    setTimer = (callback, delay) => setTimeout(callback, delay),
    clearTimer = (handle) => clearTimeout(handle),
  } = {}) {
    this.request = request;
    this.pollIntervalMs = pollIntervalMs;
    this.setTimer = setTimer;
    this.clearTimer = clearTimer;
    this.timer = null;
    this.running = false;
    this.onChange = () => {};
  }

  start(onChange) {
    this.stop();
    this.running = true;
    this.onChange = onChange;
    this.#emit("checking");
    void this.#poll();
  }

  stop() {
    this.running = false;
    if (this.timer !== null) this.clearTimer(this.timer);
    this.timer = null;
  }

  async #poll() {
    try {
      const result = await this.request();
      if (!this.running) return;
      this.#emit("connected", result?.world);
    } catch {
      if (!this.running) return;
      this.#emit("offline");
    }
    if (!this.running) return;
    this.timer = this.setTimer(() => {
      this.timer = null;
      void this.#poll();
    }, this.pollIntervalMs);
  }

  #emit(state, world = null) {
    this.onChange({
      state,
      text: accountConnectionStatusText(state),
      world,
    });
  }
}
