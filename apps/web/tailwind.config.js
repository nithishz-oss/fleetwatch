/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        navy: { DEFAULT: '#0B1F33', line: '#1E3550', text: '#C9D6E5', muted: '#9FB3C8' },
        page: '#F4F6F9',
        ink: { DEFAULT: '#0F1B2D', 2: '#44546A', 3: '#5B6B80', 4: '#8494A7' },
        line: { DEFAULT: '#E2E7EE', soft: '#EEF1F5', input: '#D5DCE5' },
        primary: { DEFAULT: '#1D5FBF', dark: '#174A94', soft: '#EEF4FD' },
        online: { DEFAULT: '#16A34A', bg: '#DCFCE7', fg: '#166534' },
        degraded: { DEFAULT: '#D97706', bg: '#FEF3C7', fg: '#92400E' },
        offline: { DEFAULT: '#DC2626', bg: '#FEE2E2', fg: '#991B1B', text: '#B91C1C' },
        backup: { bg: '#E0ECFB', fg: '#1D4F91' },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'monospace'],
      },
    },
  },
  plugins: [],
};
