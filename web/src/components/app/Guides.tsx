"use client";
// Step-by-step guides shown inside the app: listing your own GPU (Earn) and using a rented one (Rent, My jobs, My GPUs).
import clsx from "clsx";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { BRAND } from "@/lib/site";
import { haptic } from "@/components/ui/Button";

const CC = BRAND.credit;

/** A guide panel that folds away, so it never pushes the real controls off the screen. */
function Guide({ title, sub, open, onToggle, className, children }: { title: string; sub: string; open: boolean; onToggle: () => void; className?: string; children: ReactNode }) {
  return (
    <section className={clsx("glass rounded-[22px] md:rounded-[28px]", className)}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          haptic(6);
          onToggle();
        }}
        className="flex w-full items-center justify-between gap-4 p-5 text-left sm:p-6"
      >
        <span className="min-w-0">
          <span className="block font-display text-[19px] font-medium tracking-[-0.03em] text-fg">{title}</span>
          <span className="mt-1.5 block text-[13.5px] leading-relaxed text-muted">{sub}</span>
        </span>
        <span className="flex shrink-0 items-center gap-2 text-[13px] text-cyan">
          <span className="max-sm:hidden">{open ? "Hide" : "Show guide"}</span>
          <svg viewBox="0 0 24 24" className={clsx("size-4 transition-transform duration-300", open && "rotate-180")} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M6 9l6 6 6-6" />
          </svg>
        </span>
      </button>
      {open && <div className="px-5 pb-5 sm:px-6 sm:pb-6">{children}</div>}
    </section>
  );
}

function Steps({ children }: { children: ReactNode }) {
  return <ol className="space-y-5">{children}</ol>;
}

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <li className="flex gap-3.5">
      <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-lp-blue/20 text-[12px] font-medium text-cyan tabular-nums">{n}</span>
      <div className="min-w-0 flex-1">
        <h3 className="text-[15px] font-medium tracking-[-0.02em] text-fg">{title}</h3>
        <div className="mt-1.5 space-y-2.5 text-[13.5px] leading-relaxed text-muted">{children}</div>
      </div>
    </li>
  );
}

/** A command the reader copies into a terminal. It wraps, so nothing is hidden on a phone. */
function Cmd({ children }: { children: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="flex items-start justify-between gap-3 rounded-[12px] bg-black/30 px-3.5 py-2.5 font-mono text-[12.5px]">
      <code className="min-w-0 break-all text-fg">{children}</code>
      <button
        type="button"
        className="shrink-0 font-sans text-[12px] text-cyan"
        onClick={() => {
          void navigator.clipboard.writeText(children);
          setDone(true);
          setTimeout(() => setDone(false), 1200);
        }}
      >
        {done ? "Copied" : "Copy"}
      </button>
    </div>
  );
}

function B({ children }: { children: ReactNode }) {
  return <strong className="font-medium text-fg">{children}</strong>;
}

function M({ children }: { children: ReactNode }) {
  return <code className="rounded-md bg-white/[0.07] px-1.5 py-0.5 font-mono text-[12px] text-fg">{children}</code>;
}

function Sub({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mt-6 rounded-[14px] bg-white/[0.03] p-4">
      <h3 className="text-[14px] font-medium text-fg">{title}</h3>
      <ul className="mt-2 space-y-1.5 text-[13px] leading-relaxed text-muted">{children}</ul>
    </div>
  );
}

function Li({ children }: { children: ReactNode }) {
  return (
    <li className="flex gap-2.5">
      <span className="mt-[8px] size-1 shrink-0 rounded-full bg-white/30" aria-hidden />
      <span className="min-w-0">{children}</span>
    </li>
  );
}

function More({ href, children }: { href: string; children: ReactNode }) {
  return (
    <p className="mt-5 text-[13px] text-dim">
      <Link href={href} className="text-cyan underline decoration-cyan/30 underline-offset-4 hover:decoration-cyan">
        {children}
      </Link>
    </p>
  );
}

// ------------------------------------------------------------------ list your own GPU

export function EarnGuide({
  open,
  onToggle,
  sharePct,
  bonusPct,
  holdLabel,
  className,
}: {
  open: boolean;
  onToggle: () => void;
  sharePct: string;
  bonusPct: string;
  holdLabel: string;
  className?: string;
}) {
  return (
    <Guide title="How to list your GPU" sub="From a bare machine to your first payout, step by step. About 15 minutes." open={open} onToggle={onToggle} className={className}>
      <Steps>
        <Step n={1} title="Check that your machine qualifies">
          <p>You need all of these:</p>
          <ul className="space-y-1.5">
            <Li>
              A <B>Linux</B> machine (Ubuntu 22.04 or newer is easiest) with a <B>supported NVIDIA GPU</B>. The GPU model list in the form above shows every supported
              card and what it earns per hour.
            </Li>
            <Li>
              The <B>NVIDIA driver</B>, <B>Docker</B> and the <B>NVIDIA container toolkit</B> installed.
            </Li>
            <Li>
              A <B>public IP address</B> and a stable connection. Renters connect straight to your machine, so a home PC behind a router needs port forwarding. Allow
              inbound TCP ports <M>32768-60999</M> in your firewall: each rental gets a random port from that range.
            </Li>
            <Li>
              This wallet, with a little ETH on Robinhood Chain for gas. Registering is one transaction.
            </Li>
          </ul>
          <p>Run this on the GPU machine. If it prints a table with your GPU, the machine is ready:</p>
          <Cmd>docker run --rm --gpus all nvidia/cuda:12.4.1-base-ubuntu22.04 nvidia-smi</Cmd>
          <p>
            If it fails, install the driver and the NVIDIA container toolkit first, then run <M>sudo systemctl restart docker</M> and try again.
          </p>
        </Step>

        <Step n={2} title="Register the node">
          <p>
            In <B>List your GPU</B> above, pick the closest GPU model and press <B>Register node</B>. Confirm the transaction in your wallet. The node now appears under{" "}
            <B>Your nodes</B> with the status <M>Pending</M> and the text &ldquo;Waiting for agent&rdquo;.
          </p>
          <p>The model you pick is only a label. The agent reads the real GPU from the machine, and that is what gets listed and priced.</p>
        </Step>

        <Step n={3} title="Run the agent on the GPU machine">
          <p>
            After registering, a panel named <B>Run this on node #…</B> shows one command. Copy it, log in to the GPU machine and paste it into the terminal. It starts a
            small container called <M>unitary-node</M> that restarts by itself after a reboot.
          </p>
          <p>
            The command contains a secret token and is <B>shown once</B>. Never share it. If you lose it, press <B>New token</B> next to the node to get a fresh command;
            the old token stops working.
          </p>
        </Step>

        <Step n={4} title="Wait for the benchmark">
          <p>
            The agent reports your GPU and runs a short speed test. The first run downloads a PyTorch image of several GB, so give it 5 to 15 minutes. Watch it with:
          </p>
          <Cmd>docker logs -f unitary-node</Cmd>
          <p>
            When the test passes, the node turns <M>Active</M> and <M>online</M> under <B>Your nodes</B>, and it shows up in the <B>Rent</B> tab with a Community badge.
            Nothing else to set up: the price is set automatically from the GPU model.
          </p>
        </Step>

        <Step n={5} title="Get rented and claim your earnings">
          <p>
            Rentals start by themselves. Each one runs in its own Docker container on your machine, and stops and cleans up when the renter is done. You earn{" "}
            <B>{sharePct}%</B> of what renters pay, added to <B>Earnings</B> every time a rental is settled (about every 15 minutes while it runs).
          </p>
          <p>
            Claim whenever you like: as <B>{CC} with a +{bonusPct}% bonus</B>, instantly, or as <B>USDG</B>{holdLabel ? ` after a ${holdLabel} hold` : ", also instantly"}.
          </p>
        </Step>
      </Steps>

      <Sub title="Keeping your node listed">
        <Li>
          Leave the agent running. If it is silent for 3 minutes the node shows <M>offline</M> and is hidden from the Rent list until it is back.
        </Li>
        <Li>About every 6 hours an idle node gets a surprise speed test. Passing raises your reputation, failing lowers it.</Li>
        <Li>Three failed tests in a row pause the node. Fix the machine, then contact support to reactivate it.</Li>
        <Li>
          Need the GPU yourself, or doing maintenance? Press <B>Pause</B> on the node, and <B>Resume</B> when you are done. Do not switch the machine off while a rental is
          running: the rental ends on the spot and you stop earning from it.
        </Li>
        <Li>
          To stop supplying for good, pause the node, then run <M>docker rm -f unitary-node</M> on the machine.
        </Li>
      </Sub>

      <Sub title="If something is not working">
        <Li>
          <B>Stuck on Pending.</B> The agent has not passed the benchmark yet. Check <M>docker logs unitary-node</M>. &ldquo;benchmark outside expected range&rdquo; means
          the GPU is slower than it should be (close other GPU programs and restart the agent). &ldquo;GPU model not supported yet&rdquo; means that card cannot be
          listed for now.
        </Li>
        <Li>
          <B>Agent keeps restarting.</B> Usually the token is wrong or already replaced. Press <B>New token</B>, run <M>docker rm -f unitary-node</M>, then run the new
          command.
        </Li>
        <Li>
          <B>&ldquo;could not select device driver&rdquo; or no GPU found.</B> The NVIDIA container toolkit is missing. Install it, restart Docker and rerun the check
          from step 1.
        </Li>
        <Li>
          <B>Shows offline.</B> The machine is off, has no internet, or the container stopped. Run <M>docker ps</M> and look for <M>unitary-node</M>.
        </Li>
        <Li>
          <B>Renters cannot connect.</B> Your machine is not reachable from the internet. Check the public IP, the firewall and port forwarding from step 1.
        </Li>
      </Sub>

      <More href="/docs/earn">Read the full supplier docs</More>
    </Guide>
  );
}

// ------------------------------------------------------------------ use a rented GPU

export function RentGuide({ open, onToggle, className }: { open: boolean; onToggle: () => void; className?: string }) {
  return (
    <Guide title="How to rent and use a GPU" sub="From picking a machine to running your code on it, and stopping without losing work." open={open} onToggle={onToggle} className={className}>
      <Steps>
        <Step n={1} title="Create an SSH key (once)">
          <p>
            You log in to your machine with an SSH key, not a password. If you do not have one yet, run this on your own computer (Mac, Linux, or Windows PowerShell)
            and press Enter at every question:
          </p>
          <Cmd>ssh-keygen -t ed25519</Cmd>
          <p>Then print the public half and copy the whole line:</p>
          <Cmd>cat ~/.ssh/id_ed25519.pub</Cmd>
          <p>
            It starts with <M>ssh-ed25519</M>. The public key is safe to share. Never share the file without <M>.pub</M>.
          </p>
        </Step>

        <Step n={2} title="Rent a machine">
          <p>
            Open the <B>Rent</B> tab and pick a GPU. Cards show the price per minute and how long your balance lasts. <B>Datacenter</B> GPUs come from cloud providers;{" "}
            <B>Community</B> GPUs belong to other users.
          </p>
          <ul className="space-y-1.5">
            <Li>
              <B>Hours:</B> how much time to prepay. You can stop early and get the unused part back.
            </Li>
            <Li>
              <B>Container image:</B> leave it empty for the default image with Python, PyTorch and CUDA already installed.
            </Li>
            <Li>
              <B>SSH public key:</B> paste the line from step 1. Without it you cannot log in.
            </Li>
            <Li>
              <B>Auto-renew:</B> turn it on for long runs, so the machine does not stop when the prepaid time ends.
            </Li>
          </ul>
          <p>
            Press <B>Rent now</B> and confirm in your wallet. The first time there is one extra approval. Not enough {CC}? Buy some in the Credits tab first.
          </p>
        </Step>

        <Step n={3} title="Wait until it is running">
          <p>
            Open <B>My GPUs</B>. The machine goes from <M>opened</M> to <M>provisioning</M> to <M>running</M>, usually in a few minutes. Startup time is not billed. If the
            machine never starts, the job is cancelled and all your credits come back.
          </p>
        </Step>

        <Step n={4} title="Connect">
          <p>
            Press <B>Connect</B> on the running job. Copy the SSH command it shows and paste it into your terminal. Type <M>yes</M> the first time it asks about the
            host. It looks like this:
          </p>
          <Cmd>ssh root@203.0.113.10 -p 40022</Cmd>
          <p>You are now inside the machine. Check the GPU:</p>
          <Cmd>nvidia-smi</Cmd>
        </Step>

        <Step n={5} title="Run your work">
          <p>
            It is a normal Linux machine with root access: <M>git clone</M> your code, <M>pip install</M> what you need, and run it. Three things that save trouble:
          </p>
          <ul className="space-y-1.5">
            <Li>
              <B>Keep long jobs alive.</B> Start them inside <M>tmux</M> (or with <M>nohup</M>), so they keep running if your connection drops.
            </Li>
            <Li>
              <B>Copy files in and out</B> from your own computer with <M>scp</M>, using the host and port from Connect:
            </Li>
          </ul>
          <Cmd>scp -P 40022 root@203.0.113.10:/root/model.pt .</Cmd>
          <ul className="space-y-1.5">
            <Li>
              <B>Jupyter.</B> Connect also lists a link for each open web port; port 8888 is for Jupyter. If the link does not load, start it yourself over SSH and open
              the link again with the token it prints:
            </Li>
          </ul>
          <Cmd>jupyter lab --ip 0.0.0.0 --port 8888 --allow-root --no-browser</Cmd>
        </Step>

        <Step n={6} title="Stop when you are done">
          <p>
            <B>Copy out everything you need first.</B> Stopping destroys the machine and its disk. Then press <B>Stop</B> in My GPUs. Unused minutes are returned to your
            wallet, and the job shows a receipt link with exactly what was burned.
          </p>
          <p>A job also stops by itself when its prepaid time runs out, unless auto-renew is on.</p>
        </Step>
      </Steps>

      <Sub title="Good to know">
        <Li>Billing is per started minute, at the price shown when you rented. It never changes during a job.</Li>
        <Li>
          <B>Running your own LLM:</B> put a model-server image in Container image, for example <M>vllm/vllm-openai:latest</M>, and pick a GPU with enough memory for
          the model.
        </Li>
        <Li>
          <B>Community GPUs</B> are run by other users, and the owner of a machine can see what runs on it. Keep private data and API keys on Datacenter GPUs.
        </Li>
        <Li>
          <B>&ldquo;Permission denied (publickey)&rdquo;</B> means the job was rented without your key, or with a different one. Stop it and rent again with the right
          key.
        </Li>
        <Li>
          <B>Connection refused right after it turns running:</B> the machine is still booting. Wait a minute and try again.
        </Li>
      </Sub>

      <More href="/docs/rent">Read the full renting docs</More>
    </Guide>
  );
}
