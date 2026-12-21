"use client";
// Small logo badge for a payment token, so each stock is recognisable at a glance.
// Glyphs are from Simple Icons (CC0); three logos are image files (see IMAGES). Unknown tokens get an initial badge.
// ETH carries the chain's own mark as a small corner badge (the image the chain registry publishes), approved by the founder:
// it tells users this is ETH on Robinhood Chain. Stock tokens keep their company logo.
import clsx from "clsx";
import { useT } from "@/lib/i18n";

export const MARKS: Record<string, { title: string; bg: string; fg: string; path: string }> = {
  TSLA: { title: "Tesla", bg: "#ffffff", fg: "#CC0000", path: "M12 5.362l2.475-3.026s4.245.09 8.471 2.054c-1.082 1.636-3.231 2.438-3.231 2.438-.146-1.439-1.154-1.79-4.354-1.79L12 24 8.619 5.034c-3.18 0-4.188.354-4.335 1.792 0 0-2.146-.795-3.229-2.43C5.28 2.431 9.525 2.34 9.525 2.34L12 5.362l-.004.002H12v-.002zm0-3.899c3.415-.03 7.326.528 11.328 2.28.535-.968.672-1.395.672-1.395C19.625.612 15.528.015 12 0 8.472.015 4.375.61 0 2.349c0 0 .195.525.672 1.396C4.674 1.989 8.585 1.435 12 1.46v.003z" },
  NVDA: { title: "NVIDIA", bg: "#76B900", fg: "#000000", path: "M8.948 8.798v-1.43a6.7 6.7 0 0 1 .424-.018c3.922-.124 6.493 3.374 6.493 3.374s-2.774 3.851-5.75 3.851c-.398 0-.787-.062-1.158-.185v-4.346c1.528.185 1.837.857 2.747 2.385l2.04-1.714s-1.492-1.952-4-1.952a6.016 6.016 0 0 0-.796.035m0-4.735v2.138l.424-.027c5.45-.185 9.01 4.47 9.01 4.47s-4.08 4.964-8.33 4.964c-.37 0-.733-.035-1.095-.097v1.325c.3.035.61.062.91.062 3.957 0 6.82-2.023 9.593-4.408.459.371 2.34 1.263 2.73 1.652-2.633 2.208-8.772 3.984-12.253 3.984-.335 0-.653-.018-.971-.053v1.864H24V4.063zm0 10.326v1.131c-3.657-.654-4.673-4.46-4.673-4.46s1.758-1.944 4.673-2.262v1.237H8.94c-1.528-.186-2.73 1.245-2.73 1.245s.68 2.412 2.739 3.11M2.456 10.9s2.164-3.197 6.5-3.533V6.201C4.153 6.59 0 10.653 0 10.653s2.35 6.802 8.948 7.42v-1.237c-4.84-.6-6.492-5.936-6.492-5.936z" },
  ANT: { title: "Anthropic", bg: "#F0EEE6", fg: "#191919", path: "M17.3041 3.541h-3.6718l6.696 16.918H24Zm-10.6082 0L0 20.459h3.7442l1.3693-3.5527h7.0052l1.3693 3.5528h3.7442L10.5363 3.5409Zm-.3712 10.2232 2.2914-5.9456 2.2914 5.9456Z" },
  GOOGL: { title: "Google", bg: "#ffffff", fg: "#4285F4", path: "M12.48 10.92v3.28h7.84c-.24 1.84-.853 3.187-1.787 4.133-1.147 1.147-2.933 2.4-6.053 2.4-4.827 0-8.6-3.893-8.6-8.72s3.773-8.72 8.6-8.72c2.6 0 4.507 1.027 5.907 2.347l2.307-2.307C18.747 1.44 16.133 0 12.48 0 5.867 0 .307 5.387.307 12s5.56 12 12.173 12c3.573 0 6.267-1.173 8.373-3.36 2.16-2.16 2.84-5.213 2.84-7.667 0-.76-.053-1.467-.173-2.053H12.48z" },
  META: { title: "Meta", bg: "#ffffff", fg: "#0467DF", path: "M6.915 4.03c-1.968 0-3.683 1.28-4.871 3.113C.704 9.208 0 11.883 0 14.449c0 .706.07 1.369.21 1.973a6.624 6.624 0 0 0 .265.86 5.297 5.297 0 0 0 .371.761c.696 1.159 1.818 1.927 3.593 1.927 1.497 0 2.633-.671 3.965-2.444.76-1.012 1.144-1.626 2.663-4.32l.756-1.339.186-.325c.061.1.121.196.183.3l2.152 3.595c.724 1.21 1.665 2.556 2.47 3.314 1.046.987 1.992 1.22 3.06 1.22 1.075 0 1.876-.355 2.455-.843a3.743 3.743 0 0 0 .81-.973c.542-.939.861-2.127.861-3.745 0-2.72-.681-5.357-2.084-7.45-1.282-1.912-2.957-2.93-4.716-2.93-1.047 0-2.088.467-3.053 1.308-.652.57-1.257 1.29-1.82 2.05-.69-.875-1.335-1.547-1.958-2.056-1.182-.966-2.315-1.303-3.454-1.303zm10.16 2.053c1.147 0 2.188.758 2.992 1.999 1.132 1.748 1.647 4.195 1.647 6.4 0 1.548-.368 2.9-1.839 2.9-.58 0-1.027-.23-1.664-1.004-.496-.601-1.343-1.878-2.832-4.358l-.617-1.028a44.908 44.908 0 0 0-1.255-1.98c.07-.109.141-.224.211-.327 1.12-1.667 2.118-2.602 3.358-2.602zm-10.201.553c1.265 0 2.058.791 2.675 1.446.307.327.737.871 1.234 1.579l-1.02 1.566c-.757 1.163-1.882 3.017-2.837 4.338-1.191 1.649-1.81 1.817-2.486 1.817-.524 0-1.038-.237-1.383-.794-.263-.426-.464-1.13-.464-2.046 0-2.221.63-4.535 1.66-6.088.454-.687.964-1.226 1.533-1.533a2.264 2.264 0 0 1 1.088-.285z" },
  INTC: { title: "Intel", bg: "#0071C5", fg: "#ffffff", path: "M20.42 7.345v9.18h1.651v-9.18zM0 7.475v1.737h1.737V7.474zm9.78.352v6.053c0 .513.044.945.13 1.292.087.34.235.618.44.828.203.21.475.359.803.451.334.093.754.136 1.255.136h.216v-1.533c-.24 0-.445-.012-.593-.037a.672.672 0 0 1-.39-.173.693.693 0 0 1-.173-.377 4.002 4.002 0 0 1-.037-.606v-2.182h1.193v-1.416h-1.193V7.827zm-3.505 2.312c-.396 0-.76.08-1.082.241-.327.161-.6.384-.822.668l-.087.117v-.902H2.658v6.256h1.639v-3.214c.018-.588.16-1.02.433-1.299.29-.297.642-.445 1.044-.445.476 0 .841.149 1.082.433.235.284.359.686.359 1.2v3.324h1.663V12.97c.006-.89-.229-1.595-.686-2.09-.458-.495-1.1-.742-1.917-.742zm10.065.006a3.252 3.252 0 0 0-2.306.946c-.29.29-.525.637-.692 1.033a3.145 3.145 0 0 0-.254 1.273c0 .452.08.878.241 1.274.161.395.39.742.674 1.032.284.29.637.526 1.045.693.408.173.86.26 1.342.26 1.397 0 2.262-.637 2.782-1.23l-1.187-.904c-.248.297-.841.699-1.583.699-.464 0-.847-.105-1.138-.321a1.588 1.588 0 0 1-.593-.872l-.019-.056h4.915v-.587c0-.451-.08-.872-.235-1.267a3.393 3.393 0 0 0-.661-1.033 3.013 3.013 0 0 0-1.02-.692 3.345 3.345 0 0 0-1.311-.248zm-16.297.118v6.256h1.651v-6.256zm16.278 1.286c1.132 0 1.664.797 1.664 1.255l-3.32.006c0-.458.525-1.255 1.656-1.261zm7.073 3.814a.606.606 0 0 0-.606.606.606.606 0 0 0 .606.606.606.606 0 0 0 .606-.606.606.606 0 0 0-.606-.606zm-.008.105a.5.5 0 0 1 .002 0 .5.5 0 0 1 .5.501.5.5 0 0 1-.5.5.5.5 0 0 1-.5-.5.5.5 0 0 1 .498-.5zm-.233.155v.699h.13v-.285h.093l.173.285h.136l-.18-.297a.191.191 0 0 0 .118-.056c.03-.03.05-.074.05-.136 0-.068-.02-.117-.063-.154-.037-.038-.105-.056-.185-.056zm.13.099h.154c.019 0 .037.006.056.012a.064.064 0 0 1 .037.031c.013.013.012.031.012.056a.124.124 0 0 1-.012.055.164.164 0 0 1-.037.031c-.019.006-.037.013-.056.013h-.154Z" },
  ETH: { title: "Ethereum", bg: "#627EEA", fg: "#ffffff", path: "M11.944 17.97L4.58 13.62 11.943 24l7.37-10.38-7.372 4.35h.003zM12.056 0L4.69 12.223l7.365 4.354 7.365-4.35L12.056 0z" },
};

// Logos kept as image files: USDG is the issuer's token image (from CoinGecko), UNTR is the token's own image (the one
// it was launched with on Pons, cropped to the mark), Microsoft and Amazon are the
// public-domain marks on Wikimedia Commons. `scale` is how much of the badge the image fills.
export const IMAGES: Record<string, { title: string; src: string; bg: string; scale: number }> = {
  USDG: { title: "Global Dollar", src: "/tokens/usdg.png", bg: "#2f3d12", scale: 1 },
  UNTR: { title: "Unitary", src: "/tokens/untr.png", bg: "#05070f", scale: 1 },
  MSFT: { title: "Microsoft", src: "/tokens/msft.svg", bg: "#ffffff", scale: 0.54 },
  AMZN: { title: "Amazon", src: "/tokens/amzn.svg", bg: "#ffffff", scale: 0.62 },
};

export function TokenLogo({ symbol, size = 24, className }: { symbol: string; size?: number; className?: string }) {
  const t = useT();
  const m = MARKS[symbol];
  const box = clsx("inline-grid shrink-0 place-items-center rounded-full ring-1 ring-white/10", className);
  if (m) {
    const onChain = symbol === "ETH";
    const badge = Math.max(9, Math.round(size * 0.46));
    return (
      <span
        className={clsx(box, onChain && "relative")}
        style={{ width: size, height: size, background: m.bg }}
        role="img"
        aria-label={onChain ? t(`${m.title} on Robinhood Chain logo`, `Robinhood Chain 上的${m.title === "Ethereum" ? "以太坊" : ` ${m.title} `}标志`) : t(`${m.title} logo`, `${m.title} 标志`)}
      >
        <svg viewBox="0 0 24 24" width={size * 0.58} height={size * 0.58} fill={m.fg} aria-hidden>
          <path d={m.path} />
        </svg>
        {onChain && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src="/tokens/robinhood-chain.png"
            alt=""
            width={badge}
            height={badge}
            className="absolute -right-[16%] bottom-0 rounded-full ring-[1.5px] ring-[#0f1011]"
          />
        )}
      </span>
    );
  }
  const img = IMAGES[symbol];
  if (img) {
    const px = Math.round(size * img.scale);
    return (
      <span className={clsx(box, "overflow-hidden")} style={{ width: size, height: size, background: img.bg }} role="img" aria-label={t(`${img.title} logo`, `${img.title} 标志`)}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={img.src} alt="" width={px} height={px} style={{ width: px, height: px }} />
      </span>
    );
  }
  const i = { text: symbol.slice(0, 1), bg: "#2b3345", fg: "#ffffff" };
  return (
    <span className={box} style={{ width: size, height: size, background: i.bg, color: i.fg, fontSize: size * 0.5, fontWeight: 600, lineHeight: 1 }} aria-hidden>
      {i.text}
    </span>
  );
}
