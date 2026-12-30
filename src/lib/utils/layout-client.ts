import { matchShortcut } from '$lib/stores/shortcuts';

export function canUseDocument() {
  return typeof document !== 'undefined';
}

export function applyDocumentTheme(theme: 'light' | 'dark', doc: Document = document) {
  doc.documentElement.setAttribute('data-theme', theme);
}

export function markAppHydrated(doc: Document = document) {
  doc.documentElement.setAttribute('data-app-hydrated', 'true');
}

export function shouldToggleCommandPaletteShortcut(
  event: Parameters<typeof matchShortcut>[0]
) {
  const shortcut = matchShortcut(event);
  return shortcut !== null && shortcut.id !== 'palette-escape';
}
