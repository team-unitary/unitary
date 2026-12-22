// Chinese docs, second half: earn, safety, contracts, api, mcp, sdk, faq. Same slugs, section ids and structure as ../pages.
import { BRAND, TOKEN } from "@/lib/site";
import { CONTRACTS, NETWORK, PAYMENT_TOKENS, addressUrl } from "@/lib/network";
import { TokenLogo } from "@/components/app/TokenLogo";
import { A, B, Callout, Code, H3, Mono, P, Steps, Table, UL } from "../kit";
import type { DocPage } from "../pages";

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
/** Docs links stay on the Chinese site. */
const href = (slug: string) => (slug ? `/zh/docs/${slug}` : "/zh/docs");

export const ZH_DOCS_2: DocPage[] = [
  // ------------------------------------------------------------------ earn
  {
    slug: "earn",
    group: "赚取收益",
    title: "挂出你的 GPU",
    summary: "为网络提供算力，你的机器每被租用一分钟，你都能获得收益。",
    sections: [
      {
        id: "overview",
        title: "概览",
        body: (
          <>
            <P>
              只要有一块合适的 GPU，任何人都可以提供算力，而不只是使用算力。你的机器会和数据中心 GPU 一起出现在「租用」列表中，其他用户用 {CC} 为它付费。
            </P>
            <Callout>
              挂出机器对所有人开放。社区 GPU 由其他用户运行，而不是由数据中心运行：机器的所有者可以看到上面运行的内容，因此请把私密数据和 API
              密钥留在数据中心 GPU 上。
            </Callout>
          </>
        ),
      },
      {
        id: "requirements",
        title: "要求",
        body: (
          <UL
            items={[
              "一台带 NVIDIA GPU 的 Linux 机器。",
              "已安装 Docker 和 NVIDIA 容器工具包。",
              "稳定的网络连接和可访问的公网地址。",
              "一块受支持的 NVIDIA GPU：从数据中心显卡（H200、H100、A100、L40S、L40、A40、A10、L4、T4、V100）和工作站显卡（RTX 6000/5000/4000 Ada、RTX A6000/A5000/A4000），到游戏显卡（RTX 50、40 和 30 系列中 xx60 及以上的型号，以及 RTX 2080 Ti）。「赚取收益」页会列出完整清单以及每款显卡的收益。",
            ]}
          />
        ),
      },
      {
        id: "listing",
        title: "挂出一台机器",
        body: (
          <Steps
            items={[
              {
                title: "注册节点",
                body: (
                  <>
                    在<B>「赚取收益」</B>页选择你的 GPU 型号，然后点击<B>「注册节点」</B>。这会在链上创建一个归你的钱包所有的节点，状态为 <Mono>等待中</Mono>。
                  </>
                ),
              },
              {
                title: "运行节点程序",
                body: "应用会显示一条单行 Docker 命令，其中包含一个一次性令牌。在 GPU 机器上运行这条命令。请妥善保管令牌：它只显示一次。",
              },
              {
                title: "通过性能测试",
                body: "节点程序会上报 GPU 型号和显存，并运行一次简短的性能测试。结果必须与该系列 GPU 应有的性能相符。",
              },
              {
                title: "正式上线",
                body: (
                  <>
                    性能测试通过后，节点变为 <Mono>已激活</Mono>，价格写入链上，并出现在「租用」页。任务在你机器上的 Docker 中运行。
                  </>
                ),
              },
            ]}
          />
        ),
      },
      {
        id: "getting-paid",
        title: "获得收益",
        body: (
          <>
            <P>
              你机器上的任务每结算一次，<B>租用者所付费用的 80%</B> 就会记入你的收益。每次领取时，你都可以选择领取方式：
            </P>
            <Table
              head={["方式", "到账时间", "你收到什么"]}
              rows={[
                [`以 ${CC} 领取`, "即时", `你的收益外加 10% 奖励，以 ${CC} 发放，可以使用或发送`],
                ["以 USDG 领取", "即时", "你的收益以稳定币美元发放，每赚取 1 积分折合 $0.01"],
                ["以 UNTR 领取", "即将开放", "你的收益以 Unitary 代币 UNTR 发放，按签名前显示的实时市场价格计算"],
              ]}
            />
            <P>
              以 {CC} 领取到手更多，因为它始终有用：可以用来租用更大的 GPU、托管模型和 7×24 小时运行智能体，也可以发送到任意钱包。想要变现时，可以选择
              USDG。当前生效的具体条款显示在「赚取收益」页，直接读取自合约。
            </P>
          </>
        ),
      },
      {
        id: "staying-listed",
        title: "保持在线",
        body: (
          <UL
            items={[
              "节点程序会定期发送心跳。失去响应的机器会从「租用」列表中隐藏，直到恢复为止。",
              "大约每六小时，空闲的机器会接受一次随机性能测试抽查。通过会提高你的信誉，未通过则会降低。",
              "连续三次抽查未通过后，节点会被暂停并隐藏，应用中会出现提醒。",
              "你可以随时在「赚取收益」页暂停和恢复自己的节点，用于维护或自己使用这块 GPU。",
            ]}
          />
        ),
      },
    ],
  },

  {
    slug: "tasks",
    group: "赚取收益",
    title: "任务与奖励",
    summary: `在 ${N} 上完成几件事，每件都可以领取一份 USDG 奖励，在链上直接发放到你的钱包。`,
    sections: [
      {
        id: "what",
        title: "什么是任务",
        body: (
          <>
            <P>
              <B>奖励任务</B>页列出了几件可以在 {N} 上完成的事，每件都有一份 USDG 奖励。完成后点击<B>领取</B>，USDG 就会到账你的钱包。这是真实的 USDG：你可以保留、发送，或用它购买更多 {CC}。
            </P>
            <P>只有当你所用的网络开放了奖励时，这个页面才会出现。每个任务的奖励金额显示在它的卡片上。</P>
          </>
        ),
      },
      {
        id: "list",
        title: "任务列表",
        body: (
          <Table
            head={["任务", "完成条件"]}
            rows={[
              [<B key="t">首次购买积分</B>, "你已用 USDG、ETH 或股票代币购买了不少于卡片上所示金额的积分。完成后其他奖励也会解锁。"],
              [<B key="t">向钱包发送积分</B>, "你向另一个钱包发送了任意数量的积分。"],
              [<B key="t">连接 LLM 密钥</B>, "你连接了一个受支持服务商的可用密钥。同一个密钥只对一个钱包有效。"],
              [<B key="t">使用 AI 模型</B>, "你用锁定的预算向某个 AI 模型发送了一条消息。"],
              [<B key="t">创建 AI API 密钥</B>, "你为 AI 模型创建了一个密钥。"],
              [<B key="t">用 ETH 或股票代币购买积分</B>, "你用 ETH 或股票代币购买了任意数量的积分。"],
              [<B key="t">租用一台 GPU</B>, "你租用的 GPU 或智能体运行了卡片上所示的分钟数，并且已经结束。"],
              [<B key="t">启动一键模板</B>, "你用一键模板租用的 GPU 已开始运行。"],
              [<B key="t">托管一个 AI 智能体</B>, "你启动的 AI 智能体已开始运行。"],
              [<B key="t">创建一个自动化</B>, "你用一句话创建了一个自动化。"],
              [<B key="t">用自己的 GPU 赚取收益</B>, "你上架的 GPU 被其他钱包租用并产生了收益。"],
            ]}
          />
        ),
      },
      {
        id: "claiming",
        title: "领取奖励",
        body: (
          <Steps
            items={[
              { title: "完成任务", body: "链上确认你的操作后几秒钟，进度会自动更新。" },
              { title: "点击领取", body: "钱包会请你确认一笔交易，需要少量 ETH 作为 Gas 费。" },
              { title: "收到 USDG", body: "奖励合约会在同一笔交易中，把卡片上显示的金额原样支付到你的钱包。" },
            ]}
          />
        ),
      },
      {
        id: "rules",
        title: "规则",
        body: (
          <>
            <UL
              items={[
                "每个钱包每项奖励只能领取一次。",
                "首次购买积分后奖励才会解锁。在此之前完成的任务仍然算作完成，奖励会等到你购买之后再发放。",
                "领取凭证只对完成任务的钱包有效，其他人无法使用。",
                "租用自己的 GPU 不计入任何任务。",
                "只有对应功能开放时任务才会显示：AI 模型相关任务需要 AI 模型页，自有 GPU 任务需要社区 GPU。",
                "奖励发完即止，并设有每日上限和总上限。",
              ]}
            />
            <Callout>如果暂时无法发放（已达到每日上限，或奖励池正在补充），你的进度会保留，稍后再领取即可。</Callout>
          </>
        ),
      },
      {
        id: "how-it-works",
        title: "链上是如何运作的",
        body: (
          <P>
            奖励由名为 <Mono>TaskRewards</Mono> 的合约发放，合约中的 USDG 由团队存入。任务完成后，{N} 会为你的钱包、该任务和该金额签发一份领取凭证。你的钱包把凭证发送给合约，合约核对签名和自身的限额后向你付款。该合约不能铸造任何代币，也不会动用你的积分。
          </P>
        ),
      },
    ],
  },

  // ------------------------------------------------------------------ trust
  {
    slug: "safety",
    group: "信任与安全",
    title: "安全与退还",
    summary: "哪些机制在保护你的积分，包括机器出现故障或平台不可用的情况。",
    sections: [
      {
        id: "escrow",
        title: "你的积分存放在链上托管合约中，而不是我们手里",
        body: (
          <P>
            租用时，你的积分会锁定在链上托管合约中。平台只能对它们做三件事：结算任务实际使用的分钟数；关闭任务并退还剩余部分；或者取消任务并全额退还。平台无法把你的积分转移到其他任何地方。
          </P>
        ),
      },
      {
        id: "failed-start",
        title: "如果机器没有启动",
        body: (
          <P>
            {N} 最多会尝试启动机器三次。如果 15 分钟后仍未运行，任务会在链上取消，你锁定的每一个积分都会退还。没有拿到机器，就不会被扣费。
          </P>
        ),
      },
      {
        id: "force-close",
        title: "如果平台失去响应",
        body: (
          <>
            <P>取回积分并不依赖 {N} 是否在线。链上托管合约为你保留了自己的退出通道：</P>
            <Steps
              items={[
                { title: "请求关闭", body: <>用任务所属的钱包调用链上托管合约的 <Mono>requestClose(jobId)</Mono>。</> },
                { title: "等待 30 分钟", body: "这段时间留给平台结算你实际使用的分钟数。" },
                { title: "强制关闭", body: <>调用 <Mono>forceClose(jobId)</Mono>。任务被关闭，剩余积分退还给你。</> },
              ]}
            />
            <P>
              即使合约处于暂停状态，这一流程依然有效。<A href={href("sdk")}>SDK</A> 提供了这两个调用，你也可以在区块浏览器中直接调用。
            </P>
          </>
        ),
      },
      {
        id: "receipts",
        title: "公开收据",
        body: (
          <P>
            每个任务结束时都会在链上发出一条收据事件：使用的分钟数、销毁的积分和退还的积分。<B>「我的任务」</B>中已关闭的任务会链接到对应的收据交易，最近的收据也可以通过<A href={href("api")}>公开 API</A> 获取。
          </P>
        ),
      },
      {
        id: "custody",
        title: "平台能做什么，不能做什么",
        body: (
          <Table
            head={["平台", "能做到吗？"]}
            rows={[
              ["在没有 USDG 付入的情况下铸造积分", "不能"],
              ["把积分从你的钱包转走", "不能"],
              ["在充值过程中持有你的股票代币", "不能。兑换在你自己的交易内完成。"],
              ["读出你的 LLM 密钥", "不能。密钥经过加密，只会放入你自己的容器。"],
              ["结算任务实际使用的分钟数", "能"],
              ["关闭或取消任务并向你退还", "能"],
              ["在紧急情况下暂停新的活动", "能。暂停期间，你仍然可以通过强制关闭退出。"],
            ]}
          />
        ),
      },
      {
        id: "your-part",
        title: "你需要做的",
        body: (
          <UL
            items={[
              "保管好钱包的助记词，不要透露给任何人。谁控制钱包，谁就控制其中的积分。",
              `只通过 ${NETWORK.appUrl.replace("https://", "")} 使用应用。${N} 绝不会索要你的助记词或私钥。`,
              "对照「网络与合约」页面核对合约地址和代币地址。",
              <>
                发现安全问题？请发邮件至 <A href={`mailto:${NETWORK.contact}`}>{NETWORK.contact}</A>，主题写「安全问题」。
              </>,
            ]}
          />
        ),
      },
    ],
  },
  {
    slug: "contracts",
    group: "信任与安全",
    title: "网络与合约",
    summary: `网络信息、合约地址、${TOKEN.symbol} 代币以及支持的支付代币。先核实，再信任。`,
    sections: [
      {
        id: "network",
        title: "网络",
        body: (
          <>
            <Table
              head={["设置项", "值"]}
              rows={[
                ["网络", NETWORK.name],
                ["链 ID", String(NETWORK.chainId)],
                ["RPC URL", <Mono key="r">{NETWORK.rpcUrl}</Mono>],
                ["货币", "ETH"],
                ["区块浏览器", <A key="e" href={NETWORK.explorer}>{NETWORK.explorer.replace("https://", "")}</A>],
              ]}
            />
            <P>首次连接时，应用会自动把这个网络添加到你的钱包。</P>
          </>
        ),
      },
      {
        id: "contracts",
        title: `${N} 合约`,
        body: (
          <Table
            head={["合约", "地址", "作用"]}
            rows={CONTRACTS.map((c) => [c.name, <Addr key="a" a={c.address} />, c.role.zh])}
          />
        ),
      },
      {
        id: "untr",
        title: `${TOKEN.symbol} 代币`,
        body: (
          <>
            <P>
              {TOKEN.symbol} 是 {N} 在 {NETWORK.name} 上的官方代币。下面是它唯一的合约地址。任何人都可以创建同名代币，所以交易前请从这里复制地址并仔细核对。更多信息见
              <A href={href("untr")}>{TOKEN.symbol} 代币</A>。
            </P>
            <Code title={`${TOKEN.symbol} 合约地址`}>{TOKEN.address}</Code>
            <Table
              head={["设置项", "值"]}
              rows={[
                ["名称", N],
                ["符号", <Mono key="s">{TOKEN.symbol}</Mono>],
                ["网络", `${NETWORK.name}（链 ID ${NETWORK.chainId}）`],
                ["区块浏览器", <Addr key="a" a={TOKEN.address} />],
                ["购买渠道", <A key="b" href={TOKEN.buyUrl}>{TOKEN.venue} 发射平台</A>],
              ]}
            />
            <Callout>
              {TOKEN.symbol} 和 {CC} 是两种不同的代币。{CC} 是算力积分，价格固定为 $0.01，用来支付 GPU 和智能体的费用。{TOKEN.symbol}{" "}
              在公开市场交易，价格会波动。本文档中的任何内容都不构成投资建议。
            </Callout>
          </>
        ),
      },
      {
        id: "tokens",
        title: "支持的支付代币",
        body: (
          <Table
            head={["代币", "名称", "地址"]}
            rows={PAYMENT_TOKENS.map((t) => [
              <span key="s" className="flex items-center gap-2">
                <TokenLogo symbol={t.symbol} size={20} />
                {t.symbol}
              </span>,
              t.nameZh ?? t.name,
              t.address ? <Addr key="a" a={t.address} /> : "原生代币",
            ])}
          />
        ),
      },
      {
        id: "add-to-wallet",
        title: `在钱包中查看 ${CC}`,
        body: (
          <P>
            你的 {CC} 余额始终显示在应用中。如果还想在钱包里看到它，请在 {NETWORK.name} 上添加自定义代币：填入上面的 {CC} 合约地址，符号填 <Mono>{CC}</Mono>
            ，小数位数填 18。
          </P>
        ),
      },
    ],
  },

  // ------------------------------------------------------------------ developers
  {
    slug: "api",
    group: "开发者",
    title: "API",
    summary: "一套精简的 REST API。公开数据无需密钥，其余接口使用钱包签名。",
    sections: [
      {
        id: "base-url",
        title: "基础 URL",
        body: (
          <>
            <Code title="基础 URL">{NETWORK.apiUrl}</Code>
            <P>
              请求和响应均为 JSON。出错时会返回相应的 HTTP 状态码，响应体格式为 <Mono>{'{ "error": "message" }'}</Mono>。
            </P>
          </>
        ),
      },
      {
        id: "public",
        title: "公开接口",
        body: (
          <>
            <Table
              head={["接口", "返回内容"]}
              rows={[
                [<Mono key="1">GET /v1/config</Mono>, "链的详细信息、合约地址和支持的 LLM 服务商"],
                [<Mono key="2">GET /v1/listings</Mono>, `每台机器及其每分钟和每小时的 ${CC} 价格，以及当前是否可用`],
                [<Mono key="3">POST /v1/quote</Mono>, "指定机型和分钟数的任务费用"],
                [<Mono key="4">GET /v1/payments/assets</Mono>, "充值支持的代币"],
                [<Mono key="5">GET /v1/stats</Mono>, "平台汇总数据：任务数、已结算分钟数、运行中的任务数"],
                [<Mono key="6">GET /v1/receipts?limit=20</Mono>, "最近关闭的任务及其链上收据交易"],
                [<Mono key="6b">GET /v1/rentals?limit=12</Mono>, "当前正在进行的 GPU 租用，其后是最近结束的租用：钱包、GPU、已用分钟数"],
              ]}
            />
            <Code title="查询价格列表">{`curl ${NETWORK.apiUrl}/v1/listings`}</Code>
            <Code title="为某个机型报价一小时">{`curl -X POST ${NETWORK.apiUrl}/v1/quote \\
  -H "content-type: application/json" \\
  -d '{ "listingId": "0x…", "minutes": 60 }'`}</Code>
          </>
        ),
      },
      {
        id: "auth",
        title: "登录",
        body: (
          <>
            <P>账户接口使用会话令牌，通过用钱包签名一条消息获得。整个过程不需要 Gas 费。</P>
            <Steps
              items={[
                { title: "获取消息", body: <>向 <Mono>POST /v1/auth/nonce</Mono> 发送 <Mono>{'{ "address": "0x…" }'}</Mono>，返回 <Mono>nonce</Mono> 和 <Mono>message</Mono>。</> },
                { title: "签名", body: "用钱包对这条消息签名，使用普通的个人签名即可。" },
                { title: "换取令牌", body: <>向 <Mono>POST /v1/auth/verify</Mono> 发送 <Mono>{'{ "nonce", "signature" }'}</Mono>，返回 <Mono>token</Mono>，有效期 7 天。</> },
                { title: "使用令牌", body: <>在账户请求中带上请求头 <Mono>Authorization: Bearer &lt;token&gt;</Mono>。</> },
              ]}
            />
          </>
        ),
      },
      {
        id: "account",
        title: "账户接口",
        body: (
          <>
            <Table
              head={["接口", "作用"]}
              rows={[
                [<Mono key="1">GET /v1/me</Mono>, "你的钱包、积分和奖励积分"],
                [<Mono key="2">POST /v1/specs</Mono>, "登记任务要运行的内容，并返回需要传给链上托管合约的引用"],
                [<Mono key="3">GET /v1/jobs</Mono>, "你的任务"],
                [<Mono key="4">GET /v1/jobs/:id</Mono>, "单个任务"],
                [<Mono key="5">GET /v1/jobs/:id/access</Mono>, "运行中任务的 SSH 命令和端口链接"],
                [<Mono key="6">POST /v1/jobs/:id/stop</Mono>, "停止任务并退还未使用的积分"],
                [<Mono key="7">GET /v1/keys</Mono>, "你已连接的 LLM 密钥（仅显示最后四位字符）"],
              ]}
            />
            <Callout>
              资金从不经过 API。购买积分、开启任务和发送 {CC} 都是由你用自己的钱包签名的交易；API 只负责准备和跟踪这些交易。<A href={href("sdk")}>SDK</A>{" "}
              已经为你把这两部分封装在一起。
            </Callout>
          </>
        ),
      },
    ],
  },
  {
    slug: "mcp",
    group: "开发者",
    title: "MCP 服务器",
    summary: `用一个 URL 把 Claude、Cursor 或你自己的智能体连接到 ${N}。包含各客户端的配置方法、入门代码和完整的工具参考。`,
    sections: [
      {
        id: "what",
        title: "它是什么",
        body: (
          <>
            <P>
              {N} MCP 服务器让 AI 助手替你在 {N} 上查询信息：有哪些 GPU 可用、价格是多少、一次租用要花多少钱，以及哪些 AI
              模型可以用积分调用。你用日常语言提问，助手负责调用工具。
            </P>
            <Code title="MCP 服务器 URL">{MCP_URL}</Code>
            <Table
              head={["项目", "说明"]}
              rows={[
                ["传输方式", "Streamable HTTP。请求通过 POST 发送。"],
                ["登录", "不需要。无需钱包、API 密钥或 OAuth。"],
                ["会话", "没有。每个请求都是独立的，不需要保持连接，也不需要关闭。"],
                ["价格", "免费。"],
                ["数据", "实时。每次调用都会读取当前的机型和价格。"],
                ["注册表名称", <Mono key="r">cloud.unitary/mcp</Mono>],
              ]}
            />
            <Callout>
              目前服务器是只读的，无法花费积分或启动机器。让智能体用自己的钱包租用和停止机器的功能正在开发中；在此之前，请使用{" "}
              <A href={href("sdk")}>SDK</A> 或 <A href={href("api")}>API</A> 完成这些操作。
            </Callout>
          </>
        ),
      },
      {
        id: "connect",
        title: "连接",
        body: (
          <>
            <P>选择你的客户端。每个客户端都只需要上面的 URL。</P>
            <H3>Claude（网页版和桌面版）</H3>
            <P>
              打开「设置」，进入「连接器」，选择<B>「添加自定义连接器」</B>，然后粘贴 URL。
            </P>
            <H3>Claude Code</H3>
            <Code title="终端">{`claude mcp add --transport http ${ID} ${MCP_URL}`}</Code>
            <H3>Cursor</H3>
            <P>
              把下面的内容写入 <Mono>~/.cursor/mcp.json</Mono> 可对所有项目生效，写入 <Mono>.cursor/mcp.json</Mono> 则只对单个项目生效。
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
              把下面的内容写入项目中的 <Mono>.vscode/mcp.json</Mono>。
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
            <H3>只能启动本地服务器的客户端</H3>
            <P>
              有些客户端只能在你的电脑上运行命令，无法打开 URL。对于这类客户端，可以用 <Mono>mcp-remote</Mono> 在本地运行一个小型桥接程序，连接到托管的服务器。它需要
              Node.js。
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
              服务器的源代码在 GitHub 上公开：<A href="https://github.com/team-unitary/unitary-mcp">team-unitary/unitary-mcp</A>。你也可以从那里自行运行：用{" "}
              <Mono>github:team-unitary/unitary-mcp</Mono> 替换 <Mono>mcp-remote</Mono> 和 URL 即可。
            </P>
          </>
        ),
      },
      {
        id: "test",
        title: "检查是否可用",
        body: (
          <>
            <P>
              连接后，问你的助手<B>「{N} 上最便宜的 GPU 是哪款？」</B>。它应该会调用 <Mono>list_gpus</Mono> 并给出一个价格。
            </P>
            <P>你也可以直接在终端中调用服务器，完全不需要 MCP 客户端。下面的命令会列出所有工具：</P>
            <Code title="终端">{`curl ${MCP_URL} \\
  -H "content-type: application/json" \\
  -H "accept: application/json, text/event-stream" \\
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'`}</Code>
            <P>下面的命令会调用其中一个工具：</P>
            <Code title="终端">{`curl ${MCP_URL} \\
  -H "content-type: application/json" \\
  -H "accept: application/json, text/event-stream" \\
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"list_gpus","arguments":{"minVramGb":24,"limit":2}}}'`}</Code>
          </>
        ),
      },
      {
        id: "boilerplate",
        title: "入门代码",
        body: (
          <>
            <P>
              要在你自己的智能体或脚本中使用这些工具，请通过 MCP 客户端库连接。下面两个示例做的是同一件事：列出工具，找到显存至少 24 GB 的最便宜的
              GPU，并获取在它上面运行 8 小时的费用。
            </P>
            <H3>TypeScript</H3>
            <Code title="终端">npm install @modelcontextprotocol/sdk</Code>
            <Code title="agent.ts">{`import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const client = new Client({ name: "my-agent", version: "1.0.0" });
await client.connect(new StreamableHTTPClientTransport(new URL("${MCP_URL}")));

// 每个工具都返回一个包含 JSON 的文本块。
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
            <Code title="终端">{`pip install "mcp>=2"`}</Code>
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

            # 每个工具都返回一个包含 JSON 的文本块。
            res = await session.call_tool("list_gpus", {"minVramGb": 24, "limit": 1})
            gpu = json.loads(res.content[0].text)["gpus"][0]

            res = await session.call_tool("quote_rental", {"listingId": gpu["listingId"], "minutes": 480})
            quote = json.loads(res.content[0].text)
            print(gpu["gpu"], "for 8 hours:", quote["costCc"], "${CC} =", quote["costUsd"], "USD")

asyncio.run(main())`}</Code>
            <Callout kind="tip">
              在用 LLM 构建智能体？把 <Mono>tools/list</Mono> 的结果作为工具定义传给模型，再把模型发起的每次工具调用发送到 <Mono>tools/call</Mono>
              。工具的名称、描述和输入结构都是为模型阅读而写的。
            </Callout>
          </>
        ),
      },
      {
        id: "tools",
        title: "工具",
        body: (
          <>
            <Table
              head={["工具", "返回内容", "输入参数（除标明外均为可选）"]}
              rows={[
                [
                  <Mono key="t">list_gpus</Mono>,
                  `当前可以租用的 GPU，按价格从低到高排列，以 ${CC} 和美元标价。每一项都带有 listingId。`,
                  <>
                    <Mono>search</Mono> 按 GPU 名称中的文字搜索、<Mono>minVramGb</Mono>、<Mono>maxCcPerHour</Mono>、<Mono>source</Mono>（<Mono>provider</Mono>{" "}
                    或 <Mono>community</Mono>）、<Mono>includeUnavailable</Mono>、<Mono>limit</Mono>（1 到 100，默认 20）
                  </>,
                ],
                [
                  <Mono key="t">quote_rental</Mono>,
                  "一块 GPU 运行指定分钟数的确切费用。这就是租用开始时锁定的金额；未使用的分钟数会退还。",
                  <>
                    <Mono>listingId</Mono>（必填，来自 list_gpus）、<Mono>minutes</Mono>（必填，1 到 43200）、<Mono>wallet</Mono> 用于查看该钱包的奖励积分可以抵扣多少
                  </>,
                ],
                [
                  <Mono key="t">list_ai_models</Mono>,
                  "可以用积分调用的 AI 模型，以及每百万输入和输出 token 的价格。",
                  <>
                    <Mono>search</Mono> 按模型 ID、名称或开发商中的文字搜索、<Mono>limit</Mono>（1 到 200，默认 50）
                  </>,
                ],
                [<Mono key="t">platform_stats</Mono>, "公开的使用数据：任务数、已计费分钟数、当前运行中的任务数。", "无"],
                [<Mono key="t">network_info</Mono>, `网络信息、${N} 合约地址和固定的 ${CC} 价格。`, "无"],
              ]}
            />
            <H3>返回结果示例</H3>
            <P>
              每个工具都返回一个包含 JSON 的文本块。下面是 <Mono>list_gpus</Mono> 在 <Mono>minVramGb: 24</Mono>、<Mono>limit: 1</Mono>{" "}
              时的结果。这里的价格只是示例，服务器始终返回实时价格。
            </P>
            <Code title="list_gpus 返回结果">{`{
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
              下面是在该机型上租用 480 分钟时 <Mono>quote_rental</Mono> 的结果：
            </P>
            <Code title="quote_rental 返回结果">{`{
  "listingId": "0xf8b4d03559fc748681dfffd99cae609375edfdae51868aeec61fda7bd01eff98",
  "minutes": 480,
  "costCc": 480,
  "costUsd": 4.8,
  "ccPerMinute": 1
}`}</Code>
            <P>
              调用失败时（例如 listingId 不存在），结果中会带有 <Mono>isError: true</Mono>，文本块里是一条普通的文字消息，而不是 JSON。
            </P>
          </>
        ),
      },
      {
        id: "try",
        title: "可以问的问题",
        body: (
          <UL
            items={[
              `${N} 上显存至少 24 GB 的最便宜的 GPU 是哪款？`,
              "在 H100 上运行 8 小时要多少钱？",
              `我可以通过 ${N} 调用哪些 Claude 模型？价格是多少？`,
              `${N} 使用哪些合约？部署在哪条链上？`,
            ]}
          />
        ),
      },
      {
        id: "troubleshooting",
        title: "遇到问题时",
        body: (
          <Table
            head={["你看到的情况", "解决办法"]}
            rows={[
              [
                <>
                  在浏览器中打开 URL 时显示 <Mono>Method not allowed</Mono>
                </>,
                "这是正常的。这个 URL 是给 MCP 客户端用的，客户端发送的是 POST 请求。请把它粘贴到你的客户端中。",
              ],
              [
                "你自己的代码收到 HTTP 406",
                <>
                  请带上请求头 <Mono>accept: application/json, text/event-stream</Mono>。MCP 客户端库会自动添加。
                </>,
              ],
              [
                "你的客户端要求填写命令，而不是 URL",
                <>
                  它只能启动本地服务器。请使用<A href={`${href("mcp")}#connect`}>连接</A>一节中的 <Mono>mcp-remote</Mono> 配置。
                </>,
              ],
              ["助手没有使用工具", `先在客户端的设置中确认服务器显示为已连接，然后在提问时点名它：「用 ${N} 查一下……」。`],
              ["助手说它无法租用或停止机器", "目前确实如此：服务器是只读的。请通过应用、SDK 或 API 租用。"],
            ]}
          />
        ),
      },
    ],
  },
  {
    slug: "sdk",
    group: "开发者",
    title: "SDK",
    summary: "面向应用和 AI 智能体的 TypeScript 客户端：登录、购买积分、租用和停止。",
    sections: [
      {
        id: "status",
        title: "可用性",
        body: (
          <Callout>
            SDK <Mono>@unitary/sdk</Mono> 尚未发布到 npm。如果想在公开发布前用它进行开发，请写信至{" "}
            <A href={`mailto:${NETWORK.contact}`}>{NETWORK.contact}</A>。它能做的一切，也都可以直接通过 <A href={href("api")}>API</A> 和合约实现。
          </Callout>
        ),
      },
      {
        id: "example",
        title: "一个自己购买算力的智能体",
        body: (
          <>
            <P>
              SDK 接收一个 <A href="https://viem.sh">viem</A> 钱包客户端。密钥只留在你的进程中：{N} 永远看不到它。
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

// 当前空闲的最便宜的机器
const [gpu] = (await unitary.listings())
  .filter((l) => l.available)
  .sort((a, b) => Number(a.ccPerMinute) - Number(b.ccPerMinute));

const { jobId } = await unitary.rent({ listingId: gpu.listingId, minutes: 60 });
const access = await unitary.waitUntilRunning(jobId);
console.log(access.ssh);

// ……执行你的任务……

await unitary.stop(jobId); // 未使用的积分退回钱包`}</Code>
          </>
        ),
      },
      {
        id: "methods",
        title: "方法",
        body: (
          <Table
            head={["方法", "作用"]}
            rows={[
              [<Mono key="1">signIn()</Mono>, "用钱包登录。一次签名，无需 Gas 费。"],
              [<Mono key="2">listings()</Mono>, "列出机器和价格。"],
              [<Mono key="3">quote(listingId, minutes)</Mono>, "在开启任务前计算费用。"],
              [<Mono key="4">buyCredits(usdgAmount)</Mono>, `用 USDG 购买 ${CC}。`],
              [<Mono key="5">sendCredits(to, amount)</Mono>, `把 ${CC} 发送到另一个钱包。`],
              [<Mono key="6">connectKey(provider, key)</Mono>, "连接一个 LLM API 密钥。"],
              [<Mono key="7">rent(options)</Mono>, "把积分锁定到链上托管合约并开启任务。"],
              [<Mono key="8">waitUntilRunning(jobId)</Mono>, "等待机器就绪并返回访问信息。"],
              [<Mono key="9">topUp(jobId, minutes)</Mono>, "为运行中的任务增加时长。"],
              [<Mono key="10">setAutoRenew(jobId, enabled)</Mono>, "开启或关闭自动续费。"],
              [<Mono key="11">stop(jobId)</Mono>, "停止任务并退还未使用的积分。"],
              [<Mono key="12">requestCloseOnchain(jobId)</Mono>, "发起无需信任的退出流程。"],
              [<Mono key="13">forceCloseOnchain(jobId)</Mono>, "30 分钟后完成退出。"],
            ]}
          />
        ),
      },
      {
        id: "rent-options",
        title: "租用选项",
        body: (
          <Table
            head={["选项", "类型", "含义"]}
            rows={[
              [<Mono key="1">listingId</Mono>, "string", "要租用的机器，来自 listings()。"],
              [<Mono key="2">minutes</Mono>, "number", "预付的分钟数，最多 43,200（30 天）。"],
              [<Mono key="3">kind</Mono>, '"gpu" | "agent"', "默认为 gpu。"],
              [<Mono key="4">image</Mono>, "string", "要运行的 Docker 镜像。可选。"],
              [<Mono key="5">env</Mono>, "object", "容器的环境变量。可选。"],
              [<Mono key="6">sshPublicKey</Mono>, "string", "用于 SSH 访问的公钥。可选。"],
              [<Mono key="7">ports</Mono>, "string[]", "要开放的端口。可选。"],
              [<Mono key="8">byokKeyId</Mono>, "string", "要放入容器的已连接 LLM 密钥。可选。"],
              [<Mono key="9">autoRenew</Mono>, "boolean", "时长不足时从钱包自动充值。可选。"],
            ]}
          />
        ),
      },
    ],
  },

  // ------------------------------------------------------------------ help
  {
    slug: "faq",
    group: "帮助",
    title: "常见问题",
    summary: "对大家最常问的问题的简短回答。",
    sections: [
      {
        id: "credits",
        title: "积分",
        body: (
          <>
            <H3>{CC} 的价格真的是固定的吗？</H3>
            <P>是的。1 {CC} 就是 $0.01 的算力。有 USDG 付入时，它按这个价格铸造；机器则根据其美元成本以 {CC} 标价。</P>
            <H3>积分会过期吗？</H3>
            <P>不会。钱包里的 {CC} 会一直保留，直到你使用或发送出去。</P>
            <H3>我可以把 {CC} 换回美元吗？</H3>
            <P>
              {CC} 是预付算力，用户不能将其兑换为现金。GPU 供应方可以用 USDG 领取收益。请按计划用量购买；多余的积分随时可以发送给用得上的人。
            </P>
            <H3>为什么我的充值失败了？</H3>
            <P>
              通常是因为价格变动超出了你的最低保证、报价已过期，或者金额超出了充值限额。除 Gas 费外不会扣除任何费用。再次点击「查看报价」获取新的报价即可。
            </P>
          </>
        ),
      },
      {
        id: "compute",
        title: "算力",
        body: (
          <>
            <H3>我需要云服务商的账户吗？</H3>
            <P>不需要。有钱包和 {CC} 就够了。</P>
            <H3>如果任务进行到一半积分用完了怎么办？</H3>
            <P>
              预付时长用完后，任务会停止。如果开启了自动续费，只要钱包里有足够的 {CC}，任务就会从你的钱包自动充值并继续运行。
            </P>
            <H3>停止后我的数据还会保留吗？</H3>
            <P>不会。停止任务会销毁机器及其磁盘。请先把结果复制出来。</P>
            <H3>为什么某款 GPU 显示已售罄？</H3>
            <P>该型号的所有机器目前都在使用中。可用情况全天都在变化；可以换一台机器，或者稍后再来看看。</P>
          </>
        ),
      },
      {
        id: "account",
        title: "钱包与账户",
        body: (
          <>
            <H3>支持哪些钱包？</H3>
            <P>浏览器中的任何以太坊钱包扩展都可以，包括 MetaMask 和 Rabby。连接页面会列出检测到的钱包。</P>
            <H3>为什么需要签名一条消息？</H3>
            <P>它用来证明你控制着这个钱包。这不是一笔交易，不花任何费用，也不会授予应用转移资金的权限。</P>
            <H3>我换了钱包，余额不一样了。</H3>
            <P>余额属于钱包。请连接持有积分的那个钱包。</P>
          </>
        ),
      },
      {
        id: "contact",
        title: "还没解决？",
        body: (
          <P>
            请写信至 <A href={`mailto:${NETWORK.contact}`}>{NETWORK.contact}</A>，并附上你的钱包地址；如果是任务相关的问题，请附上任务编号。永远不要把私钥或助记词发给任何人。
          </P>
        ),
      },
    ],
  },
];
