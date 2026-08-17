export default {content: [
  './index.html',
  './src/**/*.{js,ts,jsx,tsx}'
],
  theme: {
    extend: {
      colors: {
        ink: {
          900: '#0b1a2b',
          700: '#1f3a52',
          500: '#5b7288',
          300: '#93a5b6',
        },
        energy: {
          blue: '#1d6ff2',
          teal: '#12a8a0',
          green: '#18b26b',
        },
        alert: {
          high: '#e0342c',
          med: '#e08b00',
        },
      },
      transitionTimingFunction: {
        'out-expo': 'cubic-bezier(0.23, 1, 0.32, 1)',
      },
    },
  },
}
