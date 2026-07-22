# Solana Dev Wallet

A browser-based control panel for working with Solana wallets, transactions, and swaps — built to make day-to-day Solana development and debugging faster, without needing a dozen different explorer tabs, CLI commands, and cURL calls open at once.

Connect a wallet, inspect its state, send funds, swap tokens, and watch everything that happens on-chain — all from one interface that talks to Mainnet, Devnet, or Testnet through a server-side RPC proxy (so you stop hitting `403`s from public endpoints).

> **Status: actively evolving.** This project is early and under continuous development. A lot of what's described in the [Roadmap](#roadmap) below doesn't exist yet — it's the direction things are heading, not a changelog. Expect rough edges, and expect them to get fixed.

---
<div style="display: flex; gap: 8px; align-items: center;">
  <img src="Screenshot_20260722_232050.png" alt="Screenshot 1" style="width: 30%; height: auto;" />
  <img src="Screenshot_20260722_232106.png" alt="Screenshot 2" style="width: 30%; height: auto;" />
  <img src="Screenshot_20260722_232120.png" alt="Screenshot 3" style="width: 30%; height: auto;" />
  <img src="Screenshot_20260722_232135.png" alt="Screenshot 4" style="width: 30%; height: auto;" />
  <img src="Screenshot_20260722_232146.png" alt="Screenshot 5" style="width: 30%; height: auto;" />
</div>

## Why this exists

Solana development involves a lot of context-switching: checking a balance, decoding a transaction, simulating something before you actually send it, tracking down why an RPC call silently failed. This project pulls that into a single dashboard so you can *see* what's happening — account state, token balances, transaction history, price data, swap routes, simulation results — instead of piecing it together from logs and separate tools.

It's aimed at developers, not end users: things like raw transaction bytes, instruction breakdowns, and simulation logs are surfaced deliberately, not hidden away.

## Features

### Wallet Overview
- Connect any Solana wallet adapter–compatible wallet
- Live SOL and SPL token balances, with your actual held tokens prioritized in the picker
- On-chain account state (system account vs. program, owner, etc.)
- Recent transaction history with status, slot, and timestamp
- Interactive price chart (24h → all-time) with hover-to-inspect, powered by CoinGecko
- Custom SPL mint lookup — paste any mint address to pull up its price chart
- One-click address copy and block explorer links

### Send
- Send native SOL or any SPL token you hold
- Optional on-chain memo attachment
- Full **review step before signing**: recipient, amount (human-readable and raw base units), estimated network fee, whether a new associated token account will be created (and its rent cost), recent blockhash, and validity window
- Transaction **simulation** before you ever touch your wallet's sign prompt, so failures show up with logs *before* you pay a fee
- Raw transaction inspection — serialized bytes and a per-instruction breakdown (program ID, keys, data) for anyone who wants to verify exactly what they're signing
- Post-send confirmation details: signature, slot, fee charged, program logs, explorer link

### Swap
- Token swaps via Jupiter's aggregated liquidity (Mainnet only — clearly flagged when you're not on Mainnet)
- Debounced live quotes as you type
- Adjustable slippage (presets + custom), priority fee level, direct-routes-only, and intermediate-token restriction options
- Full quote breakdown: rate, minimum received, price impact (with a warning above 1%), route plan across DEXs, and raw quote JSON
- Pre-sign simulation, same as Send
- Session swap log with status and explorer links

### Under the hood
- Server-side RPC proxy (`/api/solana`) so balance/account reads don't hit public RPC rate limits directly from the browser
- Cluster-aware throughout — switching networks (Mainnet / Devnet / Testnet) correctly re-fetches balances, transaction history, and explorer links instead of leaving stale data on screen
- Graceful handling of RPC failures (403 / 503) with clear, actionable error messages instead of silent failures or stale zeros

## Tech Stack

- **Next.js** (App Router) with API routes as a server-side RPC proxy
- **React** with `@solana/wallet-adapter-react`
- **@solana/web3.js** and **@solana/spl-token** for transaction construction
- **CoinGecko API** for price history
- Tailwind CSS for styling

## Getting Started
You can use the domain if you want to test it directly or you can also  run it locally:
### Run locally

```bash
git clone <repo-url>
cd <repo-directory>
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000), connect a wallet, and pick a network from the network selector. Devnet is the safest place to poke around while getting familiar with the app.

No API keys are required to get started — the RPC proxy defaults to Solana's public endpoints, and Jupiter/CoinGecko are used on their free tiers. See [Roadmap](#roadmap) for planned support of custom/dedicated RPC endpoints.

## Project Structure

```
app/
  pages.tsx # main page
  api/solana/route.ts    # Server-side JSON-RPC proxy (cluster-aware)
lib/
  solanaApi.ts            # Typed client for the RPC proxy (getBalance, getAccountInfo, ...)
  tokens.ts                # Shared token metadata, cluster helpers, base-unit conversion
providers/
  SolanaProvider.tsx       # Wallet adapter + network/cluster context
components/ (or wherever views live)
  wallet.tsx           # Wallet Overview
  send.tsx              # Send
  swap.tsx               # Swap
  receive.tsx
  faucet.tsx
  logs.tsx
```

## Contributing

This is a young project with a lot of open surface area — see the roadmap below for where help is most useful. Issues and PRs are welcome, especially around the "known gaps" section, since that's the fastest way to see real impact right now.

---

## Roadmap

**This is where the project is going, not where it is.** There is a *lot* planned, and the current feature set should be considered a working foundation, not a finished product. Roughly in order of priority:

### Coming soon
- **RPC Logs panel** — a live, filterable log of every RPC call the app makes (method, params, latency, response/error), so you can actually see what's happening under the hood instead of guessing. This is one of the most requested pieces and is actively planned.
- **Mobile compatibility** — the current layout is desktop-first; a proper responsive pass (navigation, dropdowns, the interactive chart, transaction cards) is needed before this is usable on a phone.
- **Bug fixes** — several known rough edges are being tracked and worked through; expect ongoing stability improvements. A known issue that which will be addressed in the future is the testnet support which will be supported as soon as switching the rpc
- **Migrating to another RPC** Since Solana official RPC is only meant to  be used for testing a third party rpc will be added in the future

### Wallet & account info
- More detail on the wallet overview: NFTs held, staking accounts/delegations, rent-exempt status, program-owned account breakdowns, and richer transaction decoding (not just success/fail, but *what* a transaction actually did)
- Portfolio-level USD valuation across all held tokens, not just the currently selected one
- Address book / labeling for frequently used addresses

### Network & RPC
- Support for custom/dedicated RPC endpoints (bring your own provider, per network)
- More faucet options for Devnet/Testnet — currently there's no built-in faucet integration at all; this is a priority for smoothing out the dev loop
- Better RPC failover/retry logic when a provider rate-limits or goes down

### Send & Swap
- Batch/multi-send support
- Transaction history for swaps beyond the current session (persisted, not just in-memory)
- Support for additional swap aggregators/routes beyond Jupiter
- Address book integration in the Send flow

### Platform
- Persisted user preferences (default network, default RPC, UI settings)
- Shared token metadata sourced dynamically (e.g. Jupiter's token list) instead of a hardcoded list
- Broader test coverage around transaction construction and simulation paths

### And much more
This list will keep growing. If there's something you'd want to see — a specific piece of on-chain data surfaced, a workflow that's currently painful, a network or wallet that isn't supported yet — open an issue. Early-stage feedback shapes this project a lot more than it will later.

---

## Disclaimer

This tool constructs and signs real Solana transactions. Always review the transaction details on the review screen before confirming, especially when working on Mainnet with real funds. Use Devnet/Testnet when experimenting with new features.
