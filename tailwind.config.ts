import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: 'class',
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      keyframes: {
        'flash-red': {
          '0%, 100%': { fill: '#EF4444', stroke: '#991B1B' },
          '50%': { fill: '#FCA5A5', stroke: '#DC2626' },
        },
        'pulse-beacon': {
          '0%': { transform: 'scale(0.9)', opacity: '0.85' },
          '70%': { transform: 'scale(2.1)', opacity: '0' },
          '100%': { transform: 'scale(2.1)', opacity: '0' },
        },
        'dash-flow': {
          'to': { strokeDashoffset: '-24' },
        },
      },
      animation: {
        'flash-red': 'flash-red 0.38s ease-in-out 4',
        'pulse-beacon': 'pulse-beacon 1.8s cubic-bezier(0.24, 0, 0.38, 1) infinite',
        'dash-flow': 'dash-flow 1.2s linear infinite',
      },
    },
  },
  plugins: [],
};

export default config;
