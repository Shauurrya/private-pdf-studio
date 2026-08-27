'use client';

import { ChevronDown, ChevronUp, ScanLine, Search, X } from 'lucide-react';
import { cn } from '@/lib/utils/cn';
import { useDocumentStore } from '@/store/documentStore';
import { useUiStore } from '@/store/uiStore';
import { useSearch } from '@/hooks/useSearch';
import { IconButton } from '@/components/ui/Button';
import { EmptyState, Spinner } from '@/components/ui/Feedback';

/**
 * Find in document.
 *
 * The scanned-document case is handled explicitly rather than being allowed to
 * look like "no results". A page with no text layer has not been searched at
 * all, and telling the user "0 matches" would imply the opposite - so the panel
 * says what is actually true and does not offer OCR, which is not implemented.
 */

export function SearchPanel() {
  const query = useUiStore((s) => s.searchQuery);
  const setSearchQuery = useUiStore((s) => s.setSearchQuery);
  const matches = useUiStore((s) => s.searchMatches);
  const index = useUiStore((s) => s.searchIndex);
  const isSearching = useUiStore((s) => s.isSearching);
  const scanned = useUiStore((s) => s.searchScanned);
  const nextMatch = useUiStore((s) => s.nextMatch);
  const previousMatch = useUiStore((s) => s.previousMatch);
  const setMatchIndex = useUiStore((s) => s.setMatchIndex);
  const clearSearch = useUiStore((s) => s.clearSearch);

  const pageCount = useDocumentStore((s) => s.pages.length);
  const { looksScanned, scannedPages } = useSearch();

  const hasQuery = query.trim().length > 0;

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-border p-2">
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-content-faint"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            data-search-input="true"
            onChange={(event) => setSearchQuery(event.currentTarget.value)}
            placeholder="Find in document"
            aria-label="Find in document"
            className="h-9 w-full rounded-lg border border-border bg-surface pl-8 pr-8 text-sm text-content placeholder:text-content-faint focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/30"
          />
          {hasQuery && (
            <button
              type="button"
              onClick={clearSearch}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-content-faint hover:text-content"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="mt-2 flex items-center justify-between">
          <span className="text-2xs text-content-muted" aria-live="polite">
            {isSearching ? (
              <Spinner label="Searching" />
            ) : hasQuery && scanned ? (
              matches.length === 0
                ? 'No matches'
                : `${index + 1} of ${matches.length} match${matches.length === 1 ? '' : 'es'}`
            ) : (
              `${pageCount} page${pageCount === 1 ? '' : 's'}`
            )}
          </span>

          <div className="flex items-center gap-0.5">
            <IconButton
              label="Previous match"
              icon={<ChevronUp className="h-4 w-4" />}
              size="sm"
              disabled={matches.length === 0}
              onClick={previousMatch}
            />
            <IconButton
              label="Next match"
              icon={<ChevronDown className="h-4 w-4" />}
              size="sm"
              disabled={matches.length === 0}
              onClick={nextMatch}
            />
          </div>
        </div>
      </div>

      <div className="scrollbar-slim min-h-0 flex-1 overflow-y-auto">
        {looksScanned && (
          <div className="m-2 rounded-lg border border-warn/40 bg-warn-soft/50 p-3">
            <div className="flex gap-2">
              <ScanLine className="mt-0.5 h-4 w-4 shrink-0 text-warn" aria-hidden="true" />
              <p className="text-xs leading-relaxed text-content">
                This document appears to contain scanned images. Text search requires OCR, which is
                not implemented.
              </p>
            </div>
          </div>
        )}

        {!looksScanned && scannedPages > 0 && scanned && (
          <p className="m-2 rounded-lg bg-surface-sunken p-2 text-2xs leading-relaxed text-content-muted">
            {scannedPages} page{scannedPages === 1 ? '' : 's'} contain no extractable text and were
            not searched. They are most likely scans.
          </p>
        )}

        {!hasQuery && !looksScanned && (
          <EmptyState
            icon={<Search className="h-8 w-8" aria-hidden="true" />}
            title="Search this document"
            description="Matches are highlighted on the page as you type."
          />
        )}

        {hasQuery && matches.length > 0 && (
          <ul className="p-1">
            {matches.map((match, i) => (
              <li key={`${match.pageId}-${match.charStart}`}>
                <button
                  type="button"
                  onClick={() => setMatchIndex(i)}
                  aria-current={i === index ? 'true' : undefined}
                  className={cn(
                    'w-full rounded-md px-2 py-1.5 text-left transition-colors',
                    i === index ? 'bg-accent-soft' : 'hover:bg-surface-sunken',
                  )}
                >
                  <span className="block text-2xs font-medium text-content-muted">
                    Page {match.pageIndex + 1}
                  </span>
                  <span className="mt-0.5 block text-xs leading-relaxed text-content">
                    {match.preview.slice(0, match.previewMatchStart)}
                    <mark className="rounded-sm bg-yellow-300/70 px-0.5 text-inherit dark:bg-yellow-500/40">
                      {match.preview.slice(match.previewMatchStart, match.previewMatchEnd)}
                    </mark>
                    {match.preview.slice(match.previewMatchEnd)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
