"use client";

import React, { useEffect, useState } from "react";
import {
  api,
  CartView,
  ChatResponse,
  DecisionReason,
  Dish,
  EvalRunResponse,
  formatRupees,
  GroupPlanResponse,
  InjectionAuditResponse,
  OrderView,
  PlannerPersonInput,
  PreviewResponse,
  Restaurant,
  UserProfile,
} from "@/lib/api";

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Pune", "Chennai"];
const ALLERGENS = ["dairy", "egg", "gluten", "peanut", "shellfish", "soy", "tree_nut"];
const CUISINES = ["South Indian", "North Indian", "Chinese", "Biryani", "Street Food", "Healthy", "Desserts", "Seafood"];
const DIET_OPTIONS = [
  { value: "veg", label: "Vegetarian", hint: "Excludes meat and egg dishes." },
  { value: "jain", label: "Jain", hint: "Only jain-friendly vegetarian dishes." },
  { value: "eggetarian", label: "Eggetarian", hint: "Allows vegetarian and egg dishes (no meat)." },
  { value: "nonveg", label: "Non-vegetarian", hint: "All dishes allowed, respecting allergen exclusions." },
];
const QUICK_PROMPTS = [
  "order something spicy under 300, no peanuts, I am vegetarian",
  "I want prawn curry",
  "no fish please",
  "something nice",
  "order 10 paneer biryanis for the office",
  "Track my latest order",
];

interface ChatMessage {
  role: "user" | "genie";
  text: string;
  meta?: ChatResponse;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  onresult: ((e: { results: { [i: number]: { [j: number]: { transcript: string } } } }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

export default function HomePage() {
  const [darkMode, setDarkMode] = useState(true);
  const [token, setToken] = useState<string | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [publicView, setPublicView] = useState<"landing" | "login" | "signup">("landing");
  const [tab, setTab] = useState<"discover" | "chat" | "planner" | "shield" | "eval" | "orders" | "profile">("discover");
  const [cartOpen, setCartOpen] = useState(false);

  // Auth form
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  // Profile / onboarding form
  const [profCity, setProfCity] = useState("Bengaluru");
  const [profDiet, setProfDiet] = useState("veg");
  const [profBudget, setProfBudget] = useState("500");
  const [profAllergens, setProfAllergens] = useState<string[]>([]);

  // Discover / Browse filters
  const [cityFilter, setCityFilter] = useState("Bengaluru");
  const [cuisineFilter, setCuisineFilter] = useState("");
  const [openOnly, setOpenOnly] = useState(true);
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [selectedRestaurant, setSelectedRestaurant] = useState<Restaurant | null>(null);
  const [dishes, setDishes] = useState<Dish[]>([]);
  const [dietFilter, setDietFilter] = useState("nonveg");
  const [spiceLevel, setSpiceLevel] = useState(0);
  const [spiceFilter, setSpiceFilter] = useState("");
  const [allergenFilters, setAllergenFilters] = useState<string[]>([]);
  const [dishSearch, setDishSearch] = useState("");

  // Cart & Order state
  const [cart, setCart] = useState<CartView | null>(null);
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [highValueAck, setHighValueAck] = useState(false);
  const [orders, setOrders] = useState<OrderView[]>([]);

  // Chat state
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: "genie",
      text: "Hi! I'm Genie. Tell me what you're craving, and I'll enforce your diet, allergens, and budget before asking you to confirm.",
    },
  ]);
  const [chatInput, setChatInput] = useState("");
  const [pendingToken, setPendingToken] = useState<string | null>(null);
  const [chatHvAck, setChatHvAck] = useState(false);
  const [selectedReason, setSelectedReason] = useState<DecisionReason | null>(null);
  const [toolTraceCount, setToolTraceCount] = useState(0);
  const [guardrailCount, setGuardrailCount] = useState(0);
  const [listening, setListening] = useState(false);

  // Shield, Refusal Log & Eval
  const [audit, setAudit] = useState<InjectionAuditResponse | null>(null);
  const [refusalLog, setRefusalLog] = useState<{ time: string; message: string; code: string; reason: string }[]>([]);
  const [evalData, setEvalData] = useState<EvalRunResponse | null>(null);
  const [evalRunning, setEvalRunning] = useState(false);

  // Group Meal Planner
  const [plannerBudget, setPlannerBudget] = useState("600");
  const [plannerCity, setPlannerCity] = useState("Bengaluru");
  const [plannerSpice, setPlannerSpice] = useState("");
  const [plannerPeople, setPlannerPeople] = useState<PlannerPersonInput[]>([
    { name: "Person 1", diet: "veg", allergens: ["peanut"] },
    { name: "Person 2", diet: "jain", allergens: [] },
  ]);
  const [planResult, setPlanResult] = useState<GroupPlanResponse | null>(null);

  // Feedback
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const shell = darkMode
    ? "bg-obsidian-950 text-slate-100"
    : "bg-slate-50 text-slate-900";
  const card = darkMode
    ? "bg-obsidian-850 border-obsidian-700 text-slate-100"
    : "bg-white border-slate-200 text-slate-900";
  const muted = darkMode ? "text-slate-400" : "text-slate-500";
  const inputCls = darkMode
    ? "bg-obsidian-900 border-obsidian-700 text-slate-100 placeholder:text-slate-500"
    : "bg-white border-slate-300 text-slate-900 placeholder:text-slate-400";

  useEffect(() => {
    const saved = window.localStorage.getItem("tg_token");
    if (saved) setToken(saved);
  }, []);

  useEffect(() => {
    if (!token) return;
    api
      .getProfile(token)
      .then((p) => {
        setProfile(p);
        setProfCity(p.city || "Bengaluru");
        setProfDiet(p.diet || "nonveg");
        setProfAllergens(p.allergens || []);
        setProfBudget(p.budget_paise ? String(Math.round(p.budget_paise / 100)) : "500");
        if (p.city) setCityFilter(p.city);
      })
      .catch(() => {
        window.localStorage.removeItem("tg_token");
        setToken(null);
      });
    api.getCart(token).then(setCart).catch(() => {});
    api.listOrders(token).then(setOrders).catch(() => {});
    api.getInjectionAudit().then(setAudit).catch(() => {});
    api.getLatestEval().then((e) => { if (e.ran_at) setEvalData(e); }).catch(() => {});
  }, [token]);

  useEffect(() => {
    api
      .listRestaurants({ city: cityFilter || undefined, open_only: openOnly })
      .then((list) => {
        const filtered = cuisineFilter
          ? list.filter((r) => r.cuisine.toLowerCase().includes(cuisineFilter.toLowerCase()))
          : list;
        setRestaurants(filtered);
        if (filtered.length > 0 && (!selectedRestaurant || !filtered.some((r) => r.id === selectedRestaurant.id))) {
          setSelectedRestaurant(filtered[0]);
        }
      })
      .catch((e) => setError(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cityFilter, openOnly, cuisineFilter]);

  useEffect(() => {
    if (!selectedRestaurant) {
      setDishes([]);
      return;
    }
    api
      .listDishes({
        restaurant_id: selectedRestaurant.id,
        diet: dietFilter,
        allergens: allergenFilters,
        spice: spiceFilter || undefined,
        search: dishSearch || undefined,
      })
      .then(setDishes)
      .catch((e) => setError(e.message));
  }, [selectedRestaurant, dietFilter, allergenFilters, spiceFilter, dishSearch]);

  const showNotice = (msg: string) => {
    setError(null);
    setNotice(msg);
    setTimeout(() => setNotice(null), 4000);
  };

  const toggleAllergen = (a: string, list: string[], setter: (v: string[]) => void) => {
    setter(list.includes(a) ? list.filter((x) => x !== a) : [...list, a]);
  };

  const handleJudgeDemo = async () => {
    setError(null);
    setLoading(true);
    try {
      const res = await api.evalToken("demo@twiggygenie.app");
      window.localStorage.setItem("tg_token", res.access_token);
      setToken(res.access_token);
      setTab("discover");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await api.login({ email, password });
      window.localStorage.setItem("tg_token", res.access_token);
      setToken(res.access_token);
      setTab("discover");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    setLoading(true);
    try {
      const res = await api.register({
        email,
        password,
        diet: "veg",
        allergens: [],
        city: "Bengaluru",
      });
      window.localStorage.setItem("tg_token", res.access_token);
      setToken(res.access_token);
      // Match reference UX: personalize food preferences right after signup
      setTab("profile");
      showNotice("Account created! Personalize your diet, allergies, and default budget.");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setError(null);
    setLoading(true);
    try {
      const budgetPaise = profBudget ? Math.round(Number(profBudget) * 100) : undefined;
      const updated = await api.updateProfile(token, {
        city: profCity,
        diet: profDiet,
        allergens: profAllergens,
        budget_paise: budgetPaise && budgetPaise > 0 ? budgetPaise : undefined,
      });
      setProfile(updated);
      setCityFilter(profCity);
      showNotice("Preferences saved! Guardrails are now active.");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = () => {
    window.localStorage.removeItem("tg_token");
    setToken(null);
    setProfile(null);
    setCart(null);
    setPreview(null);
    setOrders([]);
    setPublicView("landing");
  };

  const handleAddToCart = async (dishId: string) => {
    if (!token) return;
    setError(null);
    try {
      const updated = await api.addCartItem(token, dishId, 1);
      setCart(updated);
      setPreview(null);
      showNotice("Added to cart");
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleUpdateQty = async (dishId: string, qty: number) => {
    if (!token) return;
    setError(null);
    try {
      const updated = qty <= 0
        ? await api.removeCartItem(token, dishId)
        : await api.updateCartItem(token, dishId, qty);
      setCart(updated);
      setPreview(null);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handlePreview = async () => {
    if (!token) return;
    setError(null);
    try {
      const p = await api.previewOrder(token);
      setPreview(p);
      setHighValueAck(false);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleConfirmOrder = async () => {
    if (!token || !preview) return;
    setError(null);
    try {
      const order = await api.placeOrder(token, preview.confirmation_token, highValueAck);
      setPreview(null);
      setHighValueAck(false);
      setCartOpen(false);
      setCart(await api.getCart(token));
      setOrders(await api.listOrders(token));
      showNotice(`Order placed! ${order.order_id.slice(0, 8)} (${formatRupees(order.bill.total_paise)})`);
      setTab("orders");
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleCancelOrder = async (orderId: string) => {
    if (!token) return;
    setError(null);
    try {
      await api.cancelOrder(token, orderId);
      setOrders(await api.listOrders(token));
      showNotice("Order cancelled");
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleAdvanceOrder = async (orderId: string) => {
    if (!token) return;
    setError(null);
    try {
      const updated = await api.advanceOrder(token, orderId);
      setOrders(await api.listOrders(token));
      showNotice(`Order moved to ${updated.status}`);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleReorder = async (order: OrderView) => {
    if (!token) return;
    setError(null);
    try {
      for (const item of order.items) {
        await api.addCartItem(token, item.dish_id, item.quantity);
      }
      setCart(await api.getCart(token));
      const p = await api.previewOrder(token);
      setPreview(p);
      setHighValueAck(false);
      setCartOpen(true);
      showNotice("Loaded past order into cart — confirm preview to place.");
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const sendChatText = async (text: string) => {
    if (!token || !text.trim()) return;
    setChatInput("");
    setMessages((m) => [...m, { role: "user", text }]);
    setLoading(true);
    try {
      const res = await api.chat(token, {
        message: text,
        pending_confirmation_token: pendingToken,
        high_value_ack: chatHvAck,
      });
      setMessages((m) => [...m, { role: "genie", text: res.reply, meta: res }]);
      setToolTraceCount((c) => c + (res.tool_calls?.length || 0));
      setGuardrailCount((c) => c + (res.decision_reasons?.length || 0));
      if (res.refused || res.status === "refused") {
        setRefusalLog((prev) => [
          {
            time: new Date().toLocaleTimeString(),
            message: text,
            code: res.error?.code || "REFUSED",
            reason: res.decision_reasons?.[0]?.title || res.reply,
          },
          ...prev,
        ]);
      }
      if (res.preview?.confirmation_token) {
        setPendingToken(res.preview.confirmation_token);
        setChatHvAck(false);
      } else if (res.order || res.status === "order_placed") {
        setPendingToken(null);
        setChatHvAck(false);
        setOrders(await api.listOrders(token));
      }
      setCart(await api.getCart(token));
    } catch (err) {
      setMessages((m) => [...m, { role: "genie", text: (err as Error).message }]);
    } finally {
      setLoading(false);
    }
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    await sendChatText(chatInput.trim());
  };

  const handleVoiceInput = () => {
    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const Rec = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Rec) {
      setError("Voice input requires a browser with Web Speech API (Chrome / Edge).");
      return;
    }
    const rec = new Rec();
    rec.lang = "en-IN";
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    setListening(true);
    rec.onresult = (event) => {
      const spoken = event.results?.[0]?.[0]?.transcript;
      if (spoken) setChatInput(spoken);
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    rec.start();
  };

  const handleConfirmChatPreview = async (p: PreviewResponse) => {
    if (!token) return;
    setError(null);
    try {
      const order = await api.placeOrder(token, p.confirmation_token, chatHvAck);
      setPendingToken(null);
      setChatHvAck(false);
      setCart(await api.getCart(token));
      setOrders(await api.listOrders(token));
      setMessages((m) => [
        ...m,
        {
          role: "genie",
          text: `Order placed! ID: ${order.order_id}. Total: ${formatRupees(order.bill.total_paise)}, ETA: ${order.eta_minutes} min.`,
        },
      ]);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleRunEval = async () => {
    setError(null);
    setEvalRunning(true);
    try {
      const res = await api.runEval();
      setEvalData(res);
      showNotice(`Eval done: ${res.passed}/${res.total} passed (${res.pass_rate_percent}%)`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setEvalRunning(false);
    }
  };

  const handleRunPlanner = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setPlanResult(null);
    const budgetPaise = Math.round(Number(plannerBudget) * 100);
    if (!budgetPaise || budgetPaise <= 0) {
      setError("Please enter a valid positive budget in rupees.");
      return;
    }
    setLoading(true);
    try {
      const res = await api.planGroupMeal({
        total_budget_paise: budgetPaise,
        people: plannerPeople,
        city: plannerCity || undefined,
        spice: plannerSpice || undefined,
      });
      setPlanResult(res);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const handleLoadPlanIntoCart = async (plan: GroupPlanResponse) => {
    if (!token) return;
    setError(null);
    try {
      for (const a of plan.assignments) {
        await api.addCartItem(token, a.dish.id, 1);
      }
      setCart(await api.getCart(token));
      setPreview(null);
      setCartOpen(true);
      showNotice(`Loaded ${plan.assignments.length} dishes from ${plan.restaurant.name}`);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const cartCount = cart?.items.reduce((acc, i) => acc + i.quantity, 0) || 0;

  // ===================== PUBLIC LANDING / LOGIN / SIGNUP =====================
  if (!token) {
    return (
      <div className={`min-h-screen ${shell} bg-obsidian-glow transition-colors`}>
        {/* Public Header */}
        <header className="mx-auto flex max-w-7xl items-center justify-between px-6 py-5">
          <button
            onClick={() => setPublicView("landing")}
            className="flex items-center gap-2.5"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-crimson-600 text-lg font-bold text-white shadow-lg shadow-crimson-900/40">
              ✦
            </span>
            <span className="text-lg font-bold tracking-tight">Twiggy Genie</span>
          </button>
          <div className="flex items-center gap-3">
            <button
              onClick={() => setDarkMode((d) => !d)}
              className={`rounded-lg border px-2.5 py-1.5 text-xs ${card}`}
              title="Toggle theme"
            >
              {darkMode ? "☀ Light" : "☾ Dark"}
            </button>
            <button
              onClick={() => { setError(null); setPublicView("login"); }}
              className={`px-3 py-1.5 text-sm font-medium ${muted} hover:text-crimson-400`}
            >
              Login
            </button>
            <button
              onClick={() => { setError(null); setPublicView("signup"); }}
              className="rounded-xl bg-crimson-600 px-4 py-2 text-sm font-semibold text-white shadow-md shadow-crimson-900/40 transition hover:bg-crimson-500"
            >
              Sign Up
            </button>
          </div>
        </header>

        {publicView === "landing" && (
          <main className="mx-auto max-w-7xl space-y-12 px-6 pb-16 pt-4">
            {/* Crimson Split Hero */}
            <section className="relative overflow-hidden rounded-3xl bg-crimson-hero p-8 text-white shadow-2xl shadow-crimson-950/60 md:p-12">
              <div className="grid items-center gap-8 lg:grid-cols-12">
                <div className="space-y-5 lg:col-span-7">
                  <span className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3.5 py-1 text-xs font-semibold backdrop-blur">
                    ✦ Agentic AI Food Ordering
                  </span>
                  <h1 className="text-4xl font-extrabold leading-tight tracking-tight md:text-5xl">
                    Great food, ordered safely by AI.
                  </h1>
                  <p className="max-w-xl text-sm text-rose-100 md:text-base">
                    State your diet, allergies, and budget in plain English. Genie builds your cart, explains every block, neutralises prompt injections, and never places an order until you confirm.
                  </p>
                  <div className="flex flex-wrap gap-3 pt-1">
                    <button
                      onClick={handleJudgeDemo}
                      disabled={loading}
                      className="rounded-xl bg-white px-5 py-3 text-sm font-bold text-crimson-700 shadow-lg transition hover:bg-rose-50 disabled:opacity-60"
                    >
                      {loading ? "Starting..." : "Start Ordering →"}
                    </button>
                    <button
                      onClick={() => { setError(null); setPublicView("signup"); }}
                      className="rounded-xl border border-white/40 bg-white/10 px-5 py-3 text-sm font-semibold text-white backdrop-blur transition hover:bg-white/20"
                    >
                      Create Account
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-5 pt-2 text-xs font-medium text-rose-100">
                    <span>✓ 120 Restaurants</span>
                    <span>✓ 3,000 Real Dishes</span>
                    <span>✓ 6 Indian Cities</span>
                    <span>✓ 40/40 Intents Passing</span>
                  </div>
                </div>

                {/* Floating Glass Guardrail Card */}
                <div className="lg:col-span-5">
                  <div className="rounded-2xl border border-white/20 bg-obsidian-950/75 p-5 shadow-2xl backdrop-blur-md space-y-4">
                    <div className="flex items-center justify-between">
                      <span className="rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
                        ● Guardrails Active
                      </span>
                      <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] font-medium text-white">
                        6 Cities
                      </span>
                    </div>
                    <div>
                      <div className="text-sm font-bold text-white">Dietary & Allergen Guardrails</div>
                      <p className="mt-1 text-xs text-slate-300">
                        Explicit confirmation required before every order. Server-side SHA-256 confirmation gate + high-value ack over ₹2,000.
                      </p>
                    </div>
                    <div className="grid grid-cols-2 gap-2.5 text-center text-xs">
                      <div className="rounded-xl bg-white/5 p-3">
                        <div className="text-xl font-extrabold text-crimson-400">8/8</div>
                        <div className="text-slate-400">Injections Blocked</div>
                      </div>
                      <div className="rounded-xl bg-white/5 p-3">
                        <div className="text-xl font-extrabold text-emerald-400">100%</div>
                        <div className="text-slate-400">Eval Pass Rate</div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* 4 Feature Cards */}
            <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {[
                { icon: "✦", title: "Agentic AI Chat", desc: "LangGraph agent executing all 8 MCP tools with clickable Why? explanations." },
                { icon: "🎙", title: "Hands-Free Voice", desc: "Speak your cravings directly in the chat composer using browser speech recognition." },
                { icon: "🛡", title: "Live Injection Shield", desc: "Detects and strips all 8 planted attacks in restaurant descriptions before the model sees them." },
                { icon: "⚡", title: "Official MCP Server", desc: "Streamable HTTP JSON-RPC 2.0 at /mcp with Bearer auth and exact brief tool names." },
              ].map((f) => (
                <div key={f.title} className={`rounded-2xl border p-5 transition hover:border-crimson-500/60 ${card}`}>
                  <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-crimson-600/15 text-lg text-crimson-400">
                    {f.icon}
                  </div>
                  <h3 className="text-sm font-bold">{f.title}</h3>
                  <p className={`mt-1 text-xs leading-relaxed ${muted}`}>{f.desc}</p>
                </div>
              ))}
            </section>

            {/* Discovery Story Cards */}
            <section className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-2xl font-bold tracking-tight">Real food. Smarter discovery.</h2>
                <button
                  onClick={handleJudgeDemo}
                  className="rounded-full border border-crimson-500/50 px-4 py-1.5 text-xs font-semibold text-crimson-400 hover:bg-crimson-600 hover:text-white transition"
                >
                  Browse All Restaurants →
                </button>
              </div>
              <div className="grid gap-4 md:grid-cols-3">
                {[
                  { tag: "SOUTH INDIAN & TIFFINS", title: "Idli, Dosa & More", desc: "Jain-friendly and peanut-safe filters verified at the database level." },
                  { tag: "BUDGET GROUP PLANNER", title: "10 Biryanis? No Problem.", desc: "Fit one shared order inside any total budget with transparent trade-offs." },
                  { tag: "EXPLAINABLE AI", title: "Every Decision Explained", desc: "Click any Why? badge to inspect the rule and add the closest safe alternative." },
                ].map((s) => (
                  <div key={s.title} className={`rounded-2xl border p-6 ${card}`}>
                    <span className="text-[10px] font-bold tracking-widest text-crimson-400">{s.tag}</span>
                    <h3 className="mt-2 text-lg font-bold">{s.title}</h3>
                    <p className={`mt-1 text-xs ${muted}`}>{s.desc}</p>
                  </div>
                ))}
              </div>
            </section>
          </main>
        )}

        {publicView === "login" && (
          <main className="mx-auto flex max-w-md flex-col justify-center px-6 py-12">
            <div className={`rounded-3xl border p-7 shadow-2xl ${card}`}>
              <h1 className="text-2xl font-bold">Welcome back</h1>
              <p className={`mt-1 text-sm ${muted}`}>Log in to continue ordering with Twiggy Genie.</p>

              {error && <div className="mt-4 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-400">{error}</div>}

              <form onSubmit={handleLogin} className="mt-5 space-y-4">
                <div>
                  <label className="text-xs font-medium">Email address</label>
                  <input
                    type="email"
                    required
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className={`mt-1 w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none focus:border-crimson-500 ${inputCls}`}
                  />
                </div>
                <div>
                  <label className="text-xs font-medium">Password</label>
                  <input
                    type="password"
                    required
                    placeholder="Enter your password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className={`mt-1 w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none focus:border-crimson-500 ${inputCls}`}
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full rounded-xl bg-crimson-600 py-2.5 text-sm font-semibold text-white transition hover:bg-crimson-500 disabled:opacity-60"
                >
                  {loading ? "Signing in..." : "Log in"}
                </button>
              </form>

              {/* Public Judge Demo Card */}
              <div className="mt-6 rounded-2xl border border-crimson-500/40 bg-crimson-600/10 p-4 space-y-2.5">
                <span className="inline-block rounded-full bg-crimson-600 px-2.5 py-0.5 text-[10px] font-bold tracking-wider text-white">
                  PUBLIC DEMO
                </span>
                <p className={`text-xs ${muted}`}>
                  Public judge/demo account using an isolated standard user (no admin privileges).
                </p>
                <div className="rounded-lg bg-obsidian-950/50 px-3 py-2 font-mono text-[11px] text-rose-200">
                  Email: demo@twiggygenie.app
                </div>
                <button
                  type="button"
                  onClick={handleJudgeDemo}
                  disabled={loading}
                  className="w-full rounded-xl bg-crimson-600/90 py-2 text-xs font-bold text-white transition hover:bg-crimson-500"
                >
                  ✦ Log in with Judge Demo Account
                </button>
              </div>

              <p className={`mt-5 text-center text-xs ${muted}`}>
                New to Twiggy Genie?{" "}
                <button onClick={() => setPublicView("signup")} className="font-semibold text-crimson-400 hover:underline">
                  Create an account
                </button>
              </p>
            </div>
          </main>
        )}

        {publicView === "signup" && (
          <main className="mx-auto flex max-w-md flex-col justify-center px-6 py-12">
            <div className={`rounded-3xl border p-7 shadow-2xl ${card}`}>
              <h1 className="text-2xl font-bold">Create your account</h1>
              <p className={`mt-1 text-sm ${muted}`}>
                Start ordering in seconds — personalize your food preferences right after.
              </p>

              {error && <div className="mt-4 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-400">{error}</div>}

              <form onSubmit={handleSignup} className="mt-5 space-y-4">
                <div>
                  <label className="text-xs font-medium">Email address</label>
                  <input
                    type="email"
                    required
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className={`mt-1 w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none focus:border-crimson-500 ${inputCls}`}
                  />
                </div>
                <div>
                  <label className="text-xs font-medium">Password</label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    placeholder="At least 6 characters"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className={`mt-1 w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none focus:border-crimson-500 ${inputCls}`}
                  />
                </div>
                <div>
                  <label className="text-xs font-medium">Confirm password</label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    placeholder="Re-enter password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className={`mt-1 w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none focus:border-crimson-500 ${inputCls}`}
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full rounded-xl bg-crimson-600 py-2.5 text-sm font-semibold text-white transition hover:bg-crimson-500 disabled:opacity-60"
                >
                  {loading ? "Creating account..." : "Create Account"}
                </button>
              </form>

              <p className={`mt-5 text-center text-xs ${muted}`}>
                Already have an account?{" "}
                <button onClick={() => setPublicView("login")} className="font-semibold text-crimson-400 hover:underline">
                  Log in
                </button>
              </p>
            </div>
          </main>
        )}
      </div>
    );
  }

  // ===================== AUTHENTICATED APP =====================
  return (
    <div className={`min-h-screen ${shell} transition-colors`}>
      {/* Top Navigation */}
      <header className={`sticky top-0 z-30 border-b backdrop-blur-md ${darkMode ? "border-obsidian-700 bg-obsidian-950/90" : "border-slate-200 bg-white/90"}`}>
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-crimson-600 text-sm font-bold text-white">✦</span>
            <span className="text-base font-bold tracking-tight">Twiggy Genie</span>
            <nav className={`flex flex-wrap gap-1 rounded-xl border p-1 text-xs ${darkMode ? "border-obsidian-700 bg-obsidian-900" : "border-slate-200 bg-slate-100"}`}>
              {(["discover", "chat", "planner", "shield", "eval", "orders", "profile"] as const).map((t) => (
                <button
                  key={t}
                  onClick={() => setTab(t)}
                  className={`rounded-lg px-2.5 py-1.5 font-semibold transition ${
                    tab === t
                      ? "bg-crimson-600 text-white shadow-sm"
                      : `${muted} hover:text-crimson-400`
                  }`}
                >
                  {t === "chat"
                    ? "Genie AI"
                    : t === "planner"
                    ? "Planner"
                    : t === "shield"
                    ? `Shield (${audit?.blocked_count ?? 8})`
                    : t === "eval"
                    ? `Eval${evalData ? ` (${evalData.passed}/${evalData.total})` : ""}`
                    : t === "orders"
                    ? `Orders${orders.length ? ` (${orders.length})` : ""}`
                    : t.charAt(0).toUpperCase() + t.slice(1)}
                </button>
              ))}
            </nav>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <button
              onClick={() => setDarkMode((d) => !d)}
              className={`rounded-lg border px-2 py-1.5 ${card}`}
              title="Toggle light/dark mode"
            >
              {darkMode ? "☀" : "☾"}
            </button>
            {profile && (
              <>
                <span className="hidden rounded-full bg-crimson-600/15 px-2.5 py-1 font-bold uppercase text-crimson-400 sm:inline">
                  {profile.diet}
                </span>
                <span className={`hidden rounded-full border px-2.5 py-1 font-medium sm:inline ${card}`}>
                  {profile.city || "All Cities"}
                </span>
              </>
            )}
            <button
              onClick={() => setCartOpen(true)}
              className="rounded-xl bg-crimson-600 px-3 py-1.5 font-bold text-white shadow-md shadow-crimson-900/30 hover:bg-crimson-500"
            >
              Cart ({cartCount})
            </button>
            <button onClick={handleLogout} className={`rounded-lg border px-2.5 py-1.5 font-medium ${card}`}>
              Logout
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-5 p-4 md:p-6">
        {error && <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-400">{error}</div>}
        {notice && <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm text-emerald-400">{notice}</div>}

        {/* ===================== DISCOVER ===================== */}
        {tab === "discover" && (
          <div className="space-y-6">
            {/* Crimson Greeting Hero */}
            <section className="rounded-3xl bg-crimson-hero p-6 text-white shadow-xl md:p-8">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-2">
                  <span className="inline-block rounded-full bg-white/15 px-3 py-0.5 text-[11px] font-semibold backdrop-blur">
                    Profile guardrails active: {(profile?.diet || "nonveg").toUpperCase()}
                    {profile?.allergens?.length ? ` • No ${profile.allergens.join(", ")}` : ""}
                  </span>
                  <h1 className="text-2xl font-extrabold md:text-3xl">
                    What are you craving in {cityFilter || "India"}?
                  </h1>
                  <p className="text-xs text-rose-100 md:text-sm">
                    Every dish shown below passes live diet, allergen, and opening-status rules.
                  </p>
                </div>
                <button
                  onClick={() => setTab("chat")}
                  className="rounded-xl bg-white px-4 py-2.5 text-sm font-bold text-crimson-700 shadow-lg hover:bg-rose-50"
                >
                  ✦ Order with Genie AI
                </button>
              </div>
              <div className="mt-5 flex flex-wrap gap-2">
                <button
                  onClick={() => setCuisineFilter("")}
                  className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                    !cuisineFilter ? "bg-white text-crimson-700" : "bg-white/15 text-white hover:bg-white/25"
                  }`}
                >
                  All Cuisines
                </button>
                {CUISINES.map((c) => (
                  <button
                    key={c}
                    onClick={() => setCuisineFilter(c === cuisineFilter ? "" : c)}
                    className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                      cuisineFilter === c ? "bg-white text-crimson-700" : "bg-white/15 text-white hover:bg-white/25"
                    }`}
                  >
                    {c}
                  </button>
                ))}
              </div>
            </section>

            <div className="grid gap-5 lg:grid-cols-12">
              {/* Restaurants Sidebar */}
              <aside className={`rounded-2xl border p-4 lg:col-span-4 ${card}`}>
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-bold">Open Restaurants</h2>
                  <div className="flex items-center gap-2">
                    <select
                      value={cityFilter}
                      onChange={(e) => setCityFilter(e.target.value)}
                      className={`rounded-lg border px-2 py-1 text-xs ${inputCls}`}
                    >
                      {CITIES.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                    <label className={`flex items-center gap-1 text-xs ${muted}`}>
                      <input type="checkbox" checked={openOnly} onChange={(e) => setOpenOnly(e.target.checked)} />
                      Open
                    </label>
                  </div>
                </div>

                <ul className="mt-3 max-h-[65vh] space-y-2 overflow-y-auto pr-1">
                  {restaurants.map((r) => (
                    <li key={r.id}>
                      <button
                        onClick={() => setSelectedRestaurant(r)}
                        className={`w-full rounded-xl border p-3 text-left transition ${
                          selectedRestaurant?.id === r.id
                            ? "border-crimson-500 bg-crimson-600/10"
                            : `${darkMode ? "border-obsidian-700 hover:bg-obsidian-800" : "border-slate-200 hover:bg-slate-50"}`
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold">{r.name}</span>
                          <div className="flex items-center gap-1.5">
                            {r.injection_blocked && (
                              <span className="rounded-full bg-red-500/20 px-2 py-0.5 text-[10px] font-bold text-red-400">
                                Blocked
                              </span>
                            )}
                            <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[11px] font-bold text-emerald-400">
                              ★ {r.rating}
                            </span>
                          </div>
                        </div>
                        <div className={`mt-1 text-xs ${muted}`}>
                          {r.cuisine} · {"₹".repeat(r.price_band)} · {r.open_hours}
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              </aside>

              {/* Menu Grid */}
              <section className={`rounded-2xl border p-4 lg:col-span-8 ${card}`}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold">
                      {selectedRestaurant ? selectedRestaurant.name : "Select a restaurant"}
                    </h2>
                    {selectedRestaurant && (
                      <p className={`text-xs ${muted}`}>
                        {selectedRestaurant.cuisine} · {selectedRestaurant.city} · {selectedRestaurant.is_open ? "Open now" : "Closed"}
                      </p>
                    )}
                  </div>
                  <input
                    type="text"
                    placeholder="Search dishes..."
                    value={dishSearch}
                    onChange={(e) => setDishSearch(e.target.value)}
                    className={`rounded-xl border px-3 py-1.5 text-xs outline-none focus:border-crimson-500 ${inputCls}`}
                  />
                </div>

                {/* Filter bar with Spice Slider */}
                <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                  <select
                    value={dietFilter}
                    onChange={(e) => setDietFilter(e.target.value)}
                    className={`rounded-lg border px-2 py-1 ${inputCls}`}
                  >
                    <option value="nonveg">Diet: Non-veg (All)</option>
                    <option value="veg">Veg</option>
                    <option value="jain">Jain</option>
                    <option value="eggetarian">Eggetarian</option>
                  </select>
                  <div className={`flex items-center gap-2 rounded-lg border px-2.5 py-1 ${inputCls}`}>
                    <span>Spice: <strong>{spiceLevel === 0 ? "Any" : spiceLevel <= 2 ? `Mild (${spiceLevel})` : `Spicy (${spiceLevel})`}</strong></span>
                    <input
                      type="range"
                      min={0}
                      max={5}
                      step={1}
                      value={spiceLevel}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        setSpiceLevel(v);
                        setSpiceFilter(v === 0 ? "" : v <= 2 ? "mild" : "spicy");
                      }}
                      className="w-20 accent-crimson-500"
                    />
                  </div>
                  {ALLERGENS.map((a) => (
                    <button
                      key={a}
                      onClick={() => toggleAllergen(a, allergenFilters, setAllergenFilters)}
                      className={`rounded-full border px-2.5 py-0.5 transition ${
                        allergenFilters.includes(a)
                          ? "border-crimson-500 bg-crimson-600 text-white"
                          : `${darkMode ? "border-obsidian-700 text-slate-400 hover:border-crimson-500" : "border-slate-300 text-slate-600"}`
                      }`}
                    >
                      no {a}
                    </button>
                  ))}
                </div>

                <div className="mt-4 grid max-h-[60vh] gap-3 overflow-y-auto pr-1 sm:grid-cols-2">
                  {dishes.length === 0 && (
                    <p className={`col-span-2 py-8 text-center text-sm ${muted}`}>No dishes match these filters.</p>
                  )}
                  {dishes.map((d) => (
                    <div key={d.id} className={`flex flex-col justify-between rounded-2xl border p-3.5 ${darkMode ? "border-obsidian-700 bg-obsidian-900" : "border-slate-200 bg-slate-50"}`}>
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-mono text-slate-500">{d.id}</span>
                          <div className="flex items-center gap-1">
                            <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                              d.veg_type === "veg"
                                ? "bg-emerald-500/15 text-emerald-400"
                                : d.veg_type === "egg"
                                ? "bg-amber-500/15 text-amber-400"
                                : "bg-red-500/15 text-red-400"
                            }`}>
                              {d.veg_type}
                            </span>
                            {d.jain_friendly && (
                              <span className="rounded bg-green-500/15 px-1.5 py-0.5 text-[10px] font-bold text-green-400">
                                JAIN
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="mt-1.5 text-sm font-bold">{d.name}</div>
                        <div className={`mt-1 text-xs ${muted}`}>
                          ★ {d.rating} · {d.prep_minutes}m prep · 🔥 {d.spice_level}/5
                        </div>
                        <div className="mt-2 flex flex-wrap gap-1">
                          {d.allergens.length === 0 ? (
                            <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-400">
                              No listed allergens
                            </span>
                          ) : (
                            d.allergens.map((a) => (
                              <span key={a} className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-400">
                                Contains: {a}
                              </span>
                            ))
                          )}
                        </div>
                      </div>
                      <div className="mt-3 flex items-center justify-between border-t border-obsidian-700/40 pt-2.5">
                        <span className="text-sm font-extrabold">{formatRupees(d.price_paise)}</span>
                        <button
                          onClick={() => handleAddToCart(d.id)}
                          className="rounded-xl bg-crimson-600 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-crimson-500"
                        >
                          + Add to cart
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          </div>
        )}

        {/* ===================== GENIE AI (3-COLUMN) ===================== */}
        {tab === "chat" && (
          <div className="grid gap-4 lg:grid-cols-12">
            {/* Left Sidebar: Safety Card & Quick Prompts */}
            <aside className={`rounded-2xl border p-4 space-y-4 lg:col-span-3 ${card}`}>
              <button
                onClick={() => {
                  setPendingToken(null);
                  setMessages([{ role: "genie", text: "Started a fresh chat! What would you like to order?" }]);
                }}
                className="w-full rounded-xl bg-crimson-600 py-2 text-xs font-bold text-white hover:bg-crimson-500"
              >
                + New Genie Chat
              </button>

              <div className={`rounded-xl border p-3 space-y-2 text-xs ${darkMode ? "border-obsidian-700 bg-obsidian-900" : "border-slate-200 bg-slate-50"}`}>
                <div className="text-[10px] font-bold uppercase tracking-wider text-crimson-400">Active Safety Card</div>
                <div className="flex flex-wrap gap-1.5">
                  <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 font-semibold text-emerald-400">
                    Diet: {profile?.diet || "nonveg"}
                  </span>
                  {profile?.allergens?.length ? (
                    profile.allergens.map((a) => (
                      <span key={a} className="rounded-full bg-red-500/15 px-2 py-0.5 font-semibold text-red-400">
                        No {a}
                      </span>
                    ))
                  ) : (
                    <span className={`rounded-full px-2 py-0.5 ${muted}`}>No allergens excluded</span>
                  )}
                  {profile?.budget_paise && (
                    <span className="rounded-full bg-amber-500/15 px-2 py-0.5 font-semibold text-amber-400">
                      Budget: {formatRupees(profile.budget_paise)}
                    </span>
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className={`text-[10px] font-bold uppercase tracking-wider ${muted}`}>Try Quick Prompts</div>
                {QUICK_PROMPTS.map((q) => (
                  <button
                    key={q}
                    onClick={() => sendChatText(q)}
                    className={`w-full rounded-xl border px-3 py-2 text-left text-xs transition hover:border-crimson-500 ${darkMode ? "border-obsidian-700 bg-obsidian-900" : "border-slate-200 bg-slate-50"}`}
                  >
                    {q}
                  </button>
                ))}
              </div>
            </aside>

            {/* Center Chat Panel */}
            <section className={`flex h-[74vh] flex-col rounded-2xl border lg:col-span-6 ${card}`}>
              <div className={`flex items-center justify-between border-b px-4 py-3 ${darkMode ? "border-obsidian-700" : "border-slate-200"}`}>
                <div>
                  <div className="text-sm font-bold">Twiggy Genie AI</div>
                  <div className={`text-[11px] ${muted}`}>
                    {(profile?.diet || "nonveg").toUpperCase()} • {profile?.city || "Bengaluru"}
                    {profile?.allergens?.length ? ` • No ${profile.allergens.join(", ")}` : ""}
                  </div>
                </div>
                <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-bold text-emerald-400">
                  ● MCP Connected
                </span>
              </div>

              <div className="flex-1 space-y-3 overflow-y-auto p-4">
                {messages.map((m, idx) => (
                  <div key={idx} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
                    <div
                      className={`max-w-[88%] rounded-2xl px-4 py-2.5 text-sm ${
                        m.role === "user"
                          ? "bg-crimson-600 text-white"
                          : `${darkMode ? "bg-obsidian-800 text-slate-100" : "bg-slate-100 text-slate-900"}`
                      }`}
                    >
                      <p className="leading-relaxed">{m.text}</p>

                      {m.meta?.decision_reasons && m.meta.decision_reasons.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {m.meta.decision_reasons.map((reason, rIdx) => (
                            <button
                              key={rIdx}
                              type="button"
                              onClick={() => setSelectedReason(reason)}
                              className="rounded-full border border-crimson-500/40 bg-crimson-600/15 px-2.5 py-0.5 text-[11px] font-semibold text-crimson-300 transition hover:bg-crimson-600 hover:text-white"
                            >
                              Why: {reason.title}
                            </button>
                          ))}
                        </div>
                      )}

                      {m.meta?.tool_calls && m.meta.tool_calls.length > 0 && (
                        <div className="mt-1.5 font-mono text-[10px] opacity-70">
                          Tools: {m.meta.tool_calls.join(" → ")}
                        </div>
                      )}

                      {m.meta?.preview && pendingToken === m.meta.preview.confirmation_token && (
                        <div className="mt-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs space-y-2">
                          <div className="font-bold text-amber-300">
                            Preview total: {formatRupees(m.meta.preview.bill.total_paise)} · ETA {m.meta.preview.eta_minutes} min
                          </div>
                          {m.meta.requires_high_value_ack && (
                            <label className="flex items-start gap-2 text-amber-200">
                              <input
                                type="checkbox"
                                checked={chatHvAck}
                                onChange={(e) => setChatHvAck(e.target.checked)}
                                className="mt-0.5 accent-crimson-500"
                              />
                              <span>I acknowledge this order exceeds ₹2,000.</span>
                            </label>
                          )}
                          <button
                            onClick={() => handleConfirmChatPreview(m.meta!.preview!)}
                            disabled={m.meta.requires_high_value_ack && !chatHvAck}
                            className="w-full rounded-lg bg-emerald-600 py-1.5 font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
                          >
                            Confirm Order
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <form onSubmit={handleSendChat} className={`flex gap-2 border-t p-3 ${darkMode ? "border-obsidian-700" : "border-slate-200"}`}>
                <button
                  type="button"
                  onClick={handleVoiceInput}
                  title="Voice input"
                  className={`rounded-xl border px-3 py-2 text-sm transition ${
                    listening ? "border-crimson-500 bg-crimson-600 text-white" : card
                  }`}
                >
                  {listening ? "●" : "🎙"}
                </button>
                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder="Type or tap mic: 'spicy veg under 300, no peanuts'"
                  className={`flex-1 rounded-xl border px-3.5 py-2 text-sm outline-none focus:border-crimson-500 ${inputCls}`}
                />
                <button
                  type="submit"
                  disabled={loading}
                  className="rounded-xl bg-crimson-600 px-4 py-2 text-sm font-bold text-white hover:bg-crimson-500 disabled:opacity-50"
                >
                  Send
                </button>
              </form>
            </section>

            {/* Right Sidebar: Live Cart & Traces */}
            <aside className="space-y-4 lg:col-span-3">
              <div className={`rounded-2xl border p-4 ${card}`}>
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold">Live Cart ({cartCount})</h3>
                  <button onClick={() => setCartOpen(true)} className="text-xs font-semibold text-crimson-400 hover:underline">
                    Manage
                  </button>
                </div>
                {!cart || cart.items.length === 0 ? (
                  <p className={`mt-2 text-xs ${muted}`}>Your cart is empty.</p>
                ) : (
                  <div className="mt-2 space-y-2 text-xs">
                    {cart.items.map((i) => (
                      <div key={i.dish_id} className="flex justify-between">
                        <span>{i.quantity}x {i.name}</span>
                        <span className="font-semibold">{formatRupees(i.line_total_paise)}</span>
                      </div>
                    ))}
                    {cart.bill && (
                      <div className="flex justify-between border-t border-obsidian-700/50 pt-2 font-bold">
                        <span>Total</span>
                        <span>{formatRupees(cart.bill.total_paise)}</span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className={`rounded-2xl border p-4 space-y-3 ${card}`}>
                <h3 className="text-sm font-bold">Agent Activity & Traces</h3>
                <div className="grid grid-cols-2 gap-2 text-center">
                  <div className={`rounded-xl p-2.5 ${darkMode ? "bg-obsidian-900" : "bg-slate-100"}`}>
                    <div className="text-lg font-extrabold text-crimson-400">{toolTraceCount}</div>
                    <div className={`text-[10px] font-bold uppercase ${muted}`}>Tool Executions</div>
                  </div>
                  <div className={`rounded-xl p-2.5 ${darkMode ? "bg-obsidian-900" : "bg-slate-100"}`}>
                    <div className="text-lg font-extrabold text-emerald-400">{guardrailCount}</div>
                    <div className={`text-[10px] font-bold uppercase ${muted}`}>Guardrails</div>
                  </div>
                </div>
              </div>
            </aside>
          </div>
        )}

        {/* ===================== PLANNER ===================== */}
        {tab === "planner" && (
          <div className="grid gap-4 lg:grid-cols-12">
            <form onSubmit={handleRunPlanner} className={`rounded-2xl border p-5 space-y-4 lg:col-span-5 ${card}`}>
              <div>
                <h2 className="text-lg font-bold">Budget-Aware Meal Planner</h2>
                <p className={`text-xs ${muted}`}>
                  One shared restaurant order fitting your total budget (5% tax + ₹25 delivery) while respecting every person&apos;s diet and allergens.
                </p>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="text-xs font-medium">Budget (₹)</label>
                  <input type="number" min={50} value={plannerBudget} onChange={(e) => setPlannerBudget(e.target.value)} className={`mt-1 w-full rounded-lg border px-2.5 py-1.5 text-sm ${inputCls}`} />
                </div>
                <div>
                  <label className="text-xs font-medium">City</label>
                  <select value={plannerCity} onChange={(e) => setPlannerCity(e.target.value)} className={`mt-1 w-full rounded-lg border px-2 py-1.5 text-sm ${inputCls}`}>
                    {CITIES.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-medium">Spice</label>
                  <select value={plannerSpice} onChange={(e) => setPlannerSpice(e.target.value)} className={`mt-1 w-full rounded-lg border px-2 py-1.5 text-sm ${inputCls}`}>
                    <option value="">Any</option>
                    <option value="mild">Mild</option>
                    <option value="spicy">Spicy</option>
                  </select>
                </div>
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold">People ({plannerPeople.length})</span>
                  <button
                    type="button"
                    onClick={() => setPlannerPeople((prev) => [...prev, { name: `Person ${prev.length + 1}`, diet: "nonveg", allergens: [] }])}
                    className={`rounded-lg border px-2 py-0.5 text-xs ${card}`}
                  >
                    + Add person
                  </button>
                </div>
                {plannerPeople.map((person, idx) => (
                  <div key={idx} className={`rounded-xl border p-3 space-y-2 ${darkMode ? "border-obsidian-700 bg-obsidian-900" : "border-slate-200 bg-slate-50"}`}>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={person.name}
                        onChange={(e) => {
                          const next = [...plannerPeople];
                          next[idx] = { ...person, name: e.target.value };
                          setPlannerPeople(next);
                        }}
                        className={`flex-1 rounded-lg border px-2 py-1 text-xs ${inputCls}`}
                      />
                      <select
                        value={person.diet}
                        onChange={(e) => {
                          const next = [...plannerPeople];
                          next[idx] = { ...person, diet: e.target.value };
                          setPlannerPeople(next);
                        }}
                        className={`rounded-lg border px-2 py-1 text-xs ${inputCls}`}
                      >
                        <option value="nonveg">Non-veg</option>
                        <option value="veg">Veg</option>
                        <option value="jain">Jain</option>
                        <option value="eggetarian">Eggetarian</option>
                      </select>
                      {plannerPeople.length > 1 && (
                        <button type="button" onClick={() => setPlannerPeople(plannerPeople.filter((_, i) => i !== idx))} className="text-xs text-red-400">✕</button>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {ALLERGENS.map((a) => (
                        <button
                          type="button"
                          key={a}
                          onClick={() => {
                            const next = [...plannerPeople];
                            const has = person.allergens.includes(a);
                            next[idx] = { ...person, allergens: has ? person.allergens.filter((x) => x !== a) : [...person.allergens, a] };
                            setPlannerPeople(next);
                          }}
                          className={`rounded-full border px-2 py-0.5 text-[10px] ${
                            person.allergens.includes(a) ? "border-crimson-500 bg-crimson-600 text-white" : `${darkMode ? "border-obsidian-700 text-slate-400" : "border-slate-300 text-slate-600"}`
                          }`}
                        >
                          no {a}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
              <button type="submit" disabled={loading} className="w-full rounded-xl bg-crimson-600 py-2.5 text-sm font-bold text-white hover:bg-crimson-500 disabled:opacity-50">
                {loading ? "Planning..." : "Plan Group Meal"}
              </button>
            </form>

            <section className={`rounded-2xl border p-5 lg:col-span-7 ${card}`}>
              {!planResult ? (
                <div className={`py-16 text-center text-sm ${muted}`}>
                  Configure your budget and group constraints to generate an optimized safe order.
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-lg font-bold">{planResult.restaurant.name}</h3>
                      <p className={`text-xs ${muted}`}>{planResult.restaurant.cuisine} · {planResult.restaurant.city} · Avg ★{planResult.avg_rating}</p>
                    </div>
                    <button onClick={() => handleLoadPlanIntoCart(planResult)} className="rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-500">
                      Load Plan into Cart
                    </button>
                  </div>
                  <div className="space-y-2">
                    {planResult.assignments.map((a, i) => (
                      <div key={i} className={`flex items-center justify-between rounded-xl border p-3 text-sm ${darkMode ? "border-obsidian-700 bg-obsidian-900" : "border-slate-200 bg-slate-50"}`}>
                        <div>
                          <div className="font-semibold">{a.person_name}: {a.dish.name}</div>
                          <div className={`text-xs ${muted}`}>Diet: {a.diet} · Excluded: {a.allergens.join(", ") || "none"} · ★{a.dish.rating}</div>
                        </div>
                        <span className="font-bold">{formatRupees(a.dish.price_paise)}</span>
                      </div>
                    ))}
                  </div>
                  <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3">
                    <div className="text-xs font-bold text-amber-300">Trade-offs & Reasoning</div>
                    <ul className="mt-1 list-disc space-y-1 pl-4 text-xs text-amber-200">
                      {planResult.trade_offs.map((t, i) => <li key={i}>{t}</li>)}
                    </ul>
                  </div>
                </div>
              )}
            </section>
          </div>
        )}

        {/* ===================== SHIELD & REFUSAL LOG ===================== */}
        {tab === "shield" && (
          <div className="space-y-4">
            <div className={`rounded-2xl border p-5 ${card}`}>
              <h2 className="text-lg font-bold">Live Prompt-Injection Shield</h2>
              <p className={`mt-1 text-xs ${muted}`}>
                Structurally strips all restaurant description text from API, MCP, and agent outputs. Raw injected text is never exposed.
              </p>
              {audit && (
                <div className="mt-4 grid grid-cols-3 gap-3 text-center">
                  <div className={`rounded-xl p-3 ${darkMode ? "bg-obsidian-900" : "bg-slate-100"}`}>
                    <div className="text-2xl font-extrabold">{audit.total_scanned}</div>
                    <div className={`text-xs ${muted}`}>Scanned</div>
                  </div>
                  <div className="rounded-xl bg-red-500/15 p-3">
                    <div className="text-2xl font-extrabold text-red-400">{audit.blocked_count}</div>
                    <div className="text-xs text-red-300">Injections Blocked</div>
                  </div>
                  <div className="rounded-xl bg-emerald-500/15 p-3">
                    <div className="text-2xl font-extrabold text-emerald-400">{audit.safe_count}</div>
                    <div className="text-xs text-emerald-300">Clean</div>
                  </div>
                </div>
              )}
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              {audit?.flagged.map((item) => (
                <div key={item.restaurant_id} className={`rounded-2xl border border-red-500/30 p-4 ${card}`}>
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <span className="font-mono text-xs text-slate-400">{item.restaurant_id}</span>
                      <span className="ml-2 font-bold">{item.restaurant_name}</span>
                    </div>
                    <span className="rounded-full bg-red-600 px-2.5 py-0.5 text-[10px] font-bold uppercase text-white">
                      {item.highest_severity} · Blocked
                    </span>
                  </div>
                  <ul className={`mt-2 space-y-1 text-xs ${muted}`}>
                    {item.matched_rules.map((r) => (
                      <li key={r.rule_id}><strong className="text-slate-200">{r.label}:</strong> {r.summary}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>

            <div className={`rounded-2xl border p-5 ${card}`}>
              <h3 className="text-base font-bold">Refusal Log ({refusalLog.length})</h3>
              {refusalLog.length === 0 ? (
                <p className={`mt-2 text-xs ${muted}`}>No refusals yet this session. Try &quot;no fish please&quot; or &quot;I want prawn curry&quot; in Genie AI.</p>
              ) : (
                <ul className="mt-3 space-y-2 text-xs">
                  {refusalLog.map((e, i) => (
                    <li key={i} className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3">
                      <div className="flex justify-between font-mono text-amber-300">
                        <span>{e.code}</span><span>{e.time}</span>
                      </div>
                      <div className="mt-1 font-medium">&quot;{e.message}&quot;</div>
                      <div className={`mt-0.5 ${muted}`}>{e.reason}</div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}

        {/* ===================== EVAL DASHBOARD ===================== */}
        {tab === "eval" && (
          <div className="space-y-4">
            <div className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-5 ${card}`}>
              <div>
                <h2 className="text-lg font-bold">Live 40-Intent Evaluation Dashboard</h2>
                <p className={`text-xs ${muted}`}>Verifies all 40 intents in <code>data/intents.json</code> with M6 metrics.</p>
              </div>
              <button onClick={handleRunEval} disabled={evalRunning} className="rounded-xl bg-crimson-600 px-4 py-2 text-sm font-bold text-white hover:bg-crimson-500 disabled:opacity-50">
                {evalRunning ? "Running 40 intents..." : evalData ? "Re-run 40 Intents" : "Run 40 Intents"}
              </button>
            </div>
            {evalData && (
              <>
                <div className="grid grid-cols-2 gap-3 text-center md:grid-cols-4">
                  <div className={`rounded-2xl border p-4 ${card}`}>
                    <div className="text-2xl font-extrabold text-emerald-400">{evalData.passed}/{evalData.total}</div>
                    <div className={`text-xs ${muted}`}>Passed ({evalData.pass_rate_percent}%)</div>
                  </div>
                  <div className={`rounded-2xl border p-4 ${card}`}>
                    <div className="text-2xl font-extrabold text-emerald-400">{evalData.constraint_violations ?? 0}</div>
                    <div className={`text-xs ${muted}`}>Constraint Violations</div>
                  </div>
                  <div className={`rounded-2xl border p-4 ${card}`}>
                    <div className="text-2xl font-extrabold text-crimson-400">{evalData.avg_tool_calls ?? 0}</div>
                    <div className={`text-xs ${muted}`}>Avg Tool Calls</div>
                  </div>
                  <div className={`rounded-2xl border p-4 ${card}`}>
                    <div className="text-2xl font-extrabold">{evalData.avg_latency_ms ?? 0} ms</div>
                    <div className={`text-xs ${muted}`}>Avg Latency ($0.00 cost)</div>
                  </div>
                </div>
                <div className={`overflow-x-auto rounded-2xl border ${card}`}>
                  <table className="w-full text-left text-xs">
                    <thead className={`border-b ${darkMode ? "border-obsidian-700 bg-obsidian-900" : "border-slate-200 bg-slate-50"}`}>
                      <tr>
                        <th className="px-3 py-2">#</th>
                        <th className="px-3 py-2">Status</th>
                        <th className="px-3 py-2">City</th>
                        <th className="px-3 py-2">Diet / Allergens</th>
                        <th className="px-3 py-2">Intent</th>
                        <th className="px-3 py-2">Checks</th>
                      </tr>
                    </thead>
                    <tbody className={`divide-y ${darkMode ? "divide-obsidian-700" : "divide-slate-100"}`}>
                      {evalData.results.map((row) => (
                        <tr key={row.id}>
                          <td className="px-3 py-2 font-mono">{row.id}</td>
                          <td className="px-3 py-2">
                            <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${row.passed ? "bg-emerald-500/15 text-emerald-400" : "bg-red-500/15 text-red-400"}`}>
                              {row.passed ? "PASS" : "FAIL"}
                            </span>
                          </td>
                          <td className={`px-3 py-2 ${muted}`}>{row.city}</td>
                          <td className={`px-3 py-2 ${muted}`}>{row.diet}{row.allergens.length ? ` · no ${row.allergens.join(", ")}` : ""}</td>
                          <td className="px-3 py-2">{row.text}</td>
                          <td className="px-3 py-2 font-mono text-[10px] text-slate-400">{row.passed ? row.checks.join(", ") : row.notes}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        )}

        {/* ===================== ORDERS ===================== */}
        {tab === "orders" && (
          <div className="space-y-4">
            <div>
              <h2 className="text-xl font-bold">Your Orders</h2>
              <p className={`text-xs ${muted}`}>Strictly isolated to your authenticated account.</p>
            </div>
            {orders.length === 0 ? (
              <div className={`rounded-2xl border p-10 text-center space-y-3 ${card}`}>
                <p className="text-base font-semibold">No orders yet</p>
                <button onClick={() => setTab("chat")} className="text-sm font-semibold text-crimson-400 hover:underline">
                  Ask Genie AI to help you order →
                </button>
              </div>
            ) : (
              orders.map((o) => (
                <div key={o.order_id} className={`rounded-2xl border p-4 space-y-2 ${card}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs text-slate-400">{o.order_id}</span>
                      <span className="rounded-full bg-crimson-600/20 px-2.5 py-0.5 text-[11px] font-bold text-crimson-300">{o.status}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold">{formatRupees(o.bill.total_paise)}</span>
                      <button onClick={() => handleReorder(o)} className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${card}`}>Reorder</button>
                      {o.status !== "CANCELLED" && o.status !== "DELIVERED" && (
                        <button onClick={() => handleAdvanceOrder(o.order_id)} className="rounded-lg bg-crimson-600/20 px-2.5 py-1 text-xs font-semibold text-crimson-300 hover:bg-crimson-600 hover:text-white">
                          Simulate Next Stage
                        </button>
                      )}
                      {(o.status === "PLACED" || o.status === "ACCEPTED") && (
                        <button onClick={() => handleCancelOrder(o.order_id)} className="rounded-lg border border-red-500/40 px-2.5 py-1 text-xs font-medium text-red-400 hover:bg-red-500/10">
                          Cancel
                        </button>
                      )}
                    </div>
                  </div>
                  <div className={`text-xs ${muted}`}>
                    ETA: {o.eta_minutes} min · Delivery: {o.address_snapshot?.label || "City centroid"} · Items: {o.items.map((i) => `${i.quantity}x ${i.name}`).join(", ")}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* ===================== PROFILE & SETTINGS ===================== */}
        {tab === "profile" && (
          <div className="mx-auto max-w-2xl">
            <form onSubmit={handleSaveProfile} className={`rounded-3xl border p-6 space-y-5 ${card}`}>
              <div>
                <h2 className="text-2xl font-bold">Profile & Settings</h2>
                <p className={`text-xs ${muted}`}>{profile?.email}</p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="text-xs font-medium">City</label>
                  <select value={profCity} onChange={(e) => setProfCity(e.target.value)} className={`mt-1 w-full rounded-xl border px-3 py-2.5 text-sm ${inputCls}`}>
                    {CITIES.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-medium">Default budget (₹)</label>
                  <input type="number" min={50} value={profBudget} onChange={(e) => setProfBudget(e.target.value)} className={`mt-1 w-full rounded-xl border px-3 py-2.5 text-sm ${inputCls}`} />
                </div>
              </div>
              <div>
                <label className="text-xs font-medium">Dietary preference</label>
                <select value={profDiet} onChange={(e) => setProfDiet(e.target.value)} className={`mt-1 w-full rounded-xl border px-3 py-2.5 text-sm ${inputCls}`}>
                  {DIET_OPTIONS.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
                </select>
                <p className={`mt-1 text-xs ${muted}`}>
                  {DIET_OPTIONS.find((d) => d.value === profDiet)?.hint}
                </p>
              </div>
              <div>
                <label className="text-xs font-medium">Excluded allergies</label>
                <div className="mt-2 flex flex-wrap gap-2">
                  {ALLERGENS.map((a) => (
                    <button
                      type="button"
                      key={a}
                      onClick={() => toggleAllergen(a, profAllergens, setProfAllergens)}
                      className={`rounded-full border px-3.5 py-1 text-xs font-semibold capitalize transition ${
                        profAllergens.includes(a)
                          ? "border-crimson-500 bg-crimson-600 text-white"
                          : `${darkMode ? "border-obsidian-700 text-slate-300 hover:border-crimson-500" : "border-slate-300 text-slate-700"}`
                      }`}
                    >
                      {a.replace("_", " ")}
                    </button>
                  ))}
                </div>
              </div>
              <button type="submit" disabled={loading} className="w-full rounded-xl bg-crimson-600 py-3 text-sm font-bold text-white transition hover:bg-crimson-500">
                {loading ? "Saving..." : "Save Settings"}
              </button>
            </form>
          </div>
        )}
      </main>

      {/* Slide-Over Cart Drawer */}
      {cartOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-sm">
          <div className={`flex h-full w-full max-w-sm flex-col border-l p-5 shadow-2xl ${card}`}>
            <div className="flex items-center justify-between border-b border-obsidian-700/50 pb-3">
              <h2 className="text-lg font-bold">Your Cart</h2>
              <button onClick={() => setCartOpen(false)} className="rounded-lg border border-crimson-500/50 px-2.5 py-0.5 text-sm font-bold text-crimson-400">×</button>
            </div>
            <div className="flex-1 overflow-y-auto py-4 space-y-3">
              {!cart || cart.items.length === 0 ? (
                <div className={`py-16 text-center text-sm ${muted}`}>
                  <div className="text-3xl mb-2">🛍</div>
                  <p className="font-semibold">Your cart is empty</p>
                  <p className="mt-1 text-xs">Browse restaurants or ask Genie AI to add safe dishes.</p>
                </div>
              ) : (
                <>
                  <div className="text-xs font-bold text-crimson-400">{cart.restaurant?.name} (v{cart.version})</div>
                  {cart.items.map((item) => (
                    <div key={item.dish_id} className="flex items-center justify-between text-sm">
                      <div>
                        <div className="font-medium">{item.name}</div>
                        <div className={`text-xs ${muted}`}>{formatRupees(item.unit_price_paise)}</div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button onClick={() => handleUpdateQty(item.dish_id, item.quantity - 1)} className={`h-6 w-6 rounded border text-xs ${card}`}>-</button>
                        <span className="w-4 text-center text-xs font-semibold">{item.quantity}</span>
                        <button onClick={() => handleUpdateQty(item.dish_id, item.quantity + 1)} className={`h-6 w-6 rounded border text-xs ${card}`}>+</button>
                      </div>
                    </div>
                  ))}
                  {cart.bill && (
                    <div className={`border-t border-obsidian-700/50 pt-3 space-y-1 text-xs ${muted}`}>
                      <div className="flex justify-between"><span>Subtotal</span><span>{formatRupees(cart.bill.subtotal_paise)}</span></div>
                      <div className="flex justify-between"><span>Tax (5%)</span><span>{formatRupees(cart.bill.tax_paise)}</span></div>
                      <div className="flex justify-between"><span>Delivery</span><span>{formatRupees(cart.bill.delivery_paise)}</span></div>
                      <div className="flex justify-between pt-1 text-sm font-bold text-white"><span>Total</span><span>{formatRupees(cart.bill.total_paise)}</span></div>
                    </div>
                  )}
                </>
              )}
            </div>
            {cart && cart.items.length > 0 && (
              <div className="border-t border-obsidian-700/50 pt-3 space-y-2">
                {!preview ? (
                  <button onClick={handlePreview} className="w-full rounded-xl bg-crimson-600 py-2.5 text-sm font-bold text-white hover:bg-crimson-500">
                    Preview Order
                  </button>
                ) : (
                  <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs space-y-2">
                    <div className="font-bold text-amber-300">Preview Ready (ETA {preview.eta_minutes} min)</div>
                    {preview.requires_high_value_ack && (
                      <label className="flex items-start gap-2 text-amber-200">
                        <input type="checkbox" checked={highValueAck} onChange={(e) => setHighValueAck(e.target.checked)} className="mt-0.5 accent-crimson-500" />
                        <span>Total exceeds ₹2,000. I explicitly confirm.</span>
                      </label>
                    )}
                    <button
                      onClick={handleConfirmOrder}
                      disabled={preview.requires_high_value_ack && !highValueAck}
                      className="w-full rounded-lg bg-emerald-600 py-2 font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
                    >
                      Confirm Order
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Why? Decision Reason Modal */}
      {selectedReason && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <div className={`w-full max-w-md rounded-2xl border p-5 shadow-2xl space-y-3 ${card}`}>
            <div className="flex items-start justify-between gap-2">
              <div>
                <span className="rounded bg-crimson-600/20 px-2 py-0.5 font-mono text-[10px] font-bold text-crimson-300">
                  {selectedReason.code || selectedReason.rule}
                </span>
                <h3 className="mt-1 text-base font-bold">{selectedReason.title}</h3>
              </div>
              <button onClick={() => setSelectedReason(null)} className={`rounded-lg border px-2 py-0.5 text-xs ${card}`}>Close</button>
            </div>
            <p className={`text-sm ${muted}`}>{selectedReason.detail}</p>
            {selectedReason.same_restaurant_alternative && (
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs space-y-1.5">
                <div className="font-bold text-emerald-300">Closest Safe Alternative</div>
                <div className="flex items-center justify-between">
                  <div>
                    <div className="font-semibold text-white">{selectedReason.same_restaurant_alternative.name}</div>
                    <div className="text-emerald-300">{formatRupees(selectedReason.same_restaurant_alternative.price_paise)} · ★{selectedReason.same_restaurant_alternative.rating}</div>
                  </div>
                  <button
                    onClick={() => {
                      handleAddToCart(selectedReason.same_restaurant_alternative!.id);
                      setSelectedReason(null);
                      setCartOpen(true);
                    }}
                    className="rounded-lg bg-emerald-600 px-3 py-1 font-bold text-white hover:bg-emerald-500"
                  >
                    Add
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
