"use client";

import React from "react";
import { motion, useReducedMotion } from "framer-motion";
import { CheckCircle2, ChefHat, Clock, Bike, PackageCheck, XCircle } from "lucide-react";

const STAGES = [
  { key: "PLACED", label: "Placed", icon: Clock },
  { key: "ACCEPTED", label: "Accepted", icon: CheckCircle2 },
  { key: "PREPARING", label: "Preparing", icon: ChefHat },
  { key: "OUT_FOR_DELIVERY", label: "Out for delivery", icon: Bike },
  { key: "DELIVERED", label: "Delivered", icon: PackageCheck },
];

export function OrderTimeline({ status, darkMode }: { status: string; darkMode: boolean }) {
  const reduced = useReducedMotion();

  if (status === "CANCELLED") {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs font-semibold text-red-400">
        <XCircle className="h-4 w-4 shrink-0" />
        <span>Order was cancelled</span>
      </div>
    );
  }

  const currentIdx = Math.max(0, STAGES.findIndex((s) => s.key === status));
  const progressPct = (currentIdx / (STAGES.length - 1)) * 100;

  return (
    <div className="relative pt-2 pb-1" aria-label={`Order status timeline: ${status}`}>
      {/* Track */}
      <div className={`absolute top-[22px] left-5 right-5 h-0.5 ${darkMode ? "bg-obsidian-700" : "bg-slate-200"}`}>
        <motion.div
          className="h-full bg-crimson-500"
          initial={reduced ? { width: `${progressPct}%` } : { width: 0 }}
          animate={{ width: `${progressPct}%` }}
          transition={reduced ? { duration: 0 } : { duration: 0.6, ease: "easeOut" }}
        />
      </div>

      {/* Nodes */}
      <div className="relative grid grid-cols-5 gap-1">
        {STAGES.map((stage, idx) => {
          const Icon = stage.icon;
          const done = idx <= currentIdx;
          const active = idx === currentIdx;
          return (
            <div key={stage.key} className="flex flex-col items-center text-center">
              <motion.div
                initial={false}
                animate={
                  active && !reduced
                    ? { scale: [1, 1.12, 1] }
                    : { scale: 1 }
                }
                transition={{ duration: 0.45 }}
                className={`flex h-8 w-8 items-center justify-center rounded-full border-2 transition-colors ${
                  done
                    ? "border-crimson-500 bg-crimson-600 text-white shadow-md shadow-crimson-900/30"
                    : darkMode
                    ? "border-obsidian-700 bg-obsidian-900 text-slate-500"
                    : "border-slate-300 bg-white text-slate-400"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
              </motion.div>
              <span
                className={`mt-1.5 text-[10px] font-semibold leading-tight ${
                  done
                    ? darkMode
                      ? "text-white"
                      : "text-slate-900"
                    : darkMode
                    ? "text-slate-500"
                    : "text-slate-400"
                }`}
              >
                {stage.label}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
