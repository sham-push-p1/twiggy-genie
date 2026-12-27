import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: ["class", '[data-theme="dark"]'],
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Instrument Sans"', "ui-sans-serif", "system-ui", "-apple-system", "sans-serif"],
        serif: ['"Fraunces"', "Georgia", "Cambria", "serif"],
        mono: ['"JetBrains Mono"', "ui-monospace", "SFMono-Regular", "Menlo", "monospace"],
      },
      colors: {
        base: "var(--bg-base)",
        raised: "var(--bg-raised)",
        elevated: "var(--bg-elevated)",
        "border-subtle": "var(--border-subtle)",
        "border-strong": "var(--border-strong)",
        "text-primary": "var(--text-primary)",
        "text-secondary": "var(--text-secondary)",
        "text-muted": "var(--text-muted)",
        accent: {
          DEFAULT: "var(--accent)",
          hover: "var(--accent-hover)",
          soft: "var(--accent-soft)",
          glow: "var(--accent-glow)",
          fg: "var(--text-on-accent)",
        },
        teal: {
          DEFAULT: "var(--teal)",
          soft: "var(--teal-soft)",
        },
        danger: "var(--danger)",
        success: "var(--teal)",
        warning: "var(--accent)",
        obsidian: {
          950: "var(--bg-base)",
          900: "var(--bg-elevated)",
          850: "var(--bg-raised)",
          800: "var(--bg-elevated)",
          700: "var(--border-subtle)",
        },
        crimson: {
          50: "#fff7e6",
          100: "#fde9c2",
          300: "#f8c973",
          400: "var(--accent-hover)",
          500: "var(--accent)",
          600: "var(--accent)",
          700: "var(--accent-hover)",
          800: "var(--accent-hover)",
          900: "var(--accent-soft)",
          950: "var(--bg-base)",
        },
      },
      backgroundImage: {
        "crimson-hero": "linear-gradient(135deg, var(--teal) 0%, #15403e 55%, var(--bg-base) 100%)",
        "obsidian-glow": "radial-gradient(ellipse 75% 55% at 15% 10%, var(--accent-soft), transparent 70%)",
      },
    },
  },
  plugins: [],
};

export default config;
