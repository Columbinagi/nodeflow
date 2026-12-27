import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        nav: 'var(--nf-nav-bg)',
        canvas: {
          DEFAULT: 'var(--nf-canvas-bg)',
          subtle: 'var(--nf-canvas-subtle)',
        },
        surface: 'var(--nf-surface)',
        column: 'var(--nf-column-bg)',
        fill: {
          0: 'var(--nf-fill-0)',
          1: 'var(--nf-fill-1)',
          2: 'var(--nf-fill-2)',
          disabled: 'var(--nf-disabled-fill)',
        },
        border: {
          DEFAULT: 'var(--nf-border)',
          control: 'var(--nf-border-control)',
          card: 'var(--nf-border-card)',
          disabled: 'var(--nf-disabled-border)',
        },
        primary: {
          DEFAULT: 'var(--nf-primary)',
          hover: 'var(--nf-primary-hover)',
          active: 'var(--nf-primary-active)',
          light: 'var(--nf-primary-light)',
          'light-hover': 'var(--nf-primary-light-hover)',
          'light-active': 'var(--nf-primary-light-active)',
          soft: 'var(--nf-primary-soft)',
        },
        accent: {
          DEFAULT: 'var(--nf-accent)',
          soft: 'var(--nf-accent-soft)',
        },
        success: {
          DEFAULT: 'var(--nf-success)',
          hover: 'var(--nf-success-hover)',
          bg: 'var(--nf-success-bg)',
        },
        warning: {
          DEFAULT: 'var(--nf-warning)',
          hover: 'var(--nf-warning-hover)',
          bg: 'var(--nf-warning-bg)',
        },
        danger: {
          DEFAULT: 'var(--nf-danger)',
          hover: 'var(--nf-danger-hover)',
          bg: 'var(--nf-danger-bg)',
        },
        ink: {
          DEFAULT: 'var(--nf-text-0)',
          0: 'var(--nf-text-0)',
          1: 'var(--nf-text-1)',
          2: 'var(--nf-text-2)',
          secondary: 'var(--nf-text-1)',
          muted: 'var(--nf-text-2)',
          faint: 'var(--nf-ink-faint)',
          disabled: 'var(--nf-disabled-text)',
        },
        status: {
          notStarted: 'var(--nf-status-not-started)',
          inProgress: 'var(--nf-status-in-progress)',
          completed: 'var(--nf-status-completed)',
          overdue: 'var(--nf-status-overdue)',
          frozen: 'var(--nf-status-frozen)',
        },
      },
      borderRadius: {
        'nf-xs': 'var(--nf-radius-xs)',
        'nf-sm': 'var(--nf-radius-sm)',
        'nf-md': 'var(--nf-radius-md)',
        'nf-popover': 'var(--nf-radius-popover)',
        'nf-card': 'var(--nf-radius-card)',
        'nf-lg': 'var(--nf-radius-lg)',
        'nf-full': 'var(--nf-radius-full)',
      },
      fontFamily: {
        sans: ['Inter', '-apple-system', 'BlinkMacSystemFont', '"PingFang SC"', '"Hiragino Sans GB"', '"Microsoft YaHei"', '"Segoe UI"', 'sans-serif'],
      },
      width: {
        sidebar: 'var(--nf-sidebar-w)',
        'sidebar-collapsed': 'var(--nf-sidebar-collapsed-w)',
        drawer: 'var(--nf-drawer-w)',
      },
      height: {
        topbar: 'var(--nf-topbar-h)',
        control: 'var(--nf-control-h)',
        'control-sm': 'var(--nf-control-h-sm)',
        'nav-item': 'var(--nf-nav-item-h)',
      },
      boxShadow: {
        none: 'none',
        sm: 'var(--nf-shadow-sm)',
        card: 'var(--nf-shadow-card)',
        'card-hover': 'var(--nf-shadow-card-hover)',
        elevated: 'var(--nf-shadow-elevated)',
        drawer: 'var(--nf-shadow-drawer)',
        panel: 'var(--nf-shadow-panel)',
      },
    },
  },
  plugins: [],
};

export default config;
