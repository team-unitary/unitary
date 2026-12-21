# Cloudflare e Unitary deploy (testnet)

Ei guide ta follow korle web app ar backend duto-i Cloudflare e chalu hobe ar ekshathe connected thakbe. Sob command Mac er Terminal e chalate hobe, project folder theke (`compute/`).

**Ki kothay chalbe:**

| Part | Kothay | Address (deploy er por) |
|---|---|---|
| Web app (`web/`) | Cloudflare Workers | `https://unitary-web.<tomar-subdomain>.workers.dev` |
| Backend (`backend/`, Cloudflare er file gulo `deploy/backend/`) | Cloudflare Containers | `https://unitary-api.<tomar-subdomain>.workers.dev` |
| Database | Neon (Postgres) | Neon er connection string |
| Contracts | Robinhood Chain testnet (age thekei deploy kora) | `contracts/deployments/robinhoodTestnet.json` |

**Khoroch (anumanik, protimash):**
- Cloudflare Workers Paid: $5.
- Backend container 24 ghonta chalu thakle: protimash ~$7–15.
- Neon free plan: $0.

> Kono key ba password **chat e paste korbe na**, ar git e commit korbe na. Sob secret shudhu `.env` file e boshabe. File gulo gitignored, tai GitHub e jay na.

---

## Step 1: Account ar tools (ekbar-i korte hobe)

1. **Cloudflare account:**
   - https://dash.cloudflare.com/sign-up e account kholo.
   - Tarpor **Workers & Pages → Plans** e giye **Workers Paid ($5/mash)** nao. Containers er jonno eta lagbe.
   - **Workers & Pages** page er dan dike "Subdomain" ache. Seta likhe rakho, jemon `unitary-team`. Niche jekhane `<tomar-subdomain>` likha, sekhane eta boshabe.
2. **Neon account:**
   - https://neon.tech e sign up koro.
   - **Create project** e click koro: name `unitary-testnet`, Postgres version default, region **AWS US East (N. Virginia)** ba tomar kachhakachhi kono region.
   - Project khulle **Connect** button e click koro. Connection string ta copy koro (`postgresql://...?sslmode=require` diye shuru). Eta-i `DATABASE_URL`.
3. **Docker Desktop:**
   - https://www.docker.com/products/docker-desktop/ theke Mac er version install koro.
   - Tomar Mac Apple chip (M1/M2/M3/M4) hole "Apple Silicon" version nao.
   - Install korar por Docker app ta **khule rakho**. Deploy er shomoy eta chalu thakte hobe.
4. **Cloudflare e login:** Terminal e chalao:

   ```bash
   npx wrangler login
   ```

   Browser e Cloudflare er page khulbe, sekhane **Allow** e click koro.

---

## Step 2: Backend deploy

1. Cloudflare er backend folder e giye tools install koro:

   ```bash
   cd deploy/backend && npm install
   ```

2. Settings file banao:

   ```bash
   cp .env.cloudflare.example .env.cloudflare
   ```

   `deploy/backend/.env.cloudflare` file ta text editor e kholo ar ei line gulo bhoro:
   - `DATABASE_URL=` → Neon theke copy kora connection string.
   - `PUBLIC_ORIGIN=https://unitary-web.<tomar-subdomain>.workers.dev` → web app er address. Ekhono deploy hoyni, kintu address ta age thekei jana.

   Baki sob setting (wallet key, secret) `backend/.env.testnet` theke nije-i neya hobe.

3. Prothom deploy. Docker image build hobe, tai 3–5 minute lagte pare:

   ```bash
   npm run deploy
   ```

4. Settings Cloudflare e upload koro. Script ta shudhu setting er naam dekhabe, kono value dekhabe na:

   ```bash
   npm run secrets
   ```

5. Abar deploy koro, jate backend notun settings niye chalu hoy:

   ```bash
   npm run deploy
   ```

6. Check koro. Prothombar 1–2 minute lagte pare. Shuru te "Backend is starting" dekhale ektu opekkha kore abar try koro:

   ```bash
   curl https://unitary-api.<tomar-subdomain>.workers.dev/health
   ```

   `{"ok":true,"block":...,"chainId":46630}` dekhale backend live.

---

## Step 3: Web app deploy

1. Web app ke backend er address bolo. `web/.env.production` file banao (eta-o gitignored), tate ei ekta line likho:

   ```
   NEXT_PUBLIC_API_URL=https://unitary-api.<tomar-subdomain>.workers.dev
   ```

2. Deploy koro:

   ```bash
   cd web && npm run deploy
   ```

3. Browser e kholo: `https://unitary-web.<tomar-subdomain>.workers.dev/app`

---

## Step 4: Sob feature check koro

MetaMask e kichu testnet ETH rakho (gas er jonno, faucet: https://faucet.testnet.chain.robinhood.com). Tarpor:

- [ ] **Connect wallet:** MetaMask nije theke "Robinhood Chain Testnet" add korbe. Sign in hobe.
- [ ] **Get test tokens:** 1000 USDG ar protita stock 2 ta kore ashbe.
- [ ] **Credits → TSLA → Review:** price, credits, GPU hours dekhabe. Approve & deposit korle thik oi poriman CC ashbe.
- [ ] USDG ar ETH diye-o deposit koro.
- [ ] **Send:** onno wallet e CC pathao.
- [ ] **Rent:** H100 rent koro. Status running hobe, SSH dekhabe. Stop korle baki credit ferot ashbe.
- [ ] **API keys:** key connect korle bonus dekhabe.
- [ ] **Earn:** GPU register korle enroll command dekhabe.

Kono step kaj na korle backend er log dekho:

```bash
cd deploy/backend && npm run logs
```

---

## Pore code update korle

- **Backend er code bodlale:** `cd deploy/backend && npm run deploy`
- **Web er code bodlale:** `cd web && npm run deploy`
- **Kono setting bodlale** (jemon provider API key boshale):
  1. `backend/.env.testnet` ba `deploy/backend/.env.cloudflare` e line ta bodlao.
  2. Tarpor `cd deploy/backend && npm run secrets && npm run deploy`

## Nijer domain (porer kaj)

Cloudflare e domain thakle Workers & Pages e jao, worker ta select koro, tarpor **Settings → Domains & Routes → Add → Custom domain**. Jemon web er jonno `app.tomar-domain.com`, backend er jonno `api.tomar-domain.com`. Tarpor:
1. `deploy/backend/.env.cloudflare` e `PUBLIC_ORIGIN` notun web address e bodlao. Tarpor `npm run secrets && npm run deploy`.
2. `web/.env.production` e `NEXT_PUBLIC_API_URL` notun api address e bodlao. Tarpor `cd web && npm run deploy`.

## Shomossa hole

| Ki dekhacche | Ki korbe |
|---|---|
| `The Docker CLI is needed...` | Docker Desktop app ta kholo, tarpor abar deploy koro. |
| `/health` e "Backend is starting" | 1–2 minute opekkha koro. Na hole `npm run logs` dekho. Prai sob shomoy kono setting missing thake. |
| App e "Failed to fetch" ba CORS error | `PUBLIC_ORIGIN` ar web er address hubohu ek kina dekho (`https://`, shesh e `/` chhara). Tarpor `npm run secrets && npm run deploy`. |
| Web deploy e "Set NEXT_PUBLIC_API_URL" | `web/.env.production` file ta banao (Step 3). |

## Kivabe kaj kore (developer der jonno)

- `deploy/backend/src/worker.ts` ekta Worker. Eta sob request ekta matro container (`"main"`) e pathay. Backend er background kaj (indexer, metering, settlement) kokhono duto eksathe chola uchit na, tai container ekta-i.
- Protita minute e ekta cron backend ke ping kore. Tai container kokhono ghumay na, ar kono karone bondho hole abar chalu hoye jay.
- `npm run deploy` age `bundle.ts` chalay. Eta `backend/src`, `contracts/abi` ar `contracts/deployments` ke `deploy/backend/app` e pack kore. Dependency version gulo repo te test kora version e pin kora thake.
- `push-secrets.ts` sob setting Worker secret hishebe upload kore. Worker segulo container er environment e pass kore.
- Web build hoy OpenNext (`@opennextjs/cloudflare`) diye. `NEXT_PUBLIC_API_URL` build er shomoy code e boshe jay.
- Mainnet er jonno: alada Neon database, `backend/.env.mainnet`, ar `npm run secrets -- ../../backend/.env.mainnet`. Mainnet e alada Worker name (`wrangler.jsonc` er `name`) rakha bhalo.
