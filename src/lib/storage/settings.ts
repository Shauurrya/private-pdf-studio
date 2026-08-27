import type { ExportOptions, ThemePreference, ToolSettings, ZoomMode } from '@/types/editor';

/**
 * Preferences, in localStorage.
 *
 * These are the few values that must be readable synchronously during the first
 * render - the theme above all, because reading it a tick late is a white flash
 * in a dark room. Everything larger lives in IndexedDB.
 *
 * Two rules hold throughout: nothing here ever throws (Safari's private mode
 * rejects every write, and a preference failing to save is not worth taking the
 * editor down for), and nothing is trusted on the way back in. Stored JSON is
 * user-editable and survives across app versions, so every value is validated
 * against the shape the current code expects and falls back when it does not
 * match.
 */

export const SETTINGS_PREFIX = 'pps:';

/**
 * The last export settings, minus the parts that describe a document rather
 * than a preference. The filename and page selection identify what someone was
 * working on, and that has no business outliving the session in localStorage.
 */
export type PersistedExportOptions = Omit<
  ExportOptions,
  'fileName' | 'pageIndices' | 'metadataOverride'
>;

export interface SettingsMap {
  theme: ThemePreference;
  toolSettings: ToolSettings;
  autosaveEnabled: boolean;
  lastExportOptions: PersistedExportOptions;
  sidebarOpen: boolean;
  zoomMode: ZoomMode;
  /** Null means "follow the OS"; a boolean is a deliberate override. */
  reducedMotionOverride: boolean | null;
}

export type SettingKey = keyof SettingsMap;

type Validator<K extends SettingKey> = (value: unknown) => value is SettingsMap[K];

// ---------------------------------------------------------------------------
// Runtime validation
// ---------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const isBoolean = (value: unknown): value is boolean => typeof value === 'boolean';
const isString = (value: unknown): value is string => typeof value === 'string';
const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);
const isStringOrNull = (value: unknown): value is string | null =>
  value === null || typeof value === 'string';
const isNumberOrNull = (value: unknown): value is number | null =>
  value === null || isNumber(value);

function oneOf<T extends string>(values: readonly T[]) {
  return (value: unknown): value is T =>
    typeof value === 'string' && (values as readonly string[]).includes(value);
}

const isThemePreference = oneOf<ThemePreference>(['light', 'dark', 'system']);
const isZoomMode = oneOf<ZoomMode>(['custom', 'fit-width', 'fit-page', 'actual']);
const isFontFamily = oneOf(['helvetica', 'times', 'courier']);
const isTextAlign = oneOf(['left', 'center', 'right']);
const isShapeKind = oneOf(['rectangle', 'ellipse', 'line', 'arrow']);
const isMarkupKind = oneOf(['highlight', 'underline', 'strikethrough']);
const isRedactionMode = oneOf(['cover', 'remove']);

function isRasterDpi(value: unknown): value is PersistedExportOptions['rasterDpi'] {
  return value === 96 || value === 150 || value === 200 || value === 300;
}

function isToolSettings(value: unknown): value is ToolSettings {
  if (!isRecord(value)) return false;
  const { text, draw, shape, markup, note, redact } = value;
  if (
    !isRecord(text) ||
    !isRecord(draw) ||
    !isRecord(shape) ||
    !isRecord(markup) ||
    !isRecord(note) ||
    !isRecord(redact)
  ) {
    return false;
  }
  return (
    isFontFamily(text.fontFamily) &&
    isNumber(text.fontSize) &&
    isBoolean(text.bold) &&
    isBoolean(text.italic) &&
    isBoolean(text.underline) &&
    isTextAlign(text.align) &&
    isString(text.color) &&
    isNumber(text.lineHeight) &&
    isStringOrNull(text.backgroundColor) &&
    isString(draw.color) &&
    isNumber(draw.strokeWidth) &&
    isBoolean(draw.highlighter) &&
    isShapeKind(shape.shape) &&
    isString(shape.strokeColor) &&
    isNumber(shape.strokeWidth) &&
    isStringOrNull(shape.fillColor) &&
    Array.isArray(shape.dash) &&
    shape.dash.every(isNumber) &&
    isNumber(shape.cornerRadius) &&
    isMarkupKind(markup.markup) &&
    isString(markup.color) &&
    isString(note.color) &&
    isRedactionMode(redact.mode) &&
    isString(redact.fillColor) &&
    isString(redact.label)
  );
}

function isPersistedExportOptions(value: unknown): value is PersistedExportOptions {
  if (!isRecord(value)) return false;
  return (
    isBoolean(value.flattenAnnotations) &&
    isBoolean(value.flattenForms) &&
    isBoolean(value.removeMetadata) &&
    isBoolean(value.applyRedactions) &&
    isBoolean(value.applyWatermark) &&
    isRasterDpi(value.rasterDpi) &&
    isNumberOrNull(value.rasterQuality)
  );
}

const VALIDATORS: { [K in SettingKey]: Validator<K> } = {
  theme: isThemePreference,
  toolSettings: isToolSettings,
  autosaveEnabled: isBoolean,
  lastExportOptions: isPersistedExportOptions,
  sidebarOpen: isBoolean,
  zoomMode: isZoomMode,
  reducedMotionOverride: (value): value is boolean | null =>
    value === null || typeof value === 'boolean',
};

// ---------------------------------------------------------------------------
// Access
// ---------------------------------------------------------------------------

/**
 * Resolved per call rather than cached: during SSR there is no window at all,
 * and some browsers throw on the property itself when site data is blocked.
 */
function store(): Storage | null {
  try {
    if (typeof window === 'undefined') return null;
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

function storageKey(key: SettingKey): string {
  return `${SETTINGS_PREFIX}${key}`;
}

export function readSetting<K extends SettingKey>(key: K, fallback: SettingsMap[K]): SettingsMap[K] {
  const local = store();
  if (!local) return fallback;
  try {
    const raw = local.getItem(storageKey(key));
    if (raw === null) return fallback;
    const parsed: unknown = JSON.parse(raw);
    const validate: Validator<K> = VALIDATORS[key];
    return validate(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

/** Returns false when the value could not be persisted, never throws. */
export function writeSetting<K extends SettingKey>(key: K, value: SettingsMap[K]): boolean {
  const local = store();
  if (!local) return false;
  try {
    local.setItem(storageKey(key), JSON.stringify(value));
    return true;
  } catch {
    // Quota exhausted, or a private window that accepts the API and rejects the
    // write. Losing a preference is not worth surfacing an error dialog over.
    return false;
  }
}

export function removeSetting(key: SettingKey): void {
  const local = store();
  if (!local) return;
  try {
    local.removeItem(storageKey(key));
  } catch {
    // Nothing useful to do; the value is either already gone or unreachable.
  }
}

/**
 * Removes every "pps:" key and leaves the rest of the origin's localStorage
 * alone, so this can be called on a page that shares storage with anything else.
 */
export function clearSettings(): void {
  const local = store();
  if (!local) return;
  try {
    // Snapshot the keys first: removing while walking the live index skips
    // entries as later keys shift down.
    const doomed: string[] = [];
    for (let i = 0; i < local.length; i++) {
      const key = local.key(i);
      if (key !== null && key.startsWith(SETTINGS_PREFIX)) doomed.push(key);
    }
    for (const key of doomed) local.removeItem(key);
  } catch {
    // Storage became unreachable mid-wipe; nothing left to do about it here.
  }
}
