---
name: Shortlist
description: Calm, legible, desktop-first workspace for daily job-search triage and application tracking.
colors:
  canvas: '#f8f7f4'
  surface: '#ffffff'
  surface-subtle: '#f1efe9'
  surface-muted: '#e8e5dd'
  ink: '#18181b'
  ink-secondary: '#52525b'
  ink-muted: '#71717a'
  border: '#e4e2da'
  border-strong: '#d4d0c5'
  accent: '#0f5c5c'
  accent-hover: '#0b4747'
  accent-tint: '#eef6f6'
  positive: '#1f6f4a'
  positive-tint: '#edf7f1'
  warning: '#9a5b13'
  warning-tint: '#fdf4e7'
  danger: '#a62b2b'
  danger-tint: '#fceeed'
  info: '#255785'
  info-tint: '#eef4fa'
typography:
  page-title:
    fontFamily: 'system-ui, -apple-system, sans-serif'
    fontSize: '1.25rem'
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: '-0.015em'
  section-title:
    fontFamily: 'system-ui, -apple-system, sans-serif'
    fontSize: '1rem'
    fontWeight: 600
    lineHeight: 1.4
    letterSpacing: '-0.01em'
  body:
    fontFamily: 'system-ui, -apple-system, sans-serif'
    fontSize: '0.875rem'
    fontWeight: 400
    lineHeight: 1.55
  dense:
    fontFamily: 'system-ui, -apple-system, sans-serif'
    fontSize: '0.8125rem'
    fontWeight: 400
    lineHeight: 1.45
  label:
    fontFamily: 'system-ui, -apple-system, sans-serif'
    fontSize: '0.75rem'
    fontWeight: 500
    lineHeight: 1.35
  mono:
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace'
rounded:
  sm: '4px'
  md: '6px'
  lg: '8px'
spacing:
  xs: '4px'
  sm: '8px'
  md: '12px'
  lg: '16px'
  xl: '24px'
  2xl: '32px'
components:
  button-primary:
    backgroundColor: '{colors.accent}'
    textColor: '{colors.surface}'
    rounded: '{rounded.md}'
    padding: '6px 12px'
  button-primary-hover:
    backgroundColor: '{colors.accent-hover}'
  button-secondary:
    backgroundColor: '{colors.surface}'
    textColor: '{colors.ink}'
    rounded: '{rounded.md}'
    padding: '6px 12px'
  badge:
    rounded: '{rounded.sm}'
    padding: '2px 6px'
---

# Design System: Shortlist

## Overview

**Creative North Star: "The Quiet Ledger"**

Shortlist is a desktop-first daily work surface, not a marketing site or a cluttered spreadsheet. Its visual language prioritizes eye comfort over multi-hour sessions, fast scanning across dozens of postings, and crisp reading of long plain-text job descriptions and AI reasoning.

**Key Characteristics:**

- Warm stone-paper canvas (`#f8f7f4`) paired with crisp white work surfaces (`#ffffff`) to reduce harsh screen glare.
- Deep slate-teal (`#0f5c5c`) as the single primary action accent; semantic colors appear only for status, scores, and warning signs.
- Hairline `1px` borders and tonal surface steps do the structural work; shadows are reserved for overlaid drawers and popovers.
- `tabular-nums` on all scores, counts, and dates so dense lists and tables align cleanly.

## Colors

Warm neutral paper and ink grounds the workspace, with muted semantic tints for triage signals.

### Accent

- **Slate Teal** (`#0f5c5c`): Primary buttons, active navigation indicator, and focus rings. Hover state steps to **Deep Teal** (`#0b4747`), with **Teal Tint** (`#eef6f6`) for selected rows and active filter chips.

### Neutral

- **Paper Canvas** (`#f8f7f4`): App background and outer shell.
- **Pure Surface** (`#ffffff`): Cards, table containers, form panels, and slide-over detail drawer.
- **Subtle Surface** (`#f1efe9`): Row hover, recessed wells, and plain-text preview boxes.
- **Muted Surface** (`#e8e5dd`): Disabled controls and secondary dividers.
- **Ink** (`#18181b`), **Secondary Ink** (`#52525b`), **Muted Ink** (`#71717a`): Primary titles/body, metadata, and timestamps/placeholders.
- **Hairline Border** (`#e4e2da`) & **Strong Border** (`#d4d0c5`): Default `1px` dividers and input borders.

### Semantic

- **Positive** (`#1f6f4a` on `#edf7f1`): Strong match scores and positive pipeline outcomes.
- **Warning** (`#9a5b13` on `#fdf4e7`): Posting warning signs (pay gaps, bonds, shift/location mismatches), overdue follow-ups, and partial or degraded runs.
- **Danger** (`#a62b2b` on `#fceeed`): Critical alerts, failed runs, and destructive actions.
- **Info** (`#255785` on `#eef4fa`): Active interview/screening states and neutral informational badges.

## Typography

- **UI & Reading (System Sans):** `system-ui, -apple-system, sans-serif` for navigation, controls, and long-form plain-text job descriptions (`14px` / `1.55` line-height, `68ch` max width for readability).
- **Dense Data (`13px` / `1.45`):** Used in list rows, data tables, and filter toolbars.
- **Monospace (System Mono):** `ui-monospace, SFMono-Regular, Menlo, monospace` (`font-mono`) paired with `text-label` or `text-dense` and weight utilities for match scores, counts, and redacted resume text previews. Numeric columns, scores, and dates use `tabular-nums`.

## Tailwind CSS v4 `@theme` Tokens

Canonical theme tokens for `apps/web/src/app/index.css`:

```css
@import 'tailwindcss';

@theme {
  /* Colors */
  --color-canvas: #f8f7f4;
  --color-surface: #ffffff;
  --color-surface-subtle: #f1efe9;
  --color-surface-muted: #e8e5dd;

  --color-ink: #18181b;
  --color-ink-secondary: #52525b;
  --color-ink-muted: #71717a;

  --color-border: #e4e2da;
  --color-border-strong: #d4d0c5;

  --color-accent: #0f5c5c;
  --color-accent-hover: #0b4747;
  --color-accent-tint: #eef6f6;

  --color-positive: #1f6f4a;
  --color-positive-tint: #edf7f1;
  --color-warning: #9a5b13;
  --color-warning-tint: #fdf4e7;
  --color-danger: #a62b2b;
  --color-danger-tint: #fceeed;
  --color-info: #255785;
  --color-info-tint: #eef4fa;

  /* Typography */
  --font-sans: system-ui, -apple-system, sans-serif;
  --font-mono: ui-monospace, SFMono-Regular, Menlo, monospace;

  --text-page-title: 1.25rem;
  --text-page-title--line-height: 1.3;
  --text-page-title--letter-spacing: -0.015em;
  --text-section-title: 1rem;
  --text-section-title--line-height: 1.4;
  --text-section-title--letter-spacing: -0.01em;
  --text-body: 0.875rem;
  --text-body--line-height: 1.55;
  --text-dense: 0.8125rem;
  --text-dense--line-height: 1.45;
  --text-label: 0.75rem;
  --text-label--line-height: 1.35;

  /* Spacing */
  --spacing-xs: 4px;
  --spacing-sm: 8px;
  --spacing-md: 12px;
  --spacing-lg: 16px;
  --spacing-xl: 24px;
  --spacing-2xl: 32px;

  /* Radii */
  --radius-sm: 4px;
  --radius-md: 6px;
  --radius-lg: 8px;

  /* Elevation */
  --shadow-drawer: -8px 0 24px -4px rgb(24 24 27 / 0.08);
  --shadow-popover: 0 4px 16px -2px rgb(24 24 27 / 0.1);
}
```

## Layout

- **Desktop-first shell:** Fixed `220px` left sidebar on desktop (`>= 1024px`) over the `#f8f7f4` canvas; collapses into a compact top header bar on narrower viewports.
- **Content frame:** Main workspace uses `24px` outer padding (`16px` on mobile) with a `1280px` max content width to bound table and list line widths on wide monitors.
- **Vertical rhythm:** `16px` between major blocks (summary strip → filter toolbar → list/table), `12px` inside compact toolbars, `24px` between stacked form sections.

## Elevation & Depth

- **Flat by default:** Cards, list containers, tables, and the sidebar sit flush on `1px solid var(--color-border)` with no drop shadows.
- **Overlaid layers only:** `--shadow-drawer` applies to the slide-over detail drawer; `--shadow-popover` applies to dropdowns, tooltips, and confirmation dialogs.
- **Focus rings:** `2px` outline in `--color-accent` with `2px` offset for keyboard navigation (`-2px` inset offset inside flush edge-to-edge divided strips to avoid overlapping adjacent cells or card borders).

## Shapes

- `4px` (`--radius-sm`): Status badges and score pills.
- `6px` (`--radius-md`): Buttons, text inputs, selects, nav items, and interactive row highlights.
- `8px` (`--radius-lg`): Form section cards, table wrappers, and empty/error state containers.

## Components & Recurring Surfaces

- **App Shell & Sidebar:** Left sidebar on `--color-surface` with a `1px` right border. Active item uses `--color-accent-tint` background, `--color-accent` text, and `600` weight. Primary navigation is a single vertical list between the `Shortlist` wordmark and `Sign out`; contextual primary actions (such as `Paste JD` and `Run Search`) sit right-aligned in their page headers.
- **Compact Summary Strip:** Single horizontal bar (`40px`–`48px` height) on `--color-surface` with `1px` border and `8px` radius. Displays 3–4 inline label-value pairs separated by subtle vertical hairlines instead of oversized KPI cards.
- **Filter Toolbar:** Single-row flex/wrap bar (`12px` gap) housing search input, compact dropdown filters, and a right-aligned clear/reset link when filters are active. Controls share a `32px` height.
- **Dense List Rows:** `48px`–`56px` row height on `--color-surface` separated by `1px` bottom borders. Left side carries role title (`500` weight) + company/location metadata (`--color-ink-secondary`); right side carries score/status badges, follow-up date (`tabular-nums`), and quick-action icon buttons revealed or emphasized on hover/focus. Selected row uses `--color-accent-tint` with a `2px` left accent bar.
- **Slide-Over Detail Drawer:** Right-anchored panel (`520px`–`600px` wide on desktop, full-width on mobile) with `--shadow-drawer` and `1px` left border. Sticky header holds title, company, safe outbound link, and read-only status badge; scrollable body places interactive status controls (`Save`/`Apply`/`Dismiss`, status selector), follow-up date, resume selector, and the mutable notes scratchpad (`120px` minimum height) in the top `Application` section, followed by untrusted job descriptions and AI reasoning as plain text (`whitespace-pre-wrap`, `68ch` max width) and warning signs in a `--color-warning-tint` callout.
- **Data Tables:** Wrapped in a `1px` bordered `--color-surface` container (`8px` radius). Header row uses `12px` uppercase or medium-weight `--color-ink-secondary` labels on `--color-surface-subtle`. Text is left-aligned, `tabular-nums` numbers and dates are right-aligned, and rows do not use zebra striping.
- **Form Sections:** Stacked `--color-surface` cards (`20px`–`24px` padding, `1px` border, `8px` radius) with a `16px` section title, optional 1-line helper description, and `16px` vertical gap between fields. Labels sit above inputs (`12px` medium weight), and inline validation errors appear directly below in `--color-danger`.
- **Status & Score Badges:** Compact `4px`-radius pills (`12px` medium/mono) pairing semantic text with its matching `-tint` background (e.g., `--color-positive` on `--color-positive-tint`). Routine list badges do not use bright saturated fills with white text.
- **Empty, Loading & Error States:**
  - _Empty:_ Centered inside a bordered `--color-surface` box (`40px` vertical padding), max `420px` text width, calm 1-sentence explanation + 1 clear action button.
  - _Loading:_ Subtle `--color-surface-subtle` pulse skeletons matching the exact height of list rows or table rows to prevent layout shift.
  - _Error:_ Inline `--color-danger-tint` banner with `1px` `--color-danger` border, plain-text error summary, and an explicit retry button.

## Design Constraints

- **Reading width & plain text:** Job descriptions, AI reasoning, and redacted resume previews use plain-text rendering (`whitespace-pre-wrap`) with a `68ch` max line length.
- **Numeric alignment:** Scores, counts, and follow-up dates use `tabular-nums` for vertical scan alignment.
- **Surface restraint:** Gradients, glassmorphism, decorative illustrations, and marketing-style hero banners are excluded.
- **Color discipline:** `--color-accent` is the sole accent for actions and selection; semantic colors are reserved strictly for status, scores, and warnings.
