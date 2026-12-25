# ReactBits Immersive Experience — Implementation Plan

## 1. Compatibility & Codebase Audit

- **Framework:** Next.js `15.5.4` (App Router), React `19.1.1`, TypeScript `5.9.2`, Tailwind CSS `4.1.13`
- **Existing Motion Libraries:** `framer-motion` `^15.0.3`, `gsap` `^3.15.1`, `recharts` `^3.11.3`
- **Theme System:** CSS custom properties in `src/app/globals.css` (`:root` Porcelain & Forest `#F5F4EF` / `#193C35` / `#C47A55`; `.dark` Deep Moss & Graphite `#111A17` / `#8BAE9B` / `#D09570`), persisted in `localStorage` (`dellivery-theme`) via `ThemeProvider`.
- **Official Registry Verified:** All candidate components resolved HTTP `200 OK` from `https://reactbits.dev/r/{Name}-TS-TW.json`.
- **Registry Configuration:** Added `@react-bits` namespace to `components.json`.
- **Additional Minimal Dependencies Needed:**
  - `motion` (required by official `StatusMark` and `FoldSend` which import `motion/react`)
  - `@hugeicons/react`, `@hugeicons/core-free-icons` (required by official `AnimatedList`, `Stepper`, and `MagicBento`)
  - Zero Three.js or OGL packages required — `Grainient`, `Noise`, and `SignalOrb` are self-contained canvas/WebGL components.

## 2. Placement Matrix (Actual Components Only)

### Marketing Landing Page (`/`) — Expressive yet Restrained
| Component | Source | Purpose | Perf / Fallback |
|---|---|---|---|
| `Grainient` | `@react-bits/Grainient-TS-TW` | Restrained forest/olive/cream hero background (dark: moss/graphite/sage) | Dynamic import (`ssr: false`), static CSS gradient fallback under `prefers-reduced-motion` |
| `Noise` | `@react-bits/Noise-TS-TW` | Ultra-subtle editorial film texture over hero | Dynamic import (`ssr: false`), very low alpha (`0.03–0.04`), disabled under reduced motion |
| `MaskedHeading` | `@react-bits/MaskedHeading-TS-TW` | Editorial display headline reveal (paired with CSS/GSAP fallback if no external raster image is desired) | Static gradient data-URI mask (no broken external URLs) |
| `ScrollReveal` | `@react-bits/ScrollReveal-TS-TW` | Section intro copy reveal explaining NDR problem & architecture | GSAP ScrollTrigger, respects reduced motion |
| `ScrollStack` | `@react-bits/ScrollStack-TS-TW` | 4-stage pinned story: Detect → Contact → Resolve → Update TMS | Clean window scroll, light & dark token styling |
| `MagicBento` | `@react-bits/MagicBento-TS-TW` | Feature storytelling grid with restrained forest/copper edge glow | Dynamic import (`ssr: false`), stars/glow dialed down for enterprise feel |
| `SpotlightCard` | `@react-bits/SpotlightCard-TS-TW` | Problem stat cards & unit-economics cards | Pure CSS/DOM mouse spotlight, zero WebGL |
| `Magnet` | `@react-bits/Magnet-TS-TW` | Primary landing-page CTA magnetic hover | Subtle strength, landing CTAs only |
| `ScrollExpand` | `@react-bits/ScrollExpand-TS-TW` | Evaluated during implementation — see compatibility note below | Needs `src` image/video; uses a real product preview SVG asset or clean wrapper |

### Operations Console (`/dashboard`, `/shipments`, `/operations`, `/voice`, `/analytics`) — Calm & State-Driven
| Component | Route | Real Data Binding |
|---|---|---|
| `Counter` | `/dashboard`, `/analytics` | Animates real persisted KPI counts and INR estimates on mount/change, settles immediately |
| `AnimatedList` | `/dashboard` | Renders real `shipment_events` feed with keyboard/arrow selection |
| `Stepper` | `/shipments/[awb]`, Shipment Drawer | Shows real 4-stage Rescue Journey (`NDR Detected` → `Customer Contacted` → `Issue Resolved` → `TMS Updated`) |
| `StatusMark` | `/shipments/[awb]`, Shipment Drawer, `/conversations` | Reflects real TMS write-back state (`pending` / `verified` / `failed`) — never marks success before backend verification |
| `AgentRelay` | `/operations` | Visualizes real handoff stages (`TMS Ingest` → `AI Agent` → `Human Ops` / `TMS Write-back`) |
| `ActivityRibbon` | `/analytics` | Interactive scrubbing over real daily NDR / rescue trend series |
| `SignalOrb` | `/voice` | Lazy-loaded voice state indicator driven by real Twilio configuration & live call job states (`idle` / `thinking` / `speaking` only when live) |
| `GlareHover` | `/dashboard` | Subtle hover sheen on executive KPI highlight card |

## 3. Components Deliberately Rejected
- **`Silk` / `Threads`:** Redundant with `Grainient`; stacking multiple WebGL backgrounds reduces performance and enterprise clarity.
- **`GhostCursor` / `SplashCursor` / `ElectricBorder` / `ClickSpark`:** Distracting for high-frequency B2B logistics workflows.
- **`CardNav` / `FlowingMenu`:** Too elaborate for the sticky header and collapsible operations sidebar.
- **`TiltedCard`:** Breaks alignment and readability on dense shipment tables and financial reports.
- **`ImageTrail` / `Cubes` / `ChromaGrid` / `DepthCarousel`:** Outside enterprise logistics scope.

## 4. Non-Negotiable Constraints
1. Zero backend, API, DB schema, TMS client, AI agent, or eval endpoint changes.
2. Zero fabricated metrics, fake logos, or unverified success animations.
3. Never let GSAP and Framer Motion animate the same DOM element.
4. All heavy/WebGL components dynamically imported with `ssr: false` and safe `prefers-reduced-motion` static fallbacks.
5. Full verification via `npm run typecheck`, `npm run lint`, `npm test`, live route checks, and `npm run build` (when port 3000 dev server is stopped or safe).
