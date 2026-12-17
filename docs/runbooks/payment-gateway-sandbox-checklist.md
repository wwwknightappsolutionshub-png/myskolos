# Payment gateway operator sandbox checklist

**Status:** Untested without owner API keys (2026-12-17). Use per provider after Platform → Payment gateways row is `ready` and set as default.

## Webhook URLs (HTTPS on deployed API host)

| Provider | POST path | Verify |
|----------|-----------|--------|
| Bachs | `/api/v1/bachs/webhook` | `X-Bachs-Signature-V2` + timestamp HMAC |
| Flutterwave | `/api/v1/flutterwave/webhook` | Header `verif-hash` = dashboard secret hash |
| Stripe | `/api/v1/stripe/webhook` | Header `Stripe-Signature` + `whsec_` secret |
| Nomba | `/api/v1/nomba/webhook` | Headers `nomba-signature`, `nomba-timestamp` |

## Per-provider drill (synthetic school)

1. **Platform:** add test row, paste credentials, **Test connection**, set **default**.
2. **School:** owner saves connector on `/app/payments`, enables **Accept online payments**.
3. **Parent PIN/fee:** start checkout; complete payment in provider sandbox UI.
4. **Webhook:** confirm provider dashboard shows delivery **200**; control-plane checkout row → `paid`; tenant fee payment `method` matches provider.
5. **SaaS:** platform billing checkout (same default); subscription status moves to paid (control plane only).

### Bachs

- Sandbox base `https://sandbox-api.bachs.io`; school `acct_…` destination.
- After signed webhook `collection.succeeded` / `checkout.completed`, API **`GET /v1/checkout-sessions/{checkout_id}`** must show `status=completed` (and `payment_status=succeeded` when present) before school/SaaS settlement.

### Flutterwave

- `POST /v3/payments`; event `charge.completed`; optional `GET /v3/transactions/{id}/verify` after webhook.

### Stripe

- NGN Checkout Session; Connect `acct_…` destination; event `checkout.session.completed`; session retrieve confirms `payment_status=paid`.

### Nomba

- Sandbox base `https://sandbox.nomba.com`; public key field = parent **accountId**; API secret `clientId:clientSecret`; checkout path `/sandbox/checkout/order` in test mode; event `payment_success`; `GET /v1/transactions/accounts/single?transactionRef=…`.

## Env vars (optional live HTTP in CI — **NOT RUN** by default)

- `FLUTTERWAVE_SANDBOX_SECRET`
- `STRIPE_TEST_SECRET` + `STRIPE_TEST_WEBHOOK_SECRET`
- `NOMBA_SANDBOX_CLIENT_ID`, `NOMBA_SANDBOX_CLIENT_SECRET`, `NOMBA_SANDBOX_ACCOUNT_ID`