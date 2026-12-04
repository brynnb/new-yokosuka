// Real New Yokosuka Harbor (MFSY) warehouse & landmark layout in browser world coordinates (X, Z).
// Coordinates are derived directly from MFSY native collision bounds, doors, shutters, and race centerline.
const HARBOR_BOUNDS = Object.freeze({
  minX: -90,
  maxX: 132,
  minZ: 28,
  maxZ: 162,
});

const HARBOR_ROADS = Object.freeze([
  // Main harbor forklift loop (from MA00 race centerline & pier corridors)
  [
    [-58, 60], [-42, 98], [-28, 108], [-15, 119], [-4, 130], [2, 138],
    [8, 112], [35, 105], [63, 106], [96, 107], [114, 82], [96, 58],
    [62, 50], [30, 65], [-8, 80], [-42, 98],
  ],
  // North warehouse loop behind WH #8
  [[-42, 98], [-48, 130], [-18, 156], [2, 138]],
]);

const HARBOR_WAREHOUSES = Object.freeze([
  { id: "WH1", label: "WH 1", x: -35, z: 86, w: 12, h: 10 },
  { id: "WH2", label: "WH 2", x: -23, z: 102, w: 10, h: 9 },
  { id: "WH3", label: "WH 3", x: 10, z: 112, w: 13, h: 10 },
  { id: "WH8", label: "WH 8", x: -8, z: 140, w: 15, h: 12 },
  { id: "WH11", label: "WH 11", x: -48, z: 98, w: 12, h: 10 },
  { id: "WH12", label: "WH 12", x: -34, z: 112, w: 12, h: 10 },
  { id: "WH13", label: "WH 13", x: -46, z: 76, w: 12, h: 10 },
  { id: "WH15", label: "WH 15", x: -64, z: 60, w: 13, h: 11 },
  { id: "WH17", label: "WH 17", x: -78, z: 42, w: 13, h: 11 },
  { id: "WH18", label: "WH 18", x: 105, z: 58, w: 16, h: 14 },
  { id: "ALPHA", label: "Alpha", x: 26, z: 75, w: 14, h: 10, accent: "office" },
  { id: "LOUNGE", label: "Lounge", x: 85, z: 62, w: 12, h: 9, accent: "office" },
]);

const SVG_NS = "http://www.w3.org/2000/svg";
const MAP_W = 280;
const MAP_H = 190;

function projectX(x) {
  const t = (x - HARBOR_BOUNDS.minX) / (HARBOR_BOUNDS.maxX - HARBOR_BOUNDS.minX);
  return Math.max(8, Math.min(MAP_W - 8, 8 + t * (MAP_W - 16)));
}

function projectZ(z) {
  const t = (HARBOR_BOUNDS.maxZ - z) / (HARBOR_BOUNDS.maxZ - HARBOR_BOUNDS.minZ);
  return Math.max(8, Math.min(MAP_H - 8, 8 + t * (MAP_H - 16)));
}

function svgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  return el;
}

function formatTimer(remainingMs) {
  const totalSec = Math.max(0, Math.ceil((remainingMs || 0) / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export class HarborRouteMap {
  constructor({ container = null } = {}) {
    this.container = container;
    this.root = null;
    this.expanded = false;
    this.view = null;
    this.onKeyDown = (event) => {
      if (event.repeat) return;
      const target = event.target;
      if (
        target
        && (target.tagName === "INPUT"
          || target.tagName === "TEXTAREA"
          || target.isContentEditable)
      ) {
        return;
      }
      if (event.key === "m" || event.key === "M") {
        event.preventDefault();
        this.toggleExpanded();
      }
    };
  }

  mount() {
    if (this.root || typeof document === "undefined") return;
    const host = this.container || document.body;
    if (!host) return;

    const root = document.createElement("aside");
    root.className = "harbor-route-map";
    root.setAttribute("data-harbor-route-map", "true");
    root.setAttribute("aria-label", "New Yokosuka Harbor Forklift Route Map");

    root.innerHTML = `
      <div class="harbor-route-map__header">
        <span class="harbor-route-map__title">HARBOR ROUTE MAP</span>
        <div class="harbor-route-map__header-actions">
          <span class="harbor-route-map__quota" data-map-quota>0 / 0</span>
          <button type="button" class="harbor-route-map__toggle" data-map-toggle title="Toggle map size (M)">[M] Expand</button>
        </div>
      </div>
      <div class="harbor-route-map__canvas" data-map-canvas></div>
      <div class="harbor-route-map__footer">
        <div class="harbor-route-map__route" data-map-route>Cargo Yard → Warehouse</div>
        <div class="harbor-route-map__status-row">
          <span class="harbor-route-map__status" data-map-status>Pick up crate</span>
          <span class="harbor-route-map__timer" data-map-timer>30:00</span>
        </div>
        <div class="harbor-route-map__legend">
          <span class="harbor-route-map__legend-item"><i class="dot dot--player"></i>You</span>
          <span class="harbor-route-map__legend-item"><i class="dot dot--pickup" data-legend-pickup-dot></i><span data-legend-pickup-text>Crate</span></span>
          <span class="harbor-route-map__legend-item"><i class="dot dot--drop"></i>Drop Zone</span>
        </div>
      </div>
    `;

    this.root = root;
    this.quotaEl = root.querySelector("[data-map-quota]");
    this.toggleBtn = root.querySelector("[data-map-toggle]");
    this.routeEl = root.querySelector("[data-map-route]");
    this.statusEl = root.querySelector("[data-map-status]");
    this.timerEl = root.querySelector("[data-map-timer]");
    this.legendPickupDot = root.querySelector("[data-legend-pickup-dot]");
    this.legendPickupText = root.querySelector("[data-legend-pickup-text]");

    this.toggleBtn.addEventListener("click", () => this.toggleExpanded());
    this.buildSvg(root.querySelector("[data-map-canvas]"));

    host.appendChild(root);
    window.addEventListener("keydown", this.onKeyDown);
  }

  buildSvg(canvasHost) {
    const svg = svgEl("svg", {
      viewBox: `0 0 ${MAP_W} ${MAP_H}`,
      class: "harbor-route-map__svg",
      role: "img",
      "aria-label": "Overhead map of New Yokosuka Harbor warehouses and delivery route",
    });

    // Harbor water backdrop + grid lines
    svg.appendChild(svgEl("rect", {
      x: 0, y: 0, width: MAP_W, height: MAP_H, class: "harbor-map-water",
    }));
    for (let x = 28; x < MAP_W; x += 28) {
      svg.appendChild(svgEl("line", {
        x1: x, y1: 0, x2: x, y2: MAP_H, class: "harbor-map-grid",
      }));
    }
    for (let y = 24; y < MAP_H; y += 24) {
      svg.appendChild(svgEl("line", {
        x1: 0, y1: y, x2: MAP_W, y2: y, class: "harbor-map-grid",
      }));
    }

    // Pier deck polygon
    const pierPts = [
      [-86, 30], [-20, 160], [18, 152], [126, 130], [126, 44], [34, 42], [-46, 36],
    ].map(([x, z]) => `${projectX(x).toFixed(1)},${projectZ(z).toFixed(1)}`).join(" ");
    svg.appendChild(svgEl("polygon", { points: pierPts, class: "harbor-map-pier" }));

    // Roads
    for (const road of HARBOR_ROADS) {
      const pts = road.map(([x, z]) => `${projectX(x).toFixed(1)},${projectZ(z).toFixed(1)}`).join(" ");
      svg.appendChild(svgEl("polyline", { points: pts, class: "harbor-map-road" }));
    }

    // Warehouses
    for (const wh of HARBOR_WAREHOUSES) {
      const cx = projectX(wh.x);
      const cy = projectZ(wh.z);
      const rw = Math.max(12, (wh.w / (HARBOR_BOUNDS.maxX - HARBOR_BOUNDS.minX)) * MAP_W);
      const rh = Math.max(9, (wh.h / (HARBOR_BOUNDS.maxZ - HARBOR_BOUNDS.minZ)) * MAP_H);
      svg.appendChild(svgEl("rect", {
        x: (cx - rw / 2).toFixed(1),
        y: (cy - rh / 2).toFixed(1),
        width: rw.toFixed(1),
        height: rh.toFixed(1),
        rx: 2,
        class: wh.accent === "office" ? "harbor-map-building harbor-map-building--office" : "harbor-map-building",
      }));
      const txt = svgEl("text", {
        x: cx.toFixed(1),
        y: (cy + 2.5).toFixed(1),
        class: "harbor-map-label",
      });
      txt.textContent = wh.label;
      svg.appendChild(txt);
    }

    // Active route polyline
    this.routeLine = svgEl("polyline", { points: "", class: "harbor-map-route-line" });
    svg.appendChild(this.routeLine);

    // Active drop-off zone pulse + box
    this.dropPulse = svgEl("circle", { cx: 0, cy: 0, r: 10, class: "harbor-map-drop-pulse" });
    this.dropZoneRect = svgEl("rect", {
      x: 0, y: 0, width: 12, height: 12, rx: 2, class: "harbor-map-drop-zone",
    });
    svg.appendChild(this.dropPulse);
    svg.appendChild(this.dropZoneRect);

    // Active pickup / crate marker
    this.pickupPulse = svgEl("circle", { cx: 0, cy: 0, r: 8, class: "harbor-map-pickup-pulse" });
    this.crateMarker = svgEl("rect", {
      x: -4, y: -4, width: 8, height: 8, rx: 1.5, class: "harbor-map-crate",
    });
    svg.appendChild(this.pickupPulse);
    svg.appendChild(this.crateMarker);

    // Player forklift directional arrow
    this.playerGroup = svgEl("g", { class: "harbor-map-player", transform: "translate(-100,-100)" });
    this.playerGroup.appendChild(svgEl("polygon", {
      points: "0,-7 5,5 0,2 -5,5",
      class: "harbor-map-player-arrow",
    }));
    svg.appendChild(this.playerGroup);

    // Compass badge
    const compass = svgEl("text", { x: MAP_W - 14, y: 15, class: "harbor-map-compass" });
    compass.textContent = "N";
    svg.appendChild(compass);

    this.svg = svg;
    canvasHost.appendChild(svg);
  }

  toggleExpanded() {
    this.expanded = !this.expanded;
    if (this.root) {
      this.root.classList.toggle("harbor-route-map--expanded", this.expanded);
    }
    if (this.toggleBtn) {
      this.toggleBtn.textContent = this.expanded ? "[M] Dock" : "[M] Expand";
    }
  }

  updateDelivery(view) {
    if (!view) return;
    if (!this.root) this.mount();
    if (!this.root) return;
    this.view = view;

    const isRed = view.crateStyle === "red-marked";
    this.root.classList.toggle("harbor-route-map--red-crate", isRed);
    this.root.classList.toggle("harbor-route-map--in-zone", Boolean(view.crateInZone));

    if (this.quotaEl) {
      this.quotaEl.textContent = `${view.delivered ?? 0} / ${view.required ?? 0}`;
    }
    if (this.timerEl) {
      this.timerEl.textContent = formatTimer(view.remainingMs);
    }
    if (this.routeEl) {
      const from = view.pickupLabel || "Cargo Yard";
      const to = view.dropLabel || "Drop Zone";
      this.routeEl.textContent = isRed ? `RED CRATE: ${from} → ${to}` : `${from} → ${to}`;
    }
    if (this.legendPickupDot) {
      this.legendPickupDot.classList.toggle("dot--red-crate", isRed);
    }
    if (this.legendPickupText) {
      this.legendPickupText.textContent = isRed ? "Red Crate" : "Crate";
    }

    if (this.statusEl) {
      if (view.crateInZone && (view.crateSettlingMs || 0) > 0) {
        this.statusEl.textContent = "Placed — verifying… ✓";
      } else if (view.crateInZone && view.crateCarrying) {
        this.statusEl.textContent = "In target zone — lower forks";
      } else if (view.cargoId && view.crateCarrying) {
        this.statusEl.textContent = `Delivering to ${view.dropLabel || "target"}`;
      } else if (view.cargoId) {
        this.statusEl.textContent = `Pick up at ${view.pickupLabel || "loading pad"}`;
      } else {
        this.statusEl.textContent = `Return to ${view.pickupLabel || "pickup"} for next crate`;
      }
    }

    // Update drop-off rectangle & pulse
    if (Array.isArray(view.dropMin) && Array.isArray(view.dropMax)) {
      const dropCx = projectX((view.dropMin[0] + view.dropMax[0]) / 2);
      const dropCy = projectZ((view.dropMin[2] + view.dropMax[2]) / 2);
      const dropW = Math.max(10, Math.abs(projectX(view.dropMax[0]) - projectX(view.dropMin[0])));
      const dropH = Math.max(10, Math.abs(projectZ(view.dropMin[2]) - projectZ(view.dropMax[2])));
      this.dropZoneRect?.setAttribute("x", (dropCx - dropW / 2).toFixed(1));
      this.dropZoneRect?.setAttribute("y", (dropCy - dropH / 2).toFixed(1));
      this.dropZoneRect?.setAttribute("width", dropW.toFixed(1));
      this.dropZoneRect?.setAttribute("height", dropH.toFixed(1));
      this.dropPulse?.setAttribute("cx", dropCx.toFixed(1));
      this.dropPulse?.setAttribute("cy", dropCy.toFixed(1));
    }

    // Update pickup marker default position (live crate position overrides in updatePositions)
    if (Array.isArray(view.pickup)) {
      const px = projectX(view.pickup[0]);
      const py = projectZ(view.pickup[2]);
      this.pickupPulse?.setAttribute("cx", px.toFixed(1));
      this.pickupPulse?.setAttribute("cy", py.toFixed(1));
      this.crateMarker?.setAttribute("x", (px - 4).toFixed(1));
      this.crateMarker?.setAttribute("y", (py - 4).toFixed(1));
      this.crateMarker?.classList.toggle("harbor-map-crate--red", isRed);
      this.pickupPulse?.classList.toggle("harbor-map-pickup-pulse--red", isRed);
    }

    // Update route polyline
    const waypoints = Array.isArray(view.waypoints) && view.waypoints.length >= 2
      ? view.waypoints
      : (Array.isArray(view.pickup) && Array.isArray(view.dropMin) && Array.isArray(view.dropMax)
        ? [
            [view.pickup[0], view.pickup[2]],
            [(view.dropMin[0] + view.dropMax[0]) / 2, (view.dropMin[2] + view.dropMax[2]) / 2],
          ]
        : []);
    if (this.routeLine) {
      const pts = waypoints
        .map(([x, z]) => `${projectX(x).toFixed(1)},${projectZ(z).toFixed(1)}`)
        .join(" ");
      this.routeLine.setAttribute("points", pts);
      this.routeLine.classList.toggle("harbor-map-route-line--red", isRed);
    }
  }

  updatePositions({ vehicle = null, cargo = null } = {}) {
    if (!this.root) return;
    if (vehicle && Number.isFinite(vehicle.x) && Number.isFinite(vehicle.z) && this.playerGroup) {
      const px = projectX(vehicle.x);
      const py = projectZ(vehicle.z);
      // In Babylon world space, yaw=0 faces +Z (up on map), positive yaw rotates clockwise (+X)
      const deg = Number.isFinite(vehicle.yaw) ? (vehicle.yaw * 180) / Math.PI : 0;
      this.playerGroup.setAttribute(
        "transform",
        `translate(${px.toFixed(1)},${py.toFixed(1)}) rotate(${deg.toFixed(1)})`,
      );
    }
    if (cargo && Number.isFinite(cargo.x) && Number.isFinite(cargo.z) && this.crateMarker) {
      const cx = projectX(cargo.x);
      const cy = projectZ(cargo.z);
      this.crateMarker.setAttribute("x", (cx - 4).toFixed(1));
      this.crateMarker.setAttribute("y", (cy - 4).toFixed(1));
      this.pickupPulse?.setAttribute("cx", cx.toFixed(1));
      this.pickupPulse?.setAttribute("cy", cy.toFixed(1));
    }
  }

  dispose() {
    if (typeof window !== "undefined") {
      window.removeEventListener("keydown", this.onKeyDown);
    }
    this.root?.remove();
    this.root = null;
    this.svg = null;
    this.view = null;
    this.expanded = false;
  }
}
