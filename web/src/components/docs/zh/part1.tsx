// Chinese docs, first half: the same pages, slugs and section ids as DOCS in ../pages, in the same order.
import { BRAND, CC_USES, TOKEN } from "@/lib/site";
import { CONTRACTS, NETWORK, PAYMENT_TOKENS, addressUrl } from "@/lib/network";
import { localePath } from "@/lib/locale";
import { TokenLogo } from "@/components/app/TokenLogo";
import { A, B, Callout, Cards, Code, Mono, P, Steps, Table, UL } from "../kit";
import type { DocPage } from "../pages";

const CC = BRAND.credit;
const N = BRAND.name;
const short = (a: string) => `${a.slice(0, 10)}…${a.slice(-8)}`;
const Addr = ({ a }: { a: string }) => (
  <a href={addressUrl(a)} target="_blank" rel="noreferrer" className="font-mono text-[13px] text-cyan underline decoration-cyan/30 underline-offset-4 hover:decoration-cyan" title={a}>
    {short(a)}
  </a>
);
// Local on purpose: ../pages imports this file, so nothing but types may be read from it while this module loads.
const href = (slug: string) => (slug ? `/zh/docs/${slug}` : "/zh/docs");
const APP = localePath("zh", "/app");
const HOME = localePath("zh", "/");

export const ZH_DOCS_1: DocPage[] = [
  // ------------------------------------------------------------------ 入门
  {
    slug: "",
    group: "入门",
    title: `欢迎使用 ${N}`,
    summary: `${N} 把 GPU 算力变成代币。一种积分 ${CC}，就能支付平台上所有的 GPU、模型和 AI 智能体。`,
    sections: [
      {
        id: "what-is-unitary",
        title: `${N} 是什么`,
        body: (
          <>
            <P>
              GPU 机时通常被锁在某一家云服务商的账户里：单独注册、单独计费、单独预存余额。{N} 用一种链上积分把这一切统一起来。你在钱包里持有 <B>{CC}</B>
              （Compute Credit，算力积分），就可以在平台上的任意一台机器上按分钟消费。
            </P>
            <UL
              items={[
                <>
                  <B>1 {CC} = $0.01，价格固定。</B>100 {CC} 永远等于价值 1 USDG 的算力，价格不会浮动。
                </>,
                <>
                  <B>钱包就是你的账户。</B>不需要邮箱，也不需要密码，只需一次免费签名即可登录。
                </>,
                <>
                  <B>用你手里的资产支付。</B>可以用 USDG、ETH，或 TSLA、NVDA 等股票代币购买 {CC}，一笔交易完成。
                </>,
                <>
                  <B>用多少付多少。</B>按分钟计费。停止机器后，未使用的积分会退回你的钱包。
                </>,
                <>
                  <B>一切都在链上结算。</B>
                  {N} 运行在 {NETWORK.name} 上，每个任务结束时都会生成一份公开的收据。
                </>,
              ]}
            />
            <P>
              {N} 有两种官方代币。<B>{CC}</B> 是价格固定的积分，用来支付算力。<B>{TOKEN.symbol}</B> 是 {N} 的代币，在公开市场交易；它的合约地址是{" "}
              <Addr a={TOKEN.address} />。详见 <A href={href("untr")}>{TOKEN.symbol} 代币</A>。
            </P>
          </>
        ),
      },
      {
        id: "what-you-can-do",
        title: "你可以做什么",
        body: (
          <>
            <Table head={["用途", "说明", "状态"]} rows={CC_USES.map((u) => [u.use.zh, u.how.zh, u.live ? "已上线" : "计划中"])} />
            <P>
              除了购买算力，你也可以提供算力：挂出你自己的 GPU，它被租用的每一分钟都能为你带来收益。详见 <A href={href("earn")}>挂出你的 GPU</A>。
            </P>
          </>
        ),
      },
      {
        id: "start-here",
        title: "从这里开始",
        body: (
          <Cards
            items={[
              { href: href("quickstart"), title: "快速开始", body: "从空钱包到一台运行中的 GPU，大约只需五分钟。" },
              { href: href("cc"), title: `${CC} 代币`, body: "它是什么、如何铸造和销毁，以及价格为什么固定。" },
              { href: href("untr"), title: `${TOKEN.symbol} 代币`, body: `${N} 的官方代币、它的合约地址，以及它和 ${CC} 的区别。` },
              { href: href("rent"), title: "租用 GPU", body: "价格、按分钟计费、访问方式、停止与退还。" },
              { href: href("safety"), title: "安全与退还", body: "你的积分受到哪些保护，包括出现问题的时候。" },
            ]}
          />
        ),
      },
    ],
  },
  {
    slug: "quickstart",
    group: "入门",
    title: "快速开始",
    summary: "连接钱包，获得积分，启动你的第一台 GPU。",
    sections: [
      {
        id: "before-you-start",
        title: "开始之前",
        body: (
          <>
            <P>你需要准备两样东西：</P>
            <UL
              items={[
                <>
                  <B>一个浏览器钱包</B>，例如 MetaMask 或 Rabby。应用会自动帮你添加 {NETWORK.name} 网络。
                </>,
                <>
                  <B>{NETWORK.name} 上的资金</B>：用来购买积分的 USDG、ETH 或受支持的股票代币，再加少量 ETH 用于支付网络 Gas 费。
                </>,
              ]}
            />
          </>
        ),
      },
      {
        id: "steps",
        title: "五个步骤",
        body: (
          <Steps
            items={[
              {
                title: "连接钱包",
                body: (
                  <>
                    打开<A href={APP}>应用</A>，点击<B>连接钱包</B>。同意切换网络，然后签署登录消息。签名是免费的：它不是一笔交易，不消耗 Gas 费。
                  </>
                ),
              },
              {
                title: `购买 ${CC}`,
                body: (
                  <>
                    在<B>积分</B>页选择代币和数量，点击<B>查看报价</B>。签名之前，你就能看到将要收到的确切积分数量。确认后，积分会在同一笔交易中到账。详见{" "}
                    <A href={href("buy")}>购买 {CC}</A>。
                  </>
                ),
              },
              {
                title: "选择机器",
                body: (
                  <>
                    打开<B>租用</B>页。每台 GPU 都会显示每分钟的 {CC} 价格，以及你当前余额可以运行多久。选好一台，设置想要预付的小时数，然后点击
                    <B>立即租用</B>。
                  </>
                ),
              },
              {
                title: "连接机器",
                body: (
                  <>
                    你的机器会出现在<B>我的 GPU</B> 中。当状态变为 <Mono>running</Mono>（运行中）时，点击<B>连接</B>，即可获得 SSH 命令以及 Jupyter 等网页端口的链接。
                  </>
                ),
              },
              {
                title: "用完后停止",
                body: (
                  <>
                    点击<B>停止</B>。你只需为已使用的分钟数付费，其余预付的积分会退回你的钱包。
                  </>
                ),
              },
            ]}
          />
        ),
      },
      {
        id: "received-credits",
        title: `如果有人给你发送了 ${CC}`,
        body: (
          <P>
            你不需要购买任何东西。连接收到积分的那个钱包并登录即可。你的余额就是该钱包里的 {CC}，可以立刻用来租用。详见 <A href={href("send")}>发送 {CC}</A>。
          </P>
        ),
      },
    ],
  },

  // ------------------------------------------------------------------ 积分
  {
    slug: "cc",
    group: "积分",
    title: `${CC} 代币`,
    summary: `${CC} 是对算力的兑付凭证：持有它的钱包可以把它换成 GPU 分钟数。`,
    sections: [
      {
        id: "basics",
        title: "基本信息",
        body: (
          <>
            <Table
              head={["属性", "值"]}
              rows={[
                ["名称", `算力积分 Compute Credit（${CC}）`],
                ["标准", "ERC-20，18 位小数"],
                ["网络", `${NETWORK.name}（链 ID ${NETWORK.chainId}）`],
                ["价格", `1 ${CC} = $0.01，固定。100 ${CC} = 1 USDG。`],
                ["合约", <Addr key="a" a={CONTRACTS[0].address} />],
              ]}
            />
            <Callout>
              {CC} 并不是 {N} 唯一的代币。{N} 自身的代币是 <B>{TOKEN.symbol}</B>，合约地址为 <Addr a={TOKEN.address} />。详见{" "}
              <A href={href("untr")}>{TOKEN.symbol} 代币</A>。
            </Callout>
          </>
        ),
      },
      {
        id: "mint-and-burn",
        title: "它如何产生、如何消耗",
        body: (
          <>
            <P>
              {CC} 不能随意增发。只有两个合约可以铸造它：一个是金库合约，在 USDG 实际支付进来时铸造；另一个是结算金库合约，在 GPU 供应方选择以积分领取收益时铸造。
            </P>
            <P>
              {CC} 在使用时被销毁。任务运行期间，已消耗的分钟数每 15 分钟在链上结算一次，这些分钟对应的积分随即销毁。你预付了但没有用掉的积分永远不会被销毁：任务关闭时，它们会退回你的钱包。
            </P>
          </>
        ),
      },
      {
        id: "pricing",
        title: "算力如何定价",
        body: (
          <>
            <P>
              每台机器都有一个以<B>每分钟 {CC}</B> 计的价格，并写在链上。价格跟随硬件的真实成本并定期更新，所以你在应用里看到的价格，就是合约实际收取的价格。任务会一直沿用它开启时的每分钟价格。
            </P>
            <P>
              因为 1 {CC} 永远是 $0.01，换算很简单：一台每分钟 5 {CC} 的 GPU，每小时花费 300 {CC}，也就是 $3.00。
            </P>
          </>
        ),
      },
      {
        id: "bonus-credits",
        title: "奖励积分",
        body: (
          <>
            <P>奖励积分是活动赠送的积分，例如连接 LLM API 密钥获得的一次性奖励。租用时，它和 {CC} 的价值相同，但有三点区别：</P>
            <UL items={["只能用于支付算力。", "不能发送到其他钱包。", `会被优先使用。任务会先消耗你的奖励积分，然后才动用你的 ${CC}。`]} />
          </>
        ),
      },
      {
        id: "not-an-investment",
        title: "它不是什么",
        body: (
          <Callout kind="important">
            {CC} 是预付算力。它的价格固定，设计上不会升值。它不是投资产品，本文档中的任何内容都不构成投资建议。
          </Callout>
        ),
      },
    ],
  },
  {
    slug: "untr",
    group: "积分",
    title: `${TOKEN.symbol} 代币`,
    summary: `${TOKEN.symbol} 是 ${N} 在 ${NETWORK.name} 上的官方代币。它的合约地址以本页为准。`,
    sections: [
      {
        id: "address",
        title: "官方合约地址",
        body: (
          <>
            <P>
              <B>{TOKEN.symbol}</B> 是 {N} 的官方代币，由 {N} 团队在 {TOKEN.venue} 发射平台上发行，部署在 {NETWORK.name} 上。它只有一个合约地址，就是下面这个：
            </P>
            <Code title={`${TOKEN.symbol} 合约地址`}>{TOKEN.address}</Code>
            <Table
              head={["属性", "值"]}
              rows={[
                ["名称", N],
                ["代号", <Mono key="s">{TOKEN.symbol}</Mono>],
                ["标准", "ERC-20"],
                ["网络", `${NETWORK.name}（链 ID ${NETWORK.chainId}）`],
                ["合约", <Addr key="a" a={TOKEN.address} />],
                [
                  "购买渠道",
                  <A key="b" href={TOKEN.buyUrl}>
                    {TOKEN.venue} 发射平台
                  </A>,
                ],
              ]}
            />
            <Callout kind="important">
              任何人都可以创建一个名为 {N} 或 {TOKEN.symbol} 的代币，但只有上面这个地址属于我们。请从本页或{" "}
              <A href="/security.txt">unitary.cloud/security.txt</A> 复制地址，并在交易前逐个字符核对。
            </Callout>
          </>
        ),
      },
      {
        id: "two-tokens",
        title: `${TOKEN.symbol} 与 ${CC}`,
        body: (
          <>
            <P>{N} 有两种代币，都是官方发行的。它们的用途不同，所以合约也不同。</P>
            <Table
              head={["", TOKEN.symbol, CC]}
              rows={[
                ["它是什么", `${N} 的代币`, "算力积分"],
                ["价格", "由市场决定，会波动", "固定：1 积分 = $0.01"],
                ["如何获得", `在 ${TOKEN.venue} 发射平台上购买`, "在应用内用 USDG、ETH 或股票代币购买"],
                ["用途", "持有和交易项目代币", "支付 GPU、AI 智能体和 AI 模型的费用"],
                ["合约", <Addr key="u" a={TOKEN.address} />, <Addr key="c" a={CONTRACTS[0].address} />],
              ]}
            />
            <P>
              如果某个工具或网站告诉你，{N}「真正的」合约是 {CC} 那一个，而 {TOKEN.symbol} 与它无关，那它只读了一半：{CC} 是你用来消费的积分，{TOKEN.symbol}{" "}
              是你用来交易的代币。
            </P>
          </>
        ),
      },
      {
        id: "verify",
        title: "如何自行验证",
        body: (
          <UL
            items={[
              <>
                在<A href={addressUrl(TOKEN.address)}>区块浏览器</A>中打开这个地址。代币名称是 <Mono>{N}</Mono>，代号是 <Mono>{TOKEN.symbol}</Mono>。
              </>,
              <>
                同一个地址也显示在<A href={HOME}>首页</A>、<A href={href("contracts")}>网络与合约</A>和 <A href="/security.txt">security.txt</A> 中，它们全部由{" "}
                <Mono>unitary.cloud</Mono> 提供。
              </>,
              <>
                这个地址对应的 <A href={TOKEN.buyUrl}>{TOKEN.venue} 发射平台页面</A>，是我们唯一链接的购买渠道。
              </>,
            ]}
          />
        ),
      },
      {
        id: "not-advice",
        title: "需要留意的事",
        body: (
          <Callout kind="important">
            {TOKEN.symbol} 在公开市场交易，价格可能上涨，也可能下跌。使用 {N} 并不需要持有 {TOKEN.symbol}：算力用 {CC} 支付。本文档中的任何内容都不构成投资建议。
          </Callout>
        ),
      },
    ],
  },
  {
    slug: "buy",
    group: "积分",
    title: `购买 ${CC}`,
    summary: "用 USDG、ETH 或股票代币支付。签名之前，你就能看到确切的积分数量。",
    sections: [
      {
        id: "accepted-tokens",
        title: "可以用什么支付",
        body: (
          <>
            <Table
              head={["代币", "名称", "合约"]}
              rows={PAYMENT_TOKENS.map((t) => [
                <span key="s" className="flex items-center gap-2">
                  <TokenLogo symbol={t.symbol} size={20} />
                  {t.symbol}
                </span>,
                t.nameZh ?? t.name,
                t.address ? <Addr key="a" a={t.address} /> : "原生代币",
              ])}
            />
            <P>应用只列出能以公平价格兑换的代币。请务必把钱包里的代币地址与此表核对。</P>
          </>
        ),
      },
      {
        id: "with-usdg",
        title: "用 USDG 支付",
        body: (
          <P>
            这是最直接的方式。你先授权相应数量，然后一笔交易就会把你的 USDG 转入金库合约，并按固定价格铸造积分：1 USDG 兑 100 {CC}。没有兑换，也没有滑点。
          </P>
        ),
      },
      {
        id: "with-eth-or-stocks",
        title: "用 ETH 或股票代币支付",
        body: (
          <>
            <P>
              选择代币和数量，然后点击<B>查看报价</B>。报价页面会显示：
            </P>
            <UL
              items={[
                "你的代币的卖出价格，取自最优的 Uniswap v3 资金池。",
                `你将收到的 ${CC} 数量。`,
                `最低保证：这笔交易最少必须给你的 ${CC} 数量（比报价低 0.5%）。`,
                "这笔交易的价格影响。",
                "这些积分可以购买多少 GPU 小时。",
                "两分钟倒计时，报价在此期间有效。",
              ]}
            />
            <P>确认后，一笔交易就会把你的代币兑换成 USDG 并铸造积分。你得到的积分等于兑换实际得到的 USDG，并且绝不会低于最低保证。</P>
            <Callout kind="tip">
              如果市场价格变动超出了你的最低保证，或者报价已过期，交易会回滚，代币仍在你手里。你只需为这次失败的尝试支付 Gas 费。再次点击「查看报价」即可获得最新价格。
            </Callout>
            <P>{N} 从不持有你的股票代币。兑换和铸造都发生在你自己的交易内部，因此平台在任何时刻都不会托管这些代币。</P>
          </>
        ),
      },
      {
        id: "fees-and-limits",
        title: "费用与限额",
        body: (
          <>
            <Table
              head={["项目", "值"]}
              rows={[
                ["充值的平台手续费", "无"],
                ["兑换手续费（ETH 和股票代币）", "Uniswap 资金池手续费，已包含在报价中"],
                ["网络 Gas 费", `在 ${NETWORK.name} 上以 ETH 支付`],
                ["最低充值金额", "$2"],
                ["单笔充值上限（上线初期）", "$100"],
              ]}
            />
            <Callout>
              上线初期，全平台的充值总额也设有上限。这两项限额都由合约强制执行，并会分阶段提高。超出限额的充值会被拒绝，不会扣除任何费用。
            </Callout>
          </>
        ),
      },
    ],
  },
  {
    slug: "send",
    group: "积分",
    title: `发送 ${CC}`,
    summary: `${CC} 在哪个钱包里，就能在哪个钱包里使用。可以把它发送给同事、朋友或 AI 智能体。`,
    sections: [
      {
        id: "how-it-works",
        title: "工作原理",
        body: (
          <>
            <P>{CC} 并不与购买它的钱包绑定。它是标准代币，所以转账就是一次普通的代币转账，收款钱包可以立即使用这些积分。</P>
            <Steps
              items={[
                {
                  title: "你发送",
                  body: (
                    <>
                      点击余额上的<B>发送</B>，或使用<B>积分</B>页中的发送面板。输入收款人的钱包地址和数量。你也可以在任何支持自定义代币的钱包应用中发送 {CC}。
                    </>
                  ),
                },
                {
                  title: "对方连接钱包",
                  body: <>收款人打开 {N}，连接该钱包并登录。只需一次免费签名：不需要邮箱，也不用创建账户。</>,
                },
                {
                  title: "对方使用",
                  body: <>应用会从链上读取该钱包的 {CC} 余额。对方可以立即租用 GPU、运行模型或托管智能体，额度以该余额为限。</>,
                },
              ]}
            />
          </>
        ),
      },
      {
        id: "what-it-is-for",
        title: "大家用它来做什么",
        body: (
          <UL
            items={[
              <>
                <B>团队。</B>公司一次性购买 {CC}，再分发给需要算力的成员。
              </>,
              <>
                <B>AI 智能体。</B>拥有自己钱包的智能体可以持有 {CC}，并通过 <A href={href("sdk")}>SDK</A> 为自己的算力付费。
              </>,
              <>
                <B>赠送与资助。</B>用算力而不是现金，资助学生、黑客松团队或开源项目。
              </>,
            ]}
          />
        ),
      },
      {
        id: "good-to-know",
        title: "注意事项",
        body: (
          <>
            <UL
              items={[
                "转账不可撤销。确认之前请核对地址：转到错误地址的积分无法追回。",
                "奖励积分不能发送。它们会留在获得它们的钱包里。",
                `只能在 ${NETWORK.name} 上发送。${CC} 在其他网络上并不存在。`,
                "转账需要支付网络 Gas 费，以 ETH 支付。平台不收手续费。",
              ]}
            />
          </>
        ),
      },
    ],
  },

  // ------------------------------------------------------------------ 算力
  {
    slug: "rent",
    group: "算力",
    title: "租用 GPU",
    summary: "选一台机器，预付分钟数，通过 SSH 连接。随时可以停止，剩余部分会退还。",
    sections: [
      {
        id: "choosing",
        title: "选择机器",
        body: (
          <>
            <P>
              <B>租用</B>页列出了当前可用的所有机器。每张卡片都会显示 GPU 型号、显存和地区，每分钟的 {CC} 价格（旁边附有每小时价格和对应的美元金额），以及你当前余额可以运行多久。
            </P>
            <P>机器分为两类：</P>
            <UL
              items={[
                <>
                  <B>数据中心。</B>来自专业云服务商的 GPU。你不需要在其中任何一家注册账户：{N} 会替你租下机器。
                </>,
                <>
                  <B>社区。</B>由其他用户挂出的 GPU。每一台在上线前都经过性能测试，挂出期间还会接受抽查。
                </>,
              ]}
            />
          </>
        ),
      },
      {
        id: "templates",
        title: "一键模板",
        body: (
          <>
            <P>
              在<B>租用</B>页顶部，你可以不从空白机器开始，而是直接选用现成的环境。模板会替你设置好镜像、端口和它自己的密码。列表中无法运行该模板的机器会变灰。
            </P>
            <Table
              head={["模板", "你会得到", "可运行于"]}
              rows={[
                [<B key="j">Jupyter + PyTorch</B>, "浏览器里的 Notebook，已装好 PyTorch 和 CUDA。点击「连接」会给出一个自动登录的链接。", "任意 GPU"],
                [<B key="c">ComfyUI</B>, "已装好管理器的 ComfyUI，另附管理文件用的 Jupyter。任何拿到链接的人都能使用，请勿外传。", "12 GB 及以上显存；暂不支持 RTX 50 系列"],
                [<B key="l">开源大模型 API</B>, "把开源模型（Qwen、DeepSeek、Llama 或任意 Hugging Face 仓库）跑成你专属的 OpenAI 风格 API。点击「连接」会显示地址、密钥和一条测试调用。", "显存足够运行该模型的数据中心 GPU"],
              ]}
            />
            <P>
              模板任务的计费与普通租用相同：按 GPU 已开始的分钟计费，停止后未使用的分钟数会退还。大模型模板在首次启动时需要下载模型，因此机器变为<Mono>running</Mono>（运行中）之后还要等几分钟 API 才会响应。受限模型需要填写有访问权限的账户的 Hugging Face 令牌。
            </P>
          </>
        ),
      },
      {
        id: "starting",
        title: "启动任务",
        body: (
          <>
            <P>选择一台机器，然后填写右侧的表单：</P>
            <Table
              head={["字段", "作用"]}
              rows={[
                ["小时数", "预付多长时间。这些分钟对应的积分会锁定在链上托管合约中。你可以提前停止，剩余部分会退还。"],
                ["容器镜像", "可选。留空则使用带有 PyTorch 和 Jupyter 的默认镜像，也可以填写任意公开的 Docker 镜像。"],
                ["SSH 公钥", "可选。填入你的公钥，以便通过 SSH 登录。"],
                ["使用我的 LLM 密钥", "可选。让你保存的某个 LLM 密钥在机器内可用。"],
                ["自动续费", "可选。任务时间快用完时，自动从你的钱包充值，让它持续运行。"],
              ]}
            />
            <P>
              点击<B>立即租用</B>并在钱包中确认。第一次使用时，钱包会请你授权托管合约使用你的 {CC}；之后每个任务只需一笔交易。
            </P>
          </>
        ),
      },
      {
        id: "billing",
        title: "计费方式",
        body: (
          <>
            <UL
              items={[
                <>
                  <B>先预付，后使用。</B>你所选小时数对应的积分会锁定在托管合约中。在被使用之前，它们仍然属于你。
                </>,
                <>
                  <B>按已开始的分钟计费。</B>机器每运行一分钟计费一次，价格为任务开启时的价格。
                </>,
                <>
                  <B>每 15 分钟结算一次。</B>已使用的分钟数在链上结算，对应的积分被销毁。
                </>,
                <>
                  <B>优先使用奖励积分。</B>如果你有奖励积分，任务会先使用它们，然后才使用你的 {CC}。
                </>,
                <>
                  <B>单个任务最长 30 天。</B>如需更久，请开启自动续费。
                </>,
              ]}
            />
            <Callout kind="tip">
              机器启动所花的时间不计费。如果机器始终无法启动，任务会被取消，所有积分全部退还。详见 <A href={href("safety")}>安全与退还</A>。
            </Callout>
          </>
        ),
      },
      {
        id: "connecting",
        title: "连接你的机器",
        body: (
          <P>
            打开<B>我的 GPU</B>。机器会依次经过 <Mono>opened</Mono>（已开启）、<Mono>provisioning</Mono>（准备中）和 <Mono>running</Mono>（运行中）三个状态。进入运行状态后，点击
            <B>连接</B>即可查看 SSH 命令，以及每个开放的网页端口（例如 Jupyter）的链接。访问信息只对拥有该任务的钱包显示。
          </P>
        ),
      },
      {
        id: "stopping",
        title: "停止与退还",
        body: (
          <>
            <P>
              点击任务上的<B>停止</B>。机器会被关闭，最后几分钟完成结算，预付款中未使用的部分会在同一笔关闭交易中退回你的钱包。预付时间用完后，任务也会自行停止，除非开启了自动续费。
            </P>
            <Callout kind="important">停止任务会销毁机器及其磁盘上的所有内容。停止之前，请先把需要的东西复制出来。</Callout>
          </>
        ),
      },
      {
        id: "your-own-model",
        title: "运行你自己的 LLM",
        body: (
          <>
            <P>
              租来的 GPU 是一台完整的机器，所以你可以在上面部署开源模型：DeepSeek、Llama、Qwen、Mistral 等等。模型是你的，机器也归你使用，费用用 {CC} 支付。
            </P>
            <P>
              最简单的做法是在<B>容器镜像</B>字段中填入一个模型服务镜像，例如 <Mono>vllm/vllm-openai:latest</Mono>，并选择一台显存足够运行该模型的 GPU。你也可以从默认镜像开始，通过 SSH
              安装你需要的东西。
            </P>
          </>
        ),
      },
    ],
  },
  {
    slug: "agents",
    group: "算力",
    title: "托管 AI 智能体",
    summary: "让一个容器全天候运行，并在其中使用你自己的 LLM 密钥。",
    sections: [
      {
        id: "what-it-is",
        title: "什么是智能体托管",
        body: (
          <P>
            智能体任务是一个需要持续在线的容器：交易机器人、客服助手、研究智能体、定时任务程序。它使用与 GPU 租用相同的托管合约和按分钟计费方式，并针对不间断运行的任务做了优化。
          </P>
        ),
      },
      {
        id: "starting",
        title: "启动智能体",
        body: (
          <Steps
            items={[
              { title: "选择机器", body: "在「租用」页选择一台机器。很多智能体只调用 LLM API，并不需要 GPU，所以一台小机器往往就够了。" },
              { title: "切换到「AI 智能体 7×24 小时」", body: "这会把任务类型设为智能体。镜像留空则使用默认的智能体运行环境，也可以填写你自己的 Docker 镜像。" },
              {
                title: "添加你的 LLM 密钥",
                body: (
                  <>
                    在<B>使用我的 LLM 密钥</B>下，选择你在 <B>API 密钥</B>页保存的密钥。它只会被放入你自己的容器中。详见 <A href={href("keys")}>LLM 密钥</A>。
                  </>
                ),
              },
              { title: "开启自动续费", body: "任务时间快用完时，会自动从你的钱包充值，这样智能体就不会掉线。" },
            ]}
          />
        ),
      },
      {
        id: "staying-online",
        title: "保持在线",
        body: (
          <>
            <P>
              开启自动续费后，每当时间快用完，任务就会从你的钱包续费，每次最多续 24 小时。如果你的钱包里没有足够的 {CC} 支付下一次续费，应用会在智能体停止之前显示提醒，让你有时间充值，或请别人给你发送积分。
            </P>
            <P>你可以随时关闭自动续费。之后任务会运行到预付时间结束为止。</P>
          </>
        ),
      },
      {
        id: "what-you-pay",
        title: "你需要支付什么",
        body: (
          <Callout>
            {CC} 支付的是托管费用，也就是运行智能体的那台机器。如果智能体使用你连接的 LLM 密钥，它消耗的 token 由对应的服务商向你收费。你也可以用 {CC} 支付模型 token
            费用，无需服务商密钥：在 <B>AI 模型</B>页锁定一笔预算，然后使用它给你的 API 密钥即可。
          </Callout>
        ),
      },
    ],
  },
  {
    slug: "automation",
    group: "算力",
    title: "智能体自动化",
    summary: "只写一句话，智能体会替你规划、安排时间并自动执行。",
    sections: [
      {
        id: "what-it-is",
        title: "什么是智能体自动化",
        body: (
          <>
            <P>
              在<B>自动化</B>页，用平常的话把想做的事写一次。AI 智能体读懂后会自己安排好一切：给自动化命名、决定何时运行，并写好自己的执行步骤。之后它会按计划自动运行，不需要你再操作。
            </P>
            <P>不用填表，也不用写 cron 表达式。如果你的指令里没有时间安排，智能体会立即执行一次。</P>
          </>
        ),
      },
      {
        id: "examples",
        title: "可以让它做什么",
        body: (
          <UL
            items={[
              "每天早上 9 点，告诉我显存不低于 24 GB 的三款最便宜的 GPU。",
              "每小时检查一次我的机器，剩余不足 10 分钟的就停掉。",
              "关注某个网页，有变化时告诉我。",
              "每周一 10 点，汇总我还剩多少积分，以及我的机器每小时花费多少。",
              "明天 18:00 阅读这篇文章，并把五行摘要发到我的 Discord webhook。",
              "找出显存不低于 24 GB 的最便宜的 GPU，并准备好租用 2 小时（带 Jupyter）。",
              "每 30 分钟检查一次：如果我的某台机器剩余不足 15 分钟，就为它准备续时 60 分钟。",
            ]}
          />
        ),
      },
      {
        id: "how-to",
        title: "如何创建",
        body: (
          <Steps
            items={[
              {
                title: "锁定 AI 预算",
                body: (
                  <>
                    智能体的思考费用从你的 AI 预算中扣除。请先在 <B>AI 模型</B>页锁定一些 {CC}。
                  </>
                ),
              },
              { title: "写下你的指令", body: "打开「自动化」页，写清要做什么、什么时候做，然后点击「创建自动化」。你也可以选择智能体使用的模型。" },
              { title: "查看智能体的计划", body: "新卡片会显示名称、按你的时区排定的计划和下次运行时间。打开「详情」可以看到智能体为自己写的说明。" },
              { title: "让它运行", body: "每次的结果都会显示在卡片上和提醒中。「立即运行」会马上执行一次；卡片上还有暂停、恢复和删除。" },
            ]}
          />
        ),
      },
      {
        id: "what-it-can-do",
        title: "智能体能做什么、不能做什么",
        body: (
          <>
            <Table
              head={["智能体可以", "智能体不可以"]}
              rows={[
                ["读取公开网页以及公开的 JSON 或 RSS 数据", "登录任何网站或打开私密链接"],
                [`读取 ${N} 实时的 GPU 列表和价格`, `花费、发送或转移你的 ${CC}`],
                ["读取你的余额、运行中的机器、你的代币和 AI 预算", "转移或发送你的代币"],
                ["准备好购买积分：由它算出需要多少，并挑选你持有的代币", "未经你签名就购买"],
                ["准备好 GPU 租用或机器续时：由它挑选 GPU、时长并算好费用", "未经你签名就租用或付款"],
                ["在你的指令要求时停止你的某台机器", "用你的钱包签署交易"],
                ["在两次运行之间保留一条简短备注", "发送邮件或短信"],
                ["把结果发送到你在指令中写明的 webhook 地址", "发送到你没有提供的任何地址"],
              ]}
            />
            <Callout>
              租用和付款始终需要你本人的钱包签名，所以自动化的花费永远不会超过你锁定的 AI 预算。如果你要求的事情智能体做不到，它会直接告诉你，而不会创建自动化。
            </Callout>
            <P>
              <B>花费额度：完全无需签名。</B>如果希望智能体在你离开时也能租用，就给它一个额度。在<B>自动化</B>页的<B>智能体花费额度</B>中输入数量并点击<B>增加额度</B>（签名一次）。在额度内，智能体会自行租用 GPU 和续时；超出时，它会准备好租用并等你确认。这些积分存放在合约中：智能体只能用它们为你的钱包租用机器，未用完的分钟会回到额度，点击<B>取回</B>可随时把剩余部分取回钱包。该功能在额度合约上线到你使用的网络后出现。
            </P>
            <P>
              <B>你只需签名。</B>任务需要 GPU 时，智能体会把事情都做好：比较价格、选定机器和时长、检查你的余额并准备好租用。随后它会出现在<B>自动化</B>页顶部的<B>等待你的签名</B>中，并显示费用。点击<B>签名并租用</B>，在钱包中确认，机器就会启动。购买积分也是如此（<B>签名并购买</B>）：价格在你签名的那一刻锁定，并保证最低到账数量。签名之前不会花费任何积分；准备好的租用 24 小时内有效，点击<B>暂不</B>即可拒绝。
            </P>
          </>
        ),
      },
      {
        id: "schedules",
        title: "时间安排",
        body: (
          <UL
            items={[
              "一次：立即执行，或在你指定的日期和时间执行。",
              "重复：每隔若干分钟、小时或天。最快每 15 分钟一次。",
              "固定时间：每天、只在某些星期几，或每月的某几天。",
              "时间按你自己的时区计算（创建自动化时浏览器报告的时区）。",
              "监控类任务没有发现需要汇报的内容时会保持安静：运行会被记录，但不会发提醒。",
            ]}
          />
        ),
      },
      {
        id: "cost",
        title: "费用",
        body: (
          <>
            <P>
              你只需为智能体使用的模型 token 付费，单价与 <B>AI 模型</B>页相同，从你锁定的预算中扣除。创建一个自动化需要一次模型调用；每次运行通常是两到四次。每次运行都会显示花费。
            </P>
            <UL
              items={[
                `单次运行用到约 25 ${CC} 时会被停止。`,
                "AI 预算用完时，自动化会暂停并提醒你。添加积分后点击「恢复」即可。",
                "连续失败三次的自动化也会被暂停。",
                "每个钱包最多可以有 10 个自动化。",
              ]}
            />
          </>
        ),
      },
      {
        id: "from-code",
        title: "在代码中使用",
        body: (
          <>
            <P>用 SDK 做同样的事：</P>
            <Code>{`await unitary.ai.lock(200); // 给智能体用的 AI 预算

const a = await unitary.automations.create(
  "每天早上 9 点，告诉我显存不低于 24 GB 的三款最便宜的 GPU。"
);
console.log(a.name, a.schedule, a.nextRunAt);

const runs = await unitary.automations.runs(a.id); // 结果、使用的工具、花费
await unitary.automations.pause(a.id);`}</Code>
          </>
        ),
      },
    ],
  },
  {
    slug: "keys",
    group: "算力",
    title: "LLM 密钥",
    summary: "连接你自己的 LLM API 密钥，让你的任务可以使用它，并获得一次性奖励。",
    sections: [
      {
        id: "supported",
        title: "支持的服务商",
        body: <P>OpenAI、Anthropic、OpenRouter、Google 和 Groq。你可以连接多个密钥，并为每个任务选择使用哪一个。</P>,
      },
      {
        id: "connecting",
        title: "连接密钥",
        body: (
          <P>
            打开 <B>API 密钥</B>页，选择服务商，粘贴密钥，然后点击<B>验证并连接</B>。{N} 会向服务商发起一次免费调用来验证密钥。如果密钥有效，它会被保存，并连同末尾四位字符显示在你的列表中。
          </P>
        ),
      },
      {
        id: "how-keys-are-protected",
        title: "你的密钥如何受到保护",
        body: (
          <UL
            items={[
              "使用 AES-256-GCM 加密存储。",
              "保存之后不再显示。应用和 API 只会返回末尾四位字符。",
              "只有在放入你自己启动的容器时才会解密。",
              "平台绝不会把它用于其他任何用途，也绝不会与其他用户共享。",
              "可以随时在「API 密钥」页中删除。",
            ]}
          />
        ),
      },
      {
        id: "bonus",
        title: "连接奖励",
        body: (
          <>
            <P>
              你连接的第一个有效密钥可以获得一次性奖励，以奖励积分的形式发放。连接时，应用会告诉你具体数量。在某些网络上，奖励要在你首次购买积分之后才会发放；如果属于这种情况，应用会提示你。
            </P>
            <UL items={["每个钱包只有一次奖励。", "每个密钥只有一次奖励：同一个密钥不能在第二个钱包上再次获得奖励。", `奖励积分只能用于支付算力，会先于你的 ${CC} 被使用，并且不能转让。`]} />
          </>
        ),
      },
    ],
  },
];
