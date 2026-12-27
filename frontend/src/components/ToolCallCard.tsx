"use client";

import React, { useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ChevronDown, Wrench } from "lucide-react";

const TOOL_LABELS: Record<string, string> = {
  search_restaurants: "Searching restaurants…",
  get_menu: "Checking allergens & menu…",
  add_to_cart: "Adding to cart…",
  view_cart: "Reading live cart…",
  preview_order: "Building order preview…",
  place_order: "Placing confirmed order…",
  track_order: "Tracking order status…",
  cancel_order: "Cancelling order…",
};

export function ToolCallCard({
  toolCalls,
  darkMode,
}: {
  toolCalls: string[];
  darkMode: boolean;
}) {
  const reduced = useReducedMotion();
  const [expanded, setExpanded] = useState(false);

  if (!toolCalls || toolCalls.length === 0) return null;

  return (
    <div
      className={`mt-2 rounded-xl border text-[11px] ${
        darkMode
          ? "border-obsidian-700 bg-obsidian-900/90 text-slate-300"
          : "border-slate-200 bg-white text-slate-700"
      }`}
    >
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center justify-between px-2.5 py-1.5 font-medium"
      >
        <span className="inline-flex items-center gap-1.5">
          <Wrench className="h-3 w-3 text-crimson-400" />
          <span>{toolCalls.length} MCP tool call{toolCalls.length > 1 ? "s" : ""}</span>
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 transition-transform ${expanded ? "rotate-180" : ""}`}
        />
      </button>
      <AnimatePresence>
        {expanded && (
          <motion.ul
            initial={reduced ? false : { height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={reduced ? undefined : { height: 0, opacity: 0 }}
            className={`overflow-hidden border-t px-2.5 py-1.5 space-y-1 font-mono text-[10px] ${
              darkMode ? "border-obsidian-700" : "border-slate-200"
            }`}
          >
            {toolCalls.map((tool, idx) => (
              <li key={`${tool}-${idx}`} className="flex items-center justify-between gap-2">
                <span className="text-crimson-400">{idx + 1}. {tool}</span>
                <span className="text-slate-400">{TOOL_LABELS[tool] || "Executed"}</span>
              </li>
            ))}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  );
}
