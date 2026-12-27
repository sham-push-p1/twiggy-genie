"use client";

import React from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { AlertTriangle, Minus, Plus, ShoppingBag, X } from "lucide-react";
import { CartView, formatRupees } from "@/lib/api";

export function CartDrawer({
  open,
  darkMode,
  cart,
  budgetPaise,
  onClose,
  onUpdateQty,
  onOpenPreview,
}: {
  open: boolean;
  darkMode: boolean;
  cart: CartView | null;
  budgetPaise: number | null;
  onClose: () => void;
  onUpdateQty: (dishId: string, qty: number) => void;
  onOpenPreview: () => void;
}) {
  const reduced = useReducedMotion();
  const card = darkMode
    ? "bg-obsidian-900 border-obsidian-700 text-slate-100"
    : "bg-white border-slate-200 text-slate-900";
  const muted = darkMode ? "text-slate-400" : "text-slate-500";

  const totalPaise = cart?.bill?.total_paise || 0;
  const overBudget = budgetPaise ? totalPaise > budgetPaise : false;
  const budgetPct = budgetPaise ? Math.min(100, Math.round((totalPaise / budgetPaise) * 100)) : 0;
  const isHighValue = totalPaise > 200000;

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label="Shopping cart">
          <motion.div
            initial={reduced ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={reduced ? undefined : { opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/55 backdrop-blur-sm"
          />
          <motion.aside
            initial={reduced ? false : { x: "100%" }}
            animate={{ x: 0 }}
            exit={reduced ? undefined : { x: "100%" }}
            transition={reduced ? { duration: 0 } : { type: "spring", damping: 28, stiffness: 280 }}
            className={`relative z-10 flex h-full w-full max-w-sm flex-col border-l p-5 shadow-2xl ${card}`}
          >
            <div className={`flex items-center justify-between border-b pb-3.5 ${darkMode ? "border-obsidian-700" : "border-slate-200"}`}>
              <div className="flex items-center gap-2">
                <ShoppingBag className="h-5 w-5 text-crimson-500" />
                <h2 className="text-lg font-bold">Your Cart</h2>
              </div>
              <button
                onClick={onClose}
                aria-label="Close cart"
                className="rounded-lg border border-crimson-500/40 p-1 text-crimson-400 hover:bg-crimson-600/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto py-4 space-y-4">
              {!cart || cart.items.length === 0 ? (
                <div className={`py-20 text-center text-sm ${muted}`}>
                  <ShoppingBag className="mx-auto mb-3 h-10 w-10 opacity-40" />
                  <p className="font-semibold">Your cart is empty</p>
                  <p className="mt-1 text-xs">Explore restaurants or ask Genie AI to add safe dishes.</p>
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-crimson-400">{cart.restaurant?.name}</span>
                    <span className={`font-mono ${muted}`}>cart v{cart.version}</span>
                  </div>

                  {/* Budget Progress Bar */}
                  {budgetPaise && (
                    <div className={`rounded-xl border p-3 text-xs ${overBudget ? "border-red-500/40 bg-red-500/10" : darkMode ? "border-obsidian-700 bg-obsidian-850" : "border-slate-200 bg-slate-50"}`}>
                      <div className="flex items-center justify-between font-semibold">
                        <span>{overBudget ? "Over budget" : "Budget usage"}</span>
                        <span className={overBudget ? "text-red-400" : "text-emerald-400"}>
                          {formatRupees(totalPaise)} / {formatRupees(budgetPaise)}
                        </span>
                      </div>
                      <div className={`mt-2 h-1.5 w-full overflow-hidden rounded-full ${darkMode ? "bg-obsidian-700" : "bg-slate-200"}`}>
                        <div
                          className={`h-full transition-all ${overBudget ? "bg-red-500" : "bg-emerald-500"}`}
                          style={{ width: `${budgetPct}%` }}
                        />
                      </div>
                      {overBudget && (
                        <p className="mt-1.5 text-[11px] text-red-400">
                          Exceeds budget by {formatRupees(totalPaise - budgetPaise)}.
                        </p>
                      )}
                    </div>
                  )}

                  {/* High-value warning (> ₹2,000) */}
                  {isHighValue && (
                    <div className="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-300">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>Order exceeds ₹2,000. Explicit high-value confirmation will be required.</span>
                    </div>
                  )}

                  <div className="space-y-3">
                    {cart.items.map((item) => (
                      <div
                        key={item.dish_id}
                        className={`flex items-center justify-between rounded-xl border p-3 text-sm ${darkMode ? "border-obsidian-700 bg-obsidian-850" : "border-slate-200 bg-slate-50"}`}
                      >
                        <div className="pr-2">
                          <div className="font-semibold leading-snug">{item.name}</div>
                          <div className={`text-xs ${muted}`}>{formatRupees(item.unit_price_paise)} each</div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            onClick={() => onUpdateQty(item.dish_id, item.quantity - 1)}
                            aria-label={`Decrease quantity of ${item.name}`}
                            className={`flex h-7 w-7 items-center justify-center rounded-lg border ${card}`}
                          >
                            <Minus className="h-3 w-3" />
                          </button>
                          <span className="w-4 text-center text-xs font-bold">{item.quantity}</span>
                          <button
                            onClick={() => onUpdateQty(item.dish_id, item.quantity + 1)}
                            aria-label={`Increase quantity of ${item.name}`}
                            className={`flex h-7 w-7 items-center justify-center rounded-lg border ${card}`}
                          >
                            <Plus className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  {cart.bill && (
                    <div className={`space-y-1.5 border-t pt-3 text-xs ${darkMode ? "border-obsidian-700" : "border-slate-200"}`}>
                      <div className={`flex justify-between ${muted}`}><span>Subtotal</span><span>{formatRupees(cart.bill.subtotal_paise)}</span></div>
                      <div className={`flex justify-between ${muted}`}><span>Tax (5% half-up)</span><span>{formatRupees(cart.bill.tax_paise)}</span></div>
                      <div className={`flex justify-between ${muted}`}><span>Delivery fee</span><span>{formatRupees(cart.bill.delivery_paise)}</span></div>
                      <div className="flex justify-between pt-2 text-base font-extrabold">
                        <span>Total</span><span>{formatRupees(cart.bill.total_paise)}</span>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>

            {cart && cart.items.length > 0 && (
              <div className={`border-t pt-3 ${darkMode ? "border-obsidian-700" : "border-slate-200"}`}>
                <button
                  onClick={onOpenPreview}
                  className="w-full rounded-xl bg-crimson-600 py-3 text-sm font-bold text-white shadow-lg shadow-crimson-900/40 transition hover:bg-crimson-500"
                >
                  Review Order Preview →
                </button>
              </div>
            )}
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}
