import type { Config } from 'tailwindcss';

/**
 * The palette is expressed as CSS custom properties (see `src/styles/globals.css`)
 * and surfaced to Tailwind through `rgb(var(--token) / <alpha-value>)`. That keeps
 * a single source of truth for theming: the `.dark` class swaps variables, and
 * every utility follows automatically - including inside the PDF workspace, which
 * deliberately stays dark in both themes.
 */
const token = (name: string) => `rgb(var(${name}) / <alpha-value>)`;

const config: Config = {
  darkMode: 'class',
  content: [
    './src/app/**/*.{ts,tsx}',
    './src/components/**/*.{ts,tsx}',
    './src/features/**/*.{ts,tsx}',
    './src/hooks/**/*.{ts,tsx}',
  ],
  theme: {
    extend: {
      colors: {
        // Surfaces
        canvas: token('--c-canvas'),
        surface: {
          DEFAULT: token('--c-surface'),
          raised: token('--c-surface-raised'),
          sunken: token('--c-surface-sunken'),
          overlay: token('--c-surface-overlay'),
        },
        // The PDF stage - intentionally dark in both themes for document contrast.
        stage: {
          DEFAULT: token('--c-stage'),
          edge: token('--c-stage-edge'),
        },
        border: {
          DEFAULT: token('--c-border'),
          strong: token('--c-border-strong'),
          subtle: token('--c-border-subtle'),
        },
        content: {
          DEFAULT: token('--c-text'),
          muted: token('--c-text-muted'),
          faint: token('--c-text-faint'),
          inverted: token('--c-text-inverted'),
        },
        accent: {
          DEFAULT: token('--c-accent'),
          hover: token('--c-accent-hover'),
          soft: token('--c-accent-soft'),
          contrast: token('--c-accent-contrast'),
        },
        danger: {
          DEFAULT: token('--c-danger'),
          soft: token('--c-danger-soft'),
        },
        warn: {
          DEFAULT: token('--c-warn'),
          soft: token('--c-warn-soft'),
        },
        success: {
          DEFAULT: token('--c-success'),
          soft: token('--c-success-soft'),
        },
        selection: token('--c-selection'),
      },
      fontFamily: {
        sans: ['var(--font-sans)', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        mono: ['var(--font-mono)', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      fontSize: {
        '2xs': ['0.6875rem', { lineHeight: '1rem' }],
      },
      spacing: {
        // Minimum comfortable touch target (WCAG 2.5.5 / Android guidance).
        touch: '2.75rem',
      },
      borderRadius: {
        card: '0.75rem',
      },
      boxShadow: {
        panel: '0 1px 2px rgb(0 0 0 / 0.04), 0 8px 24px -8px rgb(0 0 0 / 0.16)',
        popover: '0 4px 12px -2px rgb(0 0 0 / 0.12), 0 16px 48px -12px rgb(0 0 0 / 0.28)',
        page: '0 2px 8px rgb(0 0 0 / 0.32), 0 12px 32px -12px rgb(0 0 0 / 0.44)',
      },
      zIndex: {
        stage: '10',
        overlay: '20',
        toolbar: '30',
        sheet: '40',
        dialog: '50',
        palette: '60',
        toast: '70',
      },
      keyframes: {
        'fade-in': { from: { opacity: '0' }, to: { opacity: '1' } },
        'scale-in': {
          from: { opacity: '0', transform: 'scale(0.97)' },
          to: { opacity: '1', transform: 'scale(1)' },
        },
        'slide-up': {
          from: { transform: 'translateY(100%)' },
          to: { transform: 'translateY(0)' },
        },
        shimmer: {
          '100%': { transform: 'translateX(100%)' },
        },
        'indeterminate': {
          '0%': { transform: 'translateX(-100%) scaleX(0.4)' },
          '100%': { transform: 'translateX(300%) scaleX(0.4)' },
        },
      },
      animation: {
        'fade-in': 'fade-in 140ms ease-out',
        'scale-in': 'scale-in 140ms cubic-bezier(0.16, 1, 0.3, 1)',
        'slide-up': 'slide-up 220ms cubic-bezier(0.16, 1, 0.3, 1)',
        shimmer: 'shimmer 1.6s infinite',
        indeterminate: 'indeterminate 1.4s ease-in-out infinite',
      },
    },
  },
  plugins: [],
};

export default config;
