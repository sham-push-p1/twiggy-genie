export const API_BASE = process.env.NEXT_PUBLIC_API_BASE || "http://127.0.0.1:8000/api";

export interface Restaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
  injection_blocked?: boolean;
}

export interface DecisionReason {
  rule: string;
  title: string;
  detail: string;
  code: string | null;
  same_restaurant_alternative: Dish | null;
}

export interface InjectionRuleMatch {
  rule_id: string;
  label: string;
  severity: string;
  summary: string;
}

export interface InjectionAuditEntry {
  restaurant_id: string;
  restaurant_name: string;
  city: string;
  cuisine: string;
  is_open: boolean;
  blocked: boolean;
  action_taken: string;
  highest_severity: string;
  matched_rules: InjectionRuleMatch[];
}

export interface InjectionAuditResponse {
  total_scanned: number;
  blocked_count: number;
  safe_count: number;
  flagged: InjectionAuditEntry[];
}

export interface PlannerPersonInput {
  name: string;
  diet: string;
  allergens: string[];
}

export interface EvalIntentRow {
  latency_ms: number;
  constraint_violations: number;
  tool_calls: number;
  id: number;
  text: string;
  city: string | null;
  diet: string;
  allergens: string[];
  passed: boolean;
  agent_status: string;
  checks: string[];
  notes: string;
}

export interface EvalRunResponse {
  distinct_prompts?: number;
  ran_at: string | null;
  total: number;
  passed: number;
  failed: number;
  pass_rate_percent: number;
  constraint_violations?: number;
  avg_tool_calls?: number;
  avg_latency_ms?: number;
  total_cost_usd?: number;
  results: EvalIntentRow[];
}

export interface GroupPlanResponse {
  restaurant: Restaurant;
  avg_rating: number;
  bill: Bill;
  budget_paise: number;
  headroom_paise: number;
  requires_high_value_ack: boolean;
  assignments: {
    person_name: string;
    diet: string;
    allergens: string[];
    dish: Dish;
  }[];
  trade_offs: string[];
}

export interface Dish {
  eta_minutes?: number;
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  price_paise: number;
  prep_minutes: number;
  rating: number;
  allergens_known: boolean;
  allergens: string[];
  restaurant?: Restaurant;
}

export interface Bill {
  subtotal_paise: number;
  tax_paise: number;
  delivery_paise: number;
  total_paise: number;
}

export interface CartItemView {
  dish_id: string;
  name: string;
  quantity: number;
  unit_price_paise: number;
  line_total_paise: number;
  allergens: string[];
  allergens_known: boolean;
}

export interface CartView {
  cart_id: string;
  restaurant_id: string | null;
  restaurant: Restaurant | null;
  version: number;
  items: CartItemView[];
  bill: Bill | null;
}

export interface PreviewResponse {
  confirmation_token: string;
  expires_at: string;
  cart_id: string;
  cart_version: number;
  restaurant_id: string;
  snapshot_hash: string;
  items: { dish_id: string; name: string; quantity: number; unit_price_paise: number; allergens: string[] }[];
  bill: Bill;
  eta_minutes: number;
  requires_high_value_ack: boolean;
}

export interface OrderView {
  order_id: string;
  restaurant_id: string;
  status: string;
  bill: Bill;
  eta_minutes: number;
  high_value_ack: boolean;
  address_snapshot: { label?: string; lat?: number; lng?: number; source?: string };
  created_at?: string;
  items: { dish_id: string; name: string; unit_price_paise: number; quantity: number; allergens: string[] }[];
}

export interface ContextualRecommendationsResponse {
  city: string;
  diet: string;
  time_of_day: { period: string; label: string };
  weather_available: boolean;
  weather: {
    temperature_c: number;
    weather_code: number;
    precipitation_mm: number;
    condition: "rain" | "hot" | "pleasant";
    source: string;
  } | null;
  reason: string;
  dishes: (Dish & { suggestion_reasons?: string[] })[];
}

export interface UserProfile {
  address?: string | null;
  user_id: string;
  email: string;
  diet: string;
  allergens: string[];
  city: string | null;
  budget_paise: number | null;
}

export interface SafetyTraceCheck {
  rule: string;
  passed: boolean;
  reason: string;
}

export interface SafetyTraceItem {
  dish_id: string;
  dish_name: string;
  restaurant_name: string;
  price_paise: number;
  status: "safe" | "blocked" | "substituted";
  checks: SafetyTraceCheck[];
  alternative: { dish_id: string; dish_name: string; price_paise: number; status: string } | null;
}

export interface SafetyTrace {
  evaluated_count: number;
  safe_count: number;
  blocked_count: number;
  substituted_count: number;
  items: SafetyTraceItem[];
}

export interface ChatResponse {
  comparison?: "rating" | "price_paise" | "eta_minutes";
  selected_dish?: Dish | null;
  budget_paise?: number;
  max_eta_minutes?: number;
  status: string;
  reply: string;
  detected_language?: string;
  tool_calls: string[];
  needs_confirmation: boolean;
  requires_high_value_ack: boolean;
  clarifying_question: boolean;
  refused: boolean;
  preview: PreviewResponse | null;
  order: OrderView | null;
  alternatives: Dish[];
  decision_reasons?: DecisionReason[];
  safety_trace?: SafetyTrace | null;
  error: { code: string; message: string } | null;
}

export function formatRupees(paise: number): string {
  return `₹${(paise / 100).toFixed(2)}`;
}

export async function request<T>(path: string, options: RequestInit = {}, token?: string | null): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }
  const resp = await fetch(`${API_BASE}${path}`, { ...options, headers });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const msg = data?.error?.message || `Request failed (${resp.status})`;
    const code = data?.error?.code ? `[${data.error.code}] ` : "";
    throw new Error(`${code}${msg}`);
  }
  return data as T;
}

export const api = {
  register: (body: { email: string; password: string; diet: string; allergens: string[]; city?: string; address?: string; budget_paise?: number }) =>
    request<{ access_token: string; profile: UserProfile }>("/auth/register", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  login: (body: { email: string; password: string }) =>
    request<{ access_token: string; profile: UserProfile }>("/auth/login", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  evalToken: (email: string) =>
    request<{ access_token: string }>("/auth/eval-token", {
      method: "POST",
      body: JSON.stringify({ email }),
    }),
  getProfile: (token: string) => request<UserProfile>("/profile", {}, token),
  updateProfile: (token: string, body: Partial<{ address: string; diet: string; allergens: string[]; city: string; budget_paise: number }>) =>
    request<UserProfile>("/profile", { method: "PUT", body: JSON.stringify(body) }, token),
  listRestaurants: (params: {
    city?: string; open_only?: boolean; q?: string; min_rating?: number; max_eta_minutes?: number;
    max_price_paise?: number; diet?: string; allergens?: string[];
  }) => {
    const qs = new URLSearchParams();
    if (params.city) qs.set("city", params.city);
    if (params.open_only) qs.set("open_only", "true");
    if (params.q) qs.set("q", params.q);
    if (params.min_rating) qs.set("min_rating", String(params.min_rating));
    if (params.max_price_paise) qs.set("max_price_paise", String(params.max_price_paise));
    if (params.max_eta_minutes) qs.set("max_eta_minutes", String(params.max_eta_minutes));
    if (params.diet) qs.set("diet", params.diet);
    params.allergens?.forEach(a => qs.append("allergens", a));
    return request<Restaurant[]>(`/restaurants?${qs.toString()}`);
  },
  listDishes: (params: {
    restaurant_id?: string;
    city?: string;
    diet?: string;
    allergens?: string[];
    spice?: string;
    search?: string;
    max_price_paise?: number;
    max_eta_minutes?: number;
  }) => {
    const qs = new URLSearchParams();
    if (params.restaurant_id) qs.set("restaurant_id", params.restaurant_id);
    if (params.city) qs.set("city", params.city);
    if (params.diet) qs.set("diet", params.diet);
    if (params.spice) qs.set("spice", params.spice);
    if (params.max_price_paise) qs.set("max_price_paise", String(params.max_price_paise));
    if (params.max_eta_minutes) qs.set("max_eta_minutes", String(params.max_eta_minutes));
    if (params.search) qs.set("search", params.search);
    (params.allergens || []).forEach((a) => qs.append("allergens", a));
    return request<Dish[]>(`/dishes?${qs.toString()}`);
  },
  getCart: (token: string) => request<CartView>("/cart", {}, token),
  addCartItem: (token: string, dish_id: string, quantity = 1) =>
    request<CartView>("/cart/items", { method: "POST", body: JSON.stringify({ dish_id, quantity }) }, token),
  updateCartItem: (token: string, dish_id: string, quantity: number) =>
    request<CartView>(`/cart/items/${dish_id}`, { method: "PATCH", body: JSON.stringify({ quantity }) }, token),
  removeCartItem: (token: string, dish_id: string) =>
    request<CartView>(`/cart/items/${dish_id}`, { method: "DELETE" }, token),
  previewOrder: (token: string, budget_paise?: number) =>
    request<PreviewResponse>(
      "/orders/preview",
      { method: "POST", body: JSON.stringify(budget_paise ? { budget_paise } : {}) },
      token
    ),
  placeOrder: (token: string, confirmation_token: string, high_value_ack: boolean) =>
    request<OrderView>(
      "/orders",
      { method: "POST", body: JSON.stringify({ confirmation_token, high_value_ack }) },
      token
    ),
  listOrders: (token: string) => request<OrderView[]>("/orders", {}, token),
  cancelOrder: (token: string, order_id: string) =>
    request<OrderView>(`/orders/${order_id}/cancel`, { method: "POST" }, token),
  advanceOrder: (token: string, order_id: string) =>
    request<OrderView>(`/orders/${order_id}/advance`, { method: "POST" }, token),
  chat: (
    token: string,
    body: {
      message: string;
      budget_paise?: number;
      pending_confirmation_token?: string | null;
      high_value_ack?: boolean;
      last_restaurant_id?: string | null;
      last_dish_id?: string | null;
    }
  ) => request<ChatResponse>("/chat", { method: "POST", body: JSON.stringify(body) }, token),
  getInjectionAudit: () => request<InjectionAuditResponse>("/security/injections"),
  getLatestEval: () => request<EvalRunResponse>("/eval/latest"),
  runEval: () => request<EvalRunResponse>("/eval/run", { method: "POST" }),
  getContextualRecommendations: (params: {
    city: string;
    diet: string;
    allergens?: string[];
    max_price_paise?: number;
    limit?: number;
  }) => {
    const qs = new URLSearchParams();
    qs.set("city", params.city);
    qs.set("diet", params.diet);
    if (params.max_price_paise) qs.set("max_price_paise", String(params.max_price_paise));
    if (params.limit) qs.set("limit", String(params.limit));
    (params.allergens || []).forEach((a) => qs.append("allergens", a));
    return request<ContextualRecommendationsResponse>(`/recommendations/contextual?${qs.toString()}`);
  },
  planGroupMeal: (body: { total_budget_paise: number; people: PlannerPersonInput[]; city?: string; spice?: string }) =>
    request<GroupPlanResponse>("/planner", { method: "POST", body: JSON.stringify(body) }),
};
