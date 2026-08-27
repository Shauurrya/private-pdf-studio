/**
 * The data-flow diagram on the landing page.
 *
 * Inline SVG rather than an image: it inherits the theme tokens through
 * `currentColor` and CSS variables, stays crisp at any size, and adds no asset
 * to download. `aria-hidden` on the drawing with a real text alternative beside
 * it means a screen reader gets the sequence as prose instead of a pile of
 * unlabelled shapes.
 */
export function ArchitectureDiagram() {
  const boxes = [
    { x: 20, y: 70, label: 'Your PDF', sub: 'File or drop' },
    { x: 180, y: 70, label: 'Browser memory', sub: 'ArrayBuffer' },
    { x: 340, y: 20, label: 'pdf.js', sub: 'Render to canvas' },
    { x: 340, y: 120, label: 'pdf-lib', sub: 'Write the output' },
    { x: 500, y: 70, label: 'Editor state', sub: 'Pages and objects' },
    { x: 660, y: 70, label: 'Local download', sub: 'Blob on your disk' },
  ];

  return (
    <figure className="mx-auto max-w-4xl">
      <div className="overflow-x-auto">
        <svg
          viewBox="0 0 800 230"
          className="mx-auto h-auto w-full min-w-[640px] text-content-faint"
          role="img"
          aria-label="Data flow diagram: your PDF goes into browser memory, is rendered by pdf.js and written by pdf-lib, is combined with the editor state, and is downloaded locally. Nothing leaves your device."
        >
          {/* The device boundary. Everything the app does sits inside it. */}
          <rect
            x="6"
            y="6"
            width="788"
            height="196"
            rx="14"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeDasharray="6 5"
            opacity="0.5"
          />
          <text x="20" y="26" className="fill-current text-[11px]" opacity="0.7">
            Your device
          </text>

          {/* Connectors, drawn first so the boxes sit on top. */}
          <g stroke="currentColor" strokeWidth="1.5" opacity="0.45" fill="none">
            <path d="M136 100 H176" markerEnd="url(#arrow)" />
            <path d="M296 100 H320 V50 H336" markerEnd="url(#arrow)" />
            <path d="M296 100 H320 V150 H336" markerEnd="url(#arrow)" />
            <path d="M456 50 H480 V100 H496" markerEnd="url(#arrow)" />
            <path d="M456 150 H480 V100 H496" markerEnd="url(#arrow)" />
            <path d="M616 100 H656" markerEnd="url(#arrow)" />
          </g>

          <defs>
            <marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto">
              <path d="M0 0 L10 5 L0 10 z" fill="currentColor" />
            </marker>
          </defs>

          {boxes.map((box) => (
            <g key={box.label}>
              <rect
                x={box.x}
                y={box.y}
                width="116"
                height="60"
                rx="8"
                className="fill-surface"
                stroke="currentColor"
                strokeWidth="1.5"
                opacity="0.95"
              />
              <text
                x={box.x + 58}
                y={box.y + 26}
                textAnchor="middle"
                className="fill-content text-[12px] font-medium"
              >
                {box.label}
              </text>
              <text
                x={box.x + 58}
                y={box.y + 42}
                textAnchor="middle"
                className="fill-current text-[10px]"
                opacity="0.75"
              >
                {box.sub}
              </text>
            </g>
          ))}

          <text x="400" y="222" textAnchor="middle" className="fill-current text-[11px]" opacity="0.8">
            No network request leaves this boundary
          </text>
        </svg>
      </div>

      <figcaption className="mt-4 text-center text-xs leading-relaxed text-content-muted">
        The document is read into memory, rendered by pdf.js, edited as plain state, written back
        out by pdf-lib and saved straight to your disk. There is no upload step to opt out of.
      </figcaption>
    </figure>
  );
}
