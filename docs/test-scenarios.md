# Test scenarios

| Test | Input | Expected result |
|---|---|---|
| T1 Valid order | orders/t01-valid.json | CONFIRMED, total $90.00 |
| T2 Invalid order | orders/t02-invalid.json | REJECTED (INVALID_ORDER) |
| T3 Insufficient stock | orders/t03-insufficient-stock.json | REJECTED (INSUFFICIENT_STOCK), no payment |
| T4 Blocked customer | orders/t04-blocked-customer.json | REJECTED (CUSTOMER_BLOCKED), no payment |
| T5 Multiple products | orders/t05-multiple-products.json | subtotal $540, discount $54, delivery $15, total $501 |
| T6 Temporary payment failure | orders/t06-temporary-payment-failure.json | two failures, third attempt succeeds, CONFIRMED |
| T7 Permanent payment failure | orders/t07-permanent-payment-failure.json | run Failed (PaymentFailed), REJECTED, stock restored |
| T8 Duplicate | T5 file uploaded again | Duplicate_ignored, no second charge or deduction |
| T9 Inventory update | orders/t09-inventory-update.json | P100 -3, P300 -5 |
| T10 Price change | change P100 price after T5 | ORD-1001 amounts unchanged |
| T11 Scheduled report | Recurrence trigger | JSON report appears in the reports container |
| T12 (extra) Notification failure | orders/t12-notification-failure.json | CONFIRMED, notificationStatus FAILED, one charge |
| T13 (extra) Last unit | orders/t13a-last-unit.json + t13b-last-unit.json together | one CONFIRMED, one REJECTED |
