/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        nexora: {
          bg: '#080B12', bg2: '#0D111B', bg3: '#121927', orange: '#FF7900', orange2: '#FF951E', orange3: '#FFB347', text: '#F5F7FA', muted: '#AAB4C5', faint: '#738096', success: '#36D399', warning: '#FFBD4A', error: '#FF5C70', info: '#55A8FF',
        },
      },
      fontFamily: { sans: ['Inter', 'Manrope', 'system-ui', 'sans-serif'] },
      boxShadow: { glass: '0 18px 50px rgba(0,0,0,.35)', neon: '0 0 24px rgba(255,121,0,.22)' },
    },
  },
  plugins: [],
};
