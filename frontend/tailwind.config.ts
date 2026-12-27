import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "class",
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["Inter", "ui-sans-serif", "system-ui", "-apple-system", "Segoe UI", "Roboto", "sans-serif"],
        serif: ["Playfair Display", "Georgia", "Cambria", "Times New Roman", "serif"],
      },
      colors: {
        obsidian: {
          950: "#09090d",
          900: "#0f0f16",
          850: "#14141d",
          800: "#1b1b26",
          700: "#272736",
        },
        crimson: {
          50: "#fff1f2",
          100: "#ffe4e6",
          300: "#fda4af",
          400: "#fb7185",
          500: "#f43f5e",
          600: "#e11d48",
          700: "#be123c",
          800: "#9f1239",
          900: "#881337",
          950: "#4c0519",
        },
      },
      backgroundImage: {
        "crimson-hero": "linear-gradient(135deg, #e11d48 0%, #be123c 55%, #4c0519 100%)",
        "obsidian-glow": "radial-gradient(ellipse at top, rgba(225,29,72,0.16), transparent 55%)",
      },
    },
  },
  plugins: [],
};

export default config;
