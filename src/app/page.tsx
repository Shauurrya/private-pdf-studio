import Link from 'next/link';
import {
  Combine,
  Cpu,
  EyeOff,
  PenTool,
  ShieldCheck,
  TextCursorInput,
  WifiOff,
} from 'lucide-react';
import { OpenPdfCta } from '@/components/landing/OpenPdfCta';
import { ArchitectureDiagram } from '@/components/landing/ArchitectureDiagram';
import InstallPrompt from '@/components/pwa/InstallPrompt';

/**
 * The landing page.
 *
 * Static by construction - no server actions, no dynamic params - so it works
 * unchanged in the static export the Android build consumes.
 *
 * Every feature claim below matches what the code does. In particular the
 * redaction card describes both modes rather than implying the app offers one
 * unqualified "secure redact" button, and there is no mention of OCR or
 * encryption, neither of which is implemented.
 */

const FEATURES = [
  {
    icon: Cpu,
    title: '100% client-side processing',
    body: 'pdf.js renders your document and pdf-lib rewrites it, both inside this browser tab. There is no upload endpoint because there is no server.',
  },
  {
    icon: EyeOff,
    title: 'Permanent redaction',
    body: 'Two honest modes. A cover draws a box and leaves the text in the file. A permanent redaction rasterises the page so the text is genuinely gone - and the export verifies it afterwards.',
  },
  {
    icon: Combine,
    title: 'Merge and split',
    body: 'Combine documents, reorder and rotate pages, extract ranges like 1-3, 8-10. Mixed page sizes and orientations survive intact.',
  },
  {
    icon: PenTool,
    title: 'Sign and annotate',
    body: 'Draw a signature, place images, add text, shapes, freehand ink, highlights and notes. Saved signatures stay on your device.',
  },
  {
    icon: TextCursorInput,
    title: 'Form filling',
    body: 'Detects AcroForm text fields, checkboxes, radio groups and dropdowns. Fill them, then flatten so the values can no longer be changed.',
  },
  {
    icon: WifiOff,
    title: 'Works offline',
    body: 'Installable as an app. Once the shell is cached, editing a PDF needs no network connection at all.',
  },
] as const;

export default function LandingPage() {
  return (
    <div className="min-h-dvh">
      <header className="border-b border-border">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <span className="flex items-center gap-2 font-semibold text-content">
            <ShieldCheck className="h-5 w-5 text-accent" aria-hidden="true" />
            Private PDF Studio
          </span>
          <nav className="flex items-center gap-4 text-sm">
            <Link href="/privacy" className="text-content-muted hover:text-content">
              Privacy
            </Link>
            <Link
              href="/editor"
              className="rounded-lg bg-accent px-3 py-1.5 font-medium text-accent-contrast hover:bg-accent-hover"
            >
              Open editor
            </Link>
          </nav>
        </div>
      </header>

      <main id="main">
        <section className="mx-auto max-w-6xl px-6 py-16 sm:py-24">
          <div className="mx-auto max-w-2xl text-center">
            <p className="inline-flex items-center gap-1.5 rounded-full bg-accent-soft px-3 py-1 text-2xs font-medium text-accent">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              No upload. No account. No server.
            </p>
            <h1 className="mt-5 text-4xl font-bold tracking-tight text-content sm:text-5xl">
              Private PDF Studio
            </h1>
            <p className="mt-4 text-lg leading-relaxed text-content-muted">
              Powerful PDF editing. Your files stay on your device.
            </p>

            <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <OpenPdfCta />
              <Link
                href="/privacy"
                className="inline-flex h-11 items-center rounded-lg border border-border px-5 text-sm font-medium text-content hover:bg-surface-sunken"
              >
                Learn about privacy
              </Link>
            </div>

            <p className="mt-4 text-2xs text-content-faint">
              Your PDF is opened in this browser tab. It is not sent anywhere.
            </p>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-6 pb-16">
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((feature) => (
              <li
                key={feature.title}
                className="rounded-card border border-border bg-surface p-5 shadow-panel"
              >
                <feature.icon className="h-5 w-5 text-accent" aria-hidden="true" />
                <h2 className="mt-3 text-sm font-semibold text-content">{feature.title}</h2>
                <p className="mt-1.5 text-xs leading-relaxed text-content-muted">{feature.body}</p>
              </li>
            ))}
          </ul>
        </section>

        <section className="border-y border-border bg-surface-sunken">
          <div className="mx-auto max-w-6xl px-6 py-16">
            <div className="mx-auto max-w-2xl text-center">
              <h2 className="text-2xl font-bold tracking-tight text-content">
                How your document is handled
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-content-muted">
                Every step happens inside your browser. The dotted boundary is your device, and
                nothing crosses it.
              </p>
            </div>
            <div className="mt-10">
              <ArchitectureDiagram />
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-3xl px-6 py-16 text-center">
          <h2 className="text-2xl font-bold tracking-tight text-content">Ready when you are</h2>
          <p className="mt-2 text-sm text-content-muted">
            Open a PDF and start editing. Nothing to install, nothing to sign up for.
          </p>
          <div className="mt-6 flex justify-center">
            <OpenPdfCta />
          </div>
        </section>
      </main>

      <footer className="border-t border-border">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 px-6 py-6 text-2xs text-content-faint sm:flex-row">
          <p>Private PDF Studio - Edit privately. Process locally.</p>
          <nav className="flex gap-4">
            <Link href="/privacy" className="hover:text-content">
              Privacy model
            </Link>
            <Link href="/editor" className="hover:text-content">
              Editor
            </Link>
          </nav>
        </div>
      </footer>

      <InstallPrompt />
    </div>
  );
}
