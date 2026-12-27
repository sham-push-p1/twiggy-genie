"use client";

import React, { useEffect, useState } from "react";
import {
  api,
  CartView,
  ChatResponse,
  Dish,
  formatRupees,
  OrderView,
  PreviewResponse,
  Restaurant,
  UserProfile,
} from "@/lib/api";

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];
const ALLERGENS = ["dairy", "gluten", "soy", "peanut", "tree_nut", "egg", "shellfish"];

interface ChatMessage {
  role: "user" | "genie";
  text: string;
  meta?: ChatResponse;
}

export default function HomePage() {
  const [token, setToken] = useState<string | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [tab, setTab] = useState<"browse" | "orders" | "chat">("browse");

  // Auth form
  const [authMode, setAuthMode] = useState<"login" | "register" | "eval">("eval");
  const [email, setEmail] = useState("demo@twiggygenie.local");
  const [password, setPassword] = useState("");
  const [regDiet, setRegDiet] = useState("veg");
  const [regCity, setRegCity] = useState("Bengaluru");
  const [regAllergens, setRegAllergens] = useState<string[]>([]);

  // Data state
  const [cityFilter, setCityFilter] = useState("Bengaluru");
  const [openOnly, setOpenOnly] = useState(true);
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [selectedRestaurant, setSelectedRestaurant] = useState<Restaurant | null>(null);
  const [dishes, setDishes] = useState<Dish[]>([]);
  const [dietFilter, setDietFilter] = useState("any");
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
    { role: "genie", text: "Hi! I'm Genie. Tell me what you'd like to eat, and I'll check diet, allergen, and budget rules before asking you to confirm." },
  ]);
  const [chatInput, setChatInput] = useState("");
  const [pendingToken, setPendingToken] = useState<string | null>(null);
  const [chatHvAck, setChatHvAck] = useState(false);

  // Feedback
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const saved = window.localStorage.getItem("tg_token");
    if (saved) {
      setToken(saved);
    }
  }, []);

  useEffect(() => {
    if (!token) return;
    api.getProfile(token).then((p) => {
      setProfile(p);
      if (p.city) setCityFilter(p.city);
    }).catch(() => {
      window.localStorage.removeItem("tg_token");
      setToken(null);
    });
    api.getCart(token).then(setCart).catch(() => {});
    api.listOrders(token).then(setOrders).catch(() => {});
  }, [token]);

  useEffect(() => {
    api.listRestaurants({ city: cityFilter || undefined, open_only: openOnly })
      .then((list) => {
        setRestaurants(list);
        if (list.length > 0 && (!selectedRestaurant || !list.some((r) => r.id === selectedRestaurant.id))) {
          setSelectedRestaurant(list[0]);
        }
      })
      .catch((e) => setError(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cityFilter, openOnly]);

  useEffect(() => {
    if (!selectedRestaurant) {
      setDishes([]);
      return;
    }
    api.listDishes({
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

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      let tok = "";
      if (authMode === "eval") {
        const res = await api.evalToken(email);
        tok = res.access_token;
      } else if (authMode === "login") {
        const res = await api.login({ email, password });
        tok = res.access_token;
      } else {
        const res = await api.register({
          email,
          password,
          diet: regDiet,
          allergens: regAllergens,
          city: regCity,
        });
        tok = res.access_token;
      }
      window.localStorage.setItem("tg_token", tok);
      setToken(tok);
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
  };

  const toggleAllergen = (a: string, list: string[], setter: (v: string[]) => void) => {
    setter(list.includes(a) ? list.filter((x) => x !== a) : [...list, a]);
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

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !chatInput.trim()) return;
    const text = chatInput.trim();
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

  if (!token) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center p-6">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h1 className="text-2xl font-bold text-slate-900">Twiggy Genie</h1>
          <p className="mt-1 text-sm text-slate-500">Safe food-ordering assistant</p>

          <div className="mt-4 flex gap-2 rounded-lg bg-slate-100 p-1 text-sm">
            {(["eval", "login", "register"] as const).map((m) => (
              <button
                key={m}
                onClick={() => setAuthMode(m)}
                className={`flex-1 rounded-md py-1.5 font-medium capitalize ${
                  authMode === m ? "bg-white text-brand-600 shadow-sm" : "text-slate-600"
                }`}
              >
                {m === "eval" ? "Quick Demo" : m}
              </button>
            ))}
          </div>

          {error && <div className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</div>}

          <form onSubmit={handleAuth} className="mt-4 space-y-3">
            <div>
              <label className="text-xs font-medium text-slate-600">Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            {authMode !== "eval" && (
              <div>
                <label className="text-xs font-medium text-slate-600">Password</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            )}

            {authMode === "register" && (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-xs font-medium text-slate-600">Diet</label>
                    <select
                      value={regDiet}
                      onChange={(e) => setRegDiet(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-2 text-sm"
                    >
                      <option value="any">Any</option>
                      <option value="veg">Veg</option>
                      <option value="jain">Jain</option>
                      <option value="egg">Egg</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-xs font-medium text-slate-600">City</label>
                    <select
                      value={regCity}
                      onChange={(e) => setRegCity(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-2 text-sm"
                    >
                      {CITIES.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </div>
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-600">Allergens to exclude</label>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {ALLERGENS.map((a) => (
                      <button
                        type="button"
                        key={a}
                        onClick={() => toggleAllergen(a, regAllergens, setRegAllergens)}
                        className={`rounded-full border px-2.5 py-0.5 text-xs ${
                          regAllergens.includes(a)
                            ? "border-red-500 bg-red-50 text-red-700"
                            : "border-slate-300 text-slate-600"
                        }`}
                      >
                        {a}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-lg bg-brand-600 py-2.5 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
            >
              {loading ? "Signing in..." : authMode === "eval" ? "Continue with Eval Token" : authMode === "login" ? "Sign In" : "Create Account"}
            </button>
          </form>
        </div>
      </main>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-4">
            <span className="text-xl font-bold text-brand-600">Twiggy Genie</span>
            <nav className="flex gap-1 rounded-lg bg-slate-100 p-1 text-sm">
              {(["browse", "orders", "chat"] as const).map((t) => (
                <button
                  key={t}
                  onClick={() => setTab(t)}
                  className={`rounded-md px-3 py-1 font-medium capitalize ${
                    tab === t ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {t === "chat" ? "Genie Chat" : t}
                  {t === "orders" && orders.length > 0 ? ` (${orders.length})` : ""}
                </button>
              ))}
            </nav>
          </div>
          <div className="flex items-center gap-3 text-sm">
            {profile && (
              <span className="text-slate-600">
                {profile.email} · <strong>{profile.diet}</strong>
                {profile.allergens.length > 0 && ` · no ${profile.allergens.join(", ")}`}
              </span>
            )}
            <button onClick={handleLogout} className="rounded-lg border border-slate-300 px-3 py-1 text-xs hover:bg-slate-50">
              Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl p-4">
        {error && <div className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
        {notice && <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</div>}

        {tab === "browse" && (
          <div className="grid gap-4 lg:grid-cols-12">
            {/* Restaurants sidebar */}
            <aside className="rounded-xl border border-slate-200 bg-white p-4 lg:col-span-3">
              <h2 className="font-semibold text-slate-900">Restaurants</h2>
              <div className="mt-2 flex gap-2">
                <select
                  value={cityFilter}
                  onChange={(e) => setCityFilter(e.target.value)}
                  className="flex-1 rounded-lg border border-slate-300 px-2 py-1.5 text-sm"
                >
                  {CITIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
                <label className="flex items-center gap-1 text-xs text-slate-600">
                  <input type="checkbox" checked={openOnly} onChange={(e) => setOpenOnly(e.target.checked)} />
                  Open
                </label>
              </div>
              <ul className="mt-3 max-h-[65vh] space-y-2 overflow-y-auto pr-1">
                {restaurants.map((r) => (
                  <li key={r.id}>
                    <button
                      onClick={() => setSelectedRestaurant(r)}
                      className={`w-full rounded-lg border p-2.5 text-left transition ${
                        selectedRestaurant?.id === r.id
                          ? "border-brand-500 bg-brand-50"
                          : "border-slate-200 hover:bg-slate-50"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-medium text-slate-900">{r.name}</span>
                        <span className="text-xs font-semibold text-amber-600">★ {r.rating}</span>
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500">
                        {r.cuisine} · {r.open_hours} · {r.is_open ? "Open" : "Closed"}
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            </aside>

            {/* Menu */}
            <section className="rounded-xl border border-slate-200 bg-white p-4 lg:col-span-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-semibold text-slate-900">
                  {selectedRestaurant ? `${selectedRestaurant.name} Menu` : "Select a restaurant"}
                </h2>
                <input
                  type="text"
                  placeholder="Search dishes..."
                  value={dishSearch}
                  onChange={(e) => setDishSearch(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-1 text-sm"
                />
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                <select value={dietFilter} onChange={(e) => setDietFilter(e.target.value)} className="rounded-md border border-slate-300 px-2 py-1">
                  <option value="any">Diet: Any</option>
                  <option value="veg">Veg</option>
                  <option value="jain">Jain</option>
                  <option value="egg">Egg</option>
                </select>
                <select value={spiceFilter} onChange={(e) => setSpiceFilter(e.target.value)} className="rounded-md border border-slate-300 px-2 py-1">
                  <option value="">Spice: Any</option>
                  <option value="mild">Mild (≤2)</option>
                  <option value="spicy">Spicy (≥3)</option>
                </select>
                {ALLERGENS.map((a) => (
                  <button
                    key={a}
                    onClick={() => toggleAllergen(a, allergenFilters, setAllergenFilters)}
                    className={`rounded-full border px-2 py-0.5 ${
                      allergenFilters.includes(a) ? "border-red-500 bg-red-50 text-red-700" : "border-slate-300 text-slate-600"
                    }`}
                  >
                    no {a}
                  </button>
                ))}
              </div>

              <div className="mt-4 max-h-[60vh] space-y-2 overflow-y-auto pr-1">
                {dishes.length === 0 && <p className="text-sm text-slate-500">No dishes match these filters.</p>}
                {dishes.map((d) => (
                  <div key={d.id} className="flex items-center justify-between rounded-lg border border-slate-200 p-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium text-slate-900">{d.name}</span>
                        <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                          d.veg_type === "veg" ? "bg-emerald-100 text-emerald-700" : d.veg_type === "egg" ? "bg-amber-100 text-amber-700" : "bg-red-100 text-red-700"
                        }`}>
                          {d.veg_type}
                        </span>
                        {d.jain_friendly && <span className="rounded bg-green-100 px-1.5 py-0.5 text-[10px] font-semibold text-green-700">JAIN</span>}
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500">
                        {formatRupees(d.price_paise)} · Spice {d.spice_level}/5 · {d.prep_minutes} min
                        {d.allergens.length > 0 && ` · Allergens: ${d.allergens.join(", ")}`}
                      </div>
                    </div>
                    <button
                      onClick={() => handleAddToCart(d.id)}
                      className="rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-700"
                    >
                      Add
                    </button>
                  </div>
                ))}
              </div>
            </section>

            {/* Cart & Preview */}
            <aside className="rounded-xl border border-slate-200 bg-white p-4 lg:col-span-3">
              <div className="flex items-center justify-between">
                <h2 className="font-semibold text-slate-900">Cart</h2>
                {cart && <span className="text-xs text-slate-400">v{cart.version}</span>}
              </div>

              {!cart || cart.items.length === 0 ? (
                <p className="mt-3 text-sm text-slate-500">Your cart is empty.</p>
              ) : (
                <div className="mt-3 space-y-3">
                  <div className="text-xs font-medium text-slate-600">{cart.restaurant?.name}</div>
                  {cart.items.map((item) => (
                    <div key={item.dish_id} className="flex items-center justify-between text-sm">
                      <div>
                        <div className="font-medium text-slate-800">{item.name}</div>
                        <div className="text-xs text-slate-500">{formatRupees(item.unit_price_paise)}</div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button onClick={() => handleUpdateQty(item.dish_id, item.quantity - 1)} className="h-6 w-6 rounded border border-slate-300 text-xs">-</button>
                        <span className="w-5 text-center text-xs">{item.quantity}</span>
                        <button onClick={() => handleUpdateQty(item.dish_id, item.quantity + 1)} className="h-6 w-6 rounded border border-slate-300 text-xs">+</button>
                      </div>
                    </div>
                  ))}
                  {cart.bill && (
                    <div className="border-t border-slate-200 pt-2 text-xs text-slate-600 space-y-1">
                      <div className="flex justify-between"><span>Subtotal</span><span>{formatRupees(cart.bill.subtotal_paise)}</span></div>
                      <div className="flex justify-between"><span>Tax (5%)</span><span>{formatRupees(cart.bill.tax_paise)}</span></div>
                      <div className="flex justify-between"><span>Delivery</span><span>{formatRupees(cart.bill.delivery_paise)}</span></div>
                      <div className="flex justify-between font-bold text-slate-900"><span>Total</span><span>{formatRupees(cart.bill.total_paise)}</span></div>
                    </div>
                  )}

                  {!preview ? (
                    <button
                      onClick={handlePreview}
                      className="w-full rounded-lg bg-slate-900 py-2 text-sm font-semibold text-white hover:bg-slate-800"
                    >
                      Preview Order
                    </button>
                  ) : (
                    <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs space-y-2">
                      <div className="font-semibold text-amber-900">Order Preview (ETA {preview.eta_minutes} min)</div>
                      <div>Total: <strong>{formatRupees(preview.bill.total_paise)}</strong></div>
                      {preview.requires_high_value_ack && (
                        <label className="flex items-start gap-2 text-amber-900">
                          <input
                            type="checkbox"
                            checked={highValueAck}
                            onChange={(e) => setHighValueAck(e.target.checked)}
                            className="mt-0.5"
                          />
                          <span>This order exceeds ₹2,000. I explicitly confirm placing it.</span>
                        </label>
                      )}
                      <button
                        onClick={handleConfirmOrder}
                        disabled={preview.requires_high_value_ack && !highValueAck}
                        className="w-full rounded-lg bg-emerald-600 py-2 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        Confirm Order
                      </button>
                    </div>
                  )}
                </div>
              )}
            </aside>
          </div>
        )}

        {tab === "orders" && (
          <div className="space-y-3">
            <h2 className="text-lg font-semibold text-slate-900">Your Orders</h2>
            {orders.length === 0 ? (
              <p className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">No orders yet.</p>
            ) : (
              orders.map((o) => (
                <div key={o.order_id} className="rounded-xl border border-slate-200 bg-white p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-mono text-xs text-slate-500">{o.order_id}</span>
                      <span className="ml-2 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-800">{o.status}</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-sm font-bold">{formatRupees(o.bill.total_paise)}</span>
                      {(o.status === "PLACED" || o.status === "ACCEPTED") && (
                        <button
                          onClick={() => handleCancelOrder(o.order_id)}
                          className="rounded-lg border border-red-300 px-3 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
                        >
                          Cancel Order
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="mt-2 text-xs text-slate-600">
                    ETA: {o.eta_minutes} min · Delivery: {o.address_snapshot?.label || "City centroid"} · Items:{" "}
                    {o.items.map((i) => `${i.quantity}x ${i.name}`).join(", ")}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {tab === "chat" && (
          <div className="mx-auto flex h-[75vh] max-w-3xl flex-col rounded-xl border border-slate-200 bg-white">
            <div className="flex-1 space-y-3 overflow-y-auto p-4">
              {messages.map((m, idx) => (
                <div key={idx} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
                  <div className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm ${
                    m.role === "user" ? "bg-brand-600 text-white" : "bg-slate-100 text-slate-900"
                  }`}>
                    <p>{m.text}</p>
                    {m.meta?.tool_calls && m.meta.tool_calls.length > 0 && (
                      <div className="mt-1 text-[10px] text-slate-500">Tools: {m.meta.tool_calls.join(" → ")}</div>
                    )}
                    {m.meta?.preview && pendingToken === m.meta.preview.confirmation_token && (
                      <div className="mt-2 rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-900 space-y-2">
                        <div>Preview total: <strong>{formatRupees(m.meta.preview.bill.total_paise)}</strong> · ETA {m.meta.preview.eta_minutes} min</div>
                        {m.meta.requires_high_value_ack && (
                          <label className="flex items-start gap-2">
                            <input
                              type="checkbox"
                              checked={chatHvAck}
                              onChange={(e) => setChatHvAck(e.target.checked)}
                              className="mt-0.5"
                            />
                            <span>Acknowledge total exceeds ₹2,000</span>
                          </label>
                        )}
                        <button
                          onClick={() => handleConfirmChatPreview(m.meta!.preview!)}
                          disabled={m.meta.requires_high_value_ack && !chatHvAck}
                          className="rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                        >
                          Confirm Order
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
            <form onSubmit={handleSendChat} className="flex gap-2 border-t border-slate-200 p-3">
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="Ask Genie: e.g. 'spicy veg under 300, no peanuts'"
                className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <button
                type="submit"
                disabled={loading}
                className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
              >
                Send
              </button>
            </form>
          </div>
        )}
      </main>
    </div>
  );
}
