/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      colors: {
        ink: {
          950: "#070708",
          900: "#0a0b0d",
          850: "#0e0f12",
          800: "#131418",
          700: "#1a1c21",
          600: "#24262d",
          500: "#33363f",
        },
        gold: {
          200: "#f7e8bd",
          300: "#efd794",
          400: "#e3bf68",
          500: "#d3a63f",
          600: "#b98a28",
          700: "#906a1c",
        },
      },
      fontFamily: {
        sans: ["Manrope", "ui-sans-serif", "system-ui", "sans-serif"],
        display: ["Sora", "Manrope", "ui-sans-serif", "sans-serif"],
        mono: ["JetBrains Mono", "Consolas", "monospace"],
      },
      boxShadow: {
        glow: "0 0 40px rgba(211, 166, 63, 0.12)",
        "glow-sm": "0 0 20px rgba(211, 166, 63, 0.14)",
        lift: "0 20px 60px rgba(0, 0, 0, 0.45)",
      },
      backgroundImage: {
        "gold-radial": "radial-gradient(circle at center, rgba(227,191,104,0.18), transparent 65%)",
      },
      keyframes: {
        shimmer: {
          "0%": { backgroundPosition: "-400px 0" },
          "100%": { backgroundPosition: "400px 0" },
        },
        float: {
          "0%, 100%": { transform: "translateY(0)" },
          "50%": { transform: "translateY(-6px)" },
        },
        "fade-up": {
          "0%": { opacity: "0", transform: "translateY(10px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
        "pulse-soft": {
          "0%, 100%": { opacity: "1" },
          "50%": { opacity: "0.45" },
        },
      },
      animation: {
        shimmer: "shimmer 1.8s linear infinite",
        float: "float 6s ease-in-out infinite",
        "fade-up": "fade-up 0.45s ease-out both",
        "pulse-soft": "pulse-soft 2s ease-in-out infinite",
      },
    },
  },
  plugins: [],
};
