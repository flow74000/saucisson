/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/renderer/**/*.{html,ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: [
          'Inter',
          'ui-sans-serif',
          'system-ui',
          '-apple-system',
          'BlinkMacSystemFont',
          '"Segoe UI"',
          'Roboto',
          'sans-serif',
        ],
        telemetry: [
          '"Barlow Condensed"',
          '"Space Grotesk"',
          'ui-sans-serif',
          'system-ui',
          'sans-serif',
        ],
        grotesk: [
          '"Space Grotesk"',
          '"Barlow Condensed"',
          'ui-sans-serif',
          'system-ui',
          'sans-serif',
        ],
      },
      colors: {
        hud: {
          bg: 'rgba(9, 9, 11, 0.65)',
          panel: 'rgba(9, 9, 11, 0.82)',
        },
      },
    },
  },
  plugins: [],
};
