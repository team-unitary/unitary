"use client";
// Step-by-step guides shown inside the app: listing your own GPU (Earn) and using a rented one (Rent, My jobs, My GPUs).
import clsx from "clsx";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { useLocalePath, useT } from "@/lib/i18n";
import { BRAND } from "@/lib/site";
import { haptic } from "@/components/ui/Button";

const CC = BRAND.credit;

/** A guide panel that folds away, so it never pushes the real controls off the screen. */
function Guide({ title, sub, open, onToggle, className, children }: { title: string; sub: string; open: boolean; onToggle: () => void; className?: string; children: ReactNode }) {
  const t = useT();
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
          <span className="max-sm:hidden">{open ? t("Hide", "收起") : t("Show guide", "查看指南")}</span>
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
  const t = useT();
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
        {done ? t("Copied", "已复制") : t("Copy", "复制")}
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
  const lp = useLocalePath();
  return (
    <p className="mt-5 text-[13px] text-dim">
      <Link href={lp(href)} className="text-cyan underline decoration-cyan/30 underline-offset-4 hover:decoration-cyan">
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
  const t = useT();
  // The caller passes the hold as an English label ("2-day", "1.5-hour"); the Chinese site words it itself.
  const hold = /^([\d.,]+)-(day|hour)$/.exec(holdLabel);
  const holdZh = hold ? `${hold[1]} ${hold[2] === "day" ? "天" : "小时"}` : holdLabel;
  return (
    <Guide title={t("How to list your GPU", "如何挂出你的 GPU")} sub={t("From a bare machine to your first payout, step by step. About 15 minutes.", "从一台裸机到第一笔结算，一步一步来。大约 15 分钟。")} open={open} onToggle={onToggle} className={className}>
      <Steps>
        <Step n={1} title={t("Check that your machine qualifies", "确认你的机器符合要求")}>
          {t(
            <>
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
            </>,
            <>
            <p>需要同时满足以下条件：</p>
            <ul className="space-y-1.5">
              <Li>
                一台 <B>Linux</B> 机器（Ubuntu 22.04 或更新版本最省事），配有<B>受支持的 NVIDIA GPU</B>。上方表单里的 GPU 型号列表列出了所有受支持的显卡，以及每小时的收益。
              </Li>
              <Li>
                已安装 <B>NVIDIA 驱动</B>、<B>Docker</B> 和 <B>NVIDIA container toolkit</B>。
              </Li>
              <Li>
                一个<B>公网 IP 地址</B>和稳定的网络。租用者会直接连接你的机器，所以放在路由器后面的家用电脑需要设置端口转发。请在防火墙中放行入站 TCP 端口 <M>32768-60999</M>：每次租用都会从这个范围内随机分配一个端口。
              </Li>
              <Li>当前这个钱包，并在 Robinhood Chain 上留一点 ETH 用作 Gas 费。注册只需要一笔交易。</Li>
            </ul>
            <p>在 GPU 机器上运行下面的命令。如果输出了一张包含你的 GPU 的表格，说明机器已经准备好了：</p>
            <Cmd>docker run --rm --gpus all nvidia/cuda:12.4.1-base-ubuntu22.04 nvidia-smi</Cmd>
            <p>
              如果运行失败，请先安装驱动和 NVIDIA container toolkit，然后运行 <M>sudo systemctl restart docker</M> 再试一次。
            </p>
            </>,
          )}
        </Step>

        <Step n={2} title={t("Register the node", "注册节点")}>
          {t(
            <>
          <p>
            In <B>List your GPU</B> above, pick the closest GPU model and press <B>Register node</B>. Confirm the transaction in your wallet. The node now appears under{" "}
            <B>Your nodes</B> with the status <M>Pending</M> and the text &ldquo;Waiting for agent&rdquo;.
          </p>
          <p>The model you pick is only a label. The agent reads the real GPU from the machine, and that is what gets listed and priced.</p>
            </>,
            <>
            <p>
              在上方的<B>挂出你的 GPU</B>中选择最接近的 GPU 型号，然后点击<B>注册节点</B>，并在钱包中确认交易。节点随后会出现在<B>你的节点</B>下，状态为 <M>等待中</M>，并显示「等待节点程序」。
            </p>
            <p>你选择的型号只是一个标签。节点程序会从机器上读取真实的 GPU，最终挂出和定价都以它为准。</p>
            </>,
          )}
        </Step>

        <Step n={3} title={t("Run the agent on the GPU machine", "在 GPU 机器上运行节点程序")}>
          {t(
            <>
          <p>
            After registering, a panel named <B>Run this on node #…</B> shows one command. Copy it, log in to the GPU machine and paste it into the terminal. It starts a
            small container called <M>unitary-node</M> that restarts by itself after a reboot.
          </p>
          <p>
            The command contains a secret token and is <B>shown once</B>. Never share it. If you lose it, press <B>New token</B> next to the node to get a fresh command;
            the old token stops working.
          </p>
            </>,
            <>
            <p>
              注册完成后，会出现一个名为<B>在节点 #… 上运行这条命令</B>的面板，里面有一条命令。复制它，登录 GPU 机器并粘贴到终端中运行。它会启动一个名为 <M>unitary-node</M> 的小容器，机器重启后会自动恢复运行。
            </p>
            <p>
              这条命令包含一个密钥令牌，<B>只显示一次</B>，切勿分享给任何人。如果弄丢了，点击节点旁边的<B>新令牌</B>获取一条新命令，旧令牌随即失效。
            </p>
            </>,
          )}
        </Step>

        <Step n={4} title={t("Wait for the benchmark", "等待性能测试")}>
          {t(
            <>
          <p>
            The agent reports your GPU and runs a short speed test. The first run downloads a PyTorch image of several GB, so give it 5 to 15 minutes. Watch it with:
          </p>
          <Cmd>docker logs -f unitary-node</Cmd>
          <p>
            When the test passes, the node turns <M>Active</M> and <M>online</M> under <B>Your nodes</B>, and it shows up in the <B>Rent</B> tab with a Community badge.
            Nothing else to set up: the price is set automatically from the GPU model.
          </p>
            </>,
            <>
            <p>节点程序会上报你的 GPU 并运行一次简短的速度测试。首次运行需要下载一个几 GB 的 PyTorch 镜像，请等待 5 到 15 分钟。可以用下面的命令查看进度：</p>
            <Cmd>docker logs -f unitary-node</Cmd>
            <p>
              测试通过后，节点在<B>你的节点</B>下会变为 <M>已激活</M> 和 <M>在线</M>，并带着「社区」标签出现在<B>租用</B>页中。无需其他设置：价格会根据 GPU 型号自动确定。
            </p>
            </>,
          )}
        </Step>

        <Step n={5} title={t("Get rented and claim your earnings", "被租用并领取收益")}>
          {t(
            <>
          <p>
            Rentals start by themselves. Each one runs in its own Docker container on your machine, and stops and cleans up when the renter is done. You earn{" "}
            <B>{sharePct}%</B> of what renters pay, added to <B>Earnings</B> every time a rental is settled (about every 15 minutes while it runs).
          </p>
          <p>
            Claim whenever you like: as <B>{CC} with a +{bonusPct}% bonus</B>, instantly, or as <B>USDG</B>{holdLabel ? ` after a ${holdLabel} hold` : ", also instantly"}.
          </p>
            </>,
            <>
            <p>
              租用会自动开始。每次租用都在你机器上独立的 Docker 容器中运行，租用者用完后会自动停止并清理。你可以获得租用者所付费用的 <B>{sharePct}%</B>，每次租用结算时（运行期间大约每 15 分钟一次）计入<B>收益</B>。
            </p>
            <p>
              随时可以领取：领取 <B>{CC} 可额外获得 +{bonusPct}% 奖励</B>，即时到账；也可以领取 <B>USDG</B>{holdLabel ? `，需等待 ${holdZh} 的锁定期` : "，同样即时到账"}。
            </p>
            </>,
          )}
        </Step>
      </Steps>

      <Sub title={t("Keeping your node listed", "保持节点在线挂出")}>
          {t(
            <>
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
            </>,
            <>
            <Li>
              保持节点程序一直运行。如果它 3 分钟没有响应，节点会显示为 <M>离线</M>，并从租用列表中隐藏，直到恢复为止。
            </Li>
            <Li>空闲的节点大约每 6 小时会被随机抽测一次速度。通过会提升你的信誉，未通过则会降低。</Li>
            <Li>连续三次测试未通过，节点会被暂停。请修好机器，然后联系客服重新激活。</Li>
            <Li>
              自己要用 GPU，或者需要维护？点击节点上的<B>暂停</B>，完成后再点击<B>恢复</B>。有租用正在运行时不要关机：租用会当场结束，你也不再从中获得收益。
            </Li>
            <Li>
              如果要彻底停止供应，先暂停节点，然后在机器上运行 <M>docker rm -f unitary-node</M>。
            </Li>
            </>,
          )}
        </Sub>

      <Sub title={t("If something is not working", "遇到问题时")}>
          {t(
            <>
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
            </>,
            <>
            <Li>
              <B>一直停在「等待中」。</B>节点程序还没有通过性能测试。请查看 <M>docker logs unitary-node</M>。日志中的 <M>benchmark outside expected range</M> 表示 GPU 比正常水平慢（关闭其他占用 GPU 的程序，然后重启节点程序）；<M>GPU model not supported yet</M> 表示这款显卡暂时无法挂出。
            </Li>
            <Li>
              <B>节点程序不断重启。</B>通常是令牌不对或已被替换。点击<B>新令牌</B>，运行 <M>docker rm -f unitary-node</M>，然后运行新命令。
            </Li>
            <Li>
              <B>提示 <M>could not select device driver</M>，或找不到 GPU。</B>缺少 NVIDIA container toolkit。安装它，重启 Docker，然后重新运行第 1 步的检查命令。
            </Li>
            <Li>
              <B>显示离线。</B>机器已关机、断网，或容器已停止。运行 <M>docker ps</M>，看看有没有 <M>unitary-node</M>。
            </Li>
            <Li>
              <B>租用者无法连接。</B>你的机器无法从公网访问。请检查第 1 步中的公网 IP、防火墙和端口转发。
            </Li>
            </>,
          )}
        </Sub>

      <More href="/docs/earn">{t("Read the full supplier docs", "阅读完整的供应方文档")}</More>
    </Guide>
  );
}

// ------------------------------------------------------------------ use a rented GPU

export function RentGuide({ open, onToggle, className }: { open: boolean; onToggle: () => void; className?: string }) {
  const t = useT();
  return (
    <Guide title={t("How to rent and use a GPU", "如何租用并使用 GPU")} sub={t("From picking a machine to running your code on it, and stopping without losing work.", "从挑选机器到在上面运行代码，再到停止时不丢失成果。")} open={open} onToggle={onToggle} className={className}>
      <Steps>
        <Step n={1} title={t("Create an SSH key (once)", "创建 SSH 密钥（只需一次）")}>
          {t(
            <>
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
            </>,
            <>
            <p>登录机器用的是 SSH 密钥，而不是密码。如果你还没有密钥，在自己的电脑上（Mac、Linux 或 Windows PowerShell）运行下面的命令，每个提问都直接按回车：</p>
            <Cmd>ssh-keygen -t ed25519</Cmd>
            <p>然后输出公钥部分，并复制整行：</p>
            <Cmd>cat ~/.ssh/id_ed25519.pub</Cmd>
            <p>
              它以 <M>ssh-ed25519</M> 开头。公钥可以放心分享，但切勿分享不带 <M>.pub</M> 的那个文件。
            </p>
            </>,
          )}
        </Step>

        <Step n={2} title={t("Rent a machine", "租用机器")}>
          {t(
            <>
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
            </>,
            <>
            <p>
              打开<B>租用</B>页，挑选一款 GPU。卡片上会显示每分钟的价格，以及你的余额能用多久。<B>数据中心</B> GPU 来自云服务商；<B>社区</B> GPU 属于其他用户。
            </p>
            <ul className="space-y-1.5">
              <Li>
                <B>时长（小时）：</B>要预付多长时间。可以提前停止，未使用的部分会退还。
              </Li>
              <Li>
                <B>容器镜像：</B>留空则使用默认镜像，其中已装好 Python、PyTorch 和 CUDA。
              </Li>
              <Li>
                <B>SSH 公钥：</B>粘贴第 1 步中复制的那一行。没有它就无法登录。
              </Li>
              <Li>
                <B>自动续费：</B>长时间运行时请开启，这样预付时长用完后机器不会停止。
              </Li>
            </ul>
            <p>
              点击<B>立即租用</B>，并在钱包中确认。首次租用会多一步授权。{CC} 不够？请先到「积分」页购买。
            </p>
            </>,
          )}
        </Step>

        <Step n={3} title={t("Wait until it is running", "等待机器开始运行")}>
          {t(
            <>
          <p>
            Open <B>My GPUs</B>. The machine goes from <M>opened</M> to <M>provisioning</M> to <M>running</M>, usually in a few minutes. Startup time is not billed. If the
            machine never starts, the job is cancelled and all your credits come back.
          </p>
            </>,
            <>
            <p>
              打开<B>我的 GPU</B>。机器会从 <M>启动中</M> 变为 <M>运行中</M>，通常只需几分钟。启动阶段不计费。如果机器始终无法启动，任务会被取消，积分全部退还。
            </p>
            </>,
          )}
        </Step>

        <Step n={4} title={t("Connect", "连接")}>
          {t(
            <>
          <p>
            Press <B>Connect</B> on the running job. Copy the SSH command it shows and paste it into your terminal. Type <M>yes</M> the first time it asks about the
            host. It looks like this:
          </p>
          <Cmd>ssh root@203.0.113.10 -p 40022</Cmd>
          <p>You are now inside the machine. Check the GPU:</p>
          <Cmd>nvidia-smi</Cmd>
            </>,
            <>
            <p>
              在运行中的任务上点击<B>连接</B>。复制显示的 SSH 命令并粘贴到终端中。第一次询问是否信任主机时，输入 <M>yes</M>。命令看起来是这样的：
            </p>
            <Cmd>ssh root@203.0.113.10 -p 40022</Cmd>
            <p>现在你已经进入机器了。检查一下 GPU：</p>
            <Cmd>nvidia-smi</Cmd>
            </>,
          )}
        </Step>

        <Step n={5} title={t("Run your work", "运行你的任务")}>
          {t(
            <>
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
            </>,
            <>
            <p>
              这是一台拥有 root 权限的普通 Linux 机器：用 <M>git clone</M> 拉取代码，用 <M>pip install</M> 安装依赖，然后运行即可。三个省心的小技巧：
            </p>
            <ul className="space-y-1.5">
              <Li>
                <B>让长任务持续运行。</B>在 <M>tmux</M> 中启动（或使用 <M>nohup</M>），这样即使连接断开，任务也会继续运行。
              </Li>
              <Li>
                <B>传入和传出文件：</B>在自己的电脑上使用 <M>scp</M>，主机和端口以「连接」中显示的为准：
              </Li>
            </ul>
            <Cmd>scp -P 40022 root@203.0.113.10:/root/model.pt .</Cmd>
            <ul className="space-y-1.5">
              <Li>
                <B>Jupyter。</B>「连接」还会为每个开放的网页端口列出一个链接；8888 端口用于 Jupyter。如果链接打不开，请通过 SSH 自行启动，然后用它输出的 token 重新打开链接：
              </Li>
            </ul>
            <Cmd>jupyter lab --ip 0.0.0.0 --port 8888 --allow-root --no-browser</Cmd>
            </>,
          )}
        </Step>

        <Step n={6} title={t("Stop when you are done", "用完后停止")}>
          {t(
            <>
          <p>
            <B>Copy out everything you need first.</B> Stopping destroys the machine and its disk. Then press <B>Stop</B> in My GPUs. Unused minutes are returned to your
            wallet, and the job shows a receipt link with exactly what was burned.
          </p>
          <p>A job also stops by itself when its prepaid time runs out, unless auto-renew is on.</p>
            </>,
            <>
            <p>
              <B>先把需要的东西全部拷贝出来。</B>停止会销毁机器及其磁盘。然后在「我的 GPU」中点击<B>停止</B>。未使用的分钟数会退回你的钱包，任务上会显示一个收据链接，其中准确记录了销毁的积分数量。
            </p>
            <p>预付时长用完后任务也会自动停止，除非开启了自动续费。</p>
            </>,
          )}
        </Step>
      </Steps>

      <Sub title={t("Good to know", "值得了解")}>
          {t(
            <>
        <Li>Billing is per started minute, at the price shown when you rented. It never changes during a job.</Li>
        <Li>
          <B>Running your own LLM:</B> pick the <B>Open LLM API</B> template at the top of the Rent tab and choose a model. Connect then shows your API address and
          key. For any other model server, put its image in Container image, for example <M>vllm/vllm-openai:latest</M>.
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
            </>,
            <>
            <Li>按已开始的分钟计费，价格以租用时显示的为准，任务期间不会变动。</Li>
            <Li>
              <B>运行自己的大模型：</B>在「租用」页顶部选择<B>开源大模型 API</B> 模板并选好模型，之后点击「连接」即可看到 API 地址和密钥。如需其他模型服务，可在「容器镜像」中填入它的镜像，例如 <M>vllm/vllm-openai:latest</M>。
            </Li>
            <Li>
              <B>社区 GPU</B> 由其他用户运行，机器的所有者可以看到上面运行的内容。私密数据和 API 密钥请放在数据中心 GPU 上。
            </Li>
            <Li>
              <B>提示 <M>Permission denied (publickey)</M>：</B>说明租用时没有填你的密钥，或填的是另一把密钥。请停止任务，用正确的密钥重新租用。
            </Li>
            <Li>
              <B>刚变为运行中就提示 <M>Connection refused</M>：</B>机器还在启动。等一分钟再试。
            </Li>
            </>,
          )}
        </Sub>

      <More href="/docs/rent">{t("Read the full renting docs", "阅读完整的租用文档")}</More>
    </Guide>
  );
}
