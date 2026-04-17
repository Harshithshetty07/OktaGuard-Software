# SecureCoda – Activity & Exposure Monitor

SecureCoda is a full-stack security monitoring and remediation system for Coda workspaces. It connects to your Coda tenant via the REST API, scans documents for security risks (sensitive data, public sharing, inactivity), and presents alerts on a centralized dashboard with one-click remediation actions.

---

## Table of Contents

1. Features
2. Tech Stack
3. Project Structure
4. Prerequisites
5. Environment Variables
6. Installation and Setup
7. Running with Docker
8. Running Locally (without Docker)
9. Architecture Overview
10. Detection Rules
11. Remediation Actions
12. Scheduling and Auto-Refresh
13. Logging
14. Testing
15. How AI Tools Were Used

---

## 1. Features

- Connects to a Coda tenant using an API token
- Detects unused documents (not accessed or modified within a configurable threshold)
- Detects publicly shared or externally accessible documents
- Scans table rows across all documents for sensitive data patterns (passwords, emails, credit card numbers, API keys, etc.)
- Exports and scans page content for sensitive information
- Centralized dashboard with real-time alerts, severity badges, filtering, and search
- One-click remediation actions (fix or delete) directly from the UI
- Auto-refresh every 30 seconds
- Scheduled background polling with configurable interval
- Structured logging with multiple log levels, written to file

---

## 2. Tech Stack

### Frontend

- React.js
- Tailwind CSS
- Lucide Icons

### Backend

- Node.js
- Express.js
- node-cron (scheduled polling)
- winston (logging)
- cors
- dotenv
- nodemon (development)

---

## 3. Project Structure

```
securecoda/
├── backend/
│   ├── logs/                        # Log files output here
│   ├── src/
│   │   ├── routes/
│   │   │   └── index.js             # API route definitions
│   │   ├── services/
│   │   │   ├── alertStore.js        # In-memory alert state management
│   │   │   ├── codaClient.js        # Coda REST API client (auth, requests)
│   │   │   ├── detector.js          # Detection logic for all rule types
│   │   │   ├── remediator.js        # Remediation actions (fix, delete)
│   │   │   ├── scanner.js           # Orchestrates full scan across documents
│   │   │   └── scheduler.js        # node-cron job for scheduled scanning
│   │   ├── utils/                   # Shared utility functions
│   │   └── index.js                 # Express app entry point
│   ├── tests/
│   │   ├── alertStore.test.js
│   │   └── detector.test.js
│   ├── .env                         # Backend environment variables
│   └── package.json
│
├── frontend/
│   ├── public/
│   ├── src/
│   │   ├── components/
│   │   │   ├── AlertRow.jsx         # Individual alert row in the table
│   │   │   ├── FilterBar.jsx        # Type/severity filter controls
│   │   │   ├── RemediationModal.jsx # Confirmation modal for fix/dismiss
│   │   │   ├── ScanStatus.jsx       # Scan status indicator (idle/scanning)
│   │   │   ├── SeverityBadge.jsx    # Color-coded severity label
│   │   │   ├── StatCard.jsx         # Summary stat cards at the top
│   │   │   ├── Toast.jsx            # Notification toasts
│   │   │   └── TypeBadge.jsx        # Alert type label
│   │   ├── pages/                   # Page-level components
│   │   ├── services/
│   │   │   └── api.js               # Axios calls to backend API
│   │   ├── App.js
│   │   └── index.js
│   ├── .env                         # Frontend environment variables
│   ├── tailwind.config.js
│   └── package.json
│
├── docker-compose.yml
├── backend/Dockerfile
├── frontend/Dockerfile
└── README.md
```

---

## 4. Prerequisites

- Node.js v18 or higher
- npm v9 or higher
- Docker and Docker Compose (for containerized setup)
- A Coda account with an API token (free trial is sufficient)

---

## 5. Environment Variables

### Backend — `backend/.env`

```
CODA_API_TOKEN=your_coda_api_token_here
SCAN_INTERVAL_MINUTES=5
UNUSED_THRESHOLD_DAYS=90
PORT=4000
```

| Variable              | Description                                                        |
| --------------------- | ------------------------------------------------------------------ |
| CODA_API_TOKEN        | Your Coda personal API token                                       |
| SCAN_INTERVAL_MINUTES | How often the background scanner runs (in minutes)                 |
| UNUSED_THRESHOLD_DAYS | Documents not modified within this many days are flagged as unused |
| PORT                  | Port the Express server listens on                                 |

### Frontend — `frontend/.env`

```
REACT_APP_API_URL=http://localhost:4000
```

---

## 6. Installation and Setup

### Step 1 — Clone the repository

```bash
git clone https://github.com/Harshithshetty07/OktaGuard-Software.git

```

### Step 2 — Configure environment variables

Copy the example env files and fill in your values:

```bash
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
```

Edit `backend/.env` and set your `CODA_API_TOKEN`.

### Step 3 — Get your Coda API Token

1. Log in to coda.io
2. Go to your Account Settings
3. Navigate to the API section
4. Generate a new API token and copy it into `CODA_API_TOKEN`

---

- Frontend: http://localhost:3000
- Backend API: http://localhost:4000

To stop:

---

## 7. Running Locally

### Backend

```bash
cd backend
npm install
npm run dev
```

The backend starts on http://localhost:4000

### Frontend

```bash
cd frontend
npm install
npm start
```

The frontend starts on http://localhost:3000

---

## 8. Architecture Overview

```
[Coda REST API]
       |
       v
[backend/services/codaClient.js]   ← handles authentication and API calls
       |
       v
[backend/services/scanner.js]      ← orchestrates full scan: lists docs, pages, tables
       |
       v
[backend/services/detector.js]     ← applies detection rules, generates alerts
       |
       v
[backend/services/alertStore.js]   ← stores alerts in memory, tracks status
       |
       v
[backend/routes/index.js]          ← exposes REST API to frontend
       |
       v
[frontend/src/services/api.js]     ← fetches alerts and triggers actions
       |
       v
[React Dashboard]                  ← displays alerts, filters, stat cards, remediation
```

The scheduler (`scheduler.js`) uses `node-cron` to trigger `scanner.js` at a configured interval. The frontend auto-refreshes every 30 seconds by polling the backend API.

---

## 9. Detection Rules

### UNUSED_DOCUMENT

Flags documents where `updatedAt` is older than the configured `UNUSED_THRESHOLD_DAYS`. This helps identify stale documents that may have been forgotten but still contain sensitive data.

### PUBLIC_DOCUMENT

Flags documents where `isPublished` is true or sharing settings include access for external domains or anyone with the link. Publicly accessible documents risk exposing internal information.

### SENSITIVE_TABLE

Scans all rows across all tables in every document. Each cell value is checked against regex patterns for:

- Passwords and secrets (e.g., `password=`, `secret=`, `token=`)
- Email addresses
- Credit card numbers (Luhn-like patterns)
- API keys and tokens
- Social security numbers
- Phone numbers

Severity is set to CRITICAL if a high-risk pattern (password, credit card, SSN) is matched, and MEDIUM otherwise.

### SENSITIVE_PAGE

Exports each page to Markdown or HTML via the Coda API and scans the content using the same pattern library as SENSITIVE_TABLE. Severity is CRITICAL if sensitive patterns are found in page content.

---

## 10. Remediation Actions

Each alert on the dashboard has two actions:

Fix — triggers a backend call to `remediator.js` which performs the appropriate corrective action:

- For SENSITIVE_TABLE: deletes the affected rows containing sensitive data
- For SENSITIVE_PAGE: clears or updates the page content
- For PUBLIC_DOCUMENT: updates sharing settings to restrict access
- For UNUSED_DOCUMENT: optionally archives or deletes the document

Dismiss — marks the alert as dismissed in the alert store without modifying Coda. Useful for acknowledged false positives.

All remediation actions are logged with timestamps and the action taken.

---

## 11. Scheduling and Auto-Refresh

The backend uses `node-cron` to run a full scan at a configurable interval set by `SCAN_INTERVAL_MINUTES` in the `.env` file. A manual scan can also be triggered at any time via the "Scan now" button on the dashboard.

The frontend polls the backend every 30 seconds to refresh the alert list automatically.

---

## 12. Logging

Logging is handled by `winston`. Logs are written both to the console and to log files in `backend/logs/`.

Log files:

- `backend/logs/combined.log` — all log levels
- `backend/logs/error.log` — errors only

Log levels used:

- `info` — scan started, scan completed, alerts generated, remediation taken
- `warn` — API rate limits, skipped documents
- `error` — API failures, parsing errors, unhandled exceptions
- `debug` — detailed intermediate data (enabled in development)

---

## 13. Testing

Unit tests are located in `backend/src/tests/` and cover the two core modules:

`alertStore.test.js` — tests alert creation, status updates (open/dismissed), and filtering logic

`detector.test.js` — tests pattern matching logic for each detection rule using mock document and row data, without making real API calls

To run tests:

```bash
cd backend
npm test
```

Tests are designed to run independently of the Coda API, using mock data so the detection logic can be validated quickly without a live tenant.

---

🔐 10. Security & Encryption

To enhance data security, SecureCoda implements encryption for sensitive user information, including:

🔑 What is Encrypted?
User passwords
Email addresses (optional based on config)
🔒 Encryption Method
Uses AES-256 encryption / hashing (based on your implementation)
Encryption key stored securely in environment variables
Sensitive fields are never stored in plain text

## 14. How AI Tools Were Used

Claude (Anthropic) was used as a development assistant throughout this project in the following ways:

- Drafting the initial project structure and deciding how to split responsibilities between `scanner.js`, `detector.js`, and `remediator.js`
- Generating regex patterns for sensitive data detection (credit cards, SSNs, API keys, emails, passwords)
- Suggesting the in-memory alert store design with status transitions (open → dismissed → fixed)
- Writing boilerplate for the Express routes and Coda API client
- Reviewing and improving the React component structure for the dashboard
- Helping write unit test cases for the detector module

All AI-generated code was reviewed, tested, and adjusted manually to fit the actual Coda API response shapes and project requirements.
