import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: ["class", '[data-theme="dark"]'],
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Inter"', "ui-sans-serif", "system-ui", "-apple-system", "sans-serif"],
        serif: ['"Inter"', "ui-sans-serif", "system-ui", "-apple-system", "sans-serif"],
        mono: ['"Inter"', "ui-sans-serif", "system-ui", "-apple-system", "sans-serif"],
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
          soft: "var(--bg-elevated)",
          glow: "var(--accent-glow)",
          fg: "var(--text-on-accent)",
        },
        teal: {
          DEFAULT: "var(--status-ok)",
          soft: "var(--bg-elevated)",
        },
        "status-ok": "var(--status-ok)",
        danger: "var(--danger)",
        success: "var(--status-ok)",
        warning: "var(--accent)",
        obsidian: {
          950: "var(--bg-base)",
          900: "var(--bg-elevated)",
          850: "var(--bg-raised)",
          800: "var(--bg-elevated)",
          700: "var(--border-subtle)",
        },
        crimson: {
          50: "var(--bg-elevated)",
          100: "var(--bg-elevated)",
          300: "var(--text-secondary)",
          400: "var(--text-secondary)",
          500: "var(--accent)",
          600: "var(--accent)",
          700: "var(--accent-hover)",
          800: "var(--accent-hover)",
          900: "var(--bg-elevated)",
          950: "var(--bg-base)",
        },
      },
      backgroundImage: {
        "crimson-hero": "none",
        "obsidian-glow": "none",
      },
    },
  },
  plugins: [],
};

export default config;
