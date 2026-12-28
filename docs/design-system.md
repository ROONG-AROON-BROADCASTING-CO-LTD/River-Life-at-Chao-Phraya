# River Life: design sheet

Reference for reusing the site's look in new pages. Everything here is read from the code as of 2026-12-28; file paths are given so you can check or change a value at its source.

**One-line summary:** a dark "luxury night river" theme. Deep navy backgrounds, warm gold accents, cream text, soft glass headers, rounded cards, and DM Sans with Noto Sans Thai for Thai text.

---

## 1. Colour

Source of truth: `apps/web/src/ColorSystem.css` (CSS variables) and the MUI theme in `apps/web/src/main.tsx`. Use the variables, not raw hex values.

### Core palette

| Token | Value | Use |
| --- | --- | --- |
| `--rl-bg` | `#080e19` | Page background, text on gold |
| `--rl-surface` | `#121e2c` | Cards, dialogs, menus (MUI "paper") |
| `--rl-surface-raised` | `#192838` | Raised panels inside a surface |
| `--rl-line` | `#344456` | Borders and dividers |
| `--rl-text` | `#f4efe6` | Body text (warm cream) |
| `--rl-muted` | `#b3c0d0` | Secondary text, captions |
| `--rl-gold` | `#c9ad7c` | Main accent: headings, links, borders, primary buttons |
| `--rl-gold-fill` | `#e4c78f` | Lighter gold: highlights, selected items, button gradients |
| `--rl-gold-hover` | `#d6b779` | Hover state for gold |
| `--rl-on-gold` | `#080e19` | Text placed on a gold fill |
| `--rl-gold-rgb` | `201 173 124` | For translucent gold: `rgb(var(--rl-gold-rgb) / 0.3)` |

Aliases kept for older CSS: `--cinema-*` (same values), `--customer-navy` = surface, `--customer-gold` = gold, `--customer-border` = `rgba(255,255,255,.08)`.

### Supporting colours seen in the code

- **Greys for secondary text:** `#a0aec0`, `#8b9bb4`, `#6d7788`.
- **Booking and admin panels:** `#151b28` (panel), `#384155` (panel border), `#101622` (plan canvas).
- **Highlight focus ring:** `#f2bf45`.
- **Selection / availability:** gold for selected, teal (`#6fb4c4`) for available tables in the admin plan editor.
- **Status badges (dark staff view):** confirmed uses `#133c2b` background with `#a6e4ba` text. Held uses amber, expired and no-show use red. The older light-theme badges (`#e8f6ee/#147044`, `#fff3dd/#9a651a`, `#fff0ee/#ae413a`) are still in `styles.css:406+`.

### MUI theme (`main.tsx`)

`mode: dark`, primary `#c9ad7c` (light `#e4c78f`, dark `#d6b779`, contrast `#080e19`), secondary `#b3c0d0`, background default `#080e19`, paper `#121e2c`, text primary `#f5f6f8`, text secondary `#b3c0d0`.

### Contrast

The project checks text contrast against WCAG AA in tests (`tests/color-system.spec.ts`). Keep new text on `--rl-bg` or `--rl-surface` using `--rl-text`, `--rl-muted` or `--rl-gold`, and use `--rl-on-gold` on gold fills.

---

## 2. Typography

- **Font:** `"DM Sans"`, then `Thonburi, Tahoma, "Noto Sans Thai", sans-serif` (`--heading-font`). English pages use `"DM Sans", Arial, sans-serif`.
- **Loading:** Google Fonts in `apps/web/index.html` (DM Sans 300, 400, 500, 600, 700) and `@import` of Noto Sans Thai 400, 500, 600, 700 in `styles.css`.
- **Page title:** `--page-title-size: clamp(30px, 3vw, 40px)`. Small screens: `clamp(24px, 4vw, 42px)`, then `clamp(22px, 3.5vw, 36px)`.
- **Section title:** `--section-title-size: clamp(26px, 2.3vw, 32px)`. Small screens: `clamp(20px, 3vw, 32px)`, then `clamp(18px, 2.8vw, 28px)`.
- **Eyebrow labels:** 13px, weight 700, letter-spacing about `0.12em`, uppercase (for example "RIVER LIFE · SALES").
- **Weights in Thai** (`Typography.css`): h1 700, h2 to h6 600, body text 400, labels and links 500, buttons and table heads 600, strong 700.
- **Buttons (MUI):** no text transform, weight 600.
- **Serif accents:** Georgia is used in a few decorative spots (`styles.css:261`, `:834`).

---

## 3. Shape, spacing and layout

- **Radius:** MUI buttons and fields 8px; customer cards 12px (`--customer-radius`); main cards and dialogs 16px; pills and chips 999px.
- **Content width:** `--customer-width: 1200px`. Help pages use `min(1180px, 100% - 40px)`. Admin panels max 1100px.
- **Cards:** `background: var(--rl-surface)`, `border: 1px solid rgba(255,255,255,.08)`, shadow `0 4px 20px rgba(0,0,0,.4)`.
- **Dialogs and popovers:** surface background with a gold border `rgb(var(--rl-gold-rgb) / 0.2)`. They scroll vertically when tall (`styles.css:3680`).
- **Header and footer:** frosted glass: translucent navy, `backdrop-filter: blur(24px)`, 1px gold border at 20% opacity, white text. Mobile menu is a right-hand MUI drawer (`Header.css`, `.river-mobile-drawer`).
- **Breakpoints in use:** 600px (most common), 760px, 800px, 960px, 1000px, 1100px. Mobile tests run at 390px, desktop at 1440px.
- **Grid examples:** event detail is `minmax(0,1fr) 338px` with a 70px gap; admin table rows use 4 columns, falling to 2 under 760px.

---

## 4. Components

| Component | Look |
| --- | --- |
| **Primary button** (MUI contained) | Gold fill `#c9ad7c`, `#080e19` text, 8px radius, no elevation, weight 600. |
| **Pill button** (`.event-buy-button`) | Full pill, 57px high, 17px weight 800, icon on the right, lifts 1px on hover, 3px `#f2bf45` focus ring. Still navy `#062f67` in `styles.css:902`, which predates the gold theme. |
| **Text fields** | MUI `size="small"`, full width. Confirm-password style: red error state with a short helper message. |
| **Topic chips** (`.help-topic-nav button`) | Pill, surface background, cream text, gold border at 30%. Active chip fills solid. |
| **Alerts** | MUI `Alert`, severity colours from the theme. |
| **Status badge** | Small rounded label, tinted background plus matching text colour (see Colour). |
| **Deck plan** | SVG hull outline with grid floor, stage on the left (bow), entrance on the right (stern). Tables are circles with ID and seat count. 1000 x 580 drawing space. |
| **3D vessel** | Three.js scene, orthographic camera, orbit controls (`UnicornBooking3D.tsx`, `VesselScene.tsx`). |
| **Icons** | `lucide-react`, 16 to 22px, decorative icons `aria-hidden`. |

---

## 5. Motion and accessibility

- **Transitions:** about 160ms ease (colour and 1px translate). No heavy motion on controls.
- **Home page:** an opening animation with `data-home-motion="full" | "soft" | "off"`. It scrolls-locks the page only while it plays, by adding `rl-intro-lock` to `<html>`.
- **Reduced motion:** `prefers-reduced-motion: reduce` is honoured in `BookingPreview.css`, `Cinematic.css`, `CruiseApp.css`.
- **Focus:** visible focus rings on all controls; table buttons in the plan are keyboard-operable (arrow keys in the admin editor).
- **Touch targets:** 44 x 44px for table buttons on mobile.
- **Language:** Thai is the default; English via `data/i18n.ts`. Every visible string needs both. Labels switch with `en ? "English" : "ไทย"`.

---

## 6. Copy and tone

- Bilingual, polite and plain. Thai first in code, English alongside.
- Demo and sandbox wording is explicit ("Do not transfer real money", "Proposed layout"), and customer-facing text hides internal demo markers (`cruiseDisplayText` in `data/cruises.ts`).
- Prices are shown in THB, formatted with `Intl.NumberFormat`, and stored in satang (x100) in the API.

---

## 7. Known inconsistencies (worth cleaning up)

1. **Two themes in the CSS.** Many files still contain the original light theme (`#102445` navy text, `#a67a2f` gold, white cards). A block at the end of `styles.css` (the "Dark luxury theme overrides") forces the dark look with `!important`. New components should use the variables and avoid adding more `!important`.
2. **`.event-buy-button`** uses navy `#062f67` instead of the gold primary.
3. **Header and footer** use a hard-coded `rgba(16,43,82,.2)` instead of a token.
4. **No spacing scale.** Padding and gaps are individual pixel values (8, 12, 16, 20, 24...). A 4px-based scale would help.
5. **Fonts load from Google at runtime.** For the NAS or offline use, self-host DM Sans and Noto Sans Thai.

---

## 8. Starter snippet for a new page

```css
.my-page {
  background: var(--rl-bg);
  color: var(--rl-text);
  font-family: "DM Sans", Thonburi, Tahoma, "Noto Sans Thai", sans-serif;
}
.my-page h1 { font-size: var(--page-title-size); color: var(--rl-gold); }
.my-page .card {
  background: var(--rl-surface);
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 16px;
  box-shadow: 0 4px 20px rgba(0, 0, 0, 0.4);
  padding: 20px;
}
.my-page .eyebrow {
  color: var(--rl-gold);
  font-size: 13px;
  font-weight: 700;
  letter-spacing: 0.12em;
  text-transform: uppercase;
}
.my-page a { color: var(--rl-gold-fill); }
.my-page a:hover { color: var(--rl-gold-hover); }
```

For React, wrap pages in the existing `ThemeProvider` (`main.tsx`) so MUI buttons, fields and dialogs pick up the palette, shape and font automatically.
