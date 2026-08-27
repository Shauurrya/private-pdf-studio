import type { Metadata } from 'next';
import { EditorShell } from '@/components/editor/EditorShell';

export const metadata: Metadata = {
  title: 'Editor',
  description: 'Edit a PDF entirely in your browser. Nothing is uploaded.',
  // The editor is an application surface, not a document worth indexing.
  robots: { index: false, follow: true },
};

/**
 * The editor route.
 *
 * A thin server component wrapping the client shell. Keeping the route itself
 * static means it works unchanged in a static export, which is what the
 * Capacitor/Android build consumes.
 */
export default function EditorPage() {
  return <EditorShell />;
}
