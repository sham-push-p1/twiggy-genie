"use client";

import React, { useEffect } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { AlertTriangle, Clock, MapPin, ShieldCheck, X } from "lucide-react";
import { formatRupees, PreviewResponse } from "@/lib/api";

export function OrderPreviewModal({
  preview,
  darkMode,
  highValueAck,
  loading,
  addressText,
  onToggleHighValueAck,
  onConfirm,
  onClose,
}: {
  preview: PreviewResponse | null;
  darkMode: boolean;
  highValueAck: boolean;
  loading: boolean;
  addressText: string;
  onToggleHighValueAck: (checked: boolean) => void;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const reduced = useReducedMotion();

  useEffect(() => {
    if (!preview) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [preview, onClose]);

  const card = darkMode
    ? "bg-obsidian-900 border-obsidian-700 text-slate-100"
    : "bg-white border-slate-200 text-slate-900";
  const muted = darkMode ? "text-slate-400" : "text-slate-500";

  return (
    <AnimatePresence>
      {preview && (
        <motion.div
          initial={reduced ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={reduced ? undefined : { opacity: 0 }}
          role="dialog"
          aria-modal="true"
          aria-label="Order preview and confirmation"
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/70 p-4 backdrop-blur-md"
        >
          <motion.div
            initial={reduced ? false : { opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={reduced ? undefined : { opacity: 0, scale: 0.96, y: 12 }}
            transition={{ duration: 0.25 }}
            className={`relative w-full max-w-2xl rounded-3xl border p-6 shadow-2xl md:p-8 ${card}`}
          >
            <button
              onClick={onClose}
              aria-label="Close order preview"
              className={`absolute right-5 top-5 rounded-xl border p-1.5 ${card} hover:border-crimson-500`}
            >
              <X className="h-4 w-4" />
            </button>

            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-crimson-400">
              <ShieldCheck className="h-4 w-4" />
              Final Confirmation Step
            </div>
            <h2 className="mt-2 font-serif text-3xl font-bold">Review your order</h2>
            <p className={`mt-1 text-sm ${muted}`}>
              Nothing is placed until you confirm. Bound to cart v{preview.cart_version} · expires in 10 min.
            </p>

            {/* Items */}
            <div className={`mt-5 divide-y rounded-2xl border ${darkMode ? "divide-obsidian-700 border-obsidian-700 bg-obsidian-850" : "divide-slate-200 border-slate-200 bg-slate-50"}`}>
              {preview.items.map((item) => (
                <div key={item.dish_id} className="flex items-center justify-between px-4 py-3 text-sm">
                  <div>
                    <div className="font-semibold">
                      {item.quantity} × {item.name}
                    </div>
                    <div className={`text-xs ${muted}`}>
                      {item.allergens.length > 0 ? `Allergens: ${item.allergens.join(", ")}` : "No listed allergens"}
                    </div>
                  </div>
                  <span className="font-bold">{formatRupees(item.unit_price_paise * item.quantity)}</span>
                </div>
              ))}
            </div>

            {/* ETA & Address */}
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div className={`flex items-center gap-2.5 rounded-2xl border p-3.5 text-xs ${darkMode ? "border-obsidian-700 bg-obsidian-850" : "border-slate-200 bg-slate-50"}`}>
                <Clock className="h-4 w-4 shrink-0 text-crimson-500" />
                <div>
                  <div className={`font-semibold uppercase tracking-wide ${muted}`}>Estimated Arrival</div>
                  <div className="mt-0.5 text-sm font-bold">{preview.eta_minutes} minutes</div>
                </div>
              </div>
              <div className={`flex items-center gap-2.5 rounded-2xl border p-3.5 text-xs ${darkMode ? "border-obsidian-700 bg-obsidian-850" : "border-slate-200 bg-slate-50"}`}>
                <MapPin className="h-4 w-4 shrink-0 text-crimson-500" />
                <div>
                  <div className={`font-semibold uppercase tracking-wide ${muted}`}>Delivery Address</div>
                  <div className="mt-0.5 text-sm font-bold truncate">{addressText || "City centroid (read-only)"}</div>
                </div>
              </div>
            </div>

            {/* Bill Breakdown */}
            <div className={`mt-4 space-y-1.5 rounded-2xl border p-4 text-xs ${darkMode ? "border-obsidian-700 bg-obsidian-850" : "border-slate-200 bg-slate-50"}`}>
              <div className={`flex justify-between ${muted}`}><span>Subtotal</span><span>{formatRupees(preview.bill.subtotal_paise)}</span></div>
              <div className={`flex justify-between ${muted}`}><span>Tax (5%, rounded half-up)</span><span>{formatRupees(preview.bill.tax_paise)}</span></div>
              <div className={`flex justify-between ${muted}`}><span>Delivery fee</span><span>{formatRupees(preview.bill.delivery_paise)}</span></div>
              <div className="flex justify-between border-t border-obsidian-700/40 pt-2.5 text-lg font-extrabold">
                <span>Total</span><span>{formatRupees(preview.bill.total_paise)}</span>
              </div>
            </div>

            {/* High-Value Ack */}
            {preview.requires_high_value_ack && (
              <label className="mt-4 flex cursor-pointer items-start gap-2.5 rounded-2xl border border-amber-500/50 bg-amber-500/10 p-3.5 text-xs text-amber-300">
                <input
                  type="checkbox"
                  checked={highValueAck}
                  onChange={(e) => onToggleHighValueAck(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-crimson-500"
                />
                <span className="flex items-start gap-1.5">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    This order exceeds <strong>₹2,000</strong>. I explicitly acknowledge the high-value total and want to place this order.
                  </span>
                </span>
              </label>
            )}

            <div className="mt-6 flex flex-wrap items-center justify-end gap-3">
              <button
                type="button"
                onClick={onClose}
                className={`rounded-xl border px-5 py-2.5 text-sm font-semibold ${card}`}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={onConfirm}
                disabled={loading || (preview.requires_high_value_ack && !highValueAck)}
                className="rounded-xl bg-emerald-600 px-6 py-2.5 text-sm font-bold text-white shadow-lg shadow-emerald-900/40 transition hover:bg-emerald-500 disabled:opacity-50"
              >
                {loading ? "Placing order..." : `Confirm order · ${formatRupees(preview.bill.total_paise)}`}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
