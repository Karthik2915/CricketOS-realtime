/** Card looks a captain can pick for the team. Keep in sync with THEMES in apps/web/src/playerCard.ts (colours live there). */
export const CARD_THEME_KEYS = [
  'crimson', 'royal', 'emerald', 'amber', 'violet',
  'orange', 'teal', 'noir', 'pink', 'sky',
  'maroon', 'indigo', 'ruby', 'cobalt', 'jade',
  'copper', 'plum', 'coral', 'cyan', 'slate',
  'rose', 'lime', 'bronze', 'navy', 'amethyst',
] as const;
export type CardThemeKey = (typeof CARD_THEME_KEYS)[number];
