// Dark-mode token plumbing (ERD §9.6). We generate the CSS variable
// blocks for `:root` (light) and `.dark` (dark) at module-init time
// from warm neutral pairs and Radix rail colors.
//
// Tokens split into two groups:
//   1. "Base" tokens used by Tailwind utilities (surface / ink / cta /
//      hairline / warn). These need R-G-B triplet form so
//      `bg-surface-0/40` alpha modifiers keep working.
//   2. "Rail" tokens consumed inline via `RAIL_COLOR_HEX[color]` etc.
//      Plain hex strings — no alpha-utility concern since Rail colors
//      are rendered through `style={{ background }}`, not Tailwind.

import {
  sand,
  sandDark,
  sage,
  sageDark,
  slate,
  slateDark,
  brown,
  brownDark,
  amber,
  amberDark,
  teal,
  tealDark,
  pink,
  pinkDark,
  grass,
  grassDark,
  indigo,
  indigoDark,
  plum,
  plumDark,
} from '@radix-ui/colors';

/** `#rrggbb` → `"r g b"` (space-separated channels), Tailwind-alpha-compatible. */
function hexRgb(hex: string): string {
  const h = hex.startsWith('#') ? hex.slice(1) : hex;
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `${r} ${g} ${b}`;
}

function baseTokens(scope: 'light' | 'dark'): string {
  const dark = scope === 'dark';
  const am = dark ? amberDark : amber;
  const rgb = (light: string, night: string) => hexRgb(dark ? night : light);
  return [
    `--frame: ${dark ? '#171715' : '#ebe9e2'};`,
    `--surface-0: ${rgb('#fdfcfb', '#222220')};`,
    `--surface-1: ${rgb('#f7f6f3', '#2d2d2a')};`,
    `--surface-2: ${rgb('#efece6', '#383733')};`,
    `--surface-3: ${rgb('#e6e2da', '#46443f')};`,
    `--ink-primary: ${rgb('#252523', '#f2f0ea')};`,
    `--ink-secondary: ${rgb('#615d57', '#c5c1b7')};`,
    `--ink-tertiary: ${rgb('#736e66', '#aaa69b')};`,
    `--cta: ${rgb('#9a4c2e', '#f1af86')};`,
    `--cta-hover: ${rgb('#873f25', '#ffc39e')};`,
    `--cta-active: ${rgb('#75371f', '#ffd6bd')};`,
    `--cta-foreground: ${rgb('#ffffff', '#302119')};`,
    `--cta-soft: ${rgb('#fae9df', '#4a3328')};`,
    `--hairline: ${rgb('#beb8ad', '#67645c')};`,
    `--warn: ${hexRgb(am.amber9)};`,
    `--warn-soft: ${hexRgb(am.amber4)};`,
  ].join(' ');
}

// Rail scales — plain hex, one mapping per light/dark. Steps 3 / 4 / 6
// / 7 / 9 all swap; text-on-solid is computed separately (foreground color
// matters for legibility on solid step-9 fills, stays ink-primary /
// surface-0 depending on scale luminance).
type Scale = Record<string, string>;
const RAIL_PAIRS: Record<string, { light: Scale; dark: Scale }> = {
  sand: { light: sand as Scale, dark: sandDark as Scale },
  sage: { light: sage as Scale, dark: sageDark as Scale },
  slate: { light: slate as Scale, dark: slateDark as Scale },
  brown: { light: brown as Scale, dark: brownDark as Scale },
  amber: { light: amber as Scale, dark: amberDark as Scale },
  teal: { light: teal as Scale, dark: tealDark as Scale },
  pink: { light: pink as Scale, dark: pinkDark as Scale },
  grass: { light: grass as Scale, dark: grassDark as Scale },
  indigo: { light: indigo as Scale, dark: indigoDark as Scale },
  plum: { light: plum as Scale, dark: plumDark as Scale },
};

function railTokens(scope: 'light' | 'dark'): string {
  const parts: string[] = [];
  for (const [name, pair] of Object.entries(RAIL_PAIRS)) {
    const pal = scope === 'dark' ? pair.dark : pair.light;
    parts.push(`--rail-${name}-3: ${pal[`${name}3`]};`);
    parts.push(`--rail-${name}-4: ${pal[`${name}4`]};`);
    parts.push(`--rail-${name}-6: ${pal[`${name}6`]};`);
    parts.push(`--rail-${name}-7: ${pal[`${name}7`]};`);
    parts.push(`--rail-${name}-9: ${pal[`${name}9`]};`);
  }
  return parts.join(' ');
}

/** Returns the full `<style>` body (two blocks, one each for
 *  :root and .dark). Call once at app boot. */
export function buildThemeCss(): string {
  return `
:root { ${baseTokens('light')} ${railTokens('light')} }
.dark { ${baseTokens('dark')} ${railTokens('dark')} }
`;
}

/** Inject the theme variables into `document.head` under a
 *  stable id so HMR re-inject doesn't dupe. Idempotent. */
export function injectThemeTokens(): void {
  if (typeof document === 'undefined') return;
  const ID = 'dayrail-theme-tokens';
  let tag = document.getElementById(ID) as HTMLStyleElement | null;
  if (!tag) {
    tag = document.createElement('style');
    tag.id = ID;
    document.head.appendChild(tag);
  }
  tag.textContent = buildThemeCss();
}
