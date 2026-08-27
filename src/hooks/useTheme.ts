'use client';

import { useCallback, useEffect } from 'react';
import type { ThemePreference } from '@/types/editor';
import { useUiStore } from '@/store/uiStore';

/**
 * Theme application.
 *
 * The `.dark` class is written onto `<html>` by an inline script in the root
 * layout *before* React hydrates, so there is no flash of the wrong theme and
 * no hydration mismatch. This hook keeps that class in sync afterwards, and
 * follows the OS when the preference is "system".
 */

const STORAGE_KEY = 'pps:theme';

export function resolveTheme(preference: ThemePreference): 'light' | 'dark' {
  if (preference !== 'system') return preference;
  if (typeof window === 'undefined') return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function applyThemeClass(resolved: 'light' | 'dark'): void {
  const root = document.documentElement;
  root.classList.toggle('dark', resolved === 'dark');
  root.style.colorScheme = resolved;
  // Keeps the browser UI (address bar on Android) in step with the app.
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute('content', resolved === 'dark' ? '#0f121a' : '#f8fafc');
  }
}

export function useTheme() {
  const theme = useUiStore((s) => s.theme);
  const setTheme = useUiStore((s) => s.setTheme);

  useEffect(() => {
    applyThemeClass(resolveTheme(theme));
  }, [theme]);

  // Track the OS setting only while following it, so a user who has chosen a
  // theme explicitly is not overridden when their machine switches at sunset.
  useEffect(() => {
    if (theme !== 'system') return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => applyThemeClass(resolveTheme('system'));
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, [theme]);

  const cycleTheme = useCallback(() => {
    const order: ThemePreference[] = ['light', 'dark', 'system'];
    const next = order[(order.indexOf(theme) + 1) % order.length] ?? 'system';
    setTheme(next);
  }, [theme, setTheme]);

  return { theme, setTheme, cycleTheme, resolved: resolveTheme(theme) };
}

/**
 * The script injected into `<head>`. Runs before first paint, so the correct
 * theme is on the element before any pixels are drawn.
 *
 * Written as a string because it must execute synchronously during document
 * parsing, which no React component can do. It reads the same storage key the
 * settings module uses and fails silently in private browsing.
 */
export const THEME_INIT_SCRIPT = `(function(){try{var p=localStorage.getItem(${JSON.stringify(
  STORAGE_KEY,
)});var t=p?JSON.parse(p):"system";var d=t==="dark"||(t!=="light"&&window.matchMedia("(prefers-color-scheme: dark)").matches);var e=document.documentElement;if(d){e.classList.add("dark")}e.style.colorScheme=d?"dark":"light"}catch(_){}})();`;
