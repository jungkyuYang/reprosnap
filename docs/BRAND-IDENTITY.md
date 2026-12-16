# ReproSnap Brand Identity & Visual System

## 1. Brand Positioning & Competitive White Space

| Category Peer | Visual & Color Territory | ReproSnap Differentiation |
| :--- | :--- | :--- |
| **Jam.dev** | Neon purple (`#BF73FA`), hot pink (`#FF4063`), lime (`#9FF065`) — playful cloud team recorder | ReproSnap avoids consumer/pastel cloud tropes and owns **precision local-first engineering hardware**. |
| **BetterBugs** | Generic SaaS cobalt blue + utility bug icon | ReproSnap moves off generic SaaS blue into **Anodized Obsidian + Machined Titanium + Signal Vermilion**. |
| **Marker.io** | Corporate green `M` loop + dark gray client feedback widget | ReproSnap is built for engineers debugging in code, AI agents, and Playwright — not client feedback widgets. |
| **Replay.io** | Quiet paper-white archival serif | ReproSnap emphasizes **1-click speed, live capture, and deterministic zero-token output**. |

**Brand Archetype**: *Precision Optical Debugger* (Leica M-series optics × Raycast/Linear tactile craft).

---

## 2. Core Mark: **Chrono Shutter**

- **Metaphor**: One singular machined form uniting ReproSnap's three truths:
  1. **Recessed Optical Barrel + N/E/S/W Calibration Ticks** — precision browser inspection (`Snap`).
  2. **280° Counter-Clockwise Machined Titanium Rewind Ring** — **Retroactive Rewind** & deterministic replay (`Repro`).
  3. **Glass-Encased Signal Vermilion Capture Jewel** — the exact caught crash/5xx moment held inside the lens.
- **Container Geometry**: Continuous-curvature Apple Superellipse Squircle (`n = 5`, `112×112` optically centered inside `128×128` for Chrome Web Store padding; zero flat `<rect rx>` pinch).
- **Lighting & Materiality**:
  - Overhead directional rim light (`top 0% #FFFFFF @ 42%` → `bottom 100% #000000 @ 60%`)
  - Recessed optical barrel well with subtle inner rim
  - Extruded titanium rewind ring with soft ambient-occlusion drop shadow
  - Vermilion jewel with glass specular crescent (`top-left 15°`)

---

## 3. Dual-Master Icon Architecture (Chrome MV3 Best Practice)

| Target Surface | Source Master | Exported Files | Design Rules |
| :--- | :--- | :--- | :--- |
| **Store, Install & Management** (`manifest.icons`) | `assets/icon.svg` (`128×128`) | `assets/icon-32.png`, `assets/icon-48.png`, `assets/icon-128.png`, `assets/icon-128-rgb.png` | Full tactile optical depth, superellipse squircle, N/E/S/W calibration ticks, `112×112` centered padding. |
| **Chrome Browser Toolbar** (`manifest.action.default_icon`) | `assets/icon-16.svg` (`16×16`) | `assets/icon-16.png`, `assets/action-24.png`, `assets/action-32.png` | Micro-legibility fork: zero fine ticks, bold high-contrast white rewind ring + vermilion core + subtle outer rim so it stays crisp on both Dark (`#202124`) and Light (`#F1F3F4`) Chrome toolbars. |
| **Web Favicon & Social Cards** | `docs/assets/icon.svg` | `docs/assets/icon.svg`, `docs/assets/icon-48.png`, `docs/assets/og-card.png` (`1200×630`) | Vector SVG favicon + high-contrast hardware social card. |

---

## 4. Color & Typography Tokens

- **Hardware Surfaces (Dark)**: Obsidian Base `#090C14` · Machined Card `#101522` · Elevated Well `#05070D` · Hairline Border `#1E2638`
- **Hardware Surfaces (Light)**: Paper Titanium `#F8FAFC` · Card `#FFFFFF` · Border `#CBD5E1`
- **Brand Signal Accents**:
  - **Signal Vermilion**: `#FF453A` (capture jewel, brand period accent, error signal paired with text)
  - **Action Cobalt**: `#2563EB` / `#1D4ED8` (WCAG AA interactive primary CTA contrast)
  - **Titanium Ink**: `#F8FAFC` (dark mode) / `#0B0E16` (light mode)
- **Wordmark Lockup**: `ReproSnap.` — bold geometric grotesque (`-0.04em` tracking), crisp weight hierarchy (`Repro` 800 + `Snap` 500 + Signal Vermilion `.`).
- **Popup Action Icons**: Unified `15px` (`2px` stroke, round cap/join) CSS-masked vector icons inheriting `currentColor` across Dark/Light themes, with instant Checkmark swap on `[data-copied="true"]` and full `prefers-reduced-motion` static fallback.
