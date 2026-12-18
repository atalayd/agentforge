import { useEffect, useRef, useState } from "react";
import type { MouseEvent as ReactMouseEvent, ReactNode } from "react";
import { Link } from "wouter";
import {
  motion,
  useMotionValue,
  useScroll,
  useSpring,
  useTransform,
  type Variants,
} from "framer-motion";
import {
  TerminalSquare,
  Zap,
  Network,
  Bot,
  ArrowRight,
  Activity,
  Sparkles,
  Workflow,
  Code2,
  Github,
  Cpu,
  Layers,
} from "lucide-react";

const fadeUp: Variants = {
  hidden: { opacity: 0, y: 32, scale: 0.98 },
  visible: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: { duration: 0.7, ease: [0.21, 0.47, 0.32, 0.98] },
  },
};

const stagger: Variants = {
  hidden: {},
  visible: { transition: { staggerChildren: 0.08, delayChildren: 0.1 } },
};

function Reveal({
  children,
  className,
  delay = 0,
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
}) {
  return (
    <motion.div
      className={className}
      variants={fadeUp}
      initial="hidden"
      whileInView="visible"
      viewport={{ once: true, margin: "-80px" }}
      transition={{ delay }}
    >
      {children}
    </motion.div>
  );
}

function MagneticCTA({
  href,
  children,
  variant = "primary",
  testId,
}: {
  href: string;
  children: ReactNode;
  variant?: "primary" | "ghost";
  testId?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const sx = useSpring(x, { stiffness: 200, damping: 18, mass: 0.6 });
  const sy = useSpring(y, { stiffness: 200, damping: 18, mass: 0.6 });

  const onMove = (e: ReactMouseEvent<HTMLDivElement>) => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    x.set((e.clientX - r.left - r.width / 2) * 0.25);
    y.set((e.clientY - r.top - r.height / 2) * 0.25);
  };
  const onLeave = () => {
    x.set(0);
    y.set(0);
  };

  const primary =
    "group relative inline-flex items-center justify-center h-14 px-8 rounded-2xl bg-gradient-to-b from-orange-500 to-orange-600 text-white font-semibold text-base shadow-[0_10px_40px_-10px_rgba(249,115,22,0.6)] hover:shadow-[0_20px_60px_-10px_rgba(249,115,22,0.8)] transition-shadow";
  const ghost =
    "group relative inline-flex items-center justify-center h-14 px-8 rounded-2xl border border-white/10 bg-white/[0.03] backdrop-blur-md text-zinc-200 font-medium text-base hover:bg-white/[0.06] hover:border-white/20 transition-colors";

  return (
    <motion.div
      ref={ref}
      onMouseMove={onMove}
      onMouseLeave={onLeave}
      style={{ x: sx, y: sy }}
      className="inline-block"
    >
      <Link
        href={href}
        data-testid={testId}
        className={variant === "primary" ? primary : ghost}
      >
        {variant === "primary" && (
          <span
            aria-hidden
            className="absolute -inset-px rounded-2xl bg-gradient-to-b from-orange-300/60 to-transparent opacity-60 group-hover:opacity-100 transition-opacity blur-sm"
          />
        )}
        <span className="relative flex items-center gap-2">
          {children}
          {variant === "primary" && (
            <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
          )}
        </span>
      </Link>
    </motion.div>
  );
}

function MeshBackdrop() {
  return (
    <div aria-hidden className="absolute inset-0 overflow-hidden pointer-events-none">
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_80%_60%_at_50%_-10%,rgba(249,115,22,0.18),transparent_70%)]" />
      <motion.div
        className="absolute -top-40 left-1/4 h-[520px] w-[520px] rounded-full bg-orange-500/25 blur-[120px]"
        animate={{ x: [0, 40, -20, 0], y: [0, 30, -10, 0] }}
        transition={{ duration: 18, repeat: Infinity, ease: "easeInOut" }}
      />
      <motion.div
        className="absolute top-40 right-10 h-[440px] w-[440px] rounded-full bg-fuchsia-500/15 blur-[120px]"
        animate={{ x: [0, -30, 20, 0], y: [0, -20, 30, 0] }}
        transition={{ duration: 22, repeat: Infinity, ease: "easeInOut" }}
      />
      <motion.div
        className="absolute top-[60%] left-10 h-[360px] w-[360px] rounded-full bg-cyan-500/15 blur-[120px]"
        animate={{ x: [0, 30, -20, 0], y: [0, 20, -10, 0] }}
        transition={{ duration: 26, repeat: Infinity, ease: "easeInOut" }}
      />
      <div
        className="absolute inset-0 opacity-[0.08] [mask-image:radial-gradient(ellipse_at_center,black_30%,transparent_75%)]"
        style={{
          backgroundImage:
            "linear-gradient(to right, rgba(255,255,255,0.5) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.5) 1px, transparent 1px)",
          backgroundSize: "56px 56px",
        }}
      />
    </div>
  );
}

function GlassNav() {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header
      className={`fixed inset-x-0 top-0 z-50 transition-all duration-300 ${
        scrolled
          ? "backdrop-blur-xl bg-zinc-950/70 border-b border-white/5"
          : "backdrop-blur-md bg-zinc-950/30 border-b border-transparent"
      }`}
    >
      <div className="max-w-7xl mx-auto h-16 flex items-center justify-between px-6 lg:px-10">
        <Link href="/" className="flex items-center gap-2 group">
          <div className="relative">
            <div className="absolute inset-0 rounded-lg bg-orange-500/40 blur-md group-hover:bg-orange-500/60 transition-colors" />
            <div className="relative h-8 w-8 rounded-lg bg-gradient-to-br from-orange-400 to-orange-600 flex items-center justify-center">
              <TerminalSquare className="h-4 w-4 text-white" />
            </div>
          </div>
          <span className="font-semibold text-base tracking-tight text-white">
            AgentForge
          </span>
        </Link>

        <nav className="hidden md:flex items-center gap-8 text-sm text-zinc-400">
          <a href="#features" className="hover:text-white transition-colors">
            Features
          </a>
          <a href="#workflow" className="hover:text-white transition-colors">
            How it works
          </a>
          <a href="#stack" className="hover:text-white transition-colors">
            Stack
          </a>
        </nav>

        <div className="flex items-center gap-3">
          <Link
            href="/sign-in"
            className="text-sm font-medium text-zinc-400 hover:text-white transition-colors px-3 py-2"
          >
            Sign in
          </Link>
          <Link
            href="/sign-up"
            data-testid="nav-get-started"
            className="group relative inline-flex items-center gap-1.5 h-9 px-4 rounded-xl bg-white text-zinc-950 text-sm font-semibold hover:bg-zinc-100 transition-colors"
          >
            Get started
            <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
          </Link>
        </div>
      </div>
    </header>
  );
}

function GlassCard({
  children,
  className,
  glow,
}: {
  children: ReactNode;
  className?: string;
  glow?: string;
}) {
  return (
    <div
      className={`group relative overflow-hidden rounded-3xl border border-white/[0.08] bg-white/[0.02] backdrop-blur-xl transition-all duration-500 hover:border-white/[0.16] hover:bg-white/[0.04] ${className ?? ""}`}
    >
      {glow && (
        <div
          className="absolute -inset-px rounded-3xl opacity-0 group-hover:opacity-100 transition-opacity duration-500 pointer-events-none"
          style={{
            background: `radial-gradient(600px circle at var(--x,50%) var(--y,50%), ${glow}, transparent 40%)`,
          }}
        />
      )}
      <div className="relative">{children}</div>
    </div>
  );
}

function MiniCanvasGraphic() {
  return (
    <div className="relative h-full w-full p-6">
      <svg
        viewBox="0 0 400 240"
        className="h-full w-full"
        fill="none"
        aria-hidden
      >
        <defs>
          <linearGradient id="wire" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#f97316" stopOpacity="0" />
            <stop offset="50%" stopColor="#f97316" stopOpacity="1" />
            <stop offset="100%" stopColor="#f97316" stopOpacity="0" />
          </linearGradient>
        </defs>
        {/* Wires */}
        <path
          d="M 90 120 C 140 120, 160 70, 200 70"
          stroke="rgba(255,255,255,0.18)"
          strokeWidth="1.5"
        />
        <path
          d="M 90 120 C 140 120, 160 170, 200 170"
          stroke="rgba(255,255,255,0.18)"
          strokeWidth="1.5"
        />
        <path
          d="M 280 70 C 320 70, 320 120, 350 120"
          stroke="rgba(255,255,255,0.18)"
          strokeWidth="1.5"
        />
        <path
          d="M 280 170 C 320 170, 320 120, 350 120"
          stroke="rgba(255,255,255,0.18)"
          strokeWidth="1.5"
        />
        {/* Animated wire pulse */}
        <motion.path
          d="M 90 120 C 140 120, 160 70, 200 70"
          stroke="url(#wire)"
          strokeWidth="2"
          strokeDasharray="60 200"
          initial={{ strokeDashoffset: 0 }}
          animate={{ strokeDashoffset: -260 }}
          transition={{ duration: 2.4, repeat: Infinity, ease: "linear" }}
        />
        <motion.path
          d="M 280 70 C 320 70, 320 120, 350 120"
          stroke="url(#wire)"
          strokeWidth="2"
          strokeDasharray="50 200"
          initial={{ strokeDashoffset: 0 }}
          animate={{ strokeDashoffset: -250 }}
          transition={{ duration: 2.6, repeat: Infinity, ease: "linear", delay: 0.6 }}
        />
        {/* Nodes */}
        {/* Input */}
        <g>
          <rect
            x="40"
            y="100"
            width="50"
            height="40"
            rx="8"
            fill="rgba(34,197,94,0.12)"
            stroke="rgba(34,197,94,0.5)"
          />
          <text
            x="65"
            y="124"
            textAnchor="middle"
            fontSize="10"
            fill="#86efac"
            fontFamily="Inter"
          >
            input
          </text>
        </g>
        {/* Orchestrator */}
        <motion.g
          animate={{ filter: ["drop-shadow(0 0 0px #f97316)", "drop-shadow(0 0 14px #f97316)", "drop-shadow(0 0 0px #f97316)"] }}
          transition={{ duration: 2.4, repeat: Infinity }}
        >
          <rect
            x="200"
            y="50"
            width="80"
            height="40"
            rx="8"
            fill="rgba(249,115,22,0.18)"
            stroke="rgba(249,115,22,0.7)"
          />
          <text
            x="240"
            y="74"
            textAnchor="middle"
            fontSize="10"
            fill="#fdba74"
            fontFamily="Inter"
          >
            orchestrator
          </text>
        </motion.g>
        {/* Agent */}
        <g>
          <rect
            x="200"
            y="150"
            width="80"
            height="40"
            rx="8"
            fill="rgba(168,85,247,0.15)"
            stroke="rgba(168,85,247,0.6)"
          />
          <text
            x="240"
            y="174"
            textAnchor="middle"
            fontSize="10"
            fill="#d8b4fe"
            fontFamily="Inter"
          >
            researcher
          </text>
        </g>
        {/* Output */}
        <g>
          <rect
            x="350"
            y="100"
            width="50"
            height="40"
            rx="8"
            fill="rgba(59,130,246,0.12)"
            stroke="rgba(59,130,246,0.5)"
          />
          <text
            x="375"
            y="124"
            textAnchor="middle"
            fontSize="10"
            fill="#93c5fd"
            fontFamily="Inter"
          >
            output
          </text>
        </g>
      </svg>
    </div>
  );
}

const features = [
  {
    icon: Network,
    title: "Visual graph editor",
    body: "Drag, drop, and wire orchestrators, agents, and tools on an infinite canvas. No boilerplate.",
    span: "md:col-span-2 md:row-span-2",
    accent: "rgba(249,115,22,0.18)",
    big: true,
  },
  {
    icon: Bot,
    title: "Custom agents",
    body: "Per-agent system prompt, tools, knowledge, and model. Mix gpt-5-mini with specialists.",
    span: "md:col-span-1",
    accent: "rgba(168,85,247,0.18)",
  },
  {
    icon: Activity,
    title: "Live execution",
    body: "Pulsing nodes, streaming tokens, and animated wires the moment a run starts.",
    span: "md:col-span-1",
    accent: "rgba(34,197,94,0.18)",
  },
  {
    icon: Code2,
    title: "JSON & YAML escape hatch",
    body: "Drop into a code view, edit the graph or agent in either format, apply back to the canvas.",
    span: "md:col-span-2",
    accent: "rgba(59,130,246,0.18)",
  },
  {
    icon: Workflow,
    title: "Replayable runs",
    body: "Every run persists its event stream so you can replay the canvas exactly as it happened.",
    span: "md:col-span-1",
    accent: "rgba(236,72,153,0.18)",
  },
];

const steps = [
  {
    n: "01",
    title: "Compose",
    body: "Sketch your team. Add an orchestrator, drop in specialists, wire them to inputs and outputs.",
    icon: Layers,
  },
  {
    n: "02",
    title: "Configure",
    body: "Give each agent a role, system prompt, model, tools, and knowledge. Toggle JSON/YAML for power edits.",
    icon: Cpu,
  },
  {
    n: "03",
    title: "Run & observe",
    body: "Hit run. Watch wires light up and tokens stream in. Drill into any past run and replay the canvas.",
    icon: Sparkles,
  },
];

export default function Landing() {
  const containerRef = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: containerRef });
  const heroY = useTransform(scrollYProgress, [0, 0.4], [0, -80]);
  const heroOpacity = useTransform(scrollYProgress, [0, 0.35], [1, 0.4]);

  // Card-follow glow.
  const onCardMove = (e: ReactMouseEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty("--x", `${e.clientX - r.left}px`);
    e.currentTarget.style.setProperty("--y", `${e.clientY - r.top}px`);
  };

  return (
    <div
      ref={containerRef}
      className="relative min-h-[100dvh] bg-[#09090b] text-zinc-100 overflow-hidden selection:bg-orange-500/30"
      data-testid="landing-page"
    >
      <GlassNav />

      {/* HERO */}
      <section className="relative pt-40 pb-32 lg:pt-52 lg:pb-44 px-6 lg:px-10">
        <MeshBackdrop />
        <motion.div
          style={{ y: heroY, opacity: heroOpacity }}
          className="relative max-w-6xl mx-auto"
        >
          <motion.div
            variants={stagger}
            initial="hidden"
            animate="visible"
            className="flex flex-col items-center text-center"
          >
            <motion.div variants={fadeUp}>
              <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full border border-white/10 bg-white/[0.04] backdrop-blur-md text-xs font-medium text-zinc-300">
                <span className="relative flex h-1.5 w-1.5">
                  <span className="absolute inline-flex h-full w-full rounded-full bg-orange-400 opacity-75 animate-ping" />
                  <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-orange-500" />
                </span>
                The professional multi-agent studio
              </div>
            </motion.div>

            <motion.h1
              variants={fadeUp}
              className="mt-8 text-[clamp(2.75rem,8vw,6.5rem)] font-bold tracking-[-0.045em] leading-[0.95] text-white"
            >
              Design AI agents.
              <br />
              <span className="bg-clip-text text-transparent bg-gradient-to-br from-orange-300 via-orange-500 to-fuchsia-500">
                Wire them together.
              </span>
            </motion.h1>

            <motion.p
              variants={fadeUp}
              className="mt-8 max-w-2xl text-lg lg:text-xl text-zinc-400 leading-relaxed"
            >
              A visual canvas for serious builders. Compose orchestrators,
              child agents, and tools — then watch messages flow between
              nodes in real time.
            </motion.p>

            <motion.div
              variants={fadeUp}
              className="mt-12 flex flex-col sm:flex-row items-center gap-4"
            >
              <MagneticCTA href="/sign-up" testId="hero-cta-primary">
                Start building
              </MagneticCTA>
              <MagneticCTA href="/sign-in" variant="ghost" testId="hero-cta-secondary">
                Sign in
              </MagneticCTA>
            </motion.div>

            <motion.div
              variants={fadeUp}
              className="mt-6 flex items-center gap-6 text-xs text-zinc-500"
            >
              <span className="flex items-center gap-1.5">
                <Zap className="h-3.5 w-3.5 text-orange-400" /> Streaming
                execution
              </span>
              <span className="hidden sm:flex items-center gap-1.5">
                <Workflow className="h-3.5 w-3.5 text-fuchsia-400" /> Replayable
                runs
              </span>
              <span className="hidden sm:flex items-center gap-1.5">
                <Code2 className="h-3.5 w-3.5 text-cyan-400" /> JSON & YAML
              </span>
            </motion.div>
          </motion.div>

          {/* Hero canvas preview */}
          <Reveal delay={0.2} className="mt-20 relative">
            <div
              className="relative mx-auto max-w-5xl rounded-3xl border border-white/[0.08] bg-gradient-to-b from-white/[0.04] to-white/[0.01] backdrop-blur-xl overflow-hidden shadow-[0_40px_120px_-40px_rgba(249,115,22,0.4)]"
              onMouseMove={onCardMove}
            >
              <div className="absolute inset-0 bg-[radial-gradient(800px_circle_at_var(--x,50%)_var(--y,50%),rgba(249,115,22,0.08),transparent_50%)] pointer-events-none" />
              <div className="flex items-center gap-1.5 px-5 py-3 border-b border-white/5">
                <span className="h-2.5 w-2.5 rounded-full bg-zinc-700" />
                <span className="h-2.5 w-2.5 rounded-full bg-zinc-700" />
                <span className="h-2.5 w-2.5 rounded-full bg-zinc-700" />
                <span className="ml-3 text-xs text-zinc-500 font-mono">
                  agentforge — capital-lookup
                </span>
              </div>
              <div className="aspect-[16/8] bg-[#0b0b0e]">
                <MiniCanvasGraphic />
              </div>
            </div>
          </Reveal>
        </motion.div>
      </section>

      {/* HOW IT WORKS */}
      <section
        id="workflow"
        className="relative py-32 px-6 lg:px-10 border-t border-white/5"
      >
        <div className="max-w-6xl mx-auto">
          <Reveal>
            <div className="flex flex-col items-center text-center mb-20">
              <span className="text-xs uppercase tracking-[0.2em] text-orange-400 font-semibold">
                How it works
              </span>
              <h2 className="mt-4 text-4xl lg:text-5xl font-bold tracking-tight text-white">
                Three steps from idea to live system.
              </h2>
            </div>
          </Reveal>

          <motion.div
            variants={stagger}
            initial="hidden"
            whileInView="visible"
            viewport={{ once: true, margin: "-80px" }}
            className="grid md:grid-cols-3 gap-6"
          >
            {steps.map((s) => (
              <motion.div key={s.n} variants={fadeUp}>
                <GlassCard className="p-8 h-full" glow="rgba(249,115,22,0.15)">
                  <div
                    className="p-8 -m-8"
                    onMouseMove={onCardMove}
                  >
                    <div className="flex items-center justify-between mb-8">
                      <div className="h-12 w-12 rounded-2xl bg-white/[0.04] border border-white/10 flex items-center justify-center">
                        <s.icon className="h-5 w-5 text-orange-400" />
                      </div>
                      <span className="font-mono text-sm text-zinc-600">
                        {s.n}
                      </span>
                    </div>
                    <h3 className="text-xl font-semibold text-white mb-3">
                      {s.title}
                    </h3>
                    <p className="text-zinc-400 leading-relaxed">{s.body}</p>
                  </div>
                </GlassCard>
              </motion.div>
            ))}
          </motion.div>
        </div>
      </section>

      {/* BENTO FEATURES */}
      <section id="features" className="relative py-32 px-6 lg:px-10">
        <div
          aria-hidden
          className="absolute inset-0 bg-[radial-gradient(ellipse_60%_50%_at_50%_50%,rgba(249,115,22,0.08),transparent_70%)] pointer-events-none"
        />
        <div className="relative max-w-6xl mx-auto">
          <Reveal>
            <div className="flex flex-col items-center text-center mb-20">
              <span className="text-xs uppercase tracking-[0.2em] text-fuchsia-400 font-semibold">
                Features
              </span>
              <h2 className="mt-4 text-4xl lg:text-5xl font-bold tracking-tight text-white max-w-3xl">
                Everything serious builders expect.
                <br />
                <span className="text-zinc-500">Nothing they don't.</span>
              </h2>
            </div>
          </Reveal>

          <motion.div
            variants={stagger}
            initial="hidden"
            whileInView="visible"
            viewport={{ once: true, margin: "-80px" }}
            className="grid grid-cols-1 md:grid-cols-3 md:auto-rows-[220px] gap-5"
          >
            {features.map((f) => (
              <motion.div
                key={f.title}
                variants={fadeUp}
                className={f.span}
              >
                <GlassCard
                  className="h-full p-8 flex flex-col justify-between"
                  glow={f.accent}
                >
                  <div onMouseMove={onCardMove} className="p-8 -m-8 h-full flex flex-col">
                    <div className="flex items-start justify-between">
                      <div className="h-11 w-11 rounded-xl bg-white/[0.04] border border-white/10 flex items-center justify-center">
                        <f.icon
                          className="h-5 w-5"
                          style={{ color: f.accent.replace("0.18", "0.9") }}
                        />
                      </div>
                    </div>
                    <div className="mt-auto pt-6">
                      <h3 className="text-lg font-semibold text-white">
                        {f.title}
                      </h3>
                      <p className="mt-2 text-sm text-zinc-400 leading-relaxed max-w-md">
                        {f.body}
                      </p>
                    </div>
                    {f.big && (
                      <div className="absolute right-6 bottom-6 hidden md:block w-[55%] h-[68%] rounded-2xl border border-white/[0.06] bg-[#0b0b0e]/80 overflow-hidden">
                        <MiniCanvasGraphic />
                      </div>
                    )}
                  </div>
                </GlassCard>
              </motion.div>
            ))}
          </motion.div>
        </div>
      </section>

      {/* STACK STRIP */}
      <section
        id="stack"
        className="relative py-24 px-6 lg:px-10 border-t border-white/5"
      >
        <div className="max-w-6xl mx-auto">
          <Reveal className="text-center">
            <p className="text-xs uppercase tracking-[0.2em] text-zinc-500 font-semibold">
              Built on
            </p>
            <div className="mt-8 flex flex-wrap items-center justify-center gap-x-12 gap-y-6 text-zinc-500">
              {[
                "React Flow",
                "OpenAI gpt-5-mini",
                "Server-Sent Events",
                "Drizzle + Postgres",
                "Clerk Auth",
                "shadcn/ui",
              ].map((s) => (
                <span
                  key={s}
                  className="text-sm font-medium hover:text-zinc-200 transition-colors"
                >
                  {s}
                </span>
              ))}
            </div>
          </Reveal>
        </div>
      </section>

      {/* FINAL CTA */}
      <section className="relative py-32 px-6 lg:px-10">
        <div className="max-w-5xl mx-auto">
          <Reveal>
            <div className="relative overflow-hidden rounded-[2rem] border border-white/10 bg-gradient-to-br from-orange-500/10 via-fuchsia-500/5 to-transparent backdrop-blur-xl px-8 py-20 lg:px-20 lg:py-24 text-center">
              <div
                aria-hidden
                className="absolute inset-0 bg-[radial-gradient(circle_at_50%_0%,rgba(249,115,22,0.25),transparent_60%)] pointer-events-none"
              />
              <div className="relative">
                <h2 className="text-4xl lg:text-6xl font-bold tracking-tight text-white">
                  Ship your first agent
                  <br />
                  <span className="bg-clip-text text-transparent bg-gradient-to-br from-orange-300 to-fuchsia-400">
                    in under five minutes.
                  </span>
                </h2>
                <p className="mt-6 max-w-xl mx-auto text-lg text-zinc-400">
                  Free to try. No credit card. Bring your own OpenAI key —
                  or use ours.
                </p>
                <div className="mt-10 flex flex-col sm:flex-row items-center justify-center gap-4">
                  <MagneticCTA href="/sign-up" testId="footer-cta-primary">
                    Start building
                  </MagneticCTA>
                  <MagneticCTA href="/sign-in" variant="ghost">
                    Sign in
                  </MagneticCTA>
                </div>
              </div>
            </div>
          </Reveal>
        </div>
      </section>

      <footer className="relative border-t border-white/5 py-12 px-6 lg:px-10">
        <div className="max-w-6xl mx-auto flex flex-col md:flex-row items-center justify-between gap-4 text-sm text-zinc-500">
          <div className="flex items-center gap-2">
            <div className="h-7 w-7 rounded-lg bg-gradient-to-br from-orange-400 to-orange-600 flex items-center justify-center">
              <TerminalSquare className="h-4 w-4 text-white" />
            </div>
            <span className="text-zinc-300 font-semibold">AgentForge</span>
            <span className="text-zinc-600">
              © {new Date().getFullYear()}
            </span>
          </div>
          <div className="flex items-center gap-6">
            <a
              href="#features"
              className="hover:text-zinc-200 transition-colors"
            >
              Features
            </a>
            <a
              href="#workflow"
              className="hover:text-zinc-200 transition-colors"
            >
              How it works
            </a>
            <a
              href="https://github.com"
              target="_blank"
              rel="noreferrer"
              className="hover:text-zinc-200 transition-colors flex items-center gap-1.5"
            >
              <Github className="h-3.5 w-3.5" /> GitHub
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
