/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        futtDeep: '#11112B',
        futtSpace: '#20204A',
        futtPink: '#F72585',
        futtMagenta: '#D811A8',
        futtViolet: '#7B2FF7',
        futtLilac: '#B388FF',
        futtCyan: '#38E8FF'
      }
    }
  },
  plugins: []
};