# ShopWave log event schema

Every CloudWatch log line is one JSON object:

```json
{
  "ts": 1765600000000,
  "level": "INFO | WARN | ERROR",
  "event": "add_to_cart",
  "app": "shopwave",
  "version": "1.0.0",
  "sessionId": "a1b2c3d4e5f6",
  "page": "/index.html",
  "data": { "productId": "p-101", "price": 1999, "cartItems": 1 }
}
```

- Log group: `shopwave-web`
- Log stream: `web/<YYYY-MM-DD>/<sessionId>` (one per browser session)

## Events

| Event | Level | `data` fields | Funnel step |
|---|---|---|---|
| `page_view` | INFO | referrer, ua, products | 1 Visit |
| `category_selected` | INFO | category, results | |
| `search` | INFO | term, results | |
| `search_no_results` | INFO | term, results | |
| `wishlist_toggled` | INFO | productId, added (`true` = hearted, `false` = un-hearted), wishlistItems | |
| `notify_me_requested` | INFO | productId | |
| `add_to_cart` | INFO | productId, price, cartItems | 2 Cart |
| `cart_qty_changed` | INFO | productId, qty | |
| `remove_from_cart` | INFO | productId | |
| `cart_opened` | INFO | cartItems, subtotal | |
| `coupon_applied` | INFO | code, subtotal | |
| `coupon_failed` | WARN | code, reason (`empty_code` · `unknown_code` · `below_min_subtotal`), subtotal | |
| `checkout_opened` | INFO | cartItems, total | 3 Checkout |
| `checkout_abandoned` | INFO | total | |
| `checkout_started` | INFO | total, items, payment, pincode | |
| `checkout_validation_failed` | WARN | fields[] | |
| `checkout_failed` | ERROR | reason (`pincode_not_serviceable` · `payment_gateway_timeout` · `inventory_service_503` · `address_validation_failed`), total, latencyMs | |
| `order_placed` | INFO | orderId, total, discount, coupons[], items, payment, latencyMs | 4 Order |
| `js_error` | ERROR | message, source, line, col | |
| `unhandled_rejection` | ERROR | message | |

## Useful Logs Insights fields
CloudWatch finds JSON fields automatically: `level`, `event`, `sessionId`, `data.reason`, `data.total`, `data.latencyMs`, …
