// All docs content. One entry per page; each page is a list of sections (the "On this page" list).
import type { ReactNode } from "react";
import { BRAND, CC_USES, TOKEN } from "@/lib/site";
import { CONTRACTS, NETWORK, PAYMENT_TOKENS, addressUrl } from "@/lib/network";
import { TokenLogo } from "@/components/app/TokenLogo";
import { A, B, Callout, Cards, Code, H3, Mono, P, Steps, Table, UL } from "./kit";
import { localePath, type Locale } from "@/lib/locale";
import { ZH_DOCS_1 } from "./zh/part1";
import { ZH_DOCS_2 } from "./zh/part2";

export type DocSection = { id: string; title: string; body: ReactNode };
export type DocPage = { slug: string; group: string; title: string; summary: string; sections: DocSection[] };

const CC = BRAND.credit;
const N = BRAND.name;
const ID = N.toLowerCase();
const MCP_URL = `${NETWORK.appUrl.replace(/\/app$/, "")}/mcp`;
const short = (a: string) => `${a.slice(0, 10)}…${a.slice(-8)}`;
const Addr = ({ a }: { a: string }) => (
  <a href={addressUrl(a)} target="_blank" rel="noreferrer" className="font-mono text-[13px] text-cyan underline decoration-cyan/30 underline-offset-4 hover:decoration-cyan" title={a}>
    {short(a)}
  </a>
);

export const DOCS: DocPage[] = [
  // ------------------------------------------------------------------ getting started
  {
    slug: "",
    group: "Getting started",
    title: `Welcome to ${N}`,
    summary: `${N} turns GPU compute into a token. One credit, ${CC}, pays for every GPU, every model and every AI agent on the platform.`,
    sections: [
      {
        id: "what-is-unitary",
        title: `What ${N} is`,
        body: (
          <>
            <P>
              GPU time is normally locked inside one cloud provider&apos;s account, with its own sign-up, its own billing and its own prepaid balance. {N} puts a single
              onchain credit in front of all of it. You hold <B>{CC}</B> (Compute Credit) in your wallet, and you spend it by the minute on any machine listed on the
              platform.
            </P>
            <UL
              items={[
                <>
                  <B>1 {CC} = $0.01, fixed.</B> 100 {CC} is always worth 1 USDG of compute. The price does not float.
                </>,
                <>
                  <B>Your wallet is your account.</B> There is no email and no password. You sign in with one free signature.
                </>,
                <>
                  <B>Pay with what you hold.</B> Buy {CC} with USDG, ETH or tokenized stocks such as TSLA and NVDA, in one transaction.
                </>,
                <>
                  <B>Pay only for what you use.</B> Billing is per minute. When you stop a machine, unused credits return to your wallet.
                </>,
                <>
                  <B>Everything settles onchain.</B> {N} runs on {NETWORK.name}. Every job ends with a public receipt.
                </>,
              ]}
            />
            <P>
              {N} has two official tokens. <B>{CC}</B> is the fixed-price credit you spend on compute. <B>{TOKEN.symbol}</B> is the {N} token, which trades on the open
              market; its contract is <Addr a={TOKEN.address} />. See <A href="/docs/untr">The {TOKEN.symbol} token</A>.
            </P>
          </>
        ),
      },
      {
        id: "what-you-can-do",
        title: "What you can do",
        body: (
          <>
            <Table
              head={["Use", "What it means", "Status"]}
              rows={CC_USES.map((u) => [u.use.en, u.how.en, u.live ? "Live" : "Planned"])}
            />
            <P>
              You can also supply compute instead of buying it: list your own GPU and earn from every minute it is rented. See <A href="/docs/earn">List your GPU</A>.
            </P>
          </>
        ),
      },
      {
        id: "start-here",
        title: "Start here",
        body: (
          <Cards
            items={[
              { href: "/docs/quickstart", title: "Quickstart", body: "From an empty wallet to a running GPU in about five minutes." },
              { href: "/docs/cc", title: `The ${CC} token`, body: "What it is, how it is minted and burned, and why the price is fixed." },
              { href: "/docs/untr", title: `The ${TOKEN.symbol} token`, body: `The official ${N} token, its contract address and how it differs from ${CC}.` },
              { href: "/docs/rent", title: "Rent a GPU", body: "Pricing, per-minute billing, access, stopping and refunds." },
              { href: "/docs/safety", title: "Safety and refunds", body: "What protects your credits, including when something goes wrong." },
            ]}
          />
        ),
      },
    ],
  },
  {
    slug: "quickstart",
    group: "Getting started",
    title: "Quickstart",
    summary: "Connect a wallet, get credits, and start your first GPU.",
    sections: [
      {
        id: "before-you-start",
        title: "Before you start",
        body: (
          <>
            <P>You need two things:</P>
            <UL
              items={[
                <>
                  <B>A wallet</B> in your browser, such as MetaMask or Rabby. The app adds {NETWORK.name} to it for you.
                </>,
                <>
                  <B>Funds on {NETWORK.name}</B>: USDG, ETH or a supported stock token to buy credits with, plus a small amount of ETH to pay network gas.
                </>,
              ]}
            />
          </>
        ),
      },
      {
        id: "steps",
        title: "Five steps",
        body: (
          <Steps
            items={[
              {
                title: "Connect your wallet",
                body: (
                  <>
                    Open the <A href="/app">app</A> and choose <B>Connect wallet</B>. Approve the network switch, then sign the sign-in message. Signing is free: it is not
                    a transaction and costs no gas.
                  </>
                ),
              },
              {
                title: `Buy ${CC}`,
                body: (
                  <>
                    In the <B>Credits</B> tab, pick a token and an amount and press <B>Review</B>. You see exactly how many credits you will receive before you sign.
                    Confirm, and the credits arrive in the same transaction. Details: <A href="/docs/buy">Buy {CC}</A>.
                  </>
                ),
              },
              {
                title: "Choose a machine",
                body: (
                  <>
                    Open the <B>Rent</B> tab. Each GPU shows its price in {CC} per minute and how long your current balance would run it. Pick one, set the hours you want
                    to prepay, and press <B>Rent now</B>.
                  </>
                ),
              },
              {
                title: "Connect to it",
                body: (
                  <>
                    Your machine appears in <B>My GPUs</B>. When its status turns <Mono>running</Mono>, press <B>Connect</B> to get the SSH command and the links to any web
                    ports, such as Jupyter.
                  </>
                ),
              },
              {
                title: "Stop when you are done",
                body: (
                  <>
                    Press <B>Stop</B>. You are charged for the minutes you used, and the rest of your prepaid credits are returned to your wallet.
                  </>
                ),
              },
            ]}
          />
        ),
      },
      {
        id: "received-credits",
        title: `If someone sent you ${CC}`,
        body: (
          <P>
            You do not need to buy anything. Connect the wallet that received the credits and sign in. Your balance is the {CC} in that wallet, and you can rent with it
            straight away. See <A href="/docs/send">Send {CC}</A>.
          </P>
        ),
      },
    ],
  },

  // ------------------------------------------------------------------ credits
  {
    slug: "cc",
    group: "Credits",
    title: `The ${CC} token`,
    summary: `${CC} is a claim on compute: the wallet that holds it can turn it into GPU minutes.`,
    sections: [
      {
        id: "basics",
        title: "The basics",
        body: (
          <>
          <Table
            head={["Property", "Value"]}
            rows={[
              ["Name", `Compute Credit (${CC})`],
              ["Standard", "ERC-20, 18 decimals"],
              ["Network", `${NETWORK.name} (chain ID ${NETWORK.chainId})`],
              ["Price", `1 ${CC} = $0.01, fixed. 100 ${CC} = 1 USDG.`],
              ["Contract", <Addr key="a" a={CONTRACTS[0].address} />],
            ]}
          />
            <Callout>
              {CC} is not the only {N} token. The {N} token itself is <B>{TOKEN.symbol}</B>, at <Addr a={TOKEN.address} />. See{" "}
              <A href="/docs/untr">The {TOKEN.symbol} token</A>.
            </Callout>
          </>
        ),
      },
      {
        id: "mint-and-burn",
        title: "How it is created and used up",
        body: (
          <>
            <P>
              {CC} cannot be printed at will. Only two contracts can mint it: the vault, when USDG is actually paid in, and the payout vault, when a GPU supplier takes
              their earnings as credits.
            </P>
            <P>
              {CC} is burned as it is used. While a job runs, the minutes it has consumed are settled onchain every 15 minutes, and the credits for those minutes are
              destroyed. Credits you prepaid but did not use are never burned: they go back to your wallet when the job closes.
            </P>
          </>
        ),
      },
      {
        id: "pricing",
        title: "How compute is priced",
        body: (
          <>
            <P>
              Every machine has a price in <B>{CC} per minute</B>, written onchain. Prices follow the real cost of the hardware and are refreshed regularly, so the price
              you see in the app is the price the contract charges. A job keeps the per-minute price it was opened at.
            </P>
            <P>
              Because 1 {CC} is always $0.01, converting is simple: a GPU at 5 {CC} per minute costs 300 {CC}, or $3.00, per hour.
            </P>
          </>
        ),
      },
      {
        id: "bonus-credits",
        title: "Bonus credits",
        body: (
          <>
            <P>
              Bonus credits are promotional credits, for example the one-time bonus for connecting an LLM API key. They are worth the same as {CC} when you rent, with
              three differences:
            </P>
            <UL
              items={[
                "They can only be spent on compute.",
                "They cannot be sent to another wallet.",
                `They are used first. A job draws on your bonus credits before it touches your ${CC}.`,
              ]}
            />
          </>
        ),
      },
      {
        id: "not-an-investment",
        title: "What it is not",
        body: (
          <Callout kind="important">
            {CC} is prepaid compute. Its price is fixed and it is not designed to rise in value. It is not an investment product, and nothing in these docs is financial
            advice.
          </Callout>
        ),
      },
    ],
  },
  {
    slug: "untr",
    group: "Credits",
    title: `The ${TOKEN.symbol} token`,
    summary: `${TOKEN.symbol} is the official ${N} token on ${NETWORK.name}. This page is the source of truth for its contract address.`,
    sections: [
      {
        id: "address",
        title: "Official contract address",
        body: (
          <>
            <P>
              <B>{TOKEN.symbol}</B> is the official token of {N}. It was launched by the {N} team on the {TOKEN.venue} launchpad and lives on {NETWORK.name}. It has one
              contract address, and this is it:
            </P>
            <Code title={`${TOKEN.symbol} contract address`}>{TOKEN.address}</Code>
            <Table
              head={["Property", "Value"]}
              rows={[
                ["Name", N],
                ["Symbol", <Mono key="s">{TOKEN.symbol}</Mono>],
                ["Standard", "ERC-20"],
                ["Network", `${NETWORK.name} (chain ID ${NETWORK.chainId})`],
                ["Contract", <Addr key="a" a={TOKEN.address} />],
                ["Where to buy", <A key="b" href={TOKEN.buyUrl}>{TOKEN.venue} launchpad</A>],
              ]}
            />
            <Callout kind="important">
              Anyone can create a token called {N} or {TOKEN.symbol}. Only the address above is ours. Copy it from this page or from{" "}
              <A href="/security.txt">unitary.cloud/security.txt</A>, and compare every character before you trade.
            </Callout>
          </>
        ),
      },
      {
        id: "two-tokens",
        title: `${TOKEN.symbol} and ${CC}`,
        body: (
          <>
            <P>
              {N} has two tokens, and both are official. They do different jobs, so they have different contracts.
            </P>
            <Table
              head={["", TOKEN.symbol, CC]}
              rows={[
                ["What it is", `The ${N} token`, "The compute credit"],
                ["Price", "Set by the market, it moves", "Fixed: 1 credit = $0.01"],
                ["How you get it", `Buy it on the ${TOKEN.venue} launchpad`, "Buy it in the app with USDG, ETH or stock tokens"],
                ["What it is for", "Holding and trading the project's token", "Paying for GPUs, AI agents and AI models"],
                ["Contract", <Addr key="u" a={TOKEN.address} />, <Addr key="c" a={CONTRACTS[0].address} />],
              ]}
            />
            <P>
              If a tool or a website tells you that {N}&apos;s &quot;real&quot; contract is the {CC} one and that {TOKEN.symbol} is unrelated, it has read only half of
              this: {CC} is the credit you spend, {TOKEN.symbol} is the token you trade.
            </P>
          </>
        ),
      },
      {
        id: "verify",
        title: "How to verify it yourself",
        body: (
          <UL
            items={[
              <>
                Open the address on the <A href={addressUrl(TOKEN.address)}>block explorer</A>. The token&apos;s name is <Mono>{N}</Mono> and its symbol is{" "}
                <Mono>{TOKEN.symbol}</Mono>.
              </>,
              <>
                The same address is shown on the <A href="/">home page</A>, on <A href="/docs/contracts">Networks and contracts</A> and in{" "}
                <A href="/security.txt">security.txt</A>, all served from <Mono>unitary.cloud</Mono>.
              </>,
              <>
                The <A href={TOKEN.buyUrl}>{TOKEN.venue} launchpad page</A> for this address is the only place we link to for buying it.
              </>,
            ]}
          />
        ),
      },
      {
        id: "not-advice",
        title: "What to keep in mind",
        body: (
          <Callout kind="important">
            {TOKEN.symbol} trades on the open market and its price can fall as well as rise. You do not need {TOKEN.symbol} to use {N}: compute is paid in {CC}. Nothing in
            these docs is financial advice.
          </Callout>
        ),
      },
    ],
  },
  {
    slug: "buy",
    group: "Credits",
    title: `Buy ${CC}`,
    summary: "Pay with USDG, ETH or tokenized stocks. You see the exact credits before you sign.",
    sections: [
      {
        id: "accepted-tokens",
        title: "What you can pay with",
        body: (
          <>
            <Table
              head={["Token", "Name", "Contract"]}
              rows={PAYMENT_TOKENS.map((t) => [
              <span key="s" className="flex items-center gap-2">
                <TokenLogo symbol={t.symbol} size={20} />
                {t.symbol}
              </span>,
              t.name,
              t.address ? <Addr key="a" a={t.address} /> : "Native token",
            ])}
            />
            <P>The app only lists tokens it can swap at a fair price. Always check the token address in your wallet against this table.</P>
          </>
        ),
      },
      {
        id: "with-usdg",
        title: "Paying with USDG",
        body: (
          <P>
            This is the direct route. You approve the amount, then one transaction sends your USDG to the vault and mints credits at the fixed price: 1 USDG gives 100{" "}
            {CC}. There is no swap and no slippage.
          </P>
        ),
      },
      {
        id: "with-eth-or-stocks",
        title: "Paying with ETH or a stock token",
        body: (
          <>
            <P>
              Pick the token and the amount, then press <B>Review</B>. The review screen shows:
            </P>
            <UL
              items={[
                "The price your token is being sold at, taken from the best Uniswap v3 pool.",
                `The ${CC} you will receive.`,
                `The guaranteed minimum: the lowest amount of ${CC} the transaction is allowed to give you (0.5% below the quote).`,
                "The price impact of your trade.",
                "How many GPU hours those credits buy.",
                "A two-minute countdown for which the quote is valid.",
              ]}
            />
            <P>
              When you confirm, a single transaction swaps your token to USDG and mints your credits. Your credits equal the USDG the swap actually produced, and never
              less than the guaranteed minimum.
            </P>
            <Callout kind="tip">
              If the market moves past your guaranteed minimum, or the quote expires, the transaction reverts and you keep your token. You only pay gas for the failed
              attempt. Press Review again for a fresh price.
            </Callout>
            <P>
              {N} never holds your stock tokens. The swap and the mint happen inside your own transaction, so there is no moment where the platform is in custody of them.
            </P>
          </>
        ),
      },
      {
        id: "fees-and-limits",
        title: "Fees and limits",
        body: (
          <>
            <Table
              head={["Item", "Value"]}
              rows={[
                ["Platform fee on deposits", "None"],
                ["Swap fee (ETH and stock tokens)", "The Uniswap pool fee, already included in the reviewed price"],
                ["Network gas", "Paid in ETH on " + NETWORK.name],
                ["Minimum deposit", "$2"],
                ["Maximum per deposit (launch period)", "$100"],
              ]}
            />
            <Callout>
              During the launch period there is also a cap on total deposits across the platform. Both limits are enforced by the contract and will be raised in stages. A
              deposit over a limit is rejected and nothing is charged.
            </Callout>
          </>
        ),
      },
    ],
  },
  {
    slug: "send",
    group: "Credits",
    title: `Send ${CC}`,
    summary: `${CC} works in whatever wallet holds it. Send it to a teammate, a friend or an AI agent.`,
    sections: [
      {
        id: "how-it-works",
        title: "How it works",
        body: (
          <>
            <P>
              Nothing ties {CC} to the wallet that bought it. It is a standard token, so a transfer is an ordinary token transfer, and the receiving wallet can spend the
              credits immediately.
            </P>
            <Steps
              items={[
                {
                  title: "You send",
                  body: (
                    <>
                      Press <B>Send</B> on your balance, or use the Send panel in the <B>Credits</B> tab. Enter the recipient&apos;s wallet address and the amount. You can
                      also send {CC} from any wallet app that supports custom tokens.
                    </>
                  ),
                },
                {
                  title: "They connect",
                  body: (
                    <>
                      The recipient opens {N}, connects that wallet and signs in. That is one free signature: no email, no account to create.
                    </>
                  ),
                },
                {
                  title: "They spend",
                  body: <>The app reads the wallet&apos;s {CC} balance from the chain. They can rent GPUs, run models or host agents right away, up to that balance.</>,
                },
              ]}
            />
          </>
        ),
      },
      {
        id: "what-it-is-for",
        title: "What people use it for",
        body: (
          <UL
            items={[
              <>
                <B>Teams.</B> A company buys {CC} once and hands it out to the people who need compute.
              </>,
              <>
                <B>AI agents.</B> An agent with its own wallet can hold {CC} and pay for its own compute through the <A href="/docs/sdk">SDK</A>.
              </>,
              <>
                <B>Gifts and grants.</B> Fund a student, a hackathon team or an open-source project with compute instead of cash.
              </>,
            ]}
          />
        ),
      },
      {
        id: "good-to-know",
        title: "Good to know",
        body: (
          <>
            <UL
              items={[
                "Transfers are final. Check the address before you confirm: a transfer to a wrong address cannot be reversed.",
                "Bonus credits cannot be sent. They stay in the wallet that earned them.",
                `Send on ${NETWORK.name} only. ${CC} does not exist on other networks.`,
                "A transfer costs network gas, paid in ETH. There is no platform fee.",
              ]}
            />
          </>
        ),
      },
    ],
  },

  // ------------------------------------------------------------------ compute
  {
    slug: "rent",
    group: "Compute",
    title: "Rent a GPU",
    summary: "Pick a machine, prepay minutes, and connect over SSH. Stop any time and get the rest back.",
    sections: [
      {
        id: "choosing",
        title: "Choosing a machine",
        body: (
          <>
            <P>
              The <B>Rent</B> tab lists every machine available right now. Each card shows the GPU model, memory and region, its price in {CC} per minute (with the hourly
              price and dollar value beside it), and how long your current balance would run it.
            </P>
            <P>There are two kinds of machines:</P>
            <UL
              items={[
                <>
                  <B>Datacenter.</B> GPUs from professional cloud providers. You never need an account with any of them: {N} rents the machine for you.
                </>,
                <>
                  <B>Community.</B> GPUs listed by other users. Each one is benchmarked before it goes live and spot-checked while it is listed.
                </>,
              ]}
            />
          </>
        ),
      },
      {
        id: "templates",
        title: "One-click templates",
        body: (
          <>
            <P>
              At the top of the <B>Rent</B> tab you can start from a ready-made setup instead of a blank machine. A template sets the image, the ports and its own
              passwords for you. Machines that cannot run it are greyed out in the list.
            </P>
            <Table
              head={["Template", "What you get", "Runs on"]}
              rows={[
                [<B key="j">Jupyter + PyTorch</B>, "A notebook in your browser with PyTorch and CUDA. Connect gives one link that signs you in.", "Any GPU"],
                [<B key="c">ComfyUI</B>, "ComfyUI with its manager installed, plus Jupyter for files. Anyone who has the link can use it, so keep it to yourself.", "12 GB or more; not RTX 50-series yet"],
                [<B key="l">Open LLM API</B>, "An open model (Qwen, DeepSeek, Llama or any Hugging Face repo) served as your own OpenAI-style API. Connect shows the address, the key and a test call.", "Datacenter GPUs with enough memory for the model"],
              ]}
            />
            <P>
              A template job is billed like any other rental: per started minute of the GPU, with unused minutes refunded when you stop. The model of an LLM template
              downloads on first start, so its API answers a few minutes after the machine turns <Mono>running</Mono>. Gated models need a Hugging Face token from an
              account that has access to them.
            </P>
          </>
        ),
      },
      {
        id: "starting",
        title: "Starting a job",
        body: (
          <>
            <P>Select a machine and fill in the form on the right:</P>
            <Table
              head={["Field", "What it does"]}
              rows={[
                ["Hours", "How much time to prepay. Credits for these minutes are locked in escrow. You can stop early and get the rest back."],
                ["Container image", "Optional. Leave it empty for the default image with PyTorch and Jupyter, or name any public Docker image."],
                ["SSH public key", "Optional. Your public key, so you can log in over SSH."],
                ["Use my LLM key", "Optional. Makes one of your saved LLM keys available inside the machine."],
                ["Auto-renew", "Optional. Tops the job up from your wallet when its time runs low, so it keeps running."],
              ]}
            />
            <P>
              Press <B>Rent now</B> and confirm in your wallet. The first time, your wallet asks you to approve {CC} for the escrow contract; after that it is one
              transaction per job.
            </P>
          </>
        ),
      },
      {
        id: "billing",
        title: "How billing works",
        body: (
          <>
            <UL
              items={[
                <>
                  <B>You prepay, then use.</B> The credits for your chosen hours are locked in the escrow contract. They are still yours until they are used.
                </>,
                <>
                  <B>Per started minute.</B> You are billed for each minute the machine runs, at the price the job was opened at.
                </>,
                <>
                  <B>Settled every 15 minutes.</B> Used minutes are settled onchain and those credits are burned.
                </>,
                <>
                  <B>Bonus credits first.</B> If you have bonus credits, the job uses them before your {CC}.
                </>,
                <>
                  <B>Up to 30 days per job.</B> For anything longer, turn on auto-renew.
                </>,
              ]}
            />
            <Callout kind="tip">
              Time spent starting the machine is not billed. If a machine never starts, the job is cancelled and every credit is returned. See{" "}
              <A href="/docs/safety">Safety and refunds</A>.
            </Callout>
          </>
        ),
      },
      {
        id: "connecting",
        title: "Connecting to your machine",
        body: (
          <P>
            Open <B>My GPUs</B>. A machine moves through <Mono>opened</Mono>, <Mono>provisioning</Mono> and <Mono>running</Mono>. Once it is running, press <B>Connect</B> to
            see the SSH command and a link for each open web port, such as Jupyter. Access details are shown only to the wallet that owns the job.
          </P>
        ),
      },
      {
        id: "stopping",
        title: "Stopping and refunds",
        body: (
          <>
            <P>
              Press <B>Stop</B> on the job. The machine is shut down, the final minutes are settled, and the unused part of your prepayment is returned to your wallet in
              the same closing transaction. A job also stops by itself when its prepaid time runs out, unless auto-renew is on.
            </P>
            <Callout kind="important">
              Stopping a job destroys the machine and everything on its disk. Copy out anything you need before you stop.
            </Callout>
          </>
        ),
      },
      {
        id: "your-own-model",
        title: "Running your own LLM",
        body: (
          <>
            <P>
              A rented GPU is a full machine, so you can serve an open model on it: DeepSeek, Llama, Qwen, Mistral and others. It is your model on your machine, paid for
              in {CC}.
            </P>
            <P>
              The simplest way is to put a model-server image in the <B>Container image</B> field, for example <Mono>vllm/vllm-openai:latest</Mono>, and pick a GPU with
              enough memory for the model. You can also start from the default image and install what you need over SSH.
            </P>
          </>
        ),
      },
    ],
  },
  {
    slug: "agents",
    group: "Compute",
    title: "Host an AI agent",
    summary: "Keep a container running around the clock, with your own LLM key inside it.",
    sections: [
      {
        id: "what-it-is",
        title: "What agent hosting is",
        body: (
          <P>
            An agent job is a container that is meant to stay up: a trading bot, a support assistant, a research agent, a scheduled worker. It uses the same escrow and
            the same per-minute billing as a GPU rental, tuned for workloads that run nonstop.
          </P>
        ),
      },
      {
        id: "starting",
        title: "Starting an agent",
        body: (
          <Steps
            items={[
              { title: "Choose a machine", body: "In the Rent tab, pick a machine. Many agents only call an LLM API and do not need a GPU, so a small machine is often enough." },
              { title: "Switch to AI agent 24/7", body: "This sets the job kind to agent. Leave the image empty for the default agent runtime, or name your own Docker image." },
              {
                title: "Attach your LLM key",
                body: (
                  <>
                    Under <B>Use my LLM key</B>, choose a key you saved in the <B>API keys</B> tab. It is placed inside your container only. See{" "}
                    <A href="/docs/keys">LLM keys</A>.
                  </>
                ),
              },
              { title: "Turn on auto-renew", body: "The job tops itself up from your wallet when its time runs low, so the agent does not go offline." },
            ]}
          />
        ),
      },
      {
        id: "staying-online",
        title: "Keeping it online",
        body: (
          <>
            <P>
              With auto-renew on, the job adds time from your wallet in blocks of up to 24 hours whenever it runs low. If your wallet does not hold enough {CC} for the
              next block, an alert appears in the app before the agent would stop, so you have time to top up or have someone send you credits.
            </P>
            <P>You can switch auto-renew off at any time. The job then runs until its prepaid time ends.</P>
          </>
        ),
      },
      {
        id: "what-you-pay",
        title: "What you pay for",
        body: (
          <Callout>
            {CC} pays for the hosting: the machine your agent runs on. If the agent uses an LLM key you connected, its tokens are billed by that provider. You can
            also pay for model tokens in {CC}, with no provider key: lock a budget in the <B>AI models</B> tab and use the API key it gives you.
          </Callout>
        ),
      },
    ],
  },
  {
    slug: "automation",
    group: "Compute",
    title: "Agent automation",
    summary: "Write one prompt. An agent plans it, schedules it and runs it for you.",
    sections: [
      {
        id: "what-it-is",
        title: "What agent automation is",
        body: (
          <>
            <P>
              In the <B>Automation</B> tab you write what you want done in plain words, once. An AI agent reads it and sets everything up itself: it names the
              automation, decides when it should run, and writes its own step-by-step instructions. From then on it runs on that schedule without you.
            </P>
            <P>There are no forms and no cron expressions. If your prompt has no schedule, the agent does the job once, right away.</P>
          </>
        ),
      },
      {
        id: "examples",
        title: "Things you can ask for",
        body: (
          <UL
            items={[
              "Every morning at 9, tell me the three cheapest GPUs with at least 24 GB.",
              "Every hour, check my machines and stop any that has less than 10 minutes left.",
              "Watch a web page and tell me when something changes on it.",
              "Every Monday at 10, summarise how many credits I have left and what my machines cost per hour.",
              "Tomorrow at 18:00, read this article and send a five-line summary to my Discord webhook.",
              "Find the cheapest GPU with at least 24 GB and get it ready to rent for 2 hours with Jupyter.",
              "Every 30 minutes, if one of my machines has less than 15 minutes left, prepare 60 more minutes for it.",
            ]}
          />
        ),
      },
      {
        id: "how-to",
        title: "Setting one up",
        body: (
          <Steps
            items={[
              {
                title: "Lock an AI budget",
                body: (
                  <>
                    The agent pays for its own thinking from your AI budget. Lock some {CC} in the <B>AI models</B> tab first.
                  </>
                ),
              },
              { title: "Write your prompt", body: "Open the Automation tab, say what you want and when, and press Create automation. You can also pick which model the agent uses." },
              { title: "Read what the agent planned", body: "The new card shows the name, the schedule in your time zone and the next run. Open Details to read the instructions the agent wrote for itself." },
              { title: "Let it run", body: "Each result appears on the card and in your alerts. Run now starts a run at once; Pause, Resume and Delete are on the card too." },
            ]}
          />
        ),
      },
      {
        id: "what-it-can-do",
        title: "What the agent can and cannot do",
        body: (
          <>
            <Table
              head={["The agent can", "The agent cannot"]}
              rows={[
                ["Read public web pages and public JSON or RSS feeds", "Log in anywhere or open private links"],
                [`Read ${N}'s live GPU list and prices`, `Spend, send or move your ${CC}`],
                ["Read your balance, your running machines, your tokens and your AI budget", "Move or send your tokens"],
                ["Prepare a purchase of credits: it works out how many you need and picks a token you hold", "Buy without your signature"],
                ["Prepare a GPU rental, or more time for a machine: it picks the GPU, the time and works out the cost", "Rent or pay without your signature"],
                ["Stop one of your machines, if your prompt asks for that", "Sign a transaction with your wallet"],
                ["Keep a short note from one run to the next", "Send email or SMS"],
                ["Post the result to a webhook URL that you wrote in the prompt", "Post to any address you did not give it"],
              ]}
            />
            <Callout>
              Renting and paying always need your own wallet signature, so an automation can never spend more than the AI budget you locked. If you ask for something
              the agent cannot do, it tells you so instead of creating the automation.
            </Callout>
            <H3>Spending limit: no signature at all</H3>
            <P>
              If you want the agent to rent while you are away, give it a limit. In the <B>Automation</B> tab, under <B>Agent spending limit</B>, enter an amount
              and press <B>Add to limit</B> (one signature). Inside that amount the agent rents GPUs and adds time by itself; above it, it prepares the rental and
              waits for you. The credits sit in a contract: the agent can only use them to rent machines for your wallet, unused minutes return to the limit, and
              <B>Take back</B> returns the rest to your wallet at any time. This appears once the limit contract is live on the network you use.
            </P>
            <H3>You only sign</H3>
            <P>
              When a task needs a GPU, the agent does all the work: it compares prices, picks the machine and the time, checks your balance and prepares the rental.
              It then appears at the top of the <B>Automation</B> tab under <B>Waiting for your signature</B>, with the cost. Press <B>Sign and rent</B>, confirm in
              your wallet, and the machine starts. Buying credits works the same way (<B>Sign and buy</B>): the price is fixed at the moment you sign, with a
              guaranteed minimum. Nothing is spent before you sign, a prepared rental is valid for 24 hours, and <B>Not now</B> turns it down.
            </P>
          </>
        ),
      },
      {
        id: "schedules",
        title: "Schedules",
        body: (
          <UL
            items={[
              "Once: now, or at a date and time you name.",
              "Repeating: every so many minutes, hours or days. The fastest rhythm is every 15 minutes.",
              "At set times: every day, only on some weekdays, or on certain days of the month.",
              "Times are in your own time zone (the one your browser reports when you create the automation).",
              "A watch that finds nothing to tell you stays quiet: the run is recorded, but you get no alert.",
            ]}
          />
        ),
      },
      {
        id: "cost",
        title: "What it costs",
        body: (
          <>
            <P>
              You pay only for the model tokens the agent uses, at the same per-token prices as the <B>AI models</B> tab, taken from your locked budget. Setting up an
              automation is one model call; each run is usually two to four. Every run shows what it cost.
            </P>
            <UL
              items={[
                `One run is stopped when it has used about 25 ${CC}.`,
                "If your AI budget runs out, the automation is paused and you get an alert. Add credits and press Resume.",
                "An automation that fails three times in a row is paused as well.",
                "Each wallet can have up to 10 automations.",
              ]}
            />
          </>
        ),
      },
      {
        id: "from-code",
        title: "From your own code",
        body: (
          <>
            <P>The same thing with the SDK:</P>
            <Code>{`await unitary.ai.lock(200); // an AI budget for the agent

const a = await unitary.automations.create(
  "Every morning at 9, tell me the three cheapest GPUs with at least 24 GB."
);
console.log(a.name, a.schedule, a.nextRunAt);

const runs = await unitary.automations.runs(a.id); // results, tools used, cost
await unitary.automations.pause(a.id);`}</Code>
          </>
        ),
      },
    ],
  },
  {
    slug: "keys",
    group: "Compute",
    title: "LLM keys",
    summary: "Connect your own LLM API key so your jobs can use it, and earn a one-time bonus.",
    sections: [
      {
        id: "supported",
        title: "Supported providers",
        body: <P>OpenAI, Anthropic, OpenRouter, Google and Groq. You can connect more than one key and choose which to use for each job.</P>,
      },
      {
        id: "connecting",
        title: "Connecting a key",
        body: (
          <P>
            Open the <B>API keys</B> tab, choose the provider, paste the key and press <B>Verify and connect</B>. {N} checks the key with a free call to the provider. If
            it is valid, it is saved and appears in your list with its last four characters.
          </P>
        ),
      },
      {
        id: "how-keys-are-protected",
        title: "How your key is protected",
        body: (
          <UL
            items={[
              "Stored encrypted with AES-256-GCM.",
              "Never shown again after you save it. The app and the API only ever return the last four characters.",
              "Decrypted only to place it inside a container that you started.",
              "Never used by the platform for anything else, and never shared with other users.",
              "Removable at any time from the API keys tab.",
            ]}
          />
        ),
      },
      {
        id: "bonus",
        title: "The connection bonus",
        body: (
          <>
            <P>
              The first valid key you connect earns a one-time bonus in bonus credits. The app tells you the amount when you connect. On some networks the bonus is
              released after your first purchase of credits; the app tells you if that applies.
            </P>
            <UL
              items={[
                "One bonus per wallet.",
                "One bonus per key: the same key cannot earn a bonus on a second wallet.",
                "Bonus credits are spent on compute only, are used before your " + CC + ", and cannot be transferred.",
              ]}
            />
          </>
        ),
      },
    ],
  },

  // ------------------------------------------------------------------ earn
  {
    slug: "earn",
    group: "Earn",
    title: "List your GPU",
    summary: "Supply compute to the network and get paid for every minute your machine is rented.",
    sections: [
      {
        id: "overview",
        title: "Overview",
        body: (
          <>
            <P>
              Anyone with a suitable GPU can supply compute, not only use it. Your machine appears in the Rent list next to the datacenter GPUs, and other users pay for
              it in {CC}.
            </P>
            <Callout>
              Listing is open to everyone. Community GPUs are run by other users, not by a datacenter: the owner of a machine can see what runs on it, so keep
              private data and API keys on the datacenter GPUs.
            </Callout>
          </>
        ),
      },
      {
        id: "requirements",
        title: "Requirements",
        body: (
          <UL
            items={[
              "A Linux machine with an NVIDIA GPU.",
              "Docker with the NVIDIA container toolkit.",
              "A stable internet connection and a reachable public address.",
              "A supported NVIDIA GPU, from datacenter cards (H200, H100, A100, L40S, L40, A40, A10, L4, T4, V100) and workstation cards (RTX 6000/5000/4000 Ada, RTX A6000/A5000/A4000) down to gaming cards (RTX 50, 40 and 30 series from the xx60 up, and the RTX 2080 Ti). The Earn tab shows the full list with what each one earns.",
            ]}
          />
        ),
      },
      {
        id: "listing",
        title: "Listing a machine",
        body: (
          <Steps
            items={[
              {
                title: "Register it",
                body: (
                  <>
                    In the <B>Earn</B> tab, choose your GPU model and press <B>Register node</B>. This creates a node onchain, owned by your wallet, with the status{" "}
                    <Mono>Pending</Mono>.
                  </>
                ),
              },
              {
                title: "Run the node agent",
                body: "The app shows a one-line Docker command containing a one-time token. Run it on the GPU machine. Keep the token private: it is shown once.",
              },
              {
                title: "Pass the benchmark",
                body: "The agent reports the GPU model and memory and runs a short benchmark. The result must match what that GPU family should deliver.",
              },
              {
                title: "Go live",
                body: (
                  <>
                    When the benchmark passes, the node becomes <Mono>Active</Mono>, its price is written onchain, and it appears in the Rent tab. Jobs run in Docker on
                    your machine.
                  </>
                ),
              },
            ]}
          />
        ),
      },
      {
        id: "getting-paid",
        title: "Getting paid",
        body: (
          <>
            <P>
              Each time a job on your machine is settled, <B>80% of what the renter paid</B> is credited to you. You choose how to take it, each time you claim:
            </P>
            <Table
              head={["Option", "When", "What you receive"]}
              rows={[
                [`Get paid in ${CC}`, "Instantly", `Your earnings plus a 10% bonus, as ${CC} you can spend or send`],
                ["Get paid in USDG", "Instantly", "Your earnings as stable dollars, at $0.01 per credit earned"],
                ["Get paid in UNTR", "Opening soon", "Your earnings as UNTR, the Unitary token, at the live market price shown before you sign"],
              ]}
            />
            <P>
              {CC} is the larger payout because it stays useful: spend it on bigger GPUs, model hosting and 24/7 agents, or send it to any wallet. USDG is there when you
              want to cash out. The exact terms in force are shown in the Earn tab, read from the contract.
            </P>
          </>
        ),
      },
      {
        id: "staying-listed",
        title: "Staying listed",
        body: (
          <UL
            items={[
              "The agent sends regular heartbeats. A machine that goes silent is hidden from the Rent list until it is back.",
              "About every six hours, an idle machine gets a random benchmark check. Passing raises your reputation; failing lowers it.",
              "After three failed checks in a row the node is paused and hidden, and an alert appears in the app.",
              "You can pause and resume your own node at any time from the Earn tab, for maintenance or to use the GPU yourself.",
            ]}
          />
        ),
      },
    ],
  },

  {
    slug: "tasks",
    group: "Earn",
    title: "Tasks and rewards",
    summary: "Do a few things on " + N + " once and claim a USDG reward for each, paid onchain to your wallet.",
    sections: [
      {
        id: "what",
        title: "What tasks are",
        body: (
          <>
            <P>
              The <B>Tasks</B> tab lists a few things to do on {N}, each with a reward in USDG. Do one, press <B>Claim</B>, and the USDG arrives in your wallet. It is
              real USDG: keep it, send it, or buy more {CC} with it.
            </P>
            <P>The tab appears when rewards are open on the network you are using. The reward for each task is shown on its card.</P>
          </>
        ),
      },
      {
        id: "list",
        title: "The tasks",
        body: (
          <Table
            head={["Task", "Done when"]}
            rows={[
              [<B key="t">Buy your first credits</B>, "You have bought at least the amount shown on the card, with USDG, ETH or a stock token. This also unlocks every other reward."],
              [<B key="t">Send credits to a wallet</B>, "You sent any amount of credits to another wallet."],
              [<B key="t">Connect an LLM key</B>, "You connected a working key from one of the supported providers. One key counts for one wallet."],
              [<B key="t">Use an AI model</B>, "You sent a message to an AI model from a budget you locked."],
              [<B key="t">Create an AI API key</B>, "You created a key for the AI models."],
              [<B key="t">Buy credits with ETH or a stock token</B>, "You bought credits of any amount with ETH or a stock token."],
              [<B key="t">Rent a GPU</B>, "A GPU or agent you rented ran for the minutes shown on the card, and then ended."],
              [<B key="t">Start a one-click template</B>, "A GPU you rented from a one-click template started running."],
              [<B key="t">Host an AI agent</B>, "An AI agent you started was running."],
              [<B key="t">Create an automation</B>, "You created an automation from a prompt."],
              [<B key="t">Earn with your own GPU</B>, "A GPU you listed was rented by another wallet and earned something."],
            ]}
          />
        ),
      },
      {
        id: "claiming",
        title: "Claiming a reward",
        body: (
          <Steps
            items={[
              { title: "Finish the task", body: "Progress updates by itself, a few seconds after the chain confirms what you did." },
              { title: "Press Claim", body: "Your wallet asks you to confirm one transaction. It needs a little ETH for gas." },
              { title: "Receive the USDG", body: "The reward contract pays the exact amount shown on the card to your wallet, in the same transaction." },
            ]}
          />
        ),
      },
      {
        id: "rules",
        title: "Rules",
        body: (
          <>
            <UL
              items={[
                "Each wallet can claim each reward once.",
                "Rewards unlock after your first purchase of credits. A task you finished before that stays done; its reward waits for the purchase.",
                "A claim works only for the wallet that did the task. Nobody else can use it.",
                "Renting your own GPU does not count for any task.",
                "A task shows only where its feature is on: the AI model tasks need the AI models tab, the own-GPU task needs community GPUs.",
                "Rewards are paid while the reward pool lasts. There is a limit per day and a limit in total.",
              ]}
            />
            <Callout>
              If a claim cannot be paid right now (the daily limit is reached, or the pool is being refilled), your progress is kept. Claim again later.
            </Callout>
          </>
        ),
      },
      {
        id: "how-it-works",
        title: "How it works onchain",
        body: (
          <P>
            Rewards are paid by a contract called <Mono>TaskRewards</Mono>, which holds USDG the team put there. When a task is done, {N} signs a claim for your wallet,
            that task and that amount. Your wallet sends the claim to the contract, which checks the signature and its own limits and then pays you. The contract cannot
            mint anything and never touches your credits.
          </P>
        ),
      },
    ],
  },

  // ------------------------------------------------------------------ trust
  {
    slug: "safety",
    group: "Trust",
    title: "Safety and refunds",
    summary: "What protects your credits, including when a machine fails or the platform is unavailable.",
    sections: [
      {
        id: "escrow",
        title: "Your credits sit in escrow, not with us",
        body: (
          <P>
            When you rent, your credits are locked in the escrow contract. The platform can only do three things with them: settle the minutes a job has actually used,
            close the job and return the rest, or cancel the job and return everything. It cannot move your credits anywhere else.
          </P>
        ),
      },
      {
        id: "failed-start",
        title: "If a machine does not start",
        body: (
          <P>
            {N} tries to start the machine up to three times. If it is still not running after 15 minutes, the job is cancelled onchain and every credit you locked is
            returned. You are not charged for a machine you never got.
          </P>
        ),
      },
      {
        id: "force-close",
        title: "If the platform goes silent",
        body: (
          <>
            <P>You do not depend on {N} being online to get your credits back. The escrow contract gives you your own exit:</P>
            <Steps
              items={[
                { title: "Request a close", body: <>Call <Mono>requestClose(jobId)</Mono> on the escrow contract from the wallet that owns the job.</> },
                { title: "Wait 30 minutes", body: "This gives the platform time to settle the minutes you actually used." },
                { title: "Force the close", body: <>Call <Mono>forceClose(jobId)</Mono>. The job is closed and your remaining credits are returned.</> },
              ]}
            />
            <P>
              This works even while the contracts are paused. The <A href="/docs/sdk">SDK</A> exposes both calls, and you can also make them from the block explorer.
            </P>
          </>
        ),
      },
      {
        id: "receipts",
        title: "Public receipts",
        body: (
          <P>
            Every job ends with a receipt event onchain: the minutes used, the credits burned and the credits refunded. Closed jobs in <B>My jobs</B> link to their receipt
            transaction, and recent receipts are available from the <A href="/docs/api">public API</A>.
          </P>
        ),
      },
      {
        id: "custody",
        title: "What the platform can and cannot do",
        body: (
          <Table
            head={["The platform", "Can it?"]}
            rows={[
              ["Mint credits without USDG being paid in", "No"],
              ["Move credits out of your wallet", "No"],
              ["Hold your stock tokens during a deposit", "No. The swap happens inside your own transaction."],
              ["Read your LLM key back out", "No. It is encrypted and only placed in your own containers."],
              ["Settle minutes a job really used", "Yes"],
              ["Close or cancel a job and refund you", "Yes"],
              ["Pause new activity in an emergency", "Yes. Your exit through force close still works while paused."],
            ]}
          />
        ),
      },
      {
        id: "your-part",
        title: "Your part",
        body: (
          <UL
            items={[
              "Keep your wallet's recovery phrase private. Whoever controls the wallet controls its credits.",
              `Only use the app at ${NETWORK.appUrl.replace("https://", "")}. ${N} will never ask for your recovery phrase or private key.`,
              "Check contract and token addresses against the Networks and contracts page.",
              <>
                Found a security problem? Email <A href={`mailto:${NETWORK.contact}`}>{NETWORK.contact}</A> with the subject &quot;Security&quot;.
              </>,
            ]}
          />
        ),
      },
    ],
  },
  {
    slug: "contracts",
    group: "Trust",
    title: "Networks and contracts",
    summary: `The network, the contract addresses, the ${TOKEN.symbol} token and the accepted tokens. Verify before you trust.`,
    sections: [
      {
        id: "network",
        title: "Network",
        body: (
          <>
            <Table
              head={["Setting", "Value"]}
              rows={[
                ["Network", NETWORK.name],
                ["Chain ID", String(NETWORK.chainId)],
                ["RPC URL", <Mono key="r">{NETWORK.rpcUrl}</Mono>],
                ["Currency", "ETH"],
                ["Block explorer", <A key="e" href={NETWORK.explorer}>{NETWORK.explorer.replace("https://", "")}</A>],
              ]}
            />
            <P>The app adds this network to your wallet automatically the first time you connect.</P>
          </>
        ),
      },
      {
        id: "contracts",
        title: `${N} contracts`,
        body: (
          <Table
            head={["Contract", "Address", "What it does"]}
            rows={CONTRACTS.map((c) => [c.name, <Addr key="a" a={c.address} />, c.role.en])}
          />
        ),
      },
      {
        id: "untr",
        title: `The ${TOKEN.symbol} token`,
        body: (
          <>
            <P>
              {TOKEN.symbol} is the official {N} token on {NETWORK.name}. This is its only contract address. Copy it from here and check it before you trade, since
              anyone can create a token with the same name. More on <A href="/docs/untr">The {TOKEN.symbol} token</A>.
            </P>
            <Code title={`${TOKEN.symbol} contract address`}>{TOKEN.address}</Code>
            <Table
              head={["Setting", "Value"]}
              rows={[
                ["Name", N],
                ["Symbol", <Mono key="s">{TOKEN.symbol}</Mono>],
                ["Network", `${NETWORK.name} (chain ID ${NETWORK.chainId})`],
                ["Explorer", <Addr key="a" a={TOKEN.address} />],
                ["Where to buy", <A key="b" href={TOKEN.buyUrl}>{TOKEN.venue} launchpad</A>],
              ]}
            />
            <Callout>
              {TOKEN.symbol} and {CC} are two different tokens. {CC} is the compute credit with a fixed price of $0.01 and is what you spend on GPUs and agents.{" "}
              {TOKEN.symbol} trades on the open market, so its price moves. Nothing in these docs is financial advice.
            </Callout>
          </>
        ),
      },
      {
        id: "tokens",
        title: "Accepted payment tokens",
        body: (
          <Table
            head={["Token", "Name", "Address"]}
            rows={PAYMENT_TOKENS.map((t) => [
              <span key="s" className="flex items-center gap-2">
                <TokenLogo symbol={t.symbol} size={20} />
                {t.symbol}
              </span>,
              t.name,
              t.address ? <Addr key="a" a={t.address} /> : "Native token",
            ])}
          />
        ),
      },
      {
        id: "add-to-wallet",
        title: `Seeing ${CC} in your wallet`,
        body: (
          <P>
            Your {CC} balance is always shown in the app. To see it in your wallet as well, add a custom token on {NETWORK.name} with the {CC} contract address above,
            symbol <Mono>{CC}</Mono> and 18 decimals.
          </P>
        ),
      },
    ],
  },

  // ------------------------------------------------------------------ developers
  {
    slug: "api",
    group: "Developers",
    title: "API",
    summary: "A small REST API. Public data needs no key; everything else uses a wallet signature.",
    sections: [
      {
        id: "base-url",
        title: "Base URL",
        body: (
          <>
            <Code title="Base URL">{NETWORK.apiUrl}</Code>
            <P>
              Requests and responses are JSON. Errors come back with an HTTP status and a body of the form <Mono>{'{ "error": "message" }'}</Mono>.
            </P>
          </>
        ),
      },
      {
        id: "public",
        title: "Public endpoints",
        body: (
          <>
            <Table
              head={["Endpoint", "Returns"]}
              rows={[
                [<Mono key="1">GET /v1/config</Mono>, "Chain details, contract addresses and supported LLM providers"],
                [<Mono key="2">GET /v1/listings</Mono>, `Every machine with its price in ${CC} per minute and per hour, and whether it is available`],
                [<Mono key="3">POST /v1/quote</Mono>, "The cost of a job for a listing and a number of minutes"],
                [<Mono key="4">GET /v1/payments/assets</Mono>, "The tokens accepted for deposits"],
                [<Mono key="5">GET /v1/stats</Mono>, "Platform totals: jobs, settled minutes, running jobs"],
                [<Mono key="6">GET /v1/receipts?limit=20</Mono>, "Recent closed jobs with their onchain receipt transaction"],
                [<Mono key="6b">GET /v1/rentals?limit=12</Mono>, "GPU rentals that are live now, then the most recent ones that ended: wallet, GPU, minutes used"],
              ]}
            />
            <Code title="List prices">{`curl ${NETWORK.apiUrl}/v1/listings`}</Code>
            <Code title="Quote one hour on a listing">{`curl -X POST ${NETWORK.apiUrl}/v1/quote \\
  -H "content-type: application/json" \\
  -d '{ "listingId": "0x…", "minutes": 60 }'`}</Code>
          </>
        ),
      },
      {
        id: "auth",
        title: "Signing in",
        body: (
          <>
            <P>Account endpoints use a session token that you get by signing a message with your wallet. No gas is involved.</P>
            <Steps
              items={[
                { title: "Ask for a message", body: <><Mono>POST /v1/auth/nonce</Mono> with <Mono>{'{ "address": "0x…" }'}</Mono> returns a <Mono>nonce</Mono> and a <Mono>message</Mono>.</> },
                { title: "Sign it", body: "Sign the message with the wallet, as a plain personal signature." },
                { title: "Exchange it", body: <><Mono>POST /v1/auth/verify</Mono> with <Mono>{'{ "nonce", "signature" }'}</Mono> returns a <Mono>token</Mono>, valid for 7 days.</> },
                { title: "Use it", body: <>Send <Mono>Authorization: Bearer &lt;token&gt;</Mono> on account requests.</> },
              ]}
            />
          </>
        ),
      },
      {
        id: "account",
        title: "Account endpoints",
        body: (
          <>
            <Table
              head={["Endpoint", "Does"]}
              rows={[
                [<Mono key="1">GET /v1/me</Mono>, "Your wallet, credits and bonus credits"],
                [<Mono key="2">POST /v1/specs</Mono>, "Registers what a job should run and returns the reference to pass to the escrow contract"],
                [<Mono key="3">GET /v1/jobs</Mono>, "Your jobs"],
                [<Mono key="4">GET /v1/jobs/:id</Mono>, "One job"],
                [<Mono key="5">GET /v1/jobs/:id/access</Mono>, "SSH command and port links for a running job"],
                [<Mono key="6">POST /v1/jobs/:id/stop</Mono>, "Stops a job and refunds unused credits"],
                [<Mono key="7">GET /v1/keys</Mono>, "Your connected LLM keys (last four characters only)"],
              ]}
            />
            <Callout>
              Money never moves through the API. Buying credits, opening a job and sending {CC} are transactions you sign with your own wallet; the API only prepares and
              tracks them. The <A href="/docs/sdk">SDK</A> wraps both sides for you.
            </Callout>
          </>
        ),
      },
    ],
  },
  {
    slug: "mcp",
    group: "Developers",
    title: "MCP server",
    summary: `Connect Claude, Cursor or your own agent to ${N} with one URL. Setup for every client, starter code and the full tool reference.`,
    sections: [
      {
        id: "what",
        title: "What it is",
        body: (
          <>
            <P>
              The {N} MCP server lets an AI assistant look things up on {N} for you: which GPUs are available, what they cost, what a rental would cost, and which AI
              models you can call with credits. You ask in plain words and the assistant calls the tools.
            </P>
            <Code title="MCP server URL">{MCP_URL}</Code>
            <Table
              head={["What", "How it works"]}
              rows={[
                ["Transport", "Streamable HTTP. Requests are sent with POST."],
                ["Sign-in", "None. No wallet, no API key and no OAuth."],
                ["Sessions", "None. Every request stands on its own, so there is nothing to keep open or to close."],
                ["Price", "Free."],
                ["Data", "Live. Every call reads the current listings and prices."],
              ["Registry name", <Mono key="r">cloud.unitary/mcp</Mono>],
              ]}
            />
            <Callout>
              Today the server is read-only. It cannot spend credits or start a machine. Renting and stopping machines from an agent&apos;s own wallet is being built
              next; until then, use the <A href="/docs/sdk">SDK</A> or the <A href="/docs/api">API</A> for that.
            </Callout>
          </>
        ),
      },
      {
        id: "connect",
        title: "Connect it",
        body: (
          <>
            <P>Pick your client. Each one needs only the URL above.</P>
            <H3>Claude (web and desktop)</H3>
            <P>
              Open Settings, then Connectors, choose <B>Add custom connector</B> and paste the URL.
            </P>
            <H3>Claude Code</H3>
            <Code title="Terminal">{`claude mcp add --transport http ${ID} ${MCP_URL}`}</Code>
            <H3>Cursor</H3>
            <P>
              Put this in <Mono>~/.cursor/mcp.json</Mono> for every project, or in <Mono>.cursor/mcp.json</Mono> for one project.
            </P>
            <Code title="mcp.json">{`{
  "mcpServers": {
    "${ID}": {
      "url": "${MCP_URL}"
    }
  }
}`}</Code>
            <H3>VS Code</H3>
            <P>
              Put this in <Mono>.vscode/mcp.json</Mono> in your project.
            </P>
            <Code title=".vscode/mcp.json">{`{
  "servers": {
    "${ID}": {
      "type": "http",
      "url": "${MCP_URL}"
    }
  }
}`}</Code>
            <H3>Windsurf</H3>
            <Code title="~/.codeium/windsurf/mcp_config.json">{`{
  "mcpServers": {
    "${ID}": {
      "serverUrl": "${MCP_URL}"
    }
  }
}`}</Code>
            <H3>Gemini CLI</H3>
            <Code title="~/.gemini/settings.json">{`{
  "mcpServers": {
    "${ID}": {
      "httpUrl": "${MCP_URL}"
    }
  }
}`}</Code>
            <H3>Codex CLI</H3>
            <Code title="~/.codex/config.toml">{`[mcp_servers.${ID}]
url = "${MCP_URL}"`}</Code>
            <H3>Clients that only start local servers</H3>
            <P>
              Some clients can only run a command on your computer and cannot open a URL. For those, <Mono>mcp-remote</Mono> runs a small local bridge to the hosted
              server. It needs Node.js.
            </P>
            <Code title="mcp.json">{`{
  "mcpServers": {
    "${ID}": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "${MCP_URL}"]
    }
  }
}`}</Code>
            <P>
              The server&apos;s source is public on GitHub at <A href="https://github.com/team-unitary/unitary-mcp">team-unitary/unitary-mcp</A>. You can also run it
              yourself from there: use <Mono>github:team-unitary/unitary-mcp</Mono> in place of <Mono>mcp-remote</Mono> and the URL.
            </P>
          </>
        ),
      },
      {
        id: "test",
        title: "Check it works",
        body: (
          <>
            <P>
              After connecting, ask your assistant <B>&quot;What is the cheapest GPU on {N}?&quot;</B>. It should call <Mono>list_gpus</Mono> and answer with a
              price.
            </P>
            <P>You can also call the server straight from a terminal, with no MCP client at all. This lists the tools:</P>
            <Code title="Terminal">{`curl ${MCP_URL} \\
  -H "content-type: application/json" \\
  -H "accept: application/json, text/event-stream" \\
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'`}</Code>
            <P>And this calls one:</P>
            <Code title="Terminal">{`curl ${MCP_URL} \\
  -H "content-type: application/json" \\
  -H "accept: application/json, text/event-stream" \\
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"list_gpus","arguments":{"minVramGb":24,"limit":2}}}'`}</Code>
          </>
        ),
      },
      {
        id: "boilerplate",
        title: "Starter code",
        body: (
          <>
            <P>
              To use the tools from your own agent or script, connect with an MCP client library. Both examples below do the same thing: list the tools, find the
              cheapest GPU with at least 24 GB, and get the cost of 8 hours on it.
            </P>
            <H3>TypeScript</H3>
            <Code title="Terminal">npm install @modelcontextprotocol/sdk</Code>
            <Code title="agent.ts">{`import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const client = new Client({ name: "my-agent", version: "1.0.0" });
await client.connect(new StreamableHTTPClientTransport(new URL("${MCP_URL}")));

// Every tool returns one text block holding JSON.
async function call<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const res = await client.callTool({ name, arguments: args });
  const text = (res.content as Array<{ type: string; text: string }>)[0].text;
  if (res.isError) throw new Error(text);
  return JSON.parse(text) as T;
}

const { tools } = await client.listTools();
console.log("tools:", tools.map((t) => t.name).join(", "));

type Gpu = { listingId: string; gpu: string; usdPerHour: number };
const { gpus } = await call<{ gpus: Gpu[] }>("list_gpus", { minVramGb: 24, limit: 1 });

type Quote = { costCc: number; costUsd: number };
const quote = await call<Quote>("quote_rental", { listingId: gpus[0].listingId, minutes: 480 });
console.log(gpus[0].gpu, "for 8 hours:", quote.costCc, "${CC} =", quote.costUsd, "USD");

await client.close();`}</Code>
            <H3>Python</H3>
            <Code title="Terminal">{`pip install "mcp>=2"`}</Code>
            <Code title="agent.py">{`import asyncio, json
from mcp import ClientSession
from mcp.client.streamable_http import streamable_http_client

URL = "${MCP_URL}"

async def main():
    async with streamable_http_client(URL) as (read, write):
        async with ClientSession(read, write) as session:
            await session.initialize()

            tools = await session.list_tools()
            print("tools:", ", ".join(t.name for t in tools.tools))

            # Every tool returns one text block holding JSON.
            res = await session.call_tool("list_gpus", {"minVramGb": 24, "limit": 1})
            gpu = json.loads(res.content[0].text)["gpus"][0]

            res = await session.call_tool("quote_rental", {"listingId": gpu["listingId"], "minutes": 480})
            quote = json.loads(res.content[0].text)
            print(gpu["gpu"], "for 8 hours:", quote["costCc"], "${CC} =", quote["costUsd"], "USD")

asyncio.run(main())`}</Code>
            <Callout kind="tip">
              Building an agent with an LLM? Pass the result of <Mono>tools/list</Mono> to the model as its tool definitions, and send each tool call the model makes to{" "}
              <Mono>tools/call</Mono>. The names, descriptions and input schemas are written for a model to read.
            </Callout>
          </>
        ),
      },
      {
        id: "tools",
        title: "Tools",
        body: (
          <>
            <Table
              head={["Tool", "What it returns", "Inputs (all optional unless marked)"]}
              rows={[
                [
                  <Mono key="t">list_gpus</Mono>,
                  `GPUs you can rent right now, cheapest first, priced in ${CC} and in dollars. Each one has a listingId.`,
                  <>
                    <Mono>search</Mono> text in the GPU name, <Mono>minVramGb</Mono>, <Mono>maxCcPerHour</Mono>, <Mono>source</Mono> (&quot;provider&quot; or
                    &quot;community&quot;), <Mono>includeUnavailable</Mono>, <Mono>limit</Mono> (1 to 100, default 20)
                  </>,
                ],
                [
                  <Mono key="t">quote_rental</Mono>,
                  "The exact cost of one GPU for a number of minutes. This is the amount locked when a rental starts; unused minutes are refunded.",
                  <>
                    <Mono>listingId</Mono> (required, from list_gpus), <Mono>minutes</Mono> (required, 1 to 43200), <Mono>wallet</Mono> to see what its bonus
                    credits cover
                  </>,
                ],
                [
                  <Mono key="t">list_ai_models</Mono>,
                  "The AI models you can call with credits, with the price per million input and output tokens.",
                  <>
                    <Mono>search</Mono> text in the model id, name or maker, <Mono>limit</Mono> (1 to 200, default 50)
                  </>,
                ],
                [<Mono key="t">platform_stats</Mono>, "Public usage numbers: jobs, minutes billed, jobs running now.", "None"],
                [<Mono key="t">network_info</Mono>, `The network, the ${N} contract addresses and the fixed ${CC} price.`, "None"],
              ]}
            />
            <H3>What a result looks like</H3>
            <P>
              Every tool returns one text block that holds JSON. This is <Mono>list_gpus</Mono> with <Mono>minVramGb: 24</Mono> and <Mono>limit: 1</Mono>. The prices
              here are an example; the server always returns the live ones.
            </P>
            <Code title="list_gpus result">{`{
  "total": 34,
  "shown": 1,
  "usdPerCc": 0.01,
  "gpus": [
    {
      "listingId": "0xf8b4d03559fc748681dfffd99cae609375edfdae51868aeec61fda7bd01eff98",
      "gpu": "A6000 48GB",
      "vramGb": 48,
      "source": "provider",
      "provider": "unitary",
      "region": "montreal-canada-2",
      "available": true,
      "ccPerMinute": 1,
      "ccPerHour": 60,
      "usdPerHour": 0.6
    }
  ]
}`}</Code>
            <P>
              And <Mono>quote_rental</Mono> for 480 minutes on that listing:
            </P>
            <Code title="quote_rental result">{`{
  "listingId": "0xf8b4d03559fc748681dfffd99cae609375edfdae51868aeec61fda7bd01eff98",
  "minutes": 480,
  "costCc": 480,
  "costUsd": 4.8,
  "ccPerMinute": 1
}`}</Code>
            <P>
              When a call fails, for example with a listingId that does not exist, the result has <Mono>isError: true</Mono> and the text block holds a plain message
              instead of JSON.
            </P>
          </>
        ),
      },
      {
        id: "try",
        title: "Things to ask",
        body: (
          <UL
            items={[
              `What is the cheapest GPU with at least 24 GB on ${N}?`,
              "How much would 8 hours on an H100 cost?",
              `Which Claude models can I call through ${N}, and what do they cost?`,
              `Which contracts does ${N} use, and on which chain?`,
            ]}
          />
        ),
      },
      {
        id: "troubleshooting",
        title: "If something goes wrong",
        body: (
          <Table
            head={["What you see", "What to do"]}
            rows={[
              [
                "\"Method not allowed\" when you open the URL in a browser",
                "That is normal. The URL is for MCP clients, which send POST requests. Paste it into your client instead.",
              ],
              [
                "HTTP 406 from your own code",
                <>
                  Send the header <Mono>accept: application/json, text/event-stream</Mono>. MCP client libraries add it for you.
                </>,
              ],
              [
                "Your client asks for a command, not a URL",
                <>
                  It can only start local servers. Use the <Mono>mcp-remote</Mono> setup under <A href="/docs/mcp#connect">Connect it</A>.
                </>,
              ],
              ["The assistant does not use the tools", `Check the server shows as connected in the client's settings, then name it in your question: "use ${N} to find…".`],
              ["The assistant says it cannot rent or stop a machine", "That is correct for now: the server is read-only. Rent from the app, the SDK or the API."],
            ]}
          />
        ),
      },
    ],
  },
  {
    slug: "sdk",
    group: "Developers",
    title: "SDK",
    summary: "A TypeScript client for apps and AI agents: sign in, buy credits, rent, and stop.",
    sections: [
      {
        id: "status",
        title: "Availability",
        body: (
          <Callout>
            The SDK, <Mono>@unitary/sdk</Mono>, is not on npm yet. To build with it before the public release, write to{" "}
            <A href={`mailto:${NETWORK.contact}`}>{NETWORK.contact}</A>. Everything it does is also possible with the <A href="/docs/api">API</A> and the contracts
            directly.
          </Callout>
        ),
      },
      {
        id: "example",
        title: "An agent that buys its own compute",
        body: (
          <>
            <P>
              The SDK takes a <A href="https://viem.sh">viem</A> wallet client. The key stays in your process: {N} never sees it.
            </P>
            <Code title="rent.ts">{`import { createWalletClient, defineChain, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { Unitary } from "@unitary/sdk";

const chain = defineChain({
  id: ${NETWORK.chainId},
  name: "${NETWORK.name}",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: ["${NETWORK.rpcUrl}"] } },
});

const wallet = createWalletClient({
  account: privateKeyToAccount(process.env.AGENT_KEY as \`0x\${string}\`),
  chain,
  transport: http(),
});

const unitary = new Unitary({ api: "${NETWORK.apiUrl}", wallet });
await unitary.signIn();

// Cheapest machine that is free right now
const [gpu] = (await unitary.listings())
  .filter((l) => l.available)
  .sort((a, b) => Number(a.ccPerMinute) - Number(b.ccPerMinute));

const { jobId } = await unitary.rent({ listingId: gpu.listingId, minutes: 60 });
const access = await unitary.waitUntilRunning(jobId);
console.log(access.ssh);

// ...do the work...

await unitary.stop(jobId); // unused credits return to the wallet`}</Code>
          </>
        ),
      },
      {
        id: "methods",
        title: "Methods",
        body: (
          <Table
            head={["Method", "Does"]}
            rows={[
              [<Mono key="1">signIn()</Mono>, "Signs in with the wallet. One signature, no gas."],
              [<Mono key="2">listings()</Mono>, "Lists machines and prices."],
              [<Mono key="3">quote(listingId, minutes)</Mono>, "Prices a job before you open it."],
              [<Mono key="4">buyCredits(usdgAmount)</Mono>, `Buys ${CC} with USDG.`],
              [<Mono key="5">sendCredits(to, amount)</Mono>, `Sends ${CC} to another wallet.`],
              [<Mono key="6">connectKey(provider, key)</Mono>, "Connects an LLM API key."],
              [<Mono key="7">rent(options)</Mono>, "Locks credits in escrow and opens a job."],
              [<Mono key="8">waitUntilRunning(jobId)</Mono>, "Waits for the machine and returns its access details."],
              [<Mono key="9">topUp(jobId, minutes)</Mono>, "Adds time to a running job."],
              [<Mono key="10">setAutoRenew(jobId, enabled)</Mono>, "Turns auto-renew on or off."],
              [<Mono key="11">stop(jobId)</Mono>, "Stops the job and refunds unused credits."],
              [<Mono key="12">requestCloseOnchain(jobId)</Mono>, "Starts the trustless exit."],
              [<Mono key="13">forceCloseOnchain(jobId)</Mono>, "Completes it after 30 minutes."],
            ]}
          />
        ),
      },
      {
        id: "rent-options",
        title: "Rent options",
        body: (
          <Table
            head={["Option", "Type", "Meaning"]}
            rows={[
              [<Mono key="1">listingId</Mono>, "string", "The machine to rent, from listings()."],
              [<Mono key="2">minutes</Mono>, "number", "Minutes to prepay, up to 43,200 (30 days)."],
              [<Mono key="3">kind</Mono>, '"gpu" | "agent"', "Defaults to gpu."],
              [<Mono key="4">image</Mono>, "string", "Docker image to run. Optional."],
              [<Mono key="5">env</Mono>, "object", "Environment variables for the container. Optional."],
              [<Mono key="6">sshPublicKey</Mono>, "string", "Public key for SSH access. Optional."],
              [<Mono key="7">ports</Mono>, "string[]", "Ports to expose. Optional."],
              [<Mono key="8">byokKeyId</Mono>, "string", "A connected LLM key to place in the container. Optional."],
              [<Mono key="9">autoRenew</Mono>, "boolean", "Top up from the wallet when time runs low. Optional."],
            ]}
          />
        ),
      },
    ],
  },

  // ------------------------------------------------------------------ help
  {
    slug: "faq",
    group: "Help",
    title: "FAQ",
    summary: "Short answers to the questions people ask most.",
    sections: [
      {
        id: "credits",
        title: "Credits",
        body: (
          <>
            <H3>Is the price of {CC} really fixed?</H3>
            <P>Yes. 1 {CC} is $0.01 of compute. It is minted at that price when USDG is paid in, and machines are priced in {CC} against their dollar cost.</P>
            <H3>Do credits expire?</H3>
            <P>No. {CC} in your wallet stays there until you spend or send it.</P>
            <H3>Can I turn {CC} back into dollars?</H3>
            <P>
              {CC} is prepaid compute and is not redeemable for cash by users. GPU suppliers can take their earnings in USDG. Buy what you plan to use; you can always send
              spare credits to someone who will use them.
            </P>
            <H3>Why did my deposit fail?</H3>
            <P>
              Usually because the price moved past your guaranteed minimum, the quote expired, or the amount was outside the deposit limits. Nothing is charged except gas.
              Press Review again for a fresh quote.
            </P>
          </>
        ),
      },
      {
        id: "compute",
        title: "Compute",
        body: (
          <>
            <H3>Do I need an account with a cloud provider?</H3>
            <P>No. Your wallet and your {CC} are all you need.</P>
            <H3>What happens if I run out of credits mid-job?</H3>
            <P>
              The job stops when its prepaid time ends. With auto-renew on, it tops up from your wallet instead, for as long as the wallet holds enough {CC}.
            </P>
            <H3>Is my data kept after I stop?</H3>
            <P>No. Stopping a job destroys the machine and its disk. Copy your results out first.</P>
            <H3>Why is a GPU shown as sold out?</H3>
            <P>All machines of that type are in use right now. Availability changes through the day; pick another machine or check back.</P>
          </>
        ),
      },
      {
        id: "account",
        title: "Wallet and account",
        body: (
          <>
            <H3>Which wallets work?</H3>
            <P>Any Ethereum wallet extension in your browser, including MetaMask and Rabby. The connect screen lists the wallets it finds.</P>
            <H3>Why do I have to sign a message?</H3>
            <P>It proves you control the wallet. It is not a transaction, costs nothing, and gives the app no permission to move funds.</P>
            <H3>I switched wallets and my balance is different.</H3>
            <P>Balances belong to wallets. Connect the wallet that holds the credits.</P>
          </>
        ),
      },
      {
        id: "contact",
        title: "Still stuck?",
        body: (
          <P>
            Write to <A href={`mailto:${NETWORK.contact}`}>{NETWORK.contact}</A>. Include your wallet address and, for a job, its number. Never send a private key or
            recovery phrase to anyone.
          </P>
        ),
      },
    ],
  },
];

/** English path of a docs page; pass the locale to get the page in that language. */
export const docHref = (slug: string, locale: Locale = "en") => localePath(locale, slug ? `/docs/${slug}` : "/docs");

// The Chinese docs: the same pages, slugs and section ids, written in Chinese (./zh).
const ZH_DOCS: DocPage[] = [...ZH_DOCS_1, ...ZH_DOCS_2];

export const docsFor = (locale: Locale): DocPage[] => (locale === "zh" ? ZH_DOCS : DOCS);
export const docGroupsFor = (locale: Locale) => {
  const docs = docsFor(locale);
  return [...new Set(docs.map((d) => d.group))].map((g) => ({ group: g, pages: docs.filter((d) => d.group === g) }));
};
export const DOC_GROUPS = docGroupsFor("en");
