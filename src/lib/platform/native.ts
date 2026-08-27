import { downloadBlob, sanitizeFileName } from '@/lib/utils/files';
import { isNativeShell } from '@/lib/utils/platform';

/**
 * Capacitor bridge.
 *
 * The `@capacitor/*` packages are devDependencies and are NEVER statically
 * imported: doing so would pull native shims into the browser bundle that every
 * web visitor downloads and never uses, and would break the build for anyone who
 * installed with `--omit=dev`. Everything here therefore goes through a guarded
 * dynamic `import()` inside a function, and degrades to the web path when the
 * module is absent.
 *
 * The interfaces below are minimal structural descriptions of the plugin
 * surfaces actually used. Declaring them locally, rather than importing the real
 * types, is what keeps `tsc` passing whether or not the Capacitor packages are
 * installed.
 */

interface WriteFileOptions {
  path: string;
  data: string;
  directory: string;
  recursive?: boolean;
}

interface FilesystemPlugin {
  writeFile(options: WriteFileOptions): Promise<{ uri: string }>;
  getUri(options: { path: string; directory: string }): Promise<{ uri: string }>;
}

interface SharePlugin {
  share(options: { title?: string; text?: string; url?: string; dialogTitle?: string }): Promise<void>;
}

interface FilesystemModule {
  Filesystem: FilesystemPlugin;
  Directory: Record<string, string>;
}

interface ShareModule {
  Share: SharePlugin;
}

export function isNative(): boolean {
  return isNativeShell();
}

async function loadFilesystem(): Promise<FilesystemModule | null> {
  if (!isNativeShell()) return null;
  try {
    // The template literal stops a bundler from trying to resolve this at build
    // time, which is what would otherwise fail a web build that has no
    // @capacitor/filesystem installed.
    const specifier = '@capacitor/filesystem';
    return (await import(/* webpackIgnore: true */ `${specifier}`)) as FilesystemModule;
  } catch {
    return null;
  }
}

async function loadShare(): Promise<ShareModule | null> {
  if (!isNativeShell()) return null;
  try {
    const specifier = '@capacitor/share';
    return (await import(/* webpackIgnore: true */ `${specifier}`)) as ShareModule;
  } catch {
    return null;
  }
}

/** Blob -> base64, which is the only payload shape the Filesystem plugin takes. */
async function blobToBase64(blob: Blob): Promise<string> {
  const buffer = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  // Chunked to stay well inside the argument limit of String.fromCharCode; a
  // 30 MB PDF applied in one call throws a RangeError.
  const chunk = 0x8000;
  for (let i = 0; i < buffer.length; i += chunk) {
    binary += String.fromCharCode(...buffer.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export interface NativeSaveResult {
  readonly uri: string;
}

/**
 * Writes a file to the device's Documents directory.
 *
 * Documents rather than Downloads, deliberately. Under Android's scoped storage
 * the app can write freely into its own Documents area without any runtime
 * permission, and a file there is visible to the system file picker and to
 * other apps the user shares it with. Writing to the shared Downloads
 * collection needs MediaStore work that Capacitor's Filesystem plugin does not
 * expose, and asking for broad storage permission for a PDF editor would sit
 * badly with the privacy claims this app makes.
 */
export async function saveFileNative(blob: Blob, fileName: string): Promise<NativeSaveResult | null> {
  const fs = await loadFilesystem();
  if (!fs) return null;

  const safeName = sanitizeFileName(fileName);
  const directory = fs.Directory.Documents ?? 'DOCUMENTS';

  try {
    const result = await fs.Filesystem.writeFile({
      path: safeName,
      data: await blobToBase64(blob),
      directory,
      recursive: true,
    });
    return { uri: result.uri };
  } catch {
    return null;
  }
}

/** Offers the exported file to the Android share sheet. */
export async function shareFileNative(uri: string, title: string): Promise<boolean> {
  const share = await loadShare();
  if (!share) return false;
  try {
    await share.Share.share({ title, url: uri, dialogTitle: 'Share PDF' });
    return true;
  } catch {
    // The user dismissing the share sheet rejects; that is not an error.
    return false;
  }
}

/**
 * Saves a blob using whichever mechanism the current platform provides.
 * Android writes to Documents and offers the share sheet; the web triggers an
 * ordinary download. Callers do not need to know which.
 */
export async function saveOrDownload(blob: Blob, fileName: string): Promise<void> {
  if (isNativeShell()) {
    const saved = await saveFileNative(blob, fileName);
    if (saved) {
      await shareFileNative(saved.uri, fileName);
      return;
    }
    // Fall through to the browser path if the plugin was unavailable, so an
    // export is never silently lost.
  }
  downloadBlob(blob, fileName);
}
