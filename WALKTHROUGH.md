# Twiggy Genie submission walkthrough

[Web app](https://twiggy-genie-nu-topaz.vercel.app) · [REST documentation](https://twiggy-genie-api-obfs.onrender.com/docs) · [Source](https://github.com/sham-push-p1/twiggy-genie)

## Three-minute demo

1. Open the app and select **Order with Genie AI**. Use Profile to set Chennai, Jain and a budget of ₹1,000 for the demo.
2. Search for **sprouts**. Combine a 3.5-star minimum with a ₹500 dish limit and a 60-minute delivery estimate. The price filter applies before fees. Reset filters.
3. Open Genie AI and send **show me Jain food**. Point out prices, ETA, restaurant and rating. Ask **second one**, or click a card. Genie adds that dish to the cart and returns a preview. Show the tool trace, total and ETA. Try **Make it two**. Review the new total before saying **yes**. Delivery and payment are simulated.
4. In Orders, advance one stage and return to Genie to see the update. Ask **my usual** to retrieve the recent suggestion. Use Planner and a second signed-in browser to demonstrate a shared basket.
5. Open Eval. Run the supplied suite if the backend has restarted. Switch between the latency and tool-call charts and focus an individual bar to see the exact prompt and outcome. The 40 sample rows have 13 distinct prompt texts. A passing refusal can be the intended safe outcome.

## MCP Inspector evidence

The official MCP Inspector CLI (0.21.2) connected directly to the remote Streamable HTTP endpoint with a fresh grading profile. Inspector 2.21.0 timed out in this environment. The working CLI was installed temporarily outside the project. No Inspector dependency is required by the application.

| Check | Observed result |
| --- | --- |
| tools/list | Eight tools, each with inputSchema and outputSchema |
| view_cart | Empty cart for a new account, isError false |
| get_menu | Spicy vegetarian Bengaluru search within 30 minutes and ₹250 per dish returned Pani Puri (Regular), ETA 25 minutes, listed allergen gluten |

The result is a snapshot of the deployed catalogue. Available dishes can change. Never include credentials in a screenshot or commit them to the repository.

### Repeat with a local Inspector installation

Run the following in PowerShell with the Inspector CLI on PATH. Use a grading environment with evaluation accounts enabled.

```powershell
$base = 'https://twiggy-genie-api-obfs.onrender.com'
$profile = @{ diet='veg'; city='Bengaluru'; allergens=@('peanut'); budget=500 }
$session = Invoke-RestMethod "$base/api/eval/token" -Method Post -ContentType application/json -Body ($profile | ConvertTo-Json)
$cli = @('--cli', "$base/mcp", '--transport', 'http', '--header', "Authorization: Bearer $($session.token)", 'Accept-Encoding: identity')
mcp-inspector @cli --method tools/list
mcp-inspector @cli --method tools/call --tool-name view_cart
mcp-inspector @cli --method tools/call --tool-name get_menu --tool-arg city=Bengaluru --tool-arg max_eta_minutes=30 --tool-arg spice=spicy --tool-arg max_price_paise=25000
```

For the confirmation demonstration, use a returned dish ID with add_to_cart, call preview_order and review the bill. A valid confirmation_id from that preview is required for place_order. Changing a quantity requires another preview. The host must explicitly approve group checkout.

## Walkthrough questions

**Why is confirmation enforced in code?** The server checks account ownership, expiry, current cart version and a snapshot of the order, then consumes the confirmation once under a database lock. Orders above ₹2,000 also require a separate acknowledgement. A remote MCP client is responsible for presenting the preview to its user.

**How does Genie decide when to ask?** It resolves a selection against the current suggestion IDs, then applies current catalogue, profile and budget checks. With multiple choices, “that one” requires clarification. “Second one” identifies one suggestion. Comparison questions are read-only. A negative reply does not place an order.

**Which evaluation failed and what changed?** The original 30-minute request returned a 38-minute preview. Filtering now uses preparation plus estimated travel time and preview checks the whole cart. The additional test “order idli sambar in 1 minute” also caught a singular-unit parser bug. Both minute and minutes are recognised now.

## Limits

The deterministic evaluator covers the supplied checks, not unknown grading cases. Address labels fall back to city-centroid routing where coordinates are missing. Browser speech support varies. The evaluation dashboard keeps the latest run in process memory.
