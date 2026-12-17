# TOGETHER design system

One system for the member app (`src/`) and the separate owner console (`together-admin/`): cool neutrals, one violet brand colour, open layouts with hairlines instead of boxed cards, and one title per page. The member app is spacious; the console is denser but uses the same tokens.

## Colour

| Token | Member light | Member dark | Purpose |
| --- | --- | --- | --- |
| `--bg` | `#f6f7f8` | `#0e0f12` | Page background |
| `--surface` | `#ffffff` | `#17191d` | Content, fields, sheets |
| `--surface-2` | `#eef0f2` | `#212429` | Grouping, hover, input surroundings |
| `--surface-3` | `#e0e3e8` | `#2d3138` | Pressed and selected states |
| `--fg` | `#14161a` | `#f2f4f7` | Reading and headings |
| `--fg-2` | `#4a505a` | `#b5bbc6` | Supporting text |
| `--fg-3` | `#666d79` | `#8f97a4` | Captions and metadata (AA on `--bg`) |
| `--accent` | `#4d10e6` | `#b9a0ff` | Links, focus, active navigation (text-safe) |
| `--accent-fill` | `#5a14fb` | `#6d35ff` | Primary buttons and filled brand surfaces, white labels |
| `--coin` | `#e0a100` | `#ffc53d` | TOGETHER Coins only |

`#5a14fb` is the brand violet from the icon. The stored accent key `blue` means "TOGETHER violet", so no preference migration is needed; members can still choose Orchid, Pink, Orange, Green or Teal. In the console, the same values are named `--text`, `--text-2` and `--text-3`, with the series colours violet, amber and green. Labels, legends and tables always carry the data as well; colour is never the only signal.

## Identity

The icon is a violet tile (`#5a14fb`) with an interlocking white and lilac ring. `public/brand/icon-master.svg` is the vector master and `icon-master.png` is the raster export. `src/lib/brand-mark.mjs` draws the mark for navigation, monochrome and platform masks. `node scripts/gen-icons.mjs` regenerates the favicon, PWA, Apple, Windows and desktop installer icons for the member app, the console and both desktop apps. Don't add lettering or feature symbols inside the tile.

## Type, space and shape

- **Fonts:** self-hosted Inter for text and controls, and Inter Tight for display headings. Tabular numbers are used in metrics, money and Coins.
- **Spacing:** a 4px scale. Use 8 or 12px inside groups, 16–24px between related blocks and 32–48px between sections.
- **Radii:** `--radius-control` 10px, `--radius-field` 12px, `--radius-card` and `--radius-panel` 18px, `--radius-sheet` 24px.
- **Shadows:** only on floating layers such as menus, sheets, toasts and the dock. Content isn't lifted.
- **Gradients:** reserved for image scrims and cosmetic artwork, never on buttons or text.
- **Avoid:** frames inside frames, a card around every paragraph, uppercase overlines and eyebrows above titles.

## Components

| Component | Contract |
| --- | --- |
| Buttons | Primary (`--accent-fill`), secondary, ghost and destructive variants. Each has hover, press, visible focus, disabled and loading states. |
| Fields | Solid surface with a hairline boundary, a focus ring, and an associated label and error. Touch screens use 16px text so phones don't zoom in. |
| Page header | `PageHeader` / `PageBody` in `src/components/shell.tsx`: one title, an optional one-line description and actions that wrap on small screens. |
| Lists and stats | Hairline-separated rows and open stat groups, not a card per item. Wide tables scroll inside their own region. |
| Empty and error states | An icon, a short explanation and the real next action. They never show invented activity. `ErrorState` offers a retry. |
| Modals and sheets | Labelled title, focus containment, Escape to close and scroll lock. In the console, any action that changes data asks for a reason and writes it to the audit log. |
| Cosmetics | The artwork in `src/components/cosmetics/art.tsx` is used by the Shop, the profile, the customization preview and the console editor, so every preview matches what members see. |
| Navigation | Desktop rail and mobile dock in the member app. In the console, a grouped sidebar (Control, Revenue, Economy, System), a drawer at 760px and below, and quick navigation. Active items set `aria-current`. |

## Motion

Short and functional: 160ms for feedback, 280–320ms for entries, and the `--ease-out-expo` curve. Animations use only transform and opacity. The OS reduced-motion setting always wins, and the member appearance setting can reduce motion further. The pointer effects in `src/components/effects.tsx` (tilt, spotlight, cursor label) run only with a mouse or trackpad and full motion. Scroll reveals are skipped when motion is reduced. Never pass `initial={reduce ? false : …}` in server-rendered components, because it breaks hydration.

## Responsive

Every layout is tested at 375, 390, 768, 1024 and 1440px. The member navigation switches to the dock below 1024px. The console uses a compact rail on tablets and a drawer at 760px and below. Pages must never scroll sideways: use `min-width: 0`, wrap toolbars and give tables their own scroller. The console's browser tests check this on every page.

## Source of truth

- Member tokens and utilities: `src/app/globals.css`. Cosmetic effects: `src/app/cosmetics.css`.
- Member controls: `src/components/ui/core.tsx` and `src/components/shell.tsx`. Motion: `src/components/motion-policy.tsx` and `src/components/motion.tsx`.
- Console: `together-admin/src/styles/globals.css` (a single stylesheet), `together-admin/src/components/ui.tsx`, `together-admin/src/components/shell.tsx`.
