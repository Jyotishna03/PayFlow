# PayFlow

Payment orchestration and transaction processing simulator. Built to demonstrate
idempotency, retries with exponential backoff, gateway fallback, a payment state
machine, and reliability patterns used in real payment systems — **no real money
or card details are processed.**

## Features

- REST API for payment creation, processing, cancellation, and history
- Idempotency-key based duplicate request protection (Redis)
- Redis distributed lock to prevent double-processing of the same payment
- Retry with exponential backoff + jitter
- Multi-gateway fallback with simulated success rates
- Payment state machine with enforced valid transitions
- Per-attempt audit trail (`PaymentAttempt`)
- Basic reconciliation job for stuck/mismatched payments
- Centralized error handling + structured JSON logging

## Architecture

```
Client -> Express API -> Payment Orchestrator -> Redis (locks/idempotency/cache)
                                |
                     Gateway A / B / C (simulated)
                                |
                        Retry / Fallback
                                |
                            MongoDB
```

## Tech Stack

Node.js, Express.js, MongoDB (Mongoose), Redis

## Setup

### Prerequisites
- Node.js 18+
- MongoDB running locally or Atlas connection string
- Redis running locally or a hosted Redis URL

### Install

```bash
cd backend
npm install
cp .env.example .env
# edit .env if your Mongo/Redis are not on localhost defaults
```

### Seed the simulated gateways (required before processing payments)

```bash
npm run seed:gateways
```

### Run

```bash
npm run dev     # nodemon, auto-restart
# or
npm start
```

Server starts on `http://localhost:5050` by default.

## API Reference

Base URL: `/api/v1`

| Method | Path | Description |
|---|---|---|
| POST | `/payments` | Create a payment. Requires `Idempotency-Key` header. |
| GET | `/payments` | List payments (`?customerId=&status=&page=&limit=`) |
| GET | `/payments/:paymentId` | Get a single payment |
| POST | `/payments/:paymentId/process` | Run the payment through gateway orchestration |
| POST | `/payments/:paymentId/cancel` | Cancel a `CREATED` payment |
| GET | `/payments/:paymentId/attempts` | Full attempt history for a payment |
| GET | `/gateways` | List simulated gateways and their live stats |
| POST | `/webhooks/:gateway` | Simulated inbound gateway webhook |
| POST | `/reconciliation/run` | Run reconciliation against stuck payments |
| GET | `/health` | Health check |

### Create Payment

```http
POST /api/v1/payments
Idempotency-Key: abc123xyz
Content-Type: application/json

{
  "orderId": "ORD-1001",
  "amount": 49900,
  "currency": "INR",
  "customerId": "CUS-101"
}
```

`amount` is in the smallest currency unit (e.g. paise) — `49900` = ₹499.00 —
to avoid floating-point money bugs. Sending the same `Idempotency-Key` twice
returns the original payment instead of creating a duplicate (look for the
`X-Idempotent-Replay: true` response header).

### Payment State Machine

```
CREATED -> PROCESSING -> SUCCESS
CREATED -> PROCESSING -> FAILED -> PROCESSING (manual retry)
CREATED -> CANCELLED
```

Any transition not listed above (e.g. `SUCCESS -> PROCESSING`) is rejected
with `422 INVALID_STATE_TRANSITION`.

### Retry / Fallback Behavior

Each `/process` call runs up to `RETRY_MAX_ATTEMPTS` (default 3) gateway
attempts. A `DECLINED` result stops immediately (non-retryable). `TIMEOUT`,
`GATEWAY_ERROR`, and `NETWORK_ERROR` trigger an exponential backoff delay
(`baseDelay * 2^(attempt-1)` + jitter) and fall over to the next gateway in
priority order.

## Project Structure

```
backend/
├── src/
│   ├── config/       # Mongo + Redis connections
│   ├── controllers/  # HTTP layer
│   ├── middleware/   # error handling, idempotency
│   ├── models/        # Payment, PaymentAttempt, Gateway
│   ├── routes/
│   ├── services/      # payment/gateway/retry/reconciliation logic
│   └── utils/         # logger, errors, gateway seed script
├── server.js
└── .env.example
```

## Future Improvements

- Swagger/OpenAPI docs
- Jest/Supertest integration tests
- Dockerfile + docker-compose for Mongo/Redis
- Webhook signature verification
- Scheduled reconciliation via cron
