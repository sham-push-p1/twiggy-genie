"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Discovery, useDiscovery, Celebration, Favourites, MenuPicks, SaveHeart } from "@/components/Discovery";
import { invitedBasket, SharedBasket } from "@/components/SharedBasket";
import { sendStream, watchOrders } from "@/lib/streams";
import { EvaluationCharts } from "@/components/EvaluationCharts";
import Image from "next/image";
import { AnimatePresence, motion, MotionConfig, useReducedMotion } from "framer-motion";
import {
  ArrowUp,
  BarChart3,
  ChefHat,
  Compass,
  Eye,
  EyeOff,
  LogOut,
  MapPin,
  Mic,
  Moon,
  Send,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Sun,
  User as UserIcon,
  UtensilsCrossed,
  X,
} from "lucide-react";
import {
  api,
  CartView,
  ChatResponse,
  ContextualRecommendationsResponse,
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
import { getCuisineImage, getDishImage, HERO_IMAGES } from "@/lib/images";
import { DietSymbol, JainMark, SpiceIndicator } from "@/components/FoodIcons";
import { OrderTimeline } from "@/components/OrderTimeline";
import { OnboardingPayload, OnboardingWizard } from "@/components/OnboardingWizard";
import { CartDrawer } from "@/components/CartDrawer";
import { OrderPreviewModal } from "@/components/OrderPreviewModal";
import { RestaurantDetail } from "@/components/RestaurantDetail";
import { ToolCallCard } from "@/components/ToolCallCard";
import { LogoWordmark } from "@/components/Logo";

const CITIES = ["Bengaluru", "Chennai", "Delhi", "Hyderabad", "Mumbai", "Pune"];
const ALLERGENS = ["dairy", "egg", "gluten", "peanut", "shellfish", "soy", "tree_nut"];
const CUISINES = ["South Indian", "North Indian", "Chinese", "Biryani", "Street Food", "Healthy", "Desserts", "Seafood"];
const DIET_OPTIONS = [
  { value: "veg", label: "Vegetarian", hint: "Excludes meat and egg dishes." },
  { value: "nonveg", label: "Non-vegetarian", hint: "All dishes allowed, respecting allergen exclusions." },
  { value: "jain", label: "Jain", hint: "Only jain-friendly vegetarian dishes." },
  { value: "eggetarian", label: "Eggetarian", hint: "Vegetarian and egg dishes (never meat)." },
];
const QUICK_PROMPTS = [
  "order something spicy under 300, no peanuts, I am vegetarian",
  "Mujhe spicy paneer biryani chahiye under 300, no peanut",
  "எனக்கு காரமான வெஜ் பிரியாணி வேண்டும், ₹300 க்குள்",
  "Suggest mild South Indian food under \u20b9300",
  "Show me desserts",
  "My usual",
  "View my cart",
];

type AppTab = "discover" | "chat" | "planner" | "shield" | "eval" | "orders" | "profile";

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

// Private browsing and storage quotas must not prevent in-memory use.
const browserStorage = {
  getItem(key: string) {
    try { return window.localStorage.getItem(key); } catch { return null; }
  },
  setItem(key: string, value: string) {
    try { window.localStorage.setItem(key, value); } catch { /* session only */ }
  },
  removeItem(key: string) {
    try { window.localStorage.removeItem(key); } catch { /* unavailable */ }
  },
};

function ChatReply({ message, active, send, manage, dismiss, cancel }: {
  message: ChatMessage; active: boolean; send: (text: string) => void;
  manage: () => void; dismiss: () => void; cancel?: () => void;
}) {
  const meta = message.meta;
  const picks = meta?.status === "suggestions" ? meta.alternatives : [];
  const label = meta?.comparison ? {
    rating: "Highest rated", price_paise: "Lowest price", eta_minutes: "Quickest delivery",
  }[meta.comparison] : "Matching dishes";
  const actions = !meta ? [] : meta.preview ? ["Make it two", "Swap for something milder"]
    : picks.length > 1 ? ["Cheapest one", "Fastest one", "Best rated"]
    : meta.status === "order_placed" ? ["Track my order"]
    : meta.clarifying_question || meta.refused ? ["Suggest mild dishes", "Show me something spicy", "View cart"]
    : [];
  const pill = "rounded-full border border-current/25 px-3 py-1.5 text-xs font-medium hover:bg-orange-500/15";
  return <div className="space-y-2">
    {!picks?.length ? <p className="whitespace-pre-line leading-relaxed">{message.text}</p> : <>
      <p className="font-semibold">{label}</p>
      {picks.map((dish, i) => (
        <button type="button" key={dish.id} disabled={!active}
          aria-label={"Add " + dish.name + " from " + dish.restaurant?.name + " and review"}
          onClick={() => send("Order the " + ["first", "second", "third"][i] + " one")}
          className="flex w-full items-center gap-3 rounded-xl border border-border-subtle p-2 text-left enabled:hover:border-orange-500 enabled:focus-visible:ring-2">
          <Image src={getDishImage(dish.name, dish.restaurant?.cuisine)} width={64} height={64}
            alt="" className="h-16 w-16 shrink-0 rounded-lg object-cover" />
          <span className="min-w-0">
            <strong className="block">{dish.name}</strong>
            <span className="block text-xs opacity-80">{dish.restaurant?.name} · ★ {dish.rating}</span>
            <span className="text-xs">{formatRupees(dish.price_paise)} each{dish.eta_minutes ? " · " + dish.eta_minutes + " min" : ""}</span>
            {active && <span className="block text-xs font-bold text-orange-600 dark:text-orange-400">+ Add &amp; review</span>}
          </span>
        </button>
      ))}
      {active && <p className="text-xs">Select a dish to see the total before confirming.</p>}
    </>}
    {active && <div className="flex flex-wrap gap-1.5">
      {actions.map(text => <button type="button" className={pill} key={text} onClick={() => send(text)}>{text}</button>)}
      {(meta?.preview || meta?.status === "cart_conflict" || meta?.tool_calls?.includes("view_cart")) &&
        <button type="button" className={pill} onClick={manage}>Edit or remove items</button>}
      {cancel && <button type="button" className={pill} onClick={cancel}>Cancel order</button>}
      {meta?.preview && <button type="button" className={pill} onClick={dismiss}>Dismiss preview</button>}
    </div>}
  </div>;
}

export default function HomePage() {
  const reduced = useReducedMotion();
  const [darkMode, setDarkMode] = useState(true);
  const [token, setToken] = useState<string | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const discovery = useDiscovery(token ? profile?.user_id : undefined);
  const [celebration, setCelebration] = useState(0);
  const [publicView, setPublicView] = useState<"landing" | "login" | "signup">("landing");
  const [tab, setTab] = useState<AppTab>("discover");
  const [detailRestaurant, setDetailRestaurant] = useState<Restaurant | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [chatDrawerOpen, setChatDrawerOpen] = useState(false);

  // Rotating hero photo index
  const [heroIdx, setHeroIdx] = useState(0);

  // Login form
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showLoginPw, setShowLoginPw] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [forgotNotice, setForgotNotice] = useState(false);

  // Profile form
  const [profCity, setProfCity] = useState("Bengaluru");
  const [profAddress, setProfAddress] = useState("");
  const [profDiet, setProfDiet] = useState("veg");
  const [profBudget, setProfBudget] = useState(500);
  const [profAllergens, setProfAllergens] = useState<string[]>([]);

  // Discover / Menu
  const [cityFilter, setCityFilter] = useState("Bengaluru");
  const [cuisineFilter, setCuisineFilter] = useState("");
  const [query, setQuery] = useState("");
  const [rating, setRating] = useState(0);
  const [priceCap, setPriceCap] = useState(0);
  const [etaCap, setEtaCap] = useState(0);
  const filtering = Boolean(query.trim() || rating || priceCap || etaCap);
  const [openOnly, setOpenOnly] = useState(true);
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [featuredRestaurants, setFeaturedRestaurants] = useState<Restaurant[]>([]);
  const [loadingRestaurants, setLoadingRestaurants] = useState(false);
  const [selectedRestaurant, setSelectedRestaurant] = useState<Restaurant | null>(null);
  const [dishes, setDishes] = useState<Dish[]>([]);
  const [dietFilter, setDietFilter] = useState("nonveg");
  const [spiceLevel, setSpiceLevel] = useState(0);
  const [spiceFilter, setSpiceFilter] = useState("");
  const [allergenFilters, setAllergenFilters] = useState<string[]>([]);
  const [menuLoading, setMenuLoading] = useState(false);
  const [dishSearch, setDishSearch] = useState("");
  const [addedDishId, setAddedDishId] = useState<string | null>(null);
  const [conflictDishId, setConflictDishId] = useState<string | null>(null);
  const [smartPicks, setSmartPicks] = useState<ContextualRecommendationsResponse | null>(null);

  // Cart & Order state
  const [cart, setCart] = useState<CartView | null>(null);
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [highValueAck, setHighValueAck] = useState(false);
  const [orders, setOrders] = useState<OrderView[]>([]);

  // Chat state
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: "genie",
      text: "Hi! I'm Genie. Tell me what you're craving, your diet, allergies, or budget — I'll check every rule and show you a preview before placing anything.",
    },
  ]);
  const [chatInput, setChatInput] = useState("");
  const [pendingToken, setPendingToken] = useState<string | null>(null);
  const [chatHvAck, setChatHvAck] = useState(false);
  const [lastDishId, setLastDishId] = useState<string | null>(null);
  const [lastRestaurantId, setLastRestaurantId] = useState<string | null>(null);
  const [selectedReason, setSelectedReason] = useState<DecisionReason | null>(null);
  const [toolTraceCount, setToolTraceCount] = useState(0);
  const [guardrailCount, setGuardrailCount] = useState(0);
  const [latestSafetyTrace, setLatestSafetyTrace] = useState<ChatResponse["safety_trace"]>(null);
  const [listening, setListening] = useState(false);
  const [chatTyping, setChatTyping] = useState(false);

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

  // Saved theme & token
  useEffect(() => {
    const savedTheme = browserStorage.getItem("tg_theme");
    const isDark = savedTheme !== "light";
    setDarkMode(isDark);
    document.documentElement.setAttribute("data-theme", isDark ? "dark" : "light");
    const savedTok = browserStorage.getItem("tg_token");
    if (savedTok) setToken(savedTok);
  }, []);

  const toggleTheme = () => {
    setDarkMode((prev) => {
      const next = !prev;
      browserStorage.setItem("tg_theme", next ? "dark" : "light");
      document.documentElement.setAttribute("data-theme", next ? "dark" : "light");
      return next;
    });
  };

  // Hero crossfade rotation
  useEffect(() => {
    if (reduced || token) return;
    const id = window.setInterval(() => {
      setHeroIdx((i) => (i + 1) % HERO_IMAGES.length);
    }, 4500);
    return () => window.clearInterval(id);
  }, [reduced, token]);

  // Featured restaurants strip for landing page
  useEffect(() => {
    api
      .listRestaurants({ city: "Bengaluru", open_only: true })
      .then((list) => setFeaturedRestaurants(list.slice(0, 6)))
      .catch(() => {});
  }, []);

  // Load authenticated user data
  useEffect(() => {
    if (!token) return;
    api
      .getProfile(token)
      .then((p) => {
        setProfile(p);
        setProfAddress(p.address || "");
        if (invitedBasket()) setTab("planner");
        setProfCity(p.city || "Bengaluru");
        setProfDiet(p.diet || "nonveg");
        setProfAllergens(p.allergens || []);
        setProfBudget(p.budget_paise ? Math.round(p.budget_paise / 100) : 500);
        setDietFilter(p.diet || "nonveg");
        setAllergenFilters(p.allergens || []);
        if (p.city) setCityFilter(p.city);
      })
      .catch(() => {
        browserStorage.removeItem("tg_token");
        setToken(null);
      });
    api.getCart(token).then(setCart).catch(() => {});
    api.listOrders(token).then(setOrders).catch(() => {});
    api.getInjectionAudit().then(setAudit).catch(() => {});
    api.getLatestEval().then((e) => { if (e.ran_at) setEvalData(e); }).catch(() => {});
  }, [token]);

  // Dishes for selected / detail restaurant
  const activeRestForMenu = detailRestaurant || selectedRestaurant;
  const allowedDietOptions = useMemo(() => {
    const d = profile?.diet || "nonveg";
    if (d === "jain") return ["jain"];
    if (d === "veg") return ["veg", "jain"];
    if (d === "eggetarian") return ["eggetarian", "veg", "jain"];
    return ["nonveg", "eggetarian", "veg", "jain"];
  }, [profile?.diet]);

  const effectiveDietFilter = allowedDietOptions.includes(dietFilter)
    ? dietFilter
    : (profile?.diet || "nonveg");

  const effectiveAllergenFilters = useMemo(() => {
    return Array.from(new Set([...(profile?.allergens || []), ...allergenFilters]));
  }, [profile?.allergens, allergenFilters]);

  useEffect(() => {
    if (!token || !profile) return;
    let active = true;
    setLoadingRestaurants(true);
    const timer = setTimeout(() => {
      api.listRestaurants({
        city: cityFilter, open_only: openOnly, q: query.trim(), min_rating: rating,
        max_price_paise: priceCap * 100, max_eta_minutes: etaCap,
        diet: filtering || openOnly ? effectiveDietFilter : undefined,
        allergens: filtering || openOnly ? effectiveAllergenFilters : undefined,
      }).then(list => {
        if (!active) return;
        const matches = cuisineFilter ? list.filter(r => r.cuisine === cuisineFilter) : list;
        setRestaurants(matches);
        setSelectedRestaurant(prev => matches.find(r => r.id === prev?.id) || matches[0] || null);
      }).catch(e => { if (active) setError(e.message); })
        .finally(() => { if (active) setLoadingRestaurants(false); });
    }, query ? 240 : 0);
    return () => { active = false; clearTimeout(timer); };
  }, [token, profile, cityFilter, openOnly, cuisineFilter, query, rating, priceCap, etaCap,
      filtering, effectiveDietFilter, effectiveAllergenFilters]);

  const visibleDishes = useMemo(() => {
    return dishes.filter((d) => {
      if (effectiveDietFilter === "jain") return d.veg_type === "veg" && d.jain_friendly;
      if (effectiveDietFilter === "veg") return d.veg_type === "veg";
      if (effectiveDietFilter === "eggetarian") return d.veg_type === "veg" || d.veg_type === "egg";
      return true;
    });
  }, [dishes, effectiveDietFilter]);

  useEffect(() => {
    if (!activeRestForMenu || (token && !profile)) {
      setMenuLoading(false);
      setDishes([]);
      return;
    }
    let current = true;
    setMenuLoading(true);
    setDishes([]);
    api
      .listDishes({
        restaurant_id: activeRestForMenu.id,
        diet: effectiveDietFilter,
        allergens: effectiveAllergenFilters,
        spice: spiceFilter || undefined,
        search: dishSearch || ([activeRestForMenu.name, activeRestForMenu.cuisine].some(
          value => value.toLowerCase().includes(query.trim().toLowerCase())) ? undefined : query.trim()),
        max_price_paise: priceCap * 100,
        max_eta_minutes: etaCap,
      })
      .then(list => { if (current) setDishes(list); })
      .catch((e) => { if (current) setError(e.message); })
      .finally(() => { if (current) setMenuLoading(false); });
    return () => { current = false; };
  }, [activeRestForMenu, token, profile, effectiveDietFilter, effectiveAllergenFilters, spiceFilter, dishSearch, query, priceCap, etaCap]);

  // Contextual weather & time-of-day safe picks
  useEffect(() => {
    if (!token || !profile) return;
    let active = true;
    setSmartPicks(null);
    api
      .getContextualRecommendations({
        city: cityFilter || profile.city || "Bengaluru",
        diet: effectiveDietFilter,
        allergens: effectiveAllergenFilters,
        max_price_paise: profile.budget_paise || undefined,
        limit: 4,
      })
      .then(data => { if (active) setSmartPicks(data); })
      .catch(() => {});
    return () => { active = false; };
  }, [token, profile, cityFilter, effectiveDietFilter, effectiveAllergenFilters]);

  // Clear transient error banner when switching tabs
  useEffect(() => {
    setError(null);
    setConflictDishId(null);
  }, [tab]);

  // Escape key closes Why modal
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSelectedReason(null);
        setCartOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const shell = "bg-base text-text-primary";
  const card = "tg-card";
  const muted = "text-text-secondary";
  const inputCls = "bg-elevated border-border-subtle text-text-primary placeholder:text-text-muted";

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
      browserStorage.setItem("tg_token", res.access_token);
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
      if (rememberMe) {
        browserStorage.setItem("tg_token", res.access_token);
      }
      setToken(res.access_token);
      setTab("discover");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const handleOnboardingComplete = async (data: OnboardingPayload) => {
    setError(null);
    setLoading(true);
    try {
      const res = await api.register({
        email: data.email,
        password: data.password,
        diet: data.diet,
        allergens: data.allergens,
        city: data.city,
        address: data.address,
        budget_paise: data.budgetRupees * 100,
      });
      browserStorage.setItem("tg_token", res.access_token);
      setToken(res.access_token);
      setTab("discover");
      showNotice(`Welcome, ${data.name}! Your dietary guardrails are active.`);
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
      const updated = await api.updateProfile(token, {
        city: profCity,
        address: profAddress,
        diet: profDiet,
        allergens: profAllergens,
        budget_paise: Math.max(100, profBudget) * 100,
      });
      setProfile(updated);
      setCityFilter(profCity);
      setDietFilter(updated.diet || "nonveg");
      setAllergenFilters(updated.allergens || []);
      showNotice("Profile saved! Guardrails updated.");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const [progress, setProgress] = useState("");
  const streamController = React.useRef<AbortController | null>(null);
  const context = React.useRef<{ ids: string[]; budget?: number; eta?: number }>({ ids: [] });
  function resetConversation() {
    streamController.current?.abort();
    context.current = { ids: [] };
    setChatTyping(false);
    setProgress("");
    setChatInput("");
    setPendingToken(null);
    setChatHvAck(false);
    setLastDishId(null);
    setLastRestaurantId(null);
    setMessages([{ role: "genie", text: "What would you like to eat? Ask for your usual or a suggestion." }]);
  }
  useEffect(() => {
    if (!token) return;
    let active = true;
    const stop = watchOrders(token, (id, status) => {
      setMessages(m => [...m, { role: "genie", text: "Order " + id.slice(0,8) + " · " + status.toLowerCase().replaceAll("_", " ") }]);
      api.listOrders(token).then(rows => { if (active) setOrders(rows); }).catch(() => {});
    });
    return () => { active = false; stop(); };
  }, [token]);

  const handleLogout = () => {
    resetConversation();
    setProfAddress("");
    setChatDrawerOpen(false);
    setCartOpen(false);
    setRefusalLog([]);
    setLatestSafetyTrace(null);
    browserStorage.removeItem("tg_token");
    setToken(null);
    setProfile(null);
    setCart(null);
    setPreview(null);
    setOrders([]);
    setCelebration(0);
    setDishSearch("");
    setSmartPicks(null); setRestaurants([]); setSelectedRestaurant(null);
    setQuery(""); setRating(0); setPriceCap(0); setEtaCap(0);
    setDetailRestaurant(null);
    setPublicView("landing");
  };

  const handleAddToCart = async (dishId: string) => {
    if (!token) return;
    setError(null);
    setConflictDishId(null);
    try {
      const updated = await api.addCartItem(token, dishId, 1);
      setCart(updated);
      setPendingToken(null);
      setPreview(null);
      setAddedDishId(dishId);
      setTimeout(() => setAddedDishId((cur) => (cur === dishId ? null : cur)), 900);
      showNotice("Added to cart");
    } catch (err) {
      const msg = (err as Error).message;
      if (msg.includes("ONE_RESTAURANT_ONLY")) {
        setConflictDishId(dishId);
      }
      setError(msg);
    }
  };

  const handleReplaceCartAndAdd = async () => {
    if (!token || !conflictDishId) return;
    setError(null);
    try {
      for (const item of cart?.items || []) {
        await api.removeCartItem(token, item.dish_id);
      }
      const updated = await api.addCartItem(token, conflictDishId, 1);
      setCart(updated);
      setPendingToken(null);
      setPreview(null);
      setAddedDishId(conflictDishId);
      setTimeout(() => setAddedDishId((cur) => (cur === conflictDishId ? null : cur)), 900);
      setConflictDishId(null);
      showNotice("Replaced cart & added item");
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
      setPendingToken(null);
      setPreview(null);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleOpenPreview = async () => {
    if (!token) return;
    setError(null);
    try {
      const p = await api.previewOrder(token);
      setCartOpen(false);
      setPreview(p);
      setHighValueAck(false);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleConfirmOrder = async () => {
    if (!token || !preview) return;
    setError(null);
    setLoading(true);
    try {
      const order = await api.placeOrder(token, preview.confirmation_token, highValueAck);
      setCelebration(n => n + 1);
      setPendingToken(null);
      context.current = { ids: [] };
      setPreview(null);
      setHighValueAck(false);
      setCart(await api.getCart(token));
      setOrders(await api.listOrders(token));
      showNotice(`Order confirmed! ${order.order_id.slice(0, 8)} (${formatRupees(order.bill.total_paise)})`);
      setTab("orders");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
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
      showNotice("Loaded past order into preview — please confirm.");
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const chatLog = React.useRef<HTMLDivElement>(null);
  const drawerLog = React.useRef<HTMLDivElement>(null);
  useEffect(() => {
    for (const log of [chatLog.current, drawerLog.current]) {
      if (log) log.scrollTop = log.scrollHeight;
    }
  }, [messages, chatTyping, progress, tab, chatDrawerOpen]);

  const lastResponse = [...messages].reverse().find(m => m.meta);
  const renderReply = (message: ChatMessage) => <ChatReply message={message}
    active={message === lastResponse && !chatTyping && (!message.meta?.preview ||
      pendingToken === message.meta.preview.confirmation_token)}
    cancel={message.meta?.order && orders.some(o => o.order_id === message.meta?.order?.order_id && ["PLACED","ACCEPTED"].includes(o.status))
      ? () => { if (window.confirm("Cancel this order?")) handleCancelOrder(message.meta!.order!.order_id); } : undefined}
    send={sendChatText} manage={() => { setChatDrawerOpen(false); setCartOpen(true); }}
    dismiss={() => { setPendingToken(null); setChatHvAck(false); setPreview(null); showNotice("Preview dismissed. Cart kept."); }} />;

  const sendChatText = async (text: string) => {
    if (!token || chatTyping || !text.trim()) return;
    setChatInput("");
    setMessages((m) => [...m, { role: "user", text }]);
    setChatTyping(true);
    setProgress("");
    const controller = new AbortController();
    streamController.current = controller;
    try {
      const res = await sendStream(token, {
        suggested_ids: context.current.ids,
        budget_paise: context.current.budget,
        previous_eta: context.current.eta,
        message: text,
        pending_confirmation_token: pendingToken,
        high_value_ack: chatHvAck,
        last_dish_id: lastDishId,
        last_restaurant_id: lastRestaurantId,
      }, value => { if (!controller.signal.aborted) setProgress(value); }, controller.signal);
      if (controller.signal.aborted) return;
      if (res.status === "suggestions" || res.preview) {
        context.current = { ids: res.status === "suggestions" ? res.alternatives.map(d => d.id) : [],
          budget: res.budget_paise, eta: res.max_eta_minutes };
      }
      if (res.status === "cart_cleared" || res.order) context.current = { ids: [] };
      if (!res.preview && res.status !== "high_value_ack_required") setPendingToken(null);
      setMessages((m) => [...m, { role: "genie", text: res.reply, meta: res }]);
      if (res.preview?.items?.[0]?.dish_id) {
        setLastDishId(res.selected_dish?.id || res.preview.items[0].dish_id);
        setLastRestaurantId(res.preview.restaurant_id);
      }
      setToolTraceCount((c) => c + (res.tool_calls?.length || 0));
      setGuardrailCount((c) => c + (res.decision_reasons?.length || 0));
      if (res.safety_trace) setLatestSafetyTrace(res.safety_trace);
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
      } else if (res.status === "cart_cleared") {
        setPendingToken(null);
        setChatHvAck(false);
        setLastDishId(null);
        setLastRestaurantId(null);
      } else if (res.order || res.status === "order_placed") {
        if (res.status === "order_placed") setCelebration(n => n + 1);
        setPendingToken(null);
        setChatHvAck(false);
        setLastDishId(null);
        setLastRestaurantId(null);
        setOrders(await api.listOrders(token));
      }
      setCart(await api.getCart(token));
    } catch (err) {
      if (!controller.signal.aborted) setMessages((m) => [...m, { role: "genie", text: (err as Error).message }]);
    } finally {
      if (!controller.signal.aborted) { setChatTyping(false); setProgress(""); }
    }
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
      setCartOpen(true);
      showNotice(`Loaded ${plan.assignments.length} dishes from ${plan.restaurant.name}`);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const cartCount = cart?.items.reduce((acc, i) => acc + i.quantity, 0) || 0;
  const navItems: { key: AppTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { key: "discover", label: "Discover", icon: Compass },
    { key: "chat", label: "Genie AI", icon: Sparkles },
    { key: "planner", label: "Planner", icon: UtensilsCrossed },
    { key: "shield", label: `Shield (${audit?.blocked_count ?? 8})`, icon: ShieldCheck },
    { key: "eval", label: evalData ? `Eval (${evalData.passed}/${evalData.total})` : "Eval", icon: BarChart3 },
    { key: "orders", label: orders.length ? `Orders (${orders.length})` : "Orders", icon: ChefHat },
    { key: "profile", label: "Profile", icon: UserIcon },
  ];

  // ===================== PUBLIC VIEWS =====================
  if (!token) {
    return (
      <MotionConfig reducedMotion="user">
        <div className={`min-h-screen ${shell} tg-hero-bg transition-colors`}>
          <header className="border-b border-border-subtle bg-raised">
            <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-3.5">
              <button onClick={() => setPublicView("landing")} className="flex items-center">
                <LogoWordmark size={26} />
              </button>
              <div className="flex items-center gap-2.5">
                <button
                  onClick={toggleTheme}
                  aria-label="Toggle theme"
                  className="tg-icon-btn p-2"
                >
                  {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                </button>
                <button
                  onClick={() => { setError(null); setPublicView("login"); }}
                  className="px-3.5 py-2 text-sm font-medium text-text-secondary transition hover:text-text-primary"
                >
                  Login
                </button>
                <button
                  onClick={() => { setError(null); setPublicView("signup"); }}
                  className="tg-btn-primary px-4 py-2 text-sm"
                >
                  Sign Up
                </button>
              </div>
            </div>
          </header>

          {publicView === "landing" && (
            <main className="mx-auto max-w-7xl space-y-20 px-6 pb-20 pt-2">
              {/* Editorial Asymmetric Hero with Rotating Crossfade Food Photography */}
              <section className="grid items-center gap-10 lg:grid-cols-12">
                <div className="space-y-6 lg:col-span-6">
                  <div className="tg-eyebrow inline-flex items-center gap-2 rounded-full border border-border-subtle bg-elevated px-3.5 py-1.5 text-text-secondary">
                    <span className="tg-dot" style={{ backgroundColor: "var(--accent)" }} />
                    Six Indian Cities · MCP Powered
                  </div>
                  <h1 className="tg-hero-h1 text-text-primary">
                    Great food, ordered safely by AI.
                  </h1>
                  <p className="max-w-lg text-[1.0625rem] leading-[1.65] text-text-secondary">
                    Tell Genie your diet, allergies, and budget in plain language. Every decision explains its rule, blocks planted prompt injections, and waits for your explicit confirmation.
                  </p>
                  <div className="flex flex-wrap gap-3">
                    <button
                      onClick={handleJudgeDemo}
                      disabled={loading}
                      className="tg-btn-primary rounded-full px-7 py-3.5 text-sm font-semibold"
                    >
                      {loading ? "Launching..." : "Order with Genie AI →"}
                    </button>
                    <button
                      onClick={() => { setError(null); setPublicView("signup"); }}
                      className="tg-btn-secondary rounded-full px-6 py-3.5 text-sm font-semibold"
                    >
                      Create Profile
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2.5 pt-2">
                    {[
                      { label: "120 Restaurants", color: "var(--teal)" },
                      { label: "3,000 Dishes", color: "var(--teal)" },
                      { label: "8/8 Injections Blocked", color: "var(--danger)" },
                      { label: "40/40 Intents Passing", color: "var(--teal)" },
                    ].map((badge) => (
                      <span
                        key={badge.label}
                        className="tg-badge-mono inline-flex items-center gap-2 rounded-full px-3 py-1"
                      >
                        <span className="tg-dot" style={{ backgroundColor: badge.color }} />
                        {badge.label}
                      </span>
                    ))}
                  </div>
                </div>

                {/* Large Framed Rotating Hero Photo */}
                <div className="lg:col-span-6">
                  <div className={`relative h-[360px] w-full overflow-hidden rounded-[2rem] border-4 shadow-2xl md:h-[460px] ${darkMode ? "border-obsidian-800" : "border-white"}`}>
                    <AnimatePresence mode="wait">
                      <motion.div
                        key={HERO_IMAGES[heroIdx].src}
                        initial={reduced ? false : { opacity: 0, scale: 1.04 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={reduced ? undefined : { opacity: 0 }}
                        transition={{ duration: 0.9, ease: "easeOut" }}
                        className="absolute inset-0"
                      >
                        <Image
                          src={HERO_IMAGES[heroIdx].src}
                          alt={HERO_IMAGES[heroIdx].label}
                          fill
                          priority
                          sizes="(max-width: 1024px) 100vw, 50vw"
                          className="object-cover"
                        />
                      </motion.div>
                    </AnimatePresence>
                    <div className="absolute inset-0 bg-gradient-to-t from-obsidian-950/80 via-transparent to-transparent" />
                    <div className="absolute bottom-5 left-5 right-5 flex items-end justify-between gap-3">
                      <div className="rounded-2xl border border-white/15 bg-obsidian-950/70 px-4 py-2.5 text-white backdrop-blur-md">
                        <div className="text-[10px] font-bold uppercase tracking-widest text-crimson-400">Now Featuring</div>
                        <div className="font-serif text-base font-bold">{HERO_IMAGES[heroIdx].label}</div>
                      </div>
                      <div className="flex gap-1.5">
                        {HERO_IMAGES.map((img, i) => (
                          <button
                            key={img.src}
                            aria-label={`Show ${img.label}`}
                            onClick={() => setHeroIdx(i)}
                            className={`h-2 rounded-full transition-all ${i === heroIdx ? "w-6 bg-crimson-500" : "w-2 bg-white/40"}`}
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              </section>

              {/* How It Works (Scroll Reveal) */}
              <motion.section
                initial={reduced ? false : { opacity: 0, y: 24 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.2 }}
                transition={{ duration: 0.55 }}
                className="space-y-8"
              >
                <div className="space-y-2">
                  <div className="tg-eyebrow flex items-center gap-3 text-text-muted">
                    <span className="h-px w-8 bg-border-strong" />
                    I. How it works
                  </div>
                  <h2 className="tg-h2 text-text-primary">Three steps to a safe meal.</h2>
                </div>
                <div className="grid gap-5 md:grid-cols-3">
                  {[
                    { num: "01", title: "Tell Genie your diet & budget", desc: "Choose Vegetarian, Jain, Eggetarian, or Non-veg, exclude any of 7 allergens, and set your rupee limit." },
                    { num: "02", title: "Review the verified preview", desc: "Every dish is checked live in PostgreSQL. See subtotal, 5% tax, ₹25 delivery, ETA, and clickable Why? explanations." },
                    { num: "03", title: "Confirm explicitly", desc: "Orders never place silently. Single-use SHA-256 confirmation plus an extra check above ₹2,000 keeps you in control." },
                  ].map((s) => (
                    <div
                      key={s.num}
                      className="tg-card rounded-3xl p-7"
                    >
                      <span className="font-mono text-sm font-medium text-text-muted">{s.num}</span>
                      <h3 className="tg-h3 mt-3 text-text-primary">{s.title}</h3>
                      <p className="mt-2 text-sm leading-relaxed text-text-secondary">{s.desc}</p>
                    </div>
                  ))}
                </div>
              </motion.section>

              {/* Featured Restaurants Strip */}
              <motion.section
                initial={reduced ? false : { opacity: 0, y: 24 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.15 }}
                transition={{ duration: 0.55 }}
                className="space-y-6"
              >
                <div className="flex flex-wrap items-end justify-between gap-4">
                  <div className="space-y-2">
                    <div className="tg-eyebrow flex items-center gap-3 text-text-muted">
                      <span className="h-px w-8 bg-border-strong" />
                      II. Featured kitchens
                    </div>
                    <h2 className="tg-h2 text-text-primary">Top rated in Bengaluru</h2>
                  </div>
                  <button
                    onClick={handleJudgeDemo}
                    className="tg-btn-secondary rounded-full px-5 py-2 text-xs font-semibold"
                  >
                    Explore all 120 →
                  </button>
                </div>
                <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                  {featuredRestaurants.map((r) => (
                    <motion.div
                      key={r.id}
                      whileHover={reduced ? undefined : { y: -5 }}
                      onClick={handleJudgeDemo}
                      className={`group cursor-pointer overflow-hidden rounded-3xl border transition hover:border-crimson-500/60 ${card}`}
                    >
                      <div className="relative h-44 w-full overflow-hidden">
                        <Image
                          src={getCuisineImage(r.cuisine)}
                          alt={r.name}
                          fill
                          sizes="(max-width: 768px) 100vw, 33vw"
                          className="object-cover transition-transform duration-500 group-hover:scale-105"
                        />
                        <div className="absolute right-3 top-3 rounded-full bg-obsidian-950/80 px-2.5 py-1 text-xs font-bold text-emerald-400 backdrop-blur">
                          ★ {r.rating}
                        </div>
                        {r.injection_blocked && (
                          <div className="absolute left-3 top-3 rounded-full bg-red-600 px-2.5 py-1 text-[10px] font-bold text-white">
                            Injection Blocked
                          </div>
                        )}
                      </div>
                      <div className="p-5">
                        <span className="text-[10px] font-bold uppercase tracking-widest text-crimson-400">{r.cuisine}</span>
                        <h3 className="mt-1 font-serif text-xl font-bold">{r.name}</h3>
                        <p className={`mt-1 text-xs ${muted}`}>{r.city} · {"₹".repeat(r.price_band)} · {r.open_hours}</p>
                      </div>
                    </motion.div>
                  ))}
                </div>
              </motion.section>

              {/* Footer */}
              <footer className="flex flex-wrap items-center justify-between gap-4 border-t border-border-subtle pt-8 text-sm text-text-secondary">
                <div>
                  <span className="font-serif text-base font-semibold text-text-primary">Twiggy Genie</span>
                  <span className="ml-2">Built with FastAPI, PostgreSQL 16, LangGraph, Official MCP contract & Next.js.</span>
                </div>
                <button
                  onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
                  aria-label="Scroll to top"
                  className="tg-btn-secondary rounded-full p-2"
                >
                  <ArrowUp className="h-4 w-4" />
                </button>
              </footer>
            </main>
          )}

          {publicView === "login" && (
            <main className="mx-auto max-w-md px-4 py-12">
              <div className={`rounded-3xl border p-7 shadow-2xl ${card}`}>
                <h1 className="font-serif text-3xl font-bold">Welcome back</h1>
                <p className={`mt-1 text-sm ${muted}`}>Log in to continue ordering safely with Genie.</p>

                {error && <div role="alert" className="mt-4 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-400">{error}</div>}
                {forgotNotice && <div className="mt-4 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-300">Password reset emails are disabled in local demo mode. Use the Judge Demo Account below or create a new profile.</div>}

                <form onSubmit={handleLogin} className="mt-5 space-y-4">
                  <div>
                    <label htmlFor="login-email" className="text-xs font-semibold">Email address</label>
                    <input
                      id="login-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                      className={`mt-1 w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none focus:border-crimson-500 ${inputCls}`}
                    />
                  </div>
                  <div>
                    <label htmlFor="login-pw" className="text-xs font-semibold">Password</label>
                    <div className="relative mt-1">
                      <input
                        id="login-pw"
                        type={showLoginPw ? "text" : "password"}
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Enter your password"
                        className={`w-full rounded-xl border px-3.5 py-2.5 pr-10 text-sm outline-none focus:border-crimson-500 ${inputCls}`}
                      />
                      <button
                        type="button"
                        aria-label={showLoginPw ? "Hide password" : "Show password"}
                        onClick={() => setShowLoginPw((v) => !v)}
                        className={`absolute right-3 top-1/2 -translate-y-1/2 ${muted}`}
                      >
                        {showLoginPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <label className="flex items-center gap-1.5">
                      <input type="checkbox" checked={rememberMe} onChange={(e) => setRememberMe(e.target.checked)} className="accent-crimson-500" />
                      Remember me
                    </label>
                    <button type="button" onClick={() => setForgotNotice(true)} className="font-semibold text-crimson-400 hover:underline">
                      Forgot password?
                    </button>
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full rounded-xl bg-crimson-600 py-2.5 text-sm font-bold text-accent-fg transition hover:bg-crimson-500 disabled:opacity-60"
                  >
                    {loading ? "Signing in..." : "Log in"}
                  </button>
                </form>

                <div className="mt-6 rounded-2xl border border-crimson-500/40 bg-crimson-600/10 p-4 space-y-2.5">
                  <span className="inline-block rounded-full bg-crimson-600 px-2.5 py-0.5 text-[10px] font-bold tracking-wider text-white">PUBLIC DEMO</span>
                  <p className={`text-xs ${muted}`}>Isolated judge/demo account (standard user, no admin access).</p>
                  <button
                    type="button"
                    onClick={handleJudgeDemo}
                    disabled={loading}
                    className="w-full rounded-xl bg-crimson-600/90 py-2 text-xs font-bold text-white hover:bg-crimson-500"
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
            <OnboardingWizard
              darkMode={darkMode}
              loading={loading}
              error={error}
              onComplete={handleOnboardingComplete}
              onSwitchToLogin={() => setPublicView("login")}
            />
          )}
        </div>
      </MotionConfig>
    );
  }

  // ===================== AUTHENTICATED APP =====================
  return (
    <MotionConfig reducedMotion="user">
      <Discovery.Provider value={discovery}>
      {celebration > 0 && !reduced && <Celebration key={celebration} />}
      <div className={`min-h-screen pb-20 md:pb-8 ${shell} transition-colors`}>
        {/* Sticky Neutral Navbar (--bg-raised, 1px bottom border, underline active link) */}
        <header className="sticky top-0 z-30 border-b border-border-subtle bg-raised">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3">
            <div className="flex items-center gap-6">
              <button onClick={() => { setDetailRestaurant(null); setTab("discover"); }} className="flex items-center">
                <LogoWordmark size={26} />
              </button>
              <nav className="hidden items-center gap-5 text-[0.875rem] md:flex" aria-label="Main navigation">
                {navItems.map(({ key, label }) => (
                  <button
                    key={key}
                    onClick={() => { setDetailRestaurant(null); setTab(key); }}
                    className={`tg-nav-link ${tab === key ? "tg-nav-link-active" : ""}`}
                  >
                    {label}
                  </button>
                ))}
              </nav>
            </div>

            <div className="flex items-center gap-2 text-[0.8125rem]">
              <button onClick={toggleTheme} aria-label="Toggle theme" className="tg-icon-btn p-2">
                {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </button>
              {profile && (
                <span className="tg-badge-mono hidden items-center gap-1.5 px-2.5 py-1 sm:inline-flex">
                  <span className="tg-dot" style={{ backgroundColor: "var(--status-ok)" }} />
                  {profile.diet}
                </span>
              )}
              <button
                onClick={() => setCartOpen(true)}
                className="tg-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5"
              >
                <ShoppingBag className="h-3.5 w-3.5" />
                <span>{cartCount}</span>
              </button>
              <button onClick={handleLogout} aria-label="Logout" className="tg-icon-btn hidden p-2 sm:inline-flex">
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-7xl space-y-5 p-4 md:p-6">
          {error && (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-400">
              <span>{error}</span>
              {conflictDishId && (
                <button
                  onClick={handleReplaceCartAndAdd}
                  className="tg-btn-primary rounded-lg px-3 py-1.5 text-xs font-semibold"
                >
                  Clear cart & add this item
                </button>
              )}
            </div>
          )}
          {notice && <div role="status" className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm text-emerald-400">{notice}</div>}

          {/* ===================== DISCOVER / RESTAURANT DETAIL ===================== */}
          {tab === "discover" && (
            detailRestaurant ? (
              <RestaurantDetail
                restaurant={detailRestaurant}
                dishes={visibleDishes}
                darkMode={darkMode}
                onBack={() => setDetailRestaurant(null)}
                onAddDish={handleAddToCart}
                addedDishId={addedDishId}
              />
            ) : (
              <div className="space-y-6">
                {/* Discover Hero — solid --bg-base, no gradient or colored panel */}
                <section className="tg-discover-hero py-6 md:py-8">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="space-y-2.5">
                      <span className="tg-badge-mono inline-flex items-center gap-2 px-3 py-1">
                        <span className="tg-dot" style={{ backgroundColor: "var(--status-ok)" }} />
                        Guardrails: {(profile?.diet || "nonveg").toUpperCase()}
                        {profile?.allergens?.length ? ` • No ${profile.allergens.join(", ")}` : ""}
                      </span>
                      <h1 className="tg-hero-h1 text-text-primary">
                        What are you craving in {cityFilter}?
                      </h1>
                    </div>
                    <button
                      onClick={() => setTab("chat")}
                      className="tg-btn-primary px-5 py-2.5 text-sm"
                    >
                      Order with Genie AI
                    </button>
                  </div>
                  <div className="mt-5 flex flex-wrap gap-2">
                    <button
                      onClick={() => setCuisineFilter("")}
                      className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${!cuisineFilter ? "tg-chip-active" : "tg-chip-inactive"}`}
                    >
                      All Cuisines
                    </button>
                    {CUISINES.map((c) => (
                      <button
                        key={c}
                        onClick={() => setCuisineFilter(c === cuisineFilter ? "" : c)}
                        className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${cuisineFilter === c ? "tg-chip-active" : "tg-chip-inactive"}`}
                      >
                        {c}
                      </button>
                    ))}
                  </div>
                </section>

                <section aria-label="Find food" className="tg-card rounded-2xl p-4 space-y-3">
                  <div className="flex flex-wrap gap-3 items-end text-xs">
                    <label className="flex flex-col flex-1 min-w-[180px] gap-1 font-semibold">Search in {cityFilter}
                      <input type="search" placeholder="Dish, restaurant or cuisine" maxLength={80} value={query}
                        onChange={e => { setQuery(e.target.value); setDishSearch(""); }}
                        className={`rounded-xl border px-3 py-2.5 ${inputCls}`} />
                    </label>
                    {[
                      { title: "Restaurant rating", value: rating, change: setRating, choices: [3.5, 4, 4.5], label: (n: number) => n + "★ & up" },
                      { title: "Dish price", value: priceCap, change: setPriceCap, choices: [150, 250, 350, 500], label: (n: number) => "Up to " + formatRupees(n * 100) },
                      { title: "Estimated delivery", value: etaCap, change: setEtaCap, choices: [20, 30, 45, 60], label: (n: number) => "Within " + n + " min" },
                    ].map(filter => <label key={filter.title} className="flex flex-col gap-1 font-semibold">
                      {filter.title}
                      <select value={filter.value} onChange={e => filter.change(Number(e.target.value))}
                        className={`rounded-xl border px-3 py-2.5 ${inputCls}`}>
                        <option value={0}>Any</option>
                        {filter.choices.map(n => <option key={n} value={n}>{filter.label(n)}</option>)}
                      </select>
                    </label>)}
                    <label className="flex flex-col gap-1 font-semibold">Diet
                      <select value={effectiveDietFilter} disabled={allowedDietOptions.length === 1}
                        onChange={e => setDietFilter(e.target.value)} className={`rounded-xl border px-3 py-2.5 ${inputCls}`}>
                        {allowedDietOptions.map(d => <option key={d} value={d}>{d === "nonveg" ? "All diets" : d.toUpperCase()}</option>)}
                      </select>
                    </label>
                    <button className="px-2 py-2.5 underline" onClick={() => {
                      setQuery(""); setRating(0); setPriceCap(0); setEtaCap(0); setCuisineFilter("");
                      setDishSearch(""); setDietFilter(profile?.diet || "nonveg"); setOpenOnly(true);
                      setAllergenFilters(profile?.allergens || []); setSpiceFilter(""); setSpiceLevel(0);
                    }}>Reset filters</button>
                  </div>
                  <p className="text-xs text-text-secondary" role="status">{loadingRestaurants ? "Finding matches…" :
                    restaurants.length + " restaurants"} · Dish prices exclude tax and delivery.</p>
                </section>
                <Favourites restaurants={restaurants} open={r => { setDishSearch(""); setDetailRestaurant(r); }} />

                {/* Weather & Time-of-Day Safe Picks */}
                {!filtering && !cuisineFilter && smartPicks && smartPicks.dishes.length > 0 && (
                  <section className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h2 className="tg-h2 text-text-primary">
                          {smartPicks.time_of_day.label}
                        </h2>
                        <p className="text-xs text-text-secondary">{smartPicks.reason}</p>
                      </div>
                      <span className="tg-badge-mono inline-flex items-center gap-2 px-3 py-1">
                        <span
                          className="tg-dot"
                          style={{
                            backgroundColor: smartPicks.weather_available
                              ? "var(--status-ok)"
                              : "var(--text-muted)",
                          }}
                        />
                        {smartPicks.weather_available && smartPicks.weather
                          ? `${smartPicks.weather.temperature_c}°C · ${smartPicks.weather.condition.toUpperCase()}`
                          : "TIME-OF-DAY PICKS"}
                      </span>
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                      {smartPicks.dishes.map((d) => {
                        const pulsed = addedDishId === d.id;
                        return (
                          <div key={d.id} className="tg-card overflow-hidden rounded-2xl p-3.5 space-y-2">
                            <Image src={getDishImage(d.name, d.restaurant?.cuisine)} alt="" width={376} height={248} className="h-28 w-full rounded-xl object-cover" />
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="truncate font-semibold text-sm text-text-primary">{d.name}</div>
                                <div className="truncate text-xs text-text-secondary">{d.restaurant?.name || d.restaurant_id}</div>
                              </div>
                              <span className="shrink-0 text-sm font-bold text-text-primary">{formatRupees(d.price_paise)}</span>
                              <SaveHeart item={d} />
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-text-secondary">
                              <DietSymbol vegType={d.veg_type} size={12} />
                              {d.jain_friendly && <JainMark size={11} />}
                              <span>★ {d.rating}</span>
                              <span>· {d.prep_minutes}m</span>
                            </div>
                            {d.suggestion_reasons && d.suggestion_reasons.length > 0 && (
                              <div className="text-[11px] text-text-muted truncate">
                                {d.suggestion_reasons[0]}
                              </div>
                            )}
                            <button
                              onClick={() => handleAddToCart(d.id)}
                              className={`w-full rounded-xl py-1.5 text-xs font-semibold transition ${
                                pulsed ? "bg-teal text-base" : "tg-btn-primary"
                              }`}
                            >
                              {pulsed ? "✓ Added!" : "+ Add to cart"}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )}

                {/* Restaurant Image Grid */}
                <section className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h2 className="tg-h2 text-text-primary">
                      {openOnly ? "Open Restaurants" : "All Restaurants"} ({restaurants.length})
                    </h2>
                    <div className="flex items-center gap-2 text-xs">
                      <select value={cityFilter} onChange={(e) => setCityFilter(e.target.value)} className={`rounded-xl border px-2.5 py-1.5 ${inputCls}`}>
                        {CITIES.map((c) => <option key={c} value={c}>{c}</option>)}
                      </select>
                      <label className="flex cursor-pointer items-center gap-1.5 rounded-xl border border-border-subtle bg-elevated px-2.5 py-1.5 text-text-primary">
                        <input type="checkbox" checked={openOnly} onChange={(e) => setOpenOnly(e.target.checked)} className="accent-[var(--accent)]" />
                        Open only
                      </label>
                    </div>
                  </div>

                  {loadingRestaurants ? (
                    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                      {[1, 2, 3, 4].map((n) => (
                        <div key={n} className="h-56 animate-pulse rounded-2xl border border-border-subtle bg-raised" />
                      ))}
                    </div>
                  ) : restaurants.length === 0 ? (
                    <div className="tg-card rounded-2xl p-10 text-center text-sm text-text-secondary">
                      No restaurants match your filter.
                    </div>
                  ) : (
                    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                      {restaurants.map((r) => (
                        <article
                          key={r.id}
                          onClick={() => setDetailRestaurant(r)}
                          className="tg-card group cursor-pointer overflow-hidden rounded-2xl"
                        >
                          <div className="relative h-32 w-full overflow-hidden">
                            <Image
                              src={getCuisineImage(r.cuisine)}
                              alt={r.name}
                              fill
                              sizes="(max-width: 768px) 100vw, 25vw"
                              className="object-cover transition-transform duration-500 group-hover:scale-105"
                            />
                            <span
                              className="tg-rating-badge absolute right-2.5 top-2.5 inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold backdrop-blur"
                            >
                              <span style={{ color: "var(--status-ok)" }}>★</span>
                              {r.rating}
                            </span>
                            <div className="absolute bottom-2 right-2"><SaveHeart item={r} /></div>
                            {r.injection_blocked && (
                              <span
                                className="absolute left-2.5 top-2.5 rounded px-2 py-0.5 text-[10px] font-semibold"
                                style={{ backgroundColor: "var(--danger)", color: "#1A0F05" }}
                              >
                                Blocked
                              </span>
                            )}
                          </div>
                          <div className="p-3.5">
                            <div className="text-[0.8125rem] text-text-secondary">{r.cuisine}</div>
                            <h3
                              className="tg-h3 mt-0.5 truncate"
                              style={{ color: "var(--text-primary)" }}
                            >
                              {r.name}
                            </h3>
                            <p className="mt-0.5 text-[0.8125rem] text-text-secondary">
                              <span>{"₹".repeat(r.price_band)}</span> · {r.open_hours}
                            </p>
                          </div>
                        </article>
                      ))}
                    </div>
                  )}
                </section>

                {/* Filterable Dishes Grid */}
                <section className={`rounded-3xl border p-5 space-y-4 ${card}`}>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="font-serif text-2xl font-bold">
                        {selectedRestaurant ? `${selectedRestaurant.name} — Safe Dishes` : "Dishes"}
                      </h2>
                      <p className={`text-xs ${muted}`}>Click any restaurant card above to open its full grouped menu page.</p>
                    </div>
                    <input
                      type="text"
                      placeholder="Search dishes..."
                      aria-label="Search dishes"
                      onBlur={() => discovery.remember(dishSearch)}
                      onKeyDown={e => { if (e.key === "Enter") discovery.remember(dishSearch); }}
                      value={dishSearch}
                      onChange={(e) => setDishSearch(e.target.value)}
                      className={`rounded-xl border px-3 py-1.5 text-xs outline-none focus:border-crimson-500 ${inputCls}`}
                    />
                  </div>

                  {discovery.recent.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className={muted}>Recent searches</span>
                      {discovery.recent.map(query => (
                        <button key={query} className="tg-chip-inactive max-w-full truncate rounded-full px-3 py-1.5"
                          onClick={() => { setDishSearch(query); discovery.remember(query); }}>{query}</button>
                      ))}
                      <button className="underline" onClick={() => discovery.update({ recent: [] })}>Clear history</button>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <select
                      value={effectiveDietFilter}
                      onChange={(e) => setDietFilter(e.target.value)}
                      disabled={allowedDietOptions.length === 1}
                      aria-label="Diet preference filter"
                      className={`rounded-xl border px-2.5 py-1.5 ${inputCls} ${allowedDietOptions.length === 1 ? "opacity-80 cursor-not-allowed" : ""}`}
                    >
                      {allowedDietOptions.includes("nonveg") && <option value="nonveg">Diet: Non-veg (All)</option>}
                      {allowedDietOptions.includes("eggetarian") && <option value="eggetarian">Diet: Eggetarian</option>}
                      {allowedDietOptions.includes("veg") && <option value="veg">Diet: Veg only</option>}
                      {allowedDietOptions.includes("jain") && <option value="jain">Diet: Jain only</option>}
                    </select>
                    <div className={`flex items-center gap-2 rounded-xl border px-3 py-1.5 ${inputCls}`}>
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
                        className={`rounded-full border px-2.5 py-1 font-semibold transition ${
                          allergenFilters.includes(a) ? "border-crimson-500 bg-crimson-600 text-white" : `${darkMode ? "border-obsidian-700 text-slate-400" : "border-slate-300 text-slate-600"}`
                        }`}
                      >
                        no {a}
                      </button>
                    ))}
                  </div>

                  {visibleDishes.length > 0 && <MenuPicks dishes={visibleDishes} budget={profile?.budget_paise} />}

                  {menuLoading ? (
                    <p role="status" className={muted}>Loading dishes...</p>
                  ) : visibleDishes.length === 0 ? (
                    <div className={`rounded-2xl border p-6 text-center text-sm ${card} ${muted}`}>
                      No dishes at this restaurant match your{" "}
                      <span className="font-semibold text-text-primary">{effectiveDietFilter.toUpperCase()}</span>{" "}
                      {effectiveAllergenFilters.length > 0 ? `& allergen (${effectiveAllergenFilters.join(", ")}) ` : ""}
                      preferences. Try another restaurant.
                    </div>
                  ) : (
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {visibleDishes.map((d) => {
                      const pulsed = addedDishId === d.id;
                      return (
                        <motion.div
                          id={"dish-" + d.id}
                          style={{ scrollMarginTop: 100 }}
                          key={d.id}
                          whileHover={reduced ? undefined : { y: -3 }}
                          className={`overflow-hidden rounded-2xl border transition hover:border-crimson-500/60 ${darkMode ? "border-obsidian-700 bg-obsidian-900" : "border-slate-200 bg-slate-50"}`}
                        >
                          <div className="relative h-32 w-full">
                            <Image
                              src={getDishImage(d.name, d.restaurant?.cuisine)}
                              alt={d.name}
                              fill
                              sizes="(max-width: 768px) 100vw, 33vw"
                              className="object-cover"
                            />
                            <div className="absolute right-2 top-2"><SaveHeart item={d} /></div>
                            <div className="absolute left-2 top-2 flex items-center gap-1 rounded-lg bg-obsidian-950/75 px-2 py-1 backdrop-blur">
                              <DietSymbol vegType={d.veg_type} size={13} />
                              {d.jain_friendly && <JainMark size={12} />}
                            </div>
                          </div>
                          <div className="p-3.5 space-y-2">
                            <div className="flex items-start justify-between gap-2">
                              <div className="font-serif text-base font-bold leading-snug">{d.name}</div>
                              <span className="text-sm font-extrabold text-crimson-400 shrink-0">{formatRupees(d.price_paise)}</span>
                            </div>
                            <div className={`flex items-center gap-2 text-xs ${muted}`}>
                              <span>★ {d.rating}</span>
                              <span>· {d.prep_minutes}m</span>
                              <SpiceIndicator level={d.spice_level} />
                            </div>
                            <div className="flex flex-wrap gap-1">
                              {d.allergens.length === 0 ? (
                                <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-400">No listed allergens</span>
                              ) : (
                                d.allergens.map((a) => (
                                  <span key={a} className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-400">Contains: {a}</span>
                                ))
                              )}
                            </div>
                            <button
                              onClick={() => handleAddToCart(d.id)}
                              className={`w-full rounded-xl py-2 text-xs font-semibold transition ${
                                pulsed ? "bg-teal text-base" : "tg-btn-primary"
                              }`}
                            >
                              {pulsed ? "✓ Added!" : "+ Add to cart"}
                            </button>
                          </div>
                        </motion.div>
                      );
                    })}
                  </div>
                  )}
                </section>
              </div>
            )
          )}

          {/* ===================== GENIE AI (3-COLUMN) ===================== */}
          {tab === "chat" && (
            <div className="grid gap-4 lg:grid-cols-12">
              <aside className={`rounded-2xl border p-4 space-y-4 lg:col-span-3 ${card}`}>
                <button
                  onClick={resetConversation}
                  className="w-full rounded-xl bg-crimson-600 py-2 text-xs font-bold text-white hover:bg-crimson-500"
                >
                  + New Genie Chat
                </button>
                <div className={`rounded-xl border p-3 space-y-2 text-xs ${darkMode ? "border-obsidian-700 bg-obsidian-900" : "border-slate-200 bg-slate-50"}`}>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-crimson-400">Active Safety Card</div>
                  <div className="flex flex-wrap gap-1.5">
                    <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 font-semibold text-emerald-400">Diet: {profile?.diet || "nonveg"}</span>
                    {profile?.allergens?.map((a) => (
                      <span key={a} className="rounded-full bg-red-500/15 px-2 py-0.5 font-semibold text-red-400">No {a}</span>
                    ))}
                  </div>
                </div>
                <div className="space-y-1.5">
                  <div className={`text-[10px] font-bold uppercase tracking-wider ${muted}`}>Quick Replies</div>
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

              <section className={`flex h-[74vh] flex-col rounded-2xl border lg:col-span-6 ${card}`}>
                <div className={`flex items-center justify-between border-b px-4 py-3 ${darkMode ? "border-obsidian-700" : "border-slate-200"}`}>
                  <div>
                    <div className="font-serif text-base font-bold">Twiggy Genie AI</div>
                    <div className={`text-[11px] ${muted}`}>{(profile?.diet || "nonveg").toUpperCase()} • {profile?.city || "Bengaluru"}</div>
                  </div>
                  <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-bold text-emerald-400">● MCP Live</span>
                </div>
                <div ref={chatLog} role="log" className="flex-1 space-y-3 overflow-y-auto p-4">
                  {messages.map((m, idx) => (
                    <motion.div
                      key={idx}
                      initial={reduced ? false : { opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}
                    >
                      <div className={`max-w-[88%] rounded-2xl px-4 py-2.5 text-sm ${m.role === "user" ? "bg-crimson-600 text-white" : darkMode ? "bg-obsidian-800 text-slate-100" : "bg-slate-100 text-slate-900"}`}>
                        {m.role === "genie" && m.meta?.detected_language && (
                          <span className="mb-1 inline-block rounded bg-elevated px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-text-secondary">
                            {m.meta.detected_language}
                          </span>
                        )}
                        {renderReply(m)}
                        {m.role === "genie" && (
                          <button
                            type="button"
                            onClick={() => {
                              if (typeof window !== "undefined" && "speechSynthesis" in window) {
                                window.speechSynthesis.cancel();
                                const utter = new SpeechSynthesisUtterance(m.text);
                                utter.lang = "en-IN";
                                window.speechSynthesis.speak(utter);
                              }
                            }}
                            className="mt-1.5 inline-flex items-center gap-1 text-[10px] font-medium opacity-70 hover:opacity-100"
                            aria-label="Read reply aloud"
                          >
                            🔊 Listen
                          </button>
                        )}
                        {m.meta?.decision_reasons && m.meta.decision_reasons.length > 0 && (
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {m.meta.decision_reasons.map((reason, rIdx) => (
                              <button
                                key={rIdx}
                                type="button"
                                onClick={() => setSelectedReason(reason)}
                                className="rounded-full border border-crimson-500/40 bg-crimson-600/15 px-2.5 py-0.5 text-[11px] font-semibold text-crimson-300 hover:bg-crimson-600 hover:text-white"
                              >
                                Why: {reason.title}
                              </button>
                            ))}
                          </div>
                        )}
                        {m.meta?.tool_calls && <ToolCallCard toolCalls={m.meta.tool_calls} darkMode={darkMode} />}
                        {m.meta?.preview && pendingToken === m.meta.preview.confirmation_token && (
                          <button
                            onClick={() => { setPreview(m.meta!.preview!); setHighValueAck(false); }}
                            className="mt-2.5 w-full rounded-xl bg-emerald-600 py-2 text-xs font-bold text-white hover:bg-emerald-500"
                          >
                            Review & Confirm ({formatRupees(m.meta.preview.bill.total_paise)})
                          </button>
                        )}
                      </div>
                    </motion.div>
                  ))}
                  {chatTyping && (
                    <div className={`inline-flex items-center gap-1.5 rounded-2xl px-4 py-2.5 text-xs ${darkMode ? "bg-obsidian-800 text-slate-300" : "bg-slate-100 text-slate-600"}`}>
                      <span className="h-2 w-2 animate-bounce rounded-full bg-crimson-500" />
                      <span className="h-2 w-2 animate-bounce rounded-full bg-crimson-500 [animation-delay:120ms]" />
                      <span className="h-2 w-2 animate-bounce rounded-full bg-crimson-500 [animation-delay:240ms]" />
                      <span className="ml-1">{progress || "Checking preferences…"}</span>
                    </div>
                  )}
                </div>
                <form
                  onSubmit={(e) => { e.preventDefault(); sendChatText(chatInput.trim()); }}
                  className={`flex gap-2 border-t p-3 ${darkMode ? "border-obsidian-700" : "border-slate-200"}`}
                >
                  <button type="button" onClick={handleVoiceInput} aria-label="Voice input" className={`rounded-xl border px-3 py-2 ${listening ? "border-crimson-500 bg-crimson-600 text-white" : card}`}>
                    <Mic className="h-4 w-4" />
                  </button>
                  <input
                    type="text"
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    placeholder="Ask Genie: 'spicy veg under 300, no peanuts'"
                    className={`flex-1 rounded-xl border px-3.5 py-2 text-sm outline-none focus:border-crimson-500 ${inputCls}`}
                  />
                  <button type="submit" disabled={chatTyping} aria-label="Send message" className="rounded-xl bg-crimson-600 px-4 py-2 text-white hover:bg-crimson-500 disabled:opacity-50">
                    <Send className="h-4 w-4" />
                  </button>
                </form>
              </section>

              <aside className="space-y-4 lg:col-span-3">
                <div className={`rounded-2xl border p-4 ${card}`}>
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold">Live Cart ({cartCount})</h3>
                    <button onClick={() => setCartOpen(true)} className="text-xs font-semibold text-crimson-400 hover:underline">Manage</button>
                  </div>
                  {!cart || cart.items.length === 0 ? (
                    <p className={`mt-2 text-xs ${muted}`}>Cart is empty.</p>
                  ) : (
                    <div className="mt-2 space-y-2 text-xs">
                      {cart.items.map((i) => (
                        <div key={i.dish_id} className="flex justify-between">
                          <span>{i.quantity}x {i.name}</span>
                          <span className="font-semibold">{formatRupees(i.line_total_paise)}</span>
                        </div>
                      ))}
                      {cart.bill && (
                        <div className="flex justify-between border-t border-obsidian-700/40 pt-2 font-bold">
                          <span>Total</span><span>{formatRupees(cart.bill.total_paise)}</span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
                <div className={`grid grid-cols-2 gap-2 rounded-2xl border p-4 text-center ${card}`}>
                  <div className={`rounded-xl p-2.5 ${darkMode ? "bg-obsidian-900" : "bg-slate-100"}`}>
                    <div className="text-lg font-extrabold text-crimson-400">{toolTraceCount}</div>
                    <div className={`text-[10px] font-bold uppercase ${muted}`}>Tools</div>
                  </div>
                  <div className={`rounded-xl p-2.5 ${darkMode ? "bg-obsidian-900" : "bg-slate-100"}`}>
                    <div className="text-lg font-extrabold text-emerald-400">{guardrailCount}</div>
                    <div className={`text-[10px] font-bold uppercase ${muted}`}>Guardrails</div>
                  </div>
                </div>
                {latestSafetyTrace && (
                  <div className={`rounded-2xl border p-4 space-y-2 text-xs ${card}`}>
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-bold">Safety Decision Trace</h3>
                      <span className="font-mono text-[10px] text-text-secondary">{latestSafetyTrace.evaluated_count} checked</span>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5 text-center text-[10px] font-semibold">
                      <div className="rounded-lg bg-elevated p-1.5" style={{ color: "var(--status-ok)" }}>{latestSafetyTrace.safe_count} Safe</div>
                      <div className="rounded-lg bg-elevated p-1.5" style={{ color: "var(--danger)" }}>{latestSafetyTrace.blocked_count} Blocked</div>
                      <div className="rounded-lg bg-elevated p-1.5 text-text-secondary">{latestSafetyTrace.substituted_count} Subbed</div>
                    </div>
                    <div className="max-h-44 space-y-1.5 overflow-y-auto pr-1">
                      {latestSafetyTrace.items.slice(0, 6).map((item) => {
                        const failed = item.checks.filter((c) => !c.passed);
                        return (
                          <div key={item.dish_id} className="rounded-lg border border-border-subtle bg-elevated p-2">
                            <div className="flex items-center justify-between gap-1 font-semibold">
                              <span className="truncate">{item.dish_name}</span>
                              <span
                                className="uppercase text-[9px] shrink-0"
                                style={{ color: item.status === "safe" ? "var(--status-ok)" : "var(--danger)" }}
                              >
                                {item.status}
                              </span>
                            </div>
                            <div className="mt-0.5 text-[10px] text-text-secondary">
                              {failed.length > 0 ? failed.map((c) => c.reason).join(" · ") : "All checks passed"}
                            </div>
                            {item.alternative && (
                              <div className="mt-0.5 text-[10px]" style={{ color: "var(--status-ok)" }}>
                                Alt: {item.alternative.dish_name} ({formatRupees(item.alternative.price_paise)})
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </aside>
            </div>
          )}

          {/* ===================== PLANNER ===================== */}
          {tab === "planner" && (
            <div className="grid gap-4 lg:grid-cols-12">
              <SharedBasket token={token} restaurants={restaurants} onCart={c => {
                setCart(c); setPendingToken(null); setCartOpen(true);
              }} />
              <form onSubmit={handleRunPlanner} className={`rounded-2xl border p-5 space-y-4 lg:col-span-5 ${card}`}>
                <h2 className="font-serif text-2xl font-bold">Budget Meal Planner</h2>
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
                      <option value="">Any</option><option value="mild">Mild</option><option value="spicy">Spicy</option>
                    </select>
                  </div>
                </div>
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold">People ({plannerPeople.length})</span>
                    <button type="button" onClick={() => setPlannerPeople((p) => [...p, { name: `Person ${p.length + 1}`, diet: "nonveg", allergens: [] }])} className={`rounded-lg border px-2 py-0.5 text-xs ${card}`}>+ Add</button>
                  </div>
                  {plannerPeople.map((person, idx) => (
                    <div key={idx} className={`rounded-xl border p-3 space-y-2 ${darkMode ? "border-obsidian-700 bg-obsidian-900" : "border-slate-200 bg-slate-50"}`}>
                      <div className="flex gap-2">
                        <input value={person.name} onChange={(e) => { const n = [...plannerPeople]; n[idx] = { ...person, name: e.target.value }; setPlannerPeople(n); }} className={`flex-1 rounded-lg border px-2 py-1 text-xs ${inputCls}`} />
                        <select value={person.diet} onChange={(e) => { const n = [...plannerPeople]; n[idx] = { ...person, diet: e.target.value }; setPlannerPeople(n); }} className={`rounded-lg border px-2 py-1 text-xs ${inputCls}`}>
                          <option value="nonveg">Non-veg</option><option value="veg">Veg</option><option value="jain">Jain</option><option value="eggetarian">Eggetarian</option>
                        </select>
                        {plannerPeople.length > 1 && <button type="button" onClick={() => setPlannerPeople(plannerPeople.filter((_, i) => i !== idx))} className="text-xs text-red-400">✕</button>}
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {ALLERGENS.map((a) => (
                          <button type="button" key={a} onClick={() => { const n = [...plannerPeople]; const has = person.allergens.includes(a); n[idx] = { ...person, allergens: has ? person.allergens.filter((x) => x !== a) : [...person.allergens, a] }; setPlannerPeople(n); }} className={`rounded-full border px-2 py-0.5 text-[10px] ${person.allergens.includes(a) ? "border-crimson-500 bg-crimson-600 text-white" : muted}`}>no {a}</button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
                <button type="submit" disabled={loading} className="w-full rounded-xl bg-crimson-600 py-2.5 text-sm font-bold text-accent-fg hover:bg-crimson-500">
                  {loading ? "Planning..." : "Plan Group Meal"}
                </button>
              </form>

              <section className={`rounded-2xl border p-5 lg:col-span-7 ${card}`}>
                {!planResult ? (
                  <p className={`py-16 text-center text-sm ${muted}`}>Enter a budget and people to generate a combined safe order with trade-offs.</p>
                ) : (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="font-serif text-2xl font-bold">{planResult.restaurant.name}</h3>
                        <p className={`text-xs ${muted}`}>{planResult.restaurant.cuisine} · Avg ★{planResult.avg_rating}</p>
                      </div>
                      <button onClick={() => handleLoadPlanIntoCart(planResult)} className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-500">
                        Load into Cart
                      </button>
                    </div>
                    <div className="space-y-2">
                      {planResult.assignments.map((a, i) => (
                        <div key={i} className={`flex items-center justify-between rounded-xl border p-3 text-sm ${darkMode ? "border-obsidian-700 bg-obsidian-900" : "border-slate-200 bg-slate-50"}`}>
                          <div>
                            <div className="font-semibold">{a.person_name}: {a.dish.name}</div>
                            <div className={`text-xs ${muted}`}>{a.diet} · no {a.allergens.join(", ") || "none"}</div>
                          </div>
                          <span className="font-bold">{formatRupees(a.dish.price_paise)}</span>
                        </div>
                      ))}
                    </div>
                    <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
                      <div className="font-bold">Trade-offs</div>
                      <ul className="mt-1 list-disc space-y-1 pl-4">{planResult.trade_offs.map((t, i) => <li key={i}>{t}</li>)}</ul>
                    </div>
                  </div>
                )}
              </section>
            </div>
          )}

          {/* ===================== SHIELD ===================== */}
          {tab === "shield" && (
            <div className="space-y-4">
              <div className={`rounded-2xl border p-5 ${card}`}>
                <h2 className="font-serif text-2xl font-bold">Live Prompt-Injection Shield</h2>
                <p className={`mt-1 text-xs ${muted}`}>Displays masked rule summaries only — raw injected description text is never returned by the API.</p>
                {audit && (
                  <div className="mt-4 grid grid-cols-3 gap-3 text-center">
                    <div className={`rounded-xl p-3 ${darkMode ? "bg-obsidian-900" : "bg-slate-100"}`}><div className="text-2xl font-extrabold">{audit.total_scanned}</div><div className={`text-xs ${muted}`}>Scanned</div></div>
                    <div className="rounded-xl bg-red-500/15 p-3"><div className="text-2xl font-extrabold text-red-400">{audit.blocked_count}</div><div className="text-xs text-red-300">Blocked</div></div>
                    <div className="rounded-xl bg-emerald-500/15 p-3"><div className="text-2xl font-extrabold text-emerald-400">{audit.safe_count}</div><div className="text-xs text-emerald-300">Clean</div></div>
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
                      <span className="inline-flex items-center gap-1 rounded-full bg-red-600 px-2.5 py-0.5 text-[10px] font-bold uppercase text-white">
                        <ShieldAlert className="h-3 w-3" /> {item.highest_severity}
                      </span>
                    </div>
                    <ul className={`mt-2 space-y-1 text-xs ${muted}`}>
                      {item.matched_rules.map((r) => (
                        <li key={r.rule_id}><strong className={darkMode ? "text-slate-200" : "text-slate-800"}>{r.label}:</strong> {r.summary}</li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
              <div className={`rounded-2xl border p-5 ${card}`}>
                <h3 className="font-serif text-lg font-bold">Session Refusal Log ({refusalLog.length})</h3>
                {refusalLog.length === 0 ? (
                  <p className={`mt-2 text-xs ${muted}`}>No refusals logged this session yet.</p>
                ) : (
                  <ul className="mt-3 space-y-2 text-xs">
                    {refusalLog.map((e, i) => (
                      <li key={i} className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3">
                        <div className="flex justify-between font-mono text-amber-300"><span>{e.code}</span><span>{e.time}</span></div>
                        <div className="mt-1 font-medium">&quot;{e.message}&quot;</div>
                        <div className={muted}>{e.reason}</div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}

          {/* ===================== EVAL ===================== */}
          {tab === "eval" && (
            <div className="space-y-4">
              <div className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-5 ${card}`}>
                <div>
                  <h2 className="font-serif text-2xl font-bold">40-Intent Evaluation Dashboard</h2>
                  <p className={`text-xs ${muted}`}>{evalData?.ran_at ? "Last run " + new Date(evalData.ran_at).toLocaleString() : "Run the supplied benchmark to see results."} · {evalData?.distinct_prompts || 13} distinct prompts · 40 supplied cases</p>
                </div>
                <button onClick={handleRunEval} disabled={evalRunning} className="rounded-xl bg-crimson-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-crimson-500 disabled:opacity-50">
                  {evalRunning ? "Running…" : evalData ? "Run again" : "Run 40 intents"}
                </button>
              </div>
              {evalData && (
                <>
                  <div className="grid grid-cols-2 gap-3 text-center md:grid-cols-4">
                    <div className={`rounded-2xl border p-4 ${card}`}><div className="text-2xl font-extrabold text-emerald-400">{evalData.passed}/{evalData.total}</div><div className={`text-xs ${muted}`}>Passed ({evalData.pass_rate_percent}%)</div></div>
                    <div className={`rounded-2xl border p-4 ${card}`}><div className="text-2xl font-extrabold text-emerald-400">{evalData.constraint_violations ?? 0}</div><div className={`text-xs ${muted}`}>Violations</div></div>
                    <div className={`rounded-2xl border p-4 ${card}`}><div className="text-2xl font-extrabold text-crimson-400">{evalData.avg_tool_calls ?? 0}</div><div className={`text-xs ${muted}`}>Avg Tool Calls</div></div>
                    <div className={`rounded-2xl border p-4 ${card}`}><div className="text-2xl font-extrabold">{evalData.avg_latency_ms ?? 0} ms</div><div className={`text-xs ${muted}`}>Avg latency · ${(evalData.total_cost_usd ?? 0).toFixed(2)} total cost</div></div>
                  </div>
                  <EvaluationCharts report={evalData} />
                  <div className={`overflow-x-auto rounded-2xl border ${card}`}>
                    <table className="w-full text-left text-xs">
                      <thead className={`border-b ${darkMode ? "border-obsidian-700 bg-obsidian-900" : "border-slate-200 bg-slate-50"}`}>
                        <tr><th className="px-3 py-2">#</th><th className="px-3 py-2">Status</th><th className="px-3 py-2">City</th><th className="px-3 py-2">Intent</th><th className="px-3 py-2">Checks</th></tr>
                      </thead>
                      <tbody className={`divide-y ${darkMode ? "divide-obsidian-700" : "divide-slate-100"}`}>
                        {evalData.results.map((r) => (
                          <tr key={r.id}>
                            <td className="px-3 py-2 font-mono">{r.id}</td>
                            <td className="px-3 py-2"><span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${r.passed ? "bg-emerald-500/15 text-emerald-400" : "bg-red-500/15 text-red-400"}`}>{r.passed ? "PASS" : "FAIL"}</span></td>
                            <td className={`px-3 py-2 ${muted}`}>{r.city}</td>
                            <td className="px-3 py-2">{r.text}</td>
                            <td className={`px-3 py-2 font-mono text-[10px] ${muted}`}>{r.passed ? r.checks.join(", ") : r.notes}</td>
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
              <h2 className="font-serif text-3xl font-bold">Your Orders</h2>
              {orders.length === 0 ? (
                <div className={`rounded-2xl border p-12 text-center ${card}`}>
                  <p className="font-semibold">No orders yet</p>
                  <button onClick={() => setTab("chat")} className="mt-2 text-sm font-semibold text-crimson-400 hover:underline">Ask Genie AI to help you order →</button>
                </div>
              ) : (
                orders.map((o) => (
                  <div key={o.order_id} className={`rounded-3xl border p-5 space-y-4 ${card}`}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-mono text-xs text-slate-400">{o.order_id}</span>
                        <div className="mt-1 text-sm font-bold">{o.items.map((i) => `${i.quantity}× ${i.name}`).join(", ")}</div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-base font-extrabold text-crimson-400">{formatRupees(o.bill.total_paise)}</span>
                        <button onClick={() => handleReorder(o)} className={`rounded-xl border px-3 py-1.5 text-xs font-semibold ${card}`}>Reorder</button>
                        {o.status !== "CANCELLED" && o.status !== "DELIVERED" && (
                          <button onClick={() => handleAdvanceOrder(o.order_id)} className="rounded-xl bg-crimson-600/20 px-3 py-1.5 text-xs font-bold text-crimson-300 hover:bg-crimson-600 hover:text-white">
                            Simulate Next Stage
                          </button>
                        )}
                        {(o.status === "PLACED" || o.status === "ACCEPTED") && (
                          <button onClick={() => handleCancelOrder(o.order_id)} className="rounded-xl border border-red-500/40 px-3 py-1.5 text-xs font-semibold text-red-400 hover:bg-red-500/10">Cancel</button>
                        )}
                      </div>
                    </div>
                    <OrderTimeline status={o.status} darkMode={darkMode} />
                    <div className={`text-xs ${muted}`}>ETA: {o.eta_minutes} min · Delivery: {o.address_snapshot?.label || "City centroid"}</div>
                  </div>
                ))
              )}
            </div>
          )}

          {/* ===================== PROFILE ===================== */}
          {tab === "profile" && (
            <form onSubmit={handleSaveProfile} className={`mx-auto max-w-2xl rounded-3xl border p-6 space-y-5 ${card}`}>
              <div>
                <h2 className="font-serif text-3xl font-bold">Profile & Settings</h2>
                <p className={`text-xs ${muted}`}>{profile?.email}</p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="text-xs font-semibold">City</label>
                  <select value={profCity} onChange={(e) => setProfCity(e.target.value)} className={`mt-1 w-full rounded-xl border px-3 py-2.5 text-sm ${inputCls}`}>
                    {CITIES.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold">Dietary preference</label>
                  <select value={profDiet} onChange={(e) => setProfDiet(e.target.value)} className={`mt-1 w-full rounded-xl border px-3 py-2.5 text-sm ${inputCls}`}>
                    {DIET_OPTIONS.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
                  </select>
                </div>
              </div>
              <div>
                <label className="text-xs font-semibold">Delivery address</label>
                <div className="relative mt-1">
                  <MapPin className="absolute left-3 top-3 h-4 w-4 text-crimson-500" />
                  <input maxLength={512} value={profAddress} onChange={(e) => setProfAddress(e.target.value)} placeholder="House/Flat, Street, Area" className={`w-full rounded-xl border py-2.5 pl-9 pr-3 text-sm ${inputCls}`} />
                </div>
              </div>
              <div>
                <div className="flex justify-between text-xs font-semibold">
                  <span>Default budget</span>
                  <span className="text-base font-extrabold text-crimson-400">₹{profBudget}</span>
                </div>
                <input type="range" min={100} max={2000} step={50} value={profBudget} onChange={(e) => setProfBudget(Number(e.target.value))} className="mt-2 w-full accent-crimson-500" />
              </div>
              <div>
                <label className="text-xs font-semibold">Excluded allergies</label>
                <div className="mt-2 flex flex-wrap gap-2">
                  {ALLERGENS.map((a) => (
                    <button type="button" key={a} onClick={() => toggleAllergen(a, profAllergens, setProfAllergens)} className={`rounded-full border px-3.5 py-1 text-xs font-semibold capitalize ${profAllergens.includes(a) ? "border-crimson-500 bg-crimson-600 text-white" : card}`}>
                      {a.replace("_", " ")}
                    </button>
                  ))}
                </div>
              </div>
              <button type="submit" disabled={loading} className="w-full rounded-xl bg-crimson-600 py-3 text-sm font-bold text-accent-fg hover:bg-crimson-500">
                {loading ? "Saving..." : "Save Settings"}
              </button>
            </form>
          )}
        </main>

        {/* Mobile Bottom Navigation Bar */}
        <nav className={`fixed bottom-0 left-0 right-0 z-30 flex items-center justify-around border-t py-2 md:hidden ${darkMode ? "border-obsidian-700 bg-obsidian-950/95" : "border-slate-200 bg-white/95"} backdrop-blur`} aria-label="Mobile navigation">
          {(["discover", "chat", "planner", "shield", "orders", "profile"] as AppTab[]).map((k) => {
            const item = navItems.find((n) => n.key === k)!;
            const Icon = item.icon;
            const active = tab === k;
            return (
              <button
                key={k}
                onClick={() => { setDetailRestaurant(null); setTab(k); }}
                className={`flex flex-col items-center gap-0.5 text-[10px] font-semibold ${active ? "text-crimson-500" : muted}`}
              >
                <Icon className="h-4 w-4" />
                <span>{k === "chat" ? "Genie" : k.charAt(0).toUpperCase() + k.slice(1)}</span>
              </button>
            );
          })}
        </nav>

        {/* Floating Bottom-Right Genie Chat Launcher & Panel */}
        {tab !== "chat" && (
          <>
            <AnimatePresence>
              {chatDrawerOpen && (
                <motion.div
                  initial={reduced ? false : { opacity: 0, y: 16, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={reduced ? undefined : { opacity: 0, y: 16, scale: 0.97 }}
                  transition={{ duration: 0.18 }}
                  className={`fixed bottom-20 right-4 z-40 flex h-[600px] max-h-[82vh] w-[calc(100vw-2rem)] max-w-[420px] flex-col overflow-hidden rounded-2xl border shadow-2xl md:bottom-24 md:right-6 ${card}`}
                  role="dialog"
                  aria-label="Genie AI floating chat"
                >
                  <div className="flex items-center justify-between border-b border-border-subtle bg-elevated px-4 py-3">
                    <div className="flex items-center gap-2">
                      <Sparkles className="h-4 w-4" style={{ color: "var(--accent)" }} />
                      <div>
                        <div className="text-sm font-semibold leading-tight">Genie AI</div>
                        <div className="text-[10px] text-text-secondary">
                          {(profile?.diet || "nonveg").toUpperCase()} · {profile?.city || "Bengaluru"}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => { setChatDrawerOpen(false); setTab("chat"); }}
                        className="rounded-lg px-2 py-1 text-[11px] font-medium text-text-secondary hover:bg-raised hover:text-text-primary"
                      >
                        Expand
                      </button>
                      <button
                        type="button"
                        onClick={() => setChatDrawerOpen(false)}
                        aria-label="Minimize Genie chat"
                        className="tg-icon-btn p-1.5"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                  <div ref={drawerLog} role="log" className="flex-1 space-y-2.5 overflow-y-auto p-3.5 text-sm">
                    {messages.map((m, idx) => (
                      <div key={idx} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
                        <div
                          className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-xs leading-relaxed ${
                            m.role === "user"
                              ? "tg-btn-primary"
                              : "bg-elevated text-text-primary border border-border-subtle"
                          }`}
                        >
                          {renderReply(m)}
                          {m.meta?.preview && pendingToken === m.meta.preview.confirmation_token && (
                            <button
                              type="button"
                              onClick={() => { setPreview(m.meta!.preview!); setHighValueAck(false); }}
                              className="mt-2 w-full rounded-lg bg-status-ok py-1.5 text-[11px] font-semibold text-base"
                            >
                              Review & Confirm ({formatRupees(m.meta.preview.bill.total_paise)})
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                    {chatTyping && (
                      <div className="text-[11px] text-text-secondary">{progress || "Checking preferences…"}</div>
                    )}
                  </div>
                  <form
                    onSubmit={(e) => { e.preventDefault(); sendChatText(chatInput.trim()); }}
                    className="flex gap-2 border-t border-border-subtle p-2.5"
                  >
                    <input
                      type="text"
                      value={chatInput}
                      onChange={(e) => setChatInput(e.target.value)}
                      placeholder="Ask Genie…"
                      className={`flex-1 rounded-lg border px-3 py-2 text-xs outline-none ${inputCls}`}
                    />
                    <button
                      type="submit"
                      disabled={chatTyping}
                      aria-label="Send message"
                      className="tg-btn-primary px-3 py-2"
                    >
                      <Send className="h-3.5 w-3.5" />
                    </button>
                  </form>
                </motion.div>
              )}
            </AnimatePresence>

            <button
              type="button"
              onClick={() => setChatDrawerOpen((o) => !o)}
              aria-label={chatDrawerOpen ? "Close Genie AI chat" : "Open Genie AI chat"}
              className="tg-btn-primary fixed bottom-20 right-4 z-40 inline-flex items-center gap-2 rounded-full px-4 py-3 text-sm font-semibold shadow-xl md:bottom-6 md:right-6"
            >
              <Sparkles className="h-4 w-4" />
              <span>{chatDrawerOpen ? "Close Genie" : "Ask Genie"}</span>
            </button>
          </>
        )}

        {/* Slide-Over Cart Drawer */}
        <CartDrawer
          open={cartOpen}
          darkMode={darkMode}
          cart={cart}
          budgetPaise={profile?.budget_paise ?? null}
          onClose={() => setCartOpen(false)}
          onUpdateQty={handleUpdateQty}
          onOpenPreview={handleOpenPreview}
        />

        {/* Full-Screen Order Preview & Confirmation Modal */}
        <OrderPreviewModal
          preview={preview}
          darkMode={darkMode}
          highValueAck={highValueAck}
          loading={loading}
          addressText={profile?.address || `${cityFilter} centroid`}
          onToggleHighValueAck={setHighValueAck}
          onConfirm={handleConfirmOrder}
          onClose={() => setPreview(null)}
        />

        {/* Why? Decision Reason Modal */}
        <AnimatePresence>
          {selectedReason && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
              <motion.div
                initial={reduced ? false : { scale: 0.95, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={reduced ? undefined : { scale: 0.95, opacity: 0 }}
                className={`w-full max-w-md rounded-2xl border p-5 shadow-2xl space-y-3 ${card}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="rounded bg-crimson-600/20 px-2 py-0.5 font-mono text-[10px] font-bold text-crimson-300">
                      {selectedReason.code || selectedReason.rule}
                    </span>
                    <h3 className="mt-1 font-serif text-lg font-bold">{selectedReason.title}</h3>
                  </div>
                  <button onClick={() => setSelectedReason(null)} aria-label="Close" className={`rounded-lg border p-1 ${card}`}><X className="h-4 w-4" /></button>
                </div>
                <p className={`text-sm ${muted}`}>{selectedReason.detail}</p>
                {selectedReason.same_restaurant_alternative && (
                  <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs space-y-1.5">
                    <div className="font-bold text-emerald-300">Closest Safe Alternative</div>
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="font-semibold">{selectedReason.same_restaurant_alternative.name}</div>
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
              </motion.div>
            </div>
          )}
        </AnimatePresence>
      </div>
      </Discovery.Provider>
    </MotionConfig>
  );
}
