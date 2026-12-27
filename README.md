# Serverless Order Processing with Azure Logic Apps and Functions

SE 4458 – Software Architecture & Design of Modern Large Scale Systems, Assignment 3

**Team:** _Yasmin Malgir (22070006041)_

**Demo video:** https://drive.google.com/file/d/19PJfk5vp5jyJ-H3PzwTK2W9_2iHH54gX/view?usp=sharing

> Azure is used instead of AWS, as allowed by the course announcement of 13 December 2026. The announcement asks for a cost analysis (section 7).

| Assignment (AWS) | This solution (Azure) |
|---|---|
| Step Functions | Logic Apps (Consumption), stateful workflows |
| Lambda | Azure Functions (Flex Consumption, Node.js 22) |
| S3 | Blob Storage |
| EventBridge rule | Event Grid subscription with filter |
| EventBridge Scheduler | Logic Apps Recurrence trigger |
| DynamoDB | Cosmos DB for NoSQL |
| CloudWatch | Application Insights, Log Analytics, Azure Monitor alert |

## 1. Application overview

Uploading a JSON order file to the `incoming` blob container starts a workflow that validates the order, checks the customer and stock, calculates the price, reserves inventory, takes a simulated payment, confirms or rejects the order and sends a simulated notification. A second workflow runs on a schedule and writes a summary report to the `reports` container.

## 2. System architecture

![Architecture](docs/architecture.png)

Orchestration lives only in the Logic Apps; functions never call each other over HTTP.

| Function | Responsibility |
|---|---|
| validateOrder | Read the blob, validate, merge repeated product lines |
| registerOrder | Create the order with "create if not exists" (duplicate protection) |
| checkCustomer | Customer eligibility |
| checkProduct | Price and availability of one line |
| calculateTotal | Subtotal, 10% discount, delivery fee |
| reserveInventory | Atomic stock deduction and price snapshot |
| processPayment | Simulated, idempotent payment |
| confirmOrder | Mark CONFIRMED |
| closeOrder | Reject / fail; compensate (release stock, refund) |
| sendNotification | Simulated notification |
| aggregateOrders | Summarise the reporting period |
| saveReport | Write the report blob |

## 3. Workflows

Definitions: [`workflows/order-processing.json`](workflows/order-processing.json), [`workflows/reporting.json`](workflows/reporting.json).

```mermaid
flowchart TD
  V[Validate_order] --> C1{valid?}
  C1 -- no --> R1[Reject, notify] --> S((Succeeded: rejected))
  C1 -- yes --> REG[Register_order] --> C2{new order?}
  C2 -- no --> D((Succeeded: duplicate ignored))
  C2 -- yes --> CC[Check_customer]
  C2 -- yes --> MAP[For each item: Check_product]
  CC --> C3{eligible?}
  MAP --> C3
  C3 -- no --> R1
  C3 -- yes --> C4{all in stock?}
  C4 -- no --> R1
  C4 -- yes --> T[Calculate_total] --> RES[Reserve_inventory] --> C5{reserved?}
  C5 -- no --> R1
  C5 -- yes --> PAY[Process_payment with retry]
  PAY -- failed --> COMP[Compensate, notify] --> PF((Failed: PaymentFailed))
  PAY -- ok --> CF[Confirm_order] --> N[Notify] --> OK((Succeeded: confirmed))
  CF -. any technical error .-> TF[Close_as_failed] --> F((Failed: TechnicalFailure))
```

| Required feature | Where |
|---|---|
| Task | Function actions |
| Choice | `If` actions (`Is_order_valid`, `Is_new_order`, `Is_customer_eligible`, ...) |
| Parallel | `Check_customer` and `Check_each_item` run at the same time |
| Map | `Check_each_item` (For each, concurrency 5) |
| Retry | Retry policy on every function action (only 408, 429 and 5xx are retried) |
| Catch | "Run after failed": `Handle_payment_failure`, `Catch_technical_error`, `Mark_notification_failed_*` |
| Termination | `Terminate` actions: Succeeded for handled business outcomes, Failed for payment and technical errors |

**Triggers.** The Event Grid subscription ([`infra/workflows.bicep`](infra/workflows.bicep)) accepts only `BlobCreated` events for `*.json` in `incoming`. Reports go to another container, so there is no recursion. The workflow answers Event Grid's validation handshake itself. The reporting workflow has a Recurrence trigger (every 5 minutes for the demo).

## 4. Database design and selection

**Cosmos DB for NoSQL** with 400 RU/s shared throughput (inside the 1,000 RU/s free tier). All access is by id, except the report's time-range query. It needs no connection pool, offers atomic "create if not exists", optimistic concurrency (ETag) and transactional batches within one partition.

| Container | Partition key | Documents |
|---|---|---|
| customers | /id | name, eligibilityStatus |
| products | /pk (always `PRODUCT`) | products (unitPriceCents, availableQuantity) and `reservation:<orderId>` |
| orders | /id | status, reason, items (order items with unit price), totals, processedAt, notificationStatus, runId |
| payments | /id (= orderId) | amountCents, status (PENDING / CHARGED / DECLINED / REFUNDED), attempts |

Products and reservations share one partition so that all stock changes of an order are one transaction. Order Items are embedded in the order, because they are always read with it.

Sample data: [`seed/seed-data.json`](seed/seed-data.json), loaded by `scripts/seed.mjs`.

## 5. Business Assumptions and Design Decisions

| # | Scenario | Decision | Reason | Implementation | Limitation / consequence |
|---|---|---|---|---|---|
| 1 | Valid order | ids of 1–64 letters, digits, `-`, `_`; 1–25 products; quantity 1–100 per line; CREDIT_CARD or DEBIT_CARD; STANDARD or EXPRESS | Reject bad input early | `validateOrder` | Larger orders are rejected |
| 2 | Same product on two lines | Quantities are added | One stock update per product | `validateOrder` | One line on the order |
| 3 | Is exactly $500 "above $500"? | No. Discount needs subtotal > $500 before delivery; the $15 express fee is added after; standard delivery is free | Literal reading of the rule | `lib/money.mjs` | A $500.00 order gets no discount |
| 4 | Money arithmetic | Integer cents, USD | Exact | `*Cents` fields | Single currency |
| 5 | When is stock updated? | Reserved before payment, returned if payment fails | Never charge for unavailable goods | `reserveInventory`, `closeOrder` | Stock is briefly held |
| 6 | Temporary vs permanent payment failure | Temporary = HTTP 503 (retried 3 times), permanent = HTTP 402 (not retried); exhausted retries reject the order | Only temporary errors can succeed later | `processPayment`, retry policy | Simulated with `simulatePayment` |
| 7 | Payment succeeds, later step fails | Refund and release stock, status FAILED (Saga compensation) | No charge without an order | `Close_as_failed` | If compensation fails too, manual action is needed (alert) |
| 8 | Duplicate submission | Same `orderId` = duplicate, even if the first was rejected | orderId is the idempotency key | `registerOrder` | A new orderId is needed to try again |
| 9 | Invalid file | Stored as `INVALID:<orderId>:<run>` and does not take the orderId | A corrected file can be sent | `closeOrder` | Each invalid upload counts as rejected |
| 10 | Notification fails | Retried twice, then `notificationStatus = FAILED`; payment is not repeated | Notification is not part of the money flow | `Mark_notification_failed_*` | No automatic resend |
| 11 | Unknown customer / product | `CUSTOMER_NOT_FOUND` / `INSUFFICIENT_STOCK` | Neither may be sold | check functions | One reason for two product cases |
| 12 | Reporting period | The 24 hours before the run, start included, end excluded. Production: daily 23:00 Turkey time; demo: every 5 minutes | Daily windows do not overlap or leave gaps | `aggregateOrders`, `recurrence` parameter | Demo reports overlap; do not add them up |
| 13 | What is a "processed" order, and what is revenue? | CONFIRMED, REJECTED and FAILED orders are processed; revenue is CONFIRMED only; duplicates create no record | Only finished orders have a business result | `aggregateOrders` | Orders still running are counted in a later report, ignored duplicates never |
| 14 | No orders in the period | A report with zeros is still written | Shows that the scheduled job ran | `Has_orders`, `saveReport` | Empty report files accumulate |
| 15 | Price changes | Unit prices are copied into the order | History must not change | `items[].unitPriceCents` | A change between the stock check and reservation (milliseconds) uses the checked price |
| 16 | Database atomicity across containers | The reservation document is the source of truth for releasing stock; all steps are safe to repeat | Cosmos transactions cover one partition | `reserveInventory`, `closeOrder` | Order status is written just after the stock transaction |
| 17 | Several runs order the same product at the same time | Stock is changed only in a transactional batch that requires the product to be unchanged since it was read (ETag); on conflict read again, up to 5 times | Stock must never be sold twice or go negative | `reserveInventory` | Very popular products cause conflicts, retries and slower runs |

## 6. Deployment and configuration

Requirements: an Azure subscription (Azure for Students). Use Azure Cloud Shell (Bash), which has the Azure CLI, Node.js, zip and git.

```bash
git clone https://github.com/YasminMlgr/se4458-assignment3-order-workflow && cd se4458-assignment3-order-workflow
bash scripts/deploy.sh                       # creates resource group rg-order
(cd src && npm install --omit=dev)
node scripts/seed.mjs                        # sample data
node scripts/submit.mjs orders/t05-multiple-products.json
node scripts/run-tests.mjs                   # all scenarios, writes docs/test-results.md
bash scripts/scheduler.sh off                # pause the report schedule
bash scripts/cleanup.sh                      # delete everything
```

Options: `LOCATION=swedencentral bash scripts/deploy.sh`; `COSMOS_FREE_TIER=false` if the subscription already has a free-tier Cosmos account (then 400 RU/s is billed); `SCHEDULE_STATE=Disabled`.

No credentials are stored in the repository; connection strings are read from Azure at deployment time.

**Monitoring:** Logic App → Run history shows every action, its inputs/outputs, retries and the failed step. Function logs are in Application Insights, workflow events in Log Analytics. An alert fires when an order run fails.

## 7. Cost analysis

List prices and free grants change by region; check the Azure pricing pages. Demo assumption: about 100 orders and the report every 5 minutes for 2 days (about 600 report runs).

| Service | Free amount | Expected demo use | Expected cost |
|---|---|---|---|
| Logic Apps (Consumption) | first 4,000 built-in actions per month | orders: ~100 × 20 = 2,000; reports: ~600 × 4 = 2,400 | about $0; after 4,000 about $0.000025 per action (< $0.05) |
| Functions (Flex, 512 MB) | 250,000 executions and 100,000 GB-s on pay-as-you-go | ~2,500 executions | under $0.10 even without the grant |
| Cosmos DB | 1,000 RU/s and 25 GB (free tier) | 400 RU/s, a few MB | $0 |
| Event Grid | 100,000 operations per month | a few hundred | $0 |
| Blob Storage | — | a few MB | a few cents |
| Log Analytics / App Insights | 5 GB per month | far below; daily cap 0.1 GB | $0 |
| Metric alert | — | 1 rule | about $0.10 per month |

Expected total: **well under $1**, paid from the student credit. Actual cost from Azure Cost Management after the demo: less than $0.01 as of 27 December 2026 (Cost analysis of the resource group `rg-order`).

**At 100,000 orders per month:** about 2 million actions × $0.000025 ≈ $50 for Logic Apps, the largest part; functions about 2 million executions ≈ $1 plus execution time; Cosmos DB would need more than 400 RU/s. Cheaper designs: Logic Apps Standard or Durable Functions for high volume.

**If built on AWS:** Step Functions Standard costs about $0.025 per 1,000 state transitions, so the same demo would also be very cheap; Azure was chosen to use the student credit without a credit card.

## 8. Test scenarios and results

Inputs: [`orders/`](orders). Scenarios: [`docs/test-scenarios.md`](docs/test-scenarios.md). Results from the deployed system: [`docs/test-results.md`](docs/test-results.md).

## 9. Architecture and scalability questions

### 9.1 Why stateful (Standard-like) workflows rather than express ones?
Payment is not safe to repeat and we need to see where an order failed. Consumption Logic Apps are stateful: every action's input, output and retry is kept in run history. **Volume:** the demo is tiny; at very high volume a stateless design gives more throughput. **Duration:** a run takes seconds, longer with payment retries, so duration does not force either choice. **Cost:** billing is per action (about 20 per order), so 100,000 orders cost about $50 in actions; we accept that for reliability and auditability. The Azure counterpart of Express (stateless workflows in Logic Apps Standard) is faster and cheaper at volume but keeps no history by default. Actions can still run at least once, so payment and stock steps are idempotent.

### 9.2 Why Cosmos DB, and what happens with more concurrent functions?
See section 4. Cosmos DB is reached over HTTPS without a connection limit like a relational database. With more concurrency the first limit is throughput: at 400 RU/s requests are throttled (429), the SDK and the workflow retry, and latency grows. We would raise RU/s or use autoscale. The single `PRODUCT` partition makes transactions simple but is a hot partition (limited to 10,000 RU/s); at scale, partition by product group and use a Saga across partitions.

### 9.3 What runs in parallel and what is sequential?
Parallel: the customer check and the product checks (which run in a For each, 5 at a time); they only read. Sequential: validate → register → checks → total → reserve → payment → confirm → notify, because each step needs the result of the one before.

### 9.4 100,000 files in one hour
About 28 per second. Each run has ~20 actions, so roughly 600 actions per second. A Consumption logic app has throughput limits per 5 minutes and would be throttled and delayed at this rate; function instances (capped here at 40) and Cosmos RU/s (400) would be hit even sooner. Event Grid retries undelivered events and dead-letters them. **Queue improvement** (Azure Service Bus is the counterpart of Amazon SQS): Event Grid → Service Bus queue → starter with limited concurrency → workflow. The queue absorbs the burst and controls the start rate, at the cost of delay. Split across several logic apps or use Logic Apps Standard; keep report counters incrementally (Cosmos change feed) instead of querying all orders.

### 9.5 Last unit bought twice; payment succeeds but a later step fails
**Last unit:** both runs may see it as available, but the reservation is a transactional batch that replaces the product only if its ETag is unchanged. One commits; the other re-reads, finds 0 and is rejected before payment (T13).
**Failure after payment:** `Catch_technical_error` calls `closeOrder`, which releases the reservation exactly once (the reservation is marked released in the same transaction), marks the payment REFUNDED and the order FAILED.

## 10. Known limitations
- Sized for a demo (400 RU/s, 40 instances); heavy load is throttled.
- Payment and notification are simulated.
- A run that is cancelled or times out is not compensated.
- Order status and stock are in different containers and not one transaction (decision 16).
- Connection strings are app settings; production should use managed identity and Key Vault.
- No user authentication: anyone with write access to the container can submit orders.
- The alert has no e-mail target configured.
