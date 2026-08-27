/**
 * Minimal class-name joiner.
 *
 * Deliberately not `clsx` + `tailwind-merge`: those are two more dependencies to
 * audit for a project whose whole pitch is "few dependencies, nothing phones
 * home". Conflicting Tailwind classes are avoided by construction instead -
 * variants are composed with explicit lookup maps rather than string overrides.
 */
export type ClassValue = string | number | null | undefined | false | ClassValue[] | Record<string, boolean | undefined | null>;

export function cn(...values: ClassValue[]): string {
  const out: string[] = [];
  push(values, out);
  return out.join(' ');
}

function push(value: ClassValue, out: string[]): void {
  if (!value && value !== 0) return;
  if (typeof value === 'string' || typeof value === 'number') {
    const s = String(value).trim();
    if (s) out.push(s);
    return;
  }
  if (Array.isArray(value)) {
    for (const v of value) push(v, out);
    return;
  }
  if (typeof value === 'object') {
    for (const [key, enabled] of Object.entries(value)) {
      if (enabled) out.push(key);
    }
  }
}
