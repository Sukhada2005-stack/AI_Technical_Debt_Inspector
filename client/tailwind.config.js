/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        ghLight: {
          canvas: '#ffffff',
          surface: '#f6f8fa',
          border: '#d0d7de',
          primary: '#24292f',
          link: '#0969da',
          success: '#1a7f37',
          danger: '#cf222e'
        },
        ghDark: {
          canvas: '#0d1117',
          surface: '#161b22',
          border: '#30363d',
          primary: '#c9d1d9',
          accent: '#58a6ff',
          success: '#238636',
          danger: '#f85149'
        },
        canvas: {
          dark: '#0d1117',
          light: '#ffffff',
          slate: '#161b22',
          card: 'rgba(22, 27, 34, 0.85)',
          border: '#30363d',
          hover: '#21262d'
        },
        agent: {
          scanner: '#10B981',  // emerald
          static: '#06B6D4',   // cyan
          security: '#F59E0B', // amber
          planner: '#8B5CF6'   // violet
        }
      },
      fontFamily: {
        sans: ['-apple-system', 'BlinkMacSystemFont', '"Segoe UI"', 'Helvetica', 'Arial', 'sans-serif'],
        mono: ['ui-monospace', 'SFMono-Regular', '"SF Mono"', 'Menlo', 'Consolas', 'monospace'],
      },
      backdropBlur: {
        xs: '2px',
      },
      animation: {
        'pulse-slow': 'pulse 3s cubic-bezier(0.4, 0, 0.6, 1) infinite',
        'glow-pulse': 'glowPulse 2s ease-in-out infinite alternate',
      },
      keyframes: {
        glowPulse: {
          '0%': { boxShadow: '0 0 5px rgba(88, 166, 255, 0.3)' },
          '100%': { boxShadow: '0 0 16px rgba(88, 166, 255, 0.6)' },
        }
      }
    },
  },
  plugins: [],
}
