"use client";

import React from "react";

/** Compact 32x32 genie-lamp mark with rising 4-point sparkle in --accent and tip dot in --teal. */
export function LogoMark({ size = 28 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="shrink-0"
    >
      {/* Stylized genie lamp silhouette */}
      <path
        d="M8 21.5C8 17.5 11.2 15 15.5 15C19 15 21.8 16.7 23.2 19.2L27.5 16.8"
        stroke="var(--accent)"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M8 21.5C8 24 11 26 15.5 26C19.8 26 22.8 24.1 23.2 21.5"
        stroke="var(--accent)"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Lamp base & handle */}
      <path
        d="M12.5 26H18.5"
        stroke="var(--accent)"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
      <path
        d="M8.5 19.5C6.2 19.2 4.8 17.7 5 16C5.2 14.5 6.8 14 8.2 15"
        stroke="var(--accent)"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
      {/* Lid finial */}
      <path
        d="M14 15L15.5 12.8L17 15"
        stroke="var(--accent)"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Four-point sparkle rising from spout */}
      <path
        d="M25.5 6.2L26.35 8.65L28.8 9.5L26.35 10.35L25.5 12.8L24.65 10.35L22.2 9.5L24.65 8.65L25.5 6.2Z"
        stroke="var(--accent)"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Teal secondary dot at sparkle tip */}
      <circle cx="25.5" cy="4.2" r="1.4" fill="var(--teal)" />
    </svg>
  );
}

/** Wordmark: "Twiggy Genie" in Fraunces 600, with "Genie" italic in --accent. */
export function LogoWordmark({ size = 28 }: { size?: number }) {
  return (
    <span className="inline-flex items-center gap-2">
      <LogoMark size={size} />
      <span
        className="font-serif text-lg font-semibold tracking-tight"
        style={{ color: "var(--text-primary)" }}
      >
        Twiggy{" "}
        <em className="italic" style={{ color: "var(--accent)" }}>
          Genie
        </em>
      </span>
    </span>
  );
}
