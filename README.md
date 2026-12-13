# ShopLedger workshop — fixed copy

Use Node 24. From this extracted folder run the following commands.

```sh
npm install --ignore-scripts
npm test
PORT=3001 npm start
```

Open http://127.0.0.1:3001 and stop with Ctrl+C. Port 3001 avoids the existing checkout on port 3000. Run tests against the supplied sample data before trying orders. The app saves changes to data/db.json. Tests use in-memory writes.

## What changed

- lib/invoice.js reuses checkout pricing for HSN tax rates, coupon limits, proportional discounts and rounding. Compare all eight supplied orders at /api/reports/gst-reconciliation.
- lib/ledger.js validates settlement amounts and adds them in integer paise. A ₹50 payment against ₹800 outstanding leaves ₹750.
- lib/inventory.js checks combined demand per product. All non-reserved stock is sellable. Cancellation restores physical stock once and leaves wholesale reservations intact.
- routes/orders.js and routes/reports.js share product lookup and strict quantity checks. public/js/app.js rejects fractional inputs.
- lib/dates.js and lib/orders.js use sortable keys and a deterministic tie-break. Filtering 30 January through 2 February 2022 returns #1005 then #1004.
- server.js binds to loopback. package.json runs the Node tests in test/.

## Scope

Local workshop demo only. The application still uses a JSON file, lacks general user authentication and includes a demo export key in config.js. Do not expose it publicly or use real customer records. Reprints use current pricing rules. No historical data repair or database migration is included.

## Additional checkout safeguards

New orders accept completed or pending status and cash, UPI or Khata payment. Supplied customer IDs must match registered customers. Invalid requests return HTTP 400 before any stock or ledger changes. Coupon discounts use the largest remainder method to distribute whole paise across lines, breaking ties by cart order.
