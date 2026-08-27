'use client';

import { useMemo } from 'react';
import { SHORTCUTS, type ShortcutDefinition } from '@/hooks/useShortcuts';
import { Dialog } from '@/components/ui/Dialog';
import { Kbd } from '@/components/ui/Feedback';
import type { DialogProps } from './DialogHost';

/**
 * The shortcut reference.
 *
 * Rendered from the same `SHORTCUTS` array the key handler is written against,
 * so the documentation cannot drift out of step with the behaviour. `Kbd`
 * substitutes the platform modifier, so the same definition prints "Ctrl" on
 * Windows and the Command glyph on macOS.
 */
export function ShortcutsDialog({ onClose }: DialogProps) {
  const grouped = useMemo(() => {
    const map = new Map<ShortcutDefinition['group'], ShortcutDefinition[]>();
    for (const shortcut of SHORTCUTS) {
      const list = map.get(shortcut.group);
      if (list) list.push(shortcut);
      else map.set(shortcut.group, [shortcut]);
    }
    return [...map.entries()];
  }, []);

  return (
    <Dialog open onClose={onClose} title="Keyboard shortcuts" size="lg">
      <div className="grid gap-6 sm:grid-cols-2">
        {grouped.map(([group, shortcuts]) => (
          <section key={group}>
            <h3 className="mb-2 text-2xs font-semibold uppercase tracking-wide text-content-faint">
              {group}
            </h3>
            <dl className="divide-y divide-border-subtle">
              {shortcuts.map((shortcut) => (
                <div key={shortcut.keys} className="flex items-center justify-between gap-4 py-1.5">
                  <dt className="text-xs text-content">{shortcut.description}</dt>
                  <dd className="shrink-0">
                    <Kbd keys={shortcut.keys} />
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>

      <p className="mt-6 rounded-lg bg-surface-sunken p-3 text-2xs leading-relaxed text-content-muted">
        Shortcuts are ignored while you are typing in a field, so text you enter always goes where
        you expect. Escape always works: it leaves a text box, then cancels the current tool, then
        clears the selection.
      </p>
    </Dialog>
  );
}
