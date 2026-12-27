"use client";

import React from "react";

/** Standard Indian FSSAI-style Veg / Egg / Non-Veg SVG mark. */
export function DietSymbol({ vegType, size = 14 }: { vegType: "veg" | "egg" | "nonveg"; size?: number }) {
  const color =
    vegType === "veg" ? "#10b981" : vegType === "egg" ? "#f59e0b" : "#ef4444";
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      aria-label={vegType === "veg" ? "Vegetarian" : vegType === "egg" ? "Contains Egg" : "Non-Vegetarian"}
      className="shrink-0"
    >
      <rect x="1" y="1" width="14" height="14" rx="2.5" stroke={color} strokeWidth="1.6" />
      {vegType === "nonveg" ? (
        <path d="M8 4L12 11.5H4L8 4Z" fill={color} />
      ) : (
        <circle cx="8" cy="8" r="3.6" fill={color} />
      )}
    </svg>
  );
}

/** Jain-friendly leaf SVG mark. */
export function JainMark({ size = 12 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      aria-label="Jain friendly"
      className="shrink-0"
    >
      <path
        d="M13.5 2.5C9 2.5 4 4.5 3 12.5C11 11.5 13.5 7 13.5 2.5Z"
        stroke="#22c55e"
        strokeWidth="1.5"
        fill="#22c55e"
        fillOpacity="0.2"
      />
      <path d="M3 13C5.5 10.5 8 8 11 5" stroke="#22c55e" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  );
}

/** Chilli spice-level SVG indicator (0–5). */
export function SpiceIndicator({ level }: { level: number }) {
  const filled = Math.max(0, Math.min(5, Math.round(level)));
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`Spice level ${filled} out of 5`}>
      {[1, 2, 3, 4, 5].map((idx) => (
        <svg
          key={idx}
          width="11"
          height="11"
          viewBox="0 0 16 16"
          fill="none"
          className={idx <= filled ? "text-crimson-500" : "text-slate-500/30"}
        >
          <path
            d="M10.5 2.5C11.2 1.8 12.3 1.8 13 2.5M9.5 4.2C6.5 4.6 3.2 7.5 2.8 12.2C2.7 13 3.4 13.6 4.2 13.4C8.4 12.4 11.6 9.3 12.2 6.2C12.4 5 11.1 4 9.5 4.2Z"
            fill={idx <= filled ? "currentColor" : "none"}
            stroke="currentColor"
            strokeWidth="1.2"
            strokeLinecap="round"
          />
        </svg>
      ))}
    </span>
  );
}
