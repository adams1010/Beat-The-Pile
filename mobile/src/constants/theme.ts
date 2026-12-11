// Beat the Pile colors (same as the website, docs/notes/design.md).
// Lime only on navy; dark lime for actions on white. Muted text #5E6A80, never lighter on light backgrounds.
export const C = {
  navy: '#060A2C',
  lime: '#B0F701',
  limeDark: '#4A7000',
  page: '#EEF1F6',
  card: '#FFFFFF',
  text: '#060A2C',
  muted: '#5E6A80',
  line: '#DCE1EA',
  danger: '#B42318',
} as const;

export const R = 10;          // corner radius (8 to 10 on the site)
export const Space = { xs: 4, s: 8, m: 16, l: 24, xl: 32 } as const;

// Where the app talks to. EXPO_PUBLIC_API_BASE lets a preview deployment stand in.
export const API_BASE = (process.env.EXPO_PUBLIC_API_BASE || 'https://www.beatthepile.com').replace(/\/$/, '');
