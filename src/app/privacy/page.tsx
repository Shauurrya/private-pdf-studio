import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';

export const metadata: Metadata = {
  title: 'Privacy model',
  description:
    'How Private PDF Studio handles your documents: everything runs in your browser, nothing is uploaded, and what is stored locally is listed in full.',
};

/**
 * The privacy page.
 *
 * Written to be checkable rather than reassuring. Each claim describes a
 * mechanism a reader could verify from the source or from their browser's
 * network panel, and the limitations section is as specific as the guarantees.
 */
export default function PrivacyPage() {
  return (
    <div className="min-h-dvh">
      <header className="border-b border-border">
        <div className="mx-auto max-w-3xl px-6 py-4">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-sm text-content-muted hover:text-content"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Private PDF Studio
          </Link>
        </div>
      </header>

      <main id="main" className="mx-auto max-w-3xl px-6 py-12">
        <h1 className="text-3xl font-bold tracking-tight text-content">Privacy model</h1>
        <p className="mt-3 text-base leading-relaxed text-content-muted">
          This page describes exactly what happens to a document you open, what is kept on your
          device, and what this application does not protect you from.
        </p>

        <Section title="What runs locally">
          <p>
            Everything involved in opening, editing and exporting a PDF runs as JavaScript in your
            browser tab. Rendering is done by pdf.js in a Web Worker; writing the exported file is
            done by pdf-lib on the main thread. Neither one contacts a network.
          </p>
          <p>
            There is no backend. The application is a set of static files, so there is no upload
            endpoint for a document to be sent to, whether by accident or by design.
          </p>
          <p>
            You can confirm this yourself: open your browser&apos;s network panel, load a PDF, edit
            it and export. No request carries your document.
          </p>
        </Section>

        <Section title="What is stored on your device">
          <p>
            A few things are deliberately kept in your browser&apos;s local storage so the app is
            usable rather than merely private:
          </p>
          <ul>
            <li>
              <strong>Crash-recovery snapshots.</strong> While you edit, the page order and your
              annotations are periodically saved to IndexedDB, along with the source PDF, so a
              crashed tab or a closed window can be recovered. Snapshots older than seven days are
              pruned, and at most three are kept. Autosave can be switched off, which also deletes
              anything already stored.
            </li>
            <li>
              <strong>Saved signatures.</strong> Only if you tick the box when drawing one. Stored
              as an image in IndexedDB, capped at twenty.
            </li>
            <li>
              <strong>Placed images.</strong> Images you add to a document are held in IndexedDB
              while that document is open, and swept when nothing references them.
            </li>
            <li>
              <strong>Recent documents.</strong> Filename, page count, size and a thumbnail. The
              document itself is not in this list.
            </li>
            <li>
              <strong>Preferences.</strong> Theme, tool settings, sidebar state and export options,
              in localStorage.
            </li>
          </ul>
          <p>
            All of it can be erased at once from the privacy panel inside the editor. That button
            clears every store listed above.
          </p>
        </Section>

        <Section title="No account, no analytics">
          <p>
            There is nothing to sign up for. The application collects no usage data, loads no
            third-party script, sets no cookie, and has no advertising or tracking integration.
          </p>
          <p>
            Its content security policy restricts scripts, styles, images and network connections
            to its own origin, so even a compromised dependency has no straightforward route to
            send your data elsewhere.
          </p>
        </Section>

        <Section title="Redaction, stated precisely">
          <p>
            The editor offers two different operations, and the difference matters:
          </p>
          <ul>
            <li>
              <strong>Cover (visual only).</strong> Draws an opaque rectangle over the content. The
              original text is still in the exported file and can be selected, copied and searched.
              This is what most &quot;redaction&quot; tools actually do, and it is labelled as such
              here.
            </li>
            <li>
              <strong>Remove permanently.</strong> Renders the page to a bitmap, paints out the
              redacted regions on that bitmap, and writes a page containing only the image. The
              original content stream, its text and its fonts are not copied, so there is nothing
              left to extract. The cost is that the whole page becomes an image and stops being
              searchable or selectable. After exporting, the application re-opens the file it just
              produced and checks that the redacted text is no longer extractable, then tells you
              the result.
            </li>
          </ul>
        </Section>

        <Section title="What this does not protect against">
          <ul>
            <li>
              <strong>Browser extensions.</strong> An extension with page access can read anything
              in this tab, including your document. No web application can prevent that.
            </li>
            <li>
              <strong>A compromised device.</strong> If the machine or operating system is
              compromised, local processing offers no protection.
            </li>
            <li>
              <strong>What you do afterwards.</strong> Once you export a file, where it goes is up
              to you.
            </li>
            <li>
              <strong>Shared computers.</strong> Recovery snapshots and saved signatures live in the
              browser profile. On a shared machine, clear local data when you finish.
            </li>
            <li>
              <strong>The hosting provider.</strong> The static files are served from somewhere,
              and that host sees your IP address and which pages you requested - as any website
              host does. It never sees your document.
            </li>
          </ul>
        </Section>

        <div className="mt-10 rounded-card border border-border bg-surface p-5">
          <p className="text-sm text-content">
            The claims on this page are properties of the code, not promises. The source is
            available, the redaction behaviour is covered by automated tests, and the network panel
            will confirm the rest in about thirty seconds.
          </p>
          <Link
            href="/editor"
            className="mt-4 inline-flex h-10 items-center rounded-lg bg-accent px-4 text-sm font-medium text-accent-contrast hover:bg-accent-hover"
          >
            Open the editor
          </Link>
        </div>
      </main>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-10">
      <h2 className="text-lg font-semibold text-content">{title}</h2>
      <div className="mt-3 space-y-3 text-sm leading-relaxed text-content-muted [&_li]:mt-1.5 [&_strong]:font-medium [&_strong]:text-content [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-5">
        {children}
      </div>
    </section>
  );
}
