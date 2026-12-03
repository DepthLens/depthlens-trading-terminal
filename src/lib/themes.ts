// Single source of truth for the selectable colour presets. Tokens are emitted as CSS by themeCss() in the root
// head, so every page (terminal, /pressure, landing, auth) and every chart reading CSS tokens uses them.
// Signal colours (buy/sell, POC, heatmap scale, status, logo) are not part of the chrome palette except the
// light preset's slightly darker green/red for readability on white.
export type ThemePreset = { id: string; label: string; swatch: [string, string]; tokens: Record<string, string> };

export const THEME_PRESETS: ThemePreset[] = [
  { id: 'gold', label: 'Black & Gold', swatch: ['#080B11', '#F0B90B'], tokens: {
    '--t-bg': '#080B11', '--t-panel': '#0F1520', '--t-raised': '#161E2B', '--t-border': '#1A2230', '--t-control-border': '#283244', '--t-disabled': '#5B6575',
    '--t-text': '#EAECEF', '--t-muted': '#848E9C', '--t-accent': '#F0B90B', '--t-accent-hover': '#FCD535', '--t-accent-press': '#D9A507',
    '--t-ring': '#F0B90B', '--t-accent-fg': '#080B11', '--t-accent-fg-sm': '#080B11', '--t-grid': 'rgba(234,236,239,0.05)', '--t-crosshair': 'rgba(132,142,156,0.7)',
    '--t-up': '#0ECB81', '--t-down': '#F6465D',
  } },
  { id: 'royal', label: 'White & Royal Blue', swatch: ['#FFFFFF', '#2563EB'], tokens: {
    '--t-bg': '#FFFFFF', '--t-panel': '#F4F6FA', '--t-raised': '#E9EDF4', '--t-border': '#E2E8F0', '--t-control-border': '#CBD5E1', '--t-disabled': '#9CA3AF',
    '--t-text': '#1F2937', '--t-muted': '#6B7280', '--t-accent': '#2563EB', '--t-accent-hover': '#1D4ED8', '--t-accent-press': '#1E40AF',
    '--t-ring': '#2563EB', '--t-accent-fg': '#FFFFFF', '--t-accent-fg-sm': '#FFFFFF', '--t-grid': 'rgba(31,41,55,0.08)', '--t-crosshair': 'rgba(31,41,55,0.55)',
    '--t-up': '#16A34A', '--t-down': '#DC2626', '--fp-text': '#1F2937', '--fp-outline': '#374151', '--flow-text': '#1F2937', '--flow-shadow': '#FFFFFF', '--flow-value-area': '#2563EB',
  } },
  { id: 'bw', label: 'Black & White', swatch: ['#000000', '#FFFFFF'], tokens: {
    '--t-bg': '#000000', '--t-panel': '#0D0D0D', '--t-raised': '#1A1A1A', '--t-border': '#2A2A2A', '--t-control-border': '#3A3A3A', '--t-disabled': '#6B6B6B',
    '--t-text': '#FFFFFF', '--t-muted': '#A3A3A3', '--t-accent': '#FFFFFF', '--t-accent-hover': '#E5E5E5', '--t-accent-press': '#CFCFCF',
    '--t-ring': '#FFFFFF', '--t-accent-fg': '#000000', '--t-accent-fg-sm': '#000000', '--t-grid': 'rgba(255,255,255,0.06)', '--t-crosshair': 'rgba(255,255,255,0.6)',
  } },
  { id: 'navypink', label: 'Navy & Pink', swatch: ['#0F1B3D', '#FF3D8B'], tokens: {
    '--t-bg': '#0F1B3D', '--t-panel': '#162651', '--t-raised': '#1E3166', '--t-border': '#2A3B6E', '--t-control-border': '#3A4C82', '--t-disabled': '#6B7AA6',
    '--t-text': '#FFFFFF', '--t-muted': '#B8C2E0', '--t-accent': '#FF3D8B', '--t-accent-hover': '#FF5C9E', '--t-accent-press': '#E52F79',
    '--t-ring': '#FF3D8B', '--t-accent-fg': '#FFFFFF', '--t-accent-fg-sm': '#FFFFFF', '--t-grid': 'rgba(255,255,255,0.06)', '--t-crosshair': 'rgba(255,255,255,0.6)',
  } },
  { id: 'champagne', label: 'Onyx & Champagne Gold', swatch: ['#0B0A08', '#D4AF37'], tokens: {
    '--t-bg': '#0B0A08', '--t-panel': '#15130F', '--t-raised': '#1F1C16', '--t-border': '#2A251C', '--t-control-border': '#3A3326', '--t-disabled': '#6E6656',
    '--t-text': '#F3EEE3', '--t-muted': '#A39A88', '--t-accent': '#D4AF37', '--t-accent-hover': '#E6C55A', '--t-accent-press': '#B8962A',
    '--t-ring': '#D4AF37', '--t-accent-fg': '#0B0A08', '--t-accent-fg-sm': '#0B0A08', '--t-grid': 'rgba(255,255,255,0.06)', '--t-crosshair': 'rgba(255,255,255,0.6)',
  } },
  { id: 'emerald', label: 'Obsidian & Emerald', swatch: ['#060D0B', '#10B981'], tokens: {
    '--t-bg': '#060D0B', '--t-panel': '#0C1714', '--t-raised': '#13211D', '--t-border': '#1B2D27', '--t-control-border': '#264038', '--t-disabled': '#5A6F68',
    '--t-text': '#E6F2EE', '--t-muted': '#86A39A', '--t-accent': '#10B981', '--t-accent-hover': '#34D399', '--t-accent-press': '#059669',
    '--t-ring': '#10B981', '--t-accent-fg': '#04130E', '--t-accent-fg-sm': '#04130E', '--t-grid': 'rgba(255,255,255,0.06)', '--t-crosshair': 'rgba(255,255,255,0.6)',
  } },
  { id: 'amethyst', label: 'Midnight & Amethyst', swatch: ['#0C0A16', '#A855F7'], tokens: {
    '--t-bg': '#0C0A16', '--t-panel': '#151226', '--t-raised': '#1E1A35', '--t-border': '#2A2447', '--t-control-border': '#3A325E', '--t-disabled': '#6D6690',
    '--t-text': '#EEEAFB', '--t-muted': '#A39CC4', '--t-accent': '#A855F7', '--t-accent-hover': '#C084FC', '--t-accent-press': '#9333EA',
    '--t-ring': '#A855F7', '--t-accent-fg': '#FFFFFF', '--t-accent-fg-sm': '#FFFFFF', '--t-grid': 'rgba(255,255,255,0.06)', '--t-crosshair': 'rgba(255,255,255,0.6)',
  } },
  { id: 'cyan', label: 'Slate & Ice Cyan', swatch: ['#0B1118', '#22D3EE'], tokens: {
    '--t-bg': '#0B1118', '--t-panel': '#121B25', '--t-raised': '#1A2633', '--t-border': '#243243', '--t-control-border': '#324457', '--t-disabled': '#64748B',
    '--t-text': '#E5EEF6', '--t-muted': '#94A3B8', '--t-accent': '#22D3EE', '--t-accent-hover': '#67E8F9', '--t-accent-press': '#06B6D4',
    '--t-ring': '#22D3EE', '--t-accent-fg': '#04131A', '--t-accent-fg-sm': '#04131A', '--t-grid': 'rgba(255,255,255,0.06)', '--t-crosshair': 'rgba(255,255,255,0.6)',
  } },
  { id: 'crimson', label: 'Graphite & Crimson', swatch: ['#0E0E10', '#EF4444'], tokens: {
    '--t-bg': '#0E0E10', '--t-panel': '#17171A', '--t-raised': '#212125', '--t-border': '#2D2D33', '--t-control-border': '#3D3D45', '--t-disabled': '#6B6B75',
    '--t-text': '#F1F1F3', '--t-muted': '#A1A1AA', '--t-accent': '#EF4444', '--t-accent-hover': '#F87171', '--t-accent-press': '#DC2626',
    '--t-ring': '#EF4444', '--t-accent-fg': '#FFFFFF', '--t-accent-fg-sm': '#FFFFFF', '--t-grid': 'rgba(255,255,255,0.06)', '--t-crosshair': 'rgba(255,255,255,0.6)',
  } },
];
export const DEFAULT_THEME = 'gold';
export const PICKER_THEMES = THEME_PRESETS.map(t => t.id);
export const isPreset = (id: string | null | undefined) => !!id && PICKER_THEMES.includes(id);

export function themeCss(): string {
  const presets = THEME_PRESETS.map(p => `:root[data-theme="${p.id}"],[data-theme="${p.id}"]{--pp-bg:var(--t-bg);--pp-text:var(--t-text);--pp-muted:var(--t-muted);${Object.entries(p.tokens).map(([k, v]) => `${k}:${v}`).join(';')}}`).join('\n');
  const sel = (s: string) => PICKER_THEMES.map(id => `[data-theme="${id}"] ${s}`).join(',');
  return `${presets}
${PICKER_THEMES.map(id => `[data-theme="${id}"]`).join(',')}{--background:var(--t-bg);--foreground:var(--t-text);--card:var(--t-panel);--card-foreground:var(--t-text);--popover:var(--t-panel);--popover-foreground:var(--t-text);--primary:var(--t-accent);--primary-foreground:var(--t-accent-fg);--secondary:var(--t-raised);--secondary-foreground:var(--t-text);--muted:var(--t-raised);--muted-foreground:var(--t-muted);--accent:var(--t-raised);--accent-foreground:var(--t-text);--border:var(--t-border);--input:var(--t-border);--ring:var(--t-ring)}
${sel('[role="menuitem"][data-highlighted]')}{background:var(--t-accent);color:var(--t-accent-fg)}
${sel('[role="menuitemradio"][data-state="checked"]')}{color:var(--t-accent)}
${sel('[role="switch"][data-state="checked"]')}{background:var(--t-accent)}
[data-theme="royal"] .heatmap-surface{--flow-up:oklch(.78 .16 160);--flow-down:oklch(.72 .19 25);--fp-text:oklch(1 0 0);--flow-text:oklch(1 0 0);--flow-shadow:#050b18}`;
}

/** Inline pre-paint script: applies the saved preset to <html> before the first frame. */
export const themeBootScript = (key: string) => `try{if(!localStorage.getItem('dl-gold-default')){localStorage.setItem('dl-gold-default','1');var o=JSON.parse(localStorage.getItem(${JSON.stringify(key)})||'null');if(o&&typeof o==='object'){o.theme=${JSON.stringify(DEFAULT_THEME)};localStorage.setItem(${JSON.stringify(key)},JSON.stringify(o))}}var s=JSON.parse(localStorage.getItem(${JSON.stringify(key)})||'null'),t=s&&s.theme;document.documentElement.setAttribute('data-theme',${JSON.stringify(PICKER_THEMES)}.indexOf(t)>=0?t:${JSON.stringify(DEFAULT_THEME)})}catch(e){}`;
export const readSavedTheme = (key: string) => { try { const t = JSON.parse(localStorage.getItem(key) ?? 'null')?.theme; return isPreset(t) ? t : DEFAULT_THEME; } catch { return DEFAULT_THEME; } };
export const applyTheme = (id: string) => { if (typeof document !== 'undefined') document.documentElement.setAttribute('data-theme', isPreset(id) ? id : DEFAULT_THEME); };
