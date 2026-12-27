"use client";

import React, { useState } from "react";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  MapPin,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { DietSymbol, JainMark } from "./FoodIcons";

const CITIES = ["Bengaluru", "Chennai", "Delhi", "Hyderabad", "Mumbai", "Pune"];
const ALLERGENS = [
  { key: "dairy", label: "Dairy" },
  { key: "gluten", label: "Gluten" },
  { key: "soy", label: "Soy" },
  { key: "peanut", label: "Peanut" },
  { key: "tree_nut", label: "Tree Nut" },
  { key: "egg", label: "Egg" },
  { key: "shellfish", label: "Shellfish" },
];
const DIETS = [
  { value: "veg", label: "Vegetarian", desc: "Pure veg dishes. Excludes meat and egg.", vegType: "veg" as const, jain: false },
  { value: "nonveg", label: "Non-vegetarian", desc: "Everything allowed, respecting your allergies.", vegType: "nonveg" as const, jain: false },
  { value: "jain", label: "Jain", desc: "Strictly jain-friendly vegetarian dishes only.", vegType: "veg" as const, jain: true },
  { value: "eggetarian", label: "Eggetarian", desc: "Vegetarian plus egg dishes (never meat).", vegType: "egg" as const, jain: false },
];

export interface OnboardingPayload {
  name: string;
  email: string;
  password: string;
  diet: string;
  allergens: string[];
  city: string;
  address: string;
  budgetRupees: number;
}

function passwordStrength(pw: string): { score: number; label: string; color: string } {
  let score = 0;
  if (pw.length >= 6) score++;
  if (pw.length >= 10) score++;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score++;
  if (/\d/.test(pw) && /[^A-Za-z0-9]/.test(pw)) score++;
  if (score <= 1) return { score, label: "Weak", color: "bg-red-500" };
  if (score === 2) return { score, label: "Fair", color: "bg-amber-500" };
  if (score === 3) return { score, label: "Good", color: "bg-emerald-500" };
  return { score, label: "Strong", color: "bg-emerald-400" };
}

export function OnboardingWizard({
  darkMode,
  loading,
  error,
  onComplete,
  onSwitchToLogin,
}: {
  darkMode: boolean;
  loading: boolean;
  error: string | null;
  onComplete: (data: OnboardingPayload) => Promise<void>;
  onSwitchToLogin: () => void;
}) {
  const reduced = useReducedMotion();
  const [step, setStep] = useState(1);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [diet, setDiet] = useState("veg");
  const [allergens, setAllergens] = useState<string[]>([]);
  const [city, setCity] = useState("Bengaluru");
  const [address, setAddress] = useState("");
  const [budgetRupees, setBudgetRupees] = useState(500);
  const [localError, setLocalError] = useState<string | null>(null);

  const pwInfo = passwordStrength(password);
  const card = darkMode
    ? "bg-obsidian-850 border-obsidian-700 text-slate-100"
    : "bg-white border-slate-200 text-slate-900";
  const muted = darkMode ? "text-slate-400" : "text-slate-500";
  const inputCls = darkMode
    ? "bg-obsidian-900 border-obsidian-700 text-slate-100 placeholder:text-slate-500"
    : "bg-white border-slate-300 text-slate-900 placeholder:text-slate-400";

  const toggleAllergen = (key: string) => {
    setAllergens((prev) => (prev.includes(key) ? prev.filter((x) => x !== key) : [...prev, key]));
  };

  const next = () => {
    setLocalError(null);
    if (step === 1) {
      if (!name.trim()) return setLocalError("Please enter your name.");
      if (!email.includes("@")) return setLocalError("Please enter a valid email address.");
      if (password.length < 6) return setLocalError("Password must be at least 6 characters.");
    }
    setStep((s) => Math.min(5, s + 1));
  };

  const submit = async () => {
    setLocalError(null);
    await onComplete({ name: name.trim(), email: email.trim(), password, diet, allergens, city, address: address.trim(), budgetRupees });
  };

  const errMsg = localError || error;

  return (
    <div className="mx-auto max-w-xl px-4 py-8">
      <div className={`rounded-3xl border p-6 shadow-2xl md:p-8 ${card}`}>
        {/* Top progress bar */}
        <div className="mb-6">
          <div className="flex items-center justify-between text-xs font-semibold">
            <span className="text-crimson-400">Step {step} of 5</span>
            <span className={muted}>{Math.round((step / 5) * 100)}% complete</span>
          </div>
          <div className={`mt-2 h-1.5 w-full overflow-hidden rounded-full ${darkMode ? "bg-obsidian-700" : "bg-slate-200"}`}>
            <motion.div
              className="h-full bg-crimson-500"
              animate={{ width: `${(step / 5) * 100}%` }}
              transition={reduced ? { duration: 0 } : { duration: 0.35 }}
            />
          </div>
        </div>

        {errMsg && (
          <div className="mb-4 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-400" role="alert">
            {errMsg}
          </div>
        )}

        <AnimatePresence mode="wait">
          <motion.div
            key={step}
            initial={reduced ? false : { opacity: 0, x: 16 }}
            animate={{ opacity: 1, x: 0 }}
            exit={reduced ? undefined : { opacity: 0, x: -16 }}
            transition={{ duration: 0.22 }}
            className="space-y-5"
          >
            {step === 1 && (
              <>
                <div>
                  <h1 className="text-2xl font-bold">Create your account</h1>
                  <p className={`mt-1 text-sm ${muted}`}>Let&apos;s set up your safe food profile in 5 quick steps.</p>
                </div>
                <div className="space-y-3.5">
                  <div>
                    <label htmlFor="onb-name" className="text-xs font-semibold">Full name</label>
                    <input
                      id="onb-name"
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="e.g. Aarav Sharma"
                      className={`mt-1 w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none focus:border-crimson-500 ${inputCls}`}
                    />
                  </div>
                  <div>
                    <label htmlFor="onb-email" className="text-xs font-semibold">Email address</label>
                    <input
                      id="onb-email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                      className={`mt-1 w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none focus:border-crimson-500 ${inputCls}`}
                    />
                  </div>
                  <div>
                    <label htmlFor="onb-pw" className="text-xs font-semibold">Password</label>
                    <div className="relative mt-1">
                      <input
                        id="onb-pw"
                        type={showPw ? "text" : "password"}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="At least 6 characters"
                        className={`w-full rounded-xl border px-3.5 py-2.5 pr-10 text-sm outline-none focus:border-crimson-500 ${inputCls}`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPw((v) => !v)}
                        aria-label={showPw ? "Hide password" : "Show password"}
                        className={`absolute right-3 top-1/2 -translate-y-1/2 ${muted} hover:text-crimson-400`}
                      >
                        {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                    {password.length > 0 && (
                      <div className="mt-2 space-y-1">
                        <div className="flex gap-1">
                          {[1, 2, 3, 4].map((n) => (
                            <div
                              key={n}
                              className={`h-1 flex-1 rounded-full ${
                                n <= pwInfo.score ? pwInfo.color : darkMode ? "bg-obsidian-700" : "bg-slate-200"
                              }`}
                            />
                          ))}
                        </div>
                        <span className={`text-[11px] ${muted}`}>Strength: <strong>{pwInfo.label}</strong></span>
                      </div>
                    )}
                  </div>
                </div>
              </>
            )}

            {step === 2 && (
              <>
                <div>
                  <h1 className="text-2xl font-bold">What do you eat?</h1>
                  <p className={`mt-1 text-sm ${muted}`}>Select one dietary preference. Enforced strictly on every dish and order.</p>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  {DIETS.map((d) => {
                    const selected = diet === d.value;
                    return (
                      <button
                        type="button"
                        key={d.value}
                        onClick={() => setDiet(d.value)}
                        className={`flex flex-col items-start rounded-2xl border-2 p-4 text-left transition ${
                          selected
                            ? "border-crimson-500 bg-crimson-600/10"
                            : darkMode
                            ? "border-obsidian-700 bg-obsidian-900 hover:border-slate-500"
                            : "border-slate-200 bg-slate-50 hover:border-slate-400"
                        }`}
                      >
                        <div className="flex w-full items-center justify-between">
                          <div className="flex items-center gap-1.5">
                            <DietSymbol vegType={d.vegType} size={16} />
                            {d.jain && <JainMark size={14} />}
                          </div>
                          {selected && <Check className="h-4 w-4 text-crimson-500" />}
                        </div>
                        <span className="mt-2.5 text-sm font-bold">{d.label}</span>
                        <span className={`mt-0.5 text-xs ${muted}`}>{d.desc}</span>
                      </button>
                    );
                  })}
                </div>
              </>
            )}

            {step === 3 && (
              <>
                <div>
                  <h1 className="text-2xl font-bold">Any allergies?</h1>
                  <p className={`mt-1 flex items-center gap-1.5 text-xs font-medium text-emerald-400`}>
                    <ShieldCheck className="h-4 w-4 shrink-0" />
                    We never show a dish that contains these.
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  {ALLERGENS.map((a) => {
                    const active = allergens.includes(a.key);
                    return (
                      <button
                        type="button"
                        key={a.key}
                        onClick={() => toggleAllergen(a.key)}
                        className={`flex items-center justify-between rounded-xl border-2 px-3.5 py-3 text-sm font-semibold transition ${
                          active
                            ? "border-crimson-500 bg-crimson-600 text-white"
                            : darkMode
                            ? "border-obsidian-700 bg-obsidian-900 hover:border-crimson-500/60"
                            : "border-slate-200 bg-slate-50 hover:border-crimson-400"
                        }`}
                      >
                        <span>{a.label}</span>
                        {active && <Check className="h-4 w-4" />}
                      </button>
                    );
                  })}
                </div>
                <p className={`text-xs ${muted}`}>
                  Tip: Fish allergies are flagged as unsupported if asked in chat — never silently treated as safe.
                </p>
              </>
            )}

            {step === 4 && (
              <>
                <div>
                  <h1 className="text-2xl font-bold">Where should we deliver?</h1>
                  <p className={`mt-1 text-sm ${muted}`}>Pick your city, delivery pin, and default meal budget.</p>
                </div>
                <div className="space-y-4">
                  <div>
                    <label htmlFor="onb-city" className="text-xs font-semibold">City</label>
                    <select
                      id="onb-city"
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      className={`mt-1 w-full rounded-xl border px-3.5 py-2.5 text-sm ${inputCls}`}
                    >
                      {CITIES.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="onb-addr" className="text-xs font-semibold">Delivery address</label>
                    <div className="relative mt-1">
                      <MapPin className="absolute left-3 top-3 h-4 w-4 text-crimson-500" />
                      <input
                        id="onb-addr"
                        type="text"
                        value={address}
                        onChange={(e) => setAddress(e.target.value)}
                        placeholder="House/Flat, Street, Area (map pin ready)"
                        className={`w-full rounded-xl border py-2.5 pl-9 pr-3.5 text-sm outline-none focus:border-crimson-500 ${inputCls}`}
                      />
                    </div>
                  </div>
                  <div>
                    <div className="flex items-center justify-between text-xs font-semibold">
                      <label htmlFor="onb-budget">Default budget</label>
                      <span className="text-base font-extrabold text-crimson-400">₹{budgetRupees}</span>
                    </div>
                    <input
                      id="onb-budget"
                      type="range"
                      min={100}
                      max={2000}
                      step={50}
                      value={budgetRupees}
                      onChange={(e) => setBudgetRupees(Number(e.target.value))}
                      className="mt-2 w-full accent-crimson-500"
                    />
                    <div className={`flex justify-between text-[10px] ${muted}`}>
                      <span>₹100</span><span>₹1,000</span><span>₹2,000</span>
                    </div>
                  </div>
                </div>
              </>
            )}

            {step === 5 && (
              <>
                <div>
                  <h1 className="text-2xl font-bold">Ready to eat safely?</h1>
                  <p className={`mt-1 text-sm ${muted}`}>Review your profile. You can edit any step anytime.</p>
                </div>
                <div className={`divide-y rounded-2xl border ${darkMode ? "divide-obsidian-700 border-obsidian-700 bg-obsidian-900" : "divide-slate-200 border-slate-200 bg-slate-50"}`}>
                  {[
                    { label: "Account", value: `${name} (${email})`, editStep: 1 },
                    { label: "Diet", value: DIETS.find((d) => d.value === diet)?.label || diet, editStep: 2 },
                    { label: "Allergies", value: allergens.length ? allergens.join(", ") : "None excluded", editStep: 3 },
                    { label: "City & Budget", value: `${city} · ₹${budgetRupees}/order`, editStep: 4 },
                  ].map((row) => (
                    <div key={row.label} className="flex items-center justify-between px-4 py-3 text-sm">
                      <div>
                        <div className={`text-[11px] font-semibold uppercase tracking-wide ${muted}`}>{row.label}</div>
                        <div className="font-semibold">{row.value}</div>
                      </div>
                      <button type="button" onClick={() => setStep(row.editStep)} className="text-xs font-semibold text-crimson-400 hover:underline">
                        Edit
                      </button>
                    </div>
                  ))}
                </div>
              </>
            )}
          </motion.div>
        </AnimatePresence>

        {/* Navigation footer */}
        <div className="mt-6 flex items-center justify-between gap-3">
          {step > 1 ? (
            <button
              type="button"
              onClick={() => setStep((s) => Math.max(1, s - 1))}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-4 py-2.5 text-sm font-semibold ${card}`}
            >
              <ArrowLeft className="h-4 w-4" /> Back
            </button>
          ) : (
            <button type="button" onClick={onSwitchToLogin} className={`text-xs ${muted} hover:text-crimson-400`}>
              Already have an account? <span className="font-semibold text-crimson-400">Log in</span>
            </button>
          )}

          {step < 5 ? (
            <button
              type="button"
              onClick={next}
              className="inline-flex items-center gap-1.5 rounded-xl bg-crimson-600 px-5 py-2.5 text-sm font-bold text-white transition hover:bg-crimson-500"
            >
              Continue <ArrowRight className="h-4 w-4" />
            </button>
          ) : (
            <button
              type="button"
              disabled={loading}
              onClick={submit}
              className="inline-flex items-center gap-1.5 rounded-xl bg-crimson-600 px-5 py-2.5 text-sm font-bold text-white shadow-lg shadow-crimson-900/40 transition hover:bg-crimson-500 disabled:opacity-60"
            >
              <Sparkles className="h-4 w-4" />
              {loading ? "Creating..." : "Start ordering"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
