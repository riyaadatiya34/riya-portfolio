/**
 * "Formed by the wind" — the portfolio's signature scroll animation.
 *
 * As an opted-in element (`data-sand="<variant>"`) approaches the viewport, a
 * wave of fine sand is carried in from the left: grains travel in loose
 * clusters, some overshoot and drift back, a thin stream blows past around
 * the element, and the rest gather along the element's real text lines and
 * edges, rest briefly, then fade while the element condenses from a diffused
 * state (see src/styles/sand.css). Each element forms once.
 *
 * Architecture
 *  - One IntersectionObserver triggers elements; batches are staggered.
 *  - One shared, fixed, pointer-events:none <canvas> draws every grain. Grains
 *    are batched into one Path2D per (tone × opacity level), so a frame costs
 *    ~a dozen fill() calls however many grains are in flight. The loop runs
 *    only while grains exist; settled grains are removed immediately.
 *  - Grain targets come from the element's actual text-line boxes
 *    (Range.getClientRects) and outlines — no per-character DOM splitting, so
 *    text stays intact for screen readers, search engines and find-in-page.
 *
 * Budget (grains alive at once)
 *  - Desktop 6 000 · small screens or ≤4 CPU cores 2 600 (×0.6 per element)
 *  - Constrained devices (≤2 cores or ≤2 GB memory) 1 000 (×0.3 per element)
 *  - Save-Data and fast scrolling: no grains (elements still form via CSS)
 *  - A frame-time governor thins later bursts if frames run long.
 *
 * Safety
 *  - Runs only when the inline head script added `html.sand` (JS present,
 *    IntersectionObserver supported, no reduced-motion preference).
 *  - Elements scrolled past without being seen, and anything receiving
 *    keyboard focus, form immediately. Errors release every element.
 */

type Variant = 'text' | 'heading' | 'card' | 'row' | 'diagram';

interface VariantSpec {
  /** Landing grains per 1 000 px² of visible text-line area. */
  density: number;
  /** Share of landing grains that gather on outlines rather than text. */
  edge: number;
  /** Upper bound of landing grains per element (before device scaling). */
  max: number;
  /** Weights over TONES. */
  tones: number[];
  /** Wind angle tweak in degrees, so sections feel related but not identical. */
  angle: number;
}

// Palette tokens used for grains (light surfaces / inverse band).
const TONES = ['--taupe', '--taupe-deep', '--coffee', '--stone', '--espresso'] as const;
const TONES_INVERSE = ['--sand', '--line', '--taupe', '--beige', '--taupe'] as const;

const VARIANTS: Record<Variant, VariantSpec> = {
  text: { density: 14, edge: 0, max: 900, tones: [3, 2, 3, 2, 1], angle: 0 },
  heading: { density: 26, edge: 0, max: 1000, tones: [2, 2, 3, 1, 3], angle: -6 },
  card: { density: 10, edge: 0.3, max: 1400, tones: [4, 3, 2, 1, 1], angle: 4 },
  row: { density: 14, edge: 0.2, max: 800, tones: [3, 3, 3, 1, 1], angle: 10 },
  diagram: { density: 8, edge: 0.55, max: 900, tones: [4, 3, 2, 1, 0], angle: -10 },
};

/**
 * Grain sizes: mostly fine dust, some visible grains, a few coarse ones.
 * [share, min size, max size, min alpha, max alpha] in CSS px / 0–1.
 */
const SIZE_CLASSES = [
  [0.66, 0.6, 1.2, 0.3, 0.7],
  [0.28, 1.2, 1.8, 0.45, 0.85],
  [0.06, 1.8, 2.3, 0.55, 0.9],
] as const;

/** Wind heading per section (degrees from +x; positive = slightly downward). */
const SECTION_WIND = [8, 14, 4, 18, 10, 6];

// Must match --sand-shift in sand.css (pending elements sit 12px upwind).
const PENDING_SHIFT = 12;

const STAGGER = 110; // ms between elements triggered together
const MAX_DELAY = 720; // cap on accumulated stagger
const LEAD = 450; // grains start flying this long before the element condenses
const FORM_MS = 1300; // longest CSS transition in sand.css
const WAVE_MS = 450; // the wave front crosses an element left → right in this time
const FAST_SCROLL = 2.5; // px/ms — above this, skip grains
const CLUSTER_SHARE = 0.4; // landing grains that travel in small gusts
const OVERSHOOT_SHARE = 0.3; // landing grains that pass their target and drift back
const STREAM_SHARE = 0.28; // extra grains that blow past around the element
const ALPHA_LEVELS = 8; // opacity quantisation for batched drawing
const SLOW_FRAME = 24; // ms — above this (smoothed), thin later bursts

const enum Kind {
  Land,
  Overshoot,
  Stream,
}

interface Grain {
  sx: number;
  sy: number;
  tx: number;
  ty: number;
  nx: number;
  ny: number;
  amp: number;
  freq: number;
  phase: number;
  t0: number;
  dur: number;
  hold: number;
  drop: number;
  over: number;
  size: number;
  alpha: number;
  tone: number;
  kind: Kind;
}

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

const root = document.documentElement;
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);
/** Passes 1 then returns: the grain overshoots its target along the wind. */
const easeOutBack = (t: number, c1: number) => {
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};

function pickWeighted(weights: readonly number[]): number {
  const total = weights.reduce((s, w) => s + w, 0);
  let r = Math.random() * total;
  for (let i = 0; i < weights.length; i++) {
    r -= weights[i]!;
    if (r <= 0) return i;
  }
  return weights.length - 1;
}

function init() {
  const elements = [...document.querySelectorAll<HTMLElement>('[data-sand]')];
  if (elements.length === 0) return;

  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const nav = navigator as Navigator & {
    connection?: { saveData?: boolean };
    deviceMemory?: number;
  };
  const saveData = Boolean(nav.connection?.saveData);
  const cores = nav.hardwareConcurrency ?? 8;
  const constrained = cores <= 2 || (nav.deviceMemory ?? 8) <= 2;
  const small = () => innerWidth < 640 || cores <= 4;
  const budget = () => (constrained ? 1000 : small() ? 2600 : 6000);
  const scale = () => (constrained ? 0.3 : small() ? 0.6 : 1);
  let quality = 1; // lowered by the frame governor

  const pending = new Set(elements);
  const sections = [...document.querySelectorAll('main section')];

  // ---- Canvas layer --------------------------------------------------------
  const canvas = document.createElement('canvas');
  canvas.className = 'sand-layer';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.setAttribute('role', 'presentation');
  const ctx = canvas.getContext('2d');
  let dpr = 1;
  const sizeCanvas = () => {
    dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(innerWidth * dpr);
    canvas.height = Math.round(innerHeight * dpr);
  };
  if (ctx) {
    document.body.append(canvas);
    sizeCanvas();
  }

  // Pre-built fill styles: [tone][alpha level] → "rgb(… / a)".
  const css = getComputedStyle(root);
  const toRgb = (token: string, fallback: string) => {
    if (!ctx) return '0 0 0';
    ctx.fillStyle = css.getPropertyValue(token).trim() || fallback;
    const hex = String(ctx.fillStyle); // normalised to #rrggbb
    return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(' ');
  };
  const rgbs = [
    ...TONES.map((t) => toRgb(t, '#a68a6d')),
    ...TONES_INVERSE.map((t) => toRgb(t, '#e2d5c1')),
  ];
  const styles = rgbs.flatMap((rgb) =>
    Array.from(
      { length: ALPHA_LEVELS },
      (_, l) => `rgb(${rgb} / ${((l + 0.5) / ALPHA_LEVELS).toFixed(3)})`,
    ),
  );
  const paths: (Path2D | undefined)[] = new Array(styles.length);

  const grains: Grain[] = [];
  let raf = 0;
  let lastFrame = 0;
  let frameEma = 16;

  const frame = (now: number) => {
    if (!ctx) return;
    // Frame governor: if frames run long while grains fly, thin later bursts.
    const dt = now - lastFrame;
    lastFrame = now;
    if (dt < 100) {
      frameEma = frameEma * 0.9 + dt * 0.1;
      if (frameEma > SLOW_FRAME) quality = Math.max(0.35, quality * 0.97);
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    const ox = scrollX;
    const oy = scrollY;
    const vw = innerWidth;
    const vh = innerHeight;
    paths.fill(undefined);

    for (let i = grains.length - 1; i >= 0; i--) {
      const g = grains[i]!;
      const elapsed = now - g.t0;
      if (elapsed < 0) continue;
      const u = elapsed / g.dur;
      let x: number;
      let y: number;
      let a: number;

      if (g.kind === Kind.Stream) {
        if (u >= 1) {
          grains[i] = grains[grains.length - 1]!;
          grains.pop();
          continue;
        }
        const sway = Math.sin(u * Math.PI * g.freq + g.phase) * g.amp;
        x = g.sx + (g.tx - g.sx) * u + g.nx * sway;
        y = g.sy + (g.ty - g.sy) * u + g.ny * sway;
        a = g.alpha * Math.min(1, u / 0.15, (1 - u) / 0.4);
      } else if (u < 1) {
        const e = g.kind === Kind.Overshoot ? easeOutBack(u, g.over) : easeOut(u);
        const sway = Math.sin(u * Math.PI * g.freq + g.phase) * g.amp * (1 - u) * (1 - u);
        x = g.sx + (g.tx - g.sx) * e + g.nx * sway;
        y = g.sy + (g.ty - g.sy) * e + g.ny * sway;
        a = g.alpha * Math.min(1, u / 0.15);
      } else {
        // Landed: rest on the line, sink a hair, then fade as the text sharpens.
        const h = (elapsed - g.dur) / g.hold;
        if (h >= 1) {
          grains[i] = grains[grains.length - 1]!;
          grains.pop();
          continue;
        }
        x = g.tx;
        y = g.ty + g.drop * easeOut(h);
        a = g.alpha * (h < 0.35 ? 1 : 1 - (h - 0.35) / 0.65);
      }

      const px = x - ox;
      const py = y - oy;
      if (a < 0.04 || px < -4 || px > vw + 4 || py < -4 || py > vh + 4) continue;
      const idx = g.tone * ALPHA_LEVELS + Math.min(ALPHA_LEVELS - 1, (a * ALPHA_LEVELS) | 0);
      (paths[idx] ??= new Path2D()).rect(px, py, g.size, g.size);
    }

    for (let k = 0; k < paths.length; k++) {
      const p = paths[k];
      if (!p) continue;
      ctx.fillStyle = styles[k]!;
      ctx.fill(p);
    }

    if (grains.length > 0) {
      raf = requestAnimationFrame(frame);
    } else {
      raf = 0;
      ctx.clearRect(0, 0, innerWidth, innerHeight);
    }
  };
  const run = () => {
    if (!raf && grains.length > 0) {
      lastFrame = performance.now();
      raf = requestAnimationFrame(frame);
    }
  };

  // ---- Target sampling (all from real layout boxes) ------------------------
  const inView = (r: Box) => r.top + r.height > -200 && r.top < innerHeight + 200;

  const textBoxes = (el: HTMLElement): Box[] => {
    const out: Box[] = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) =>
        n.textContent?.trim() && !n.parentElement?.closest('.visually-hidden')
          ? NodeFilter.FILTER_ACCEPT
          : NodeFilter.FILTER_REJECT,
    });
    const range = document.createRange();
    for (let n = walker.nextNode(); n && out.length < 160; n = walker.nextNode()) {
      range.selectNodeContents(n);
      for (const r of range.getClientRects()) {
        if (r.width > 2 && r.height > 2 && inView(r)) out.push(r);
      }
    }
    return out;
  };

  const edgeBoxes = (el: HTMLElement, variant: Variant): Box[] => {
    if (variant === 'diagram') {
      return [...el.querySelectorAll<HTMLElement>('li')].map((c) => c.getBoundingClientRect());
    }
    if (variant === 'row') {
      const r = el.getBoundingClientRect();
      return [{ left: r.left, top: r.top, width: r.width, height: 0 }];
    }
    // Cards: the visible panel outline (the opted-in element may be a wrapper).
    const panel = el.querySelector<HTMLElement>('.panel') ?? el;
    return [panel.getBoundingClientRect()];
  };

  const pointInBoxes = (boxes: Box[], areas: number[], total: number) => {
    let r = Math.random() * total;
    let b = boxes[boxes.length - 1]!;
    for (let i = 0; i < boxes.length; i++) {
      r -= areas[i]!;
      if (r <= 0) {
        b = boxes[i]!;
        break;
      }
    }
    // Bias toward the x-height band of each line, where letterforms are.
    return { x: b.left + Math.random() * b.width, y: b.top + b.height * rand(0.28, 0.82) };
  };

  const pointOnOutline = (boxes: Box[]) => {
    const b = boxes[Math.floor(Math.random() * boxes.length)]!;
    if (b.height === 0) return { x: b.left + Math.random() * b.width, y: b.top };
    const p = Math.random() * 2 * (b.width + b.height);
    if (p < b.width) return { x: b.left + p, y: b.top };
    if (p < b.width + b.height) return { x: b.left + b.width, y: b.top + p - b.width };
    if (p < 2 * b.width + b.height)
      return { x: b.left + p - b.width - b.height, y: b.top + b.height };
    return { x: b.left, y: b.top + p - 2 * b.width - b.height };
  };

  // Pending elements (and pending ancestors) are shifted upwind; land grains
  // where the text will be once formed.
  const shiftCompensation = (el: HTMLElement) => {
    let n = 0;
    for (let p: HTMLElement | null = el; p; p = p.parentElement?.closest('[data-sand]') ?? null) {
      if (!p.dataset.sandState) n++;
    }
    return n * PENDING_SHIFT;
  };

  const sizeClass = () => {
    let r = Math.random();
    for (const c of SIZE_CLASSES) {
      if ((r -= c[0]) <= 0) return c;
    }
    return SIZE_CLASSES[0];
  };

  const spawn = (el: HTMLElement, startAt: number) => {
    if (!ctx) return;
    const variant =
      (el.dataset.sand as Variant) in VARIANTS ? (el.dataset.sand as Variant) : 'text';
    const spec = VARIANTS[variant];
    const texts = textBoxes(el);
    const edges = spec.edge > 0 ? edgeBoxes(el, variant).filter(inView) : [];
    const areas = texts.map((b) => b.width * b.height);
    const textArea = areas.reduce((s, a) => s + a, 0);
    if (textArea === 0 && edges.length === 0) return;

    const free = budget() - grains.length;
    const wanted = textArea > 0 ? ((textArea / 1000) * spec.density) / (1 - spec.edge || 1) : 120;
    const land = Math.round(Math.min(spec.max * scale() * quality, wanted, free * 0.78));
    if (land <= 0) return;
    const stream = Math.round(Math.min(land * STREAM_SHARE, free - land));

    const sectionIndex = sections.findIndex((s) => s.contains(el));
    const angle =
      ((SECTION_WIND[sectionIndex % SECTION_WIND.length] ?? 8) + spec.angle) * (Math.PI / 180);
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    const nx = -dy;
    const ny = dx;
    const toneBase = el.closest('.section--inverse') ? TONES.length : 0;
    const shift = shiftCompensation(el);
    const ox = scrollX + shift;
    const oy = scrollY;

    // Visible part of the element, for the wave front and the passing stream.
    const r = el.getBoundingClientRect();
    const top = Math.max(r.top, -60);
    const bottom = Math.min(r.bottom, innerHeight + 60);
    const width = Math.max(1, r.width);
    const wave = (x: number) => ((x - r.left) / width) * WAVE_MS;

    // Small gusts: grains in a cluster share their origin, timing and sway.
    const clusters = Array.from({ length: Math.max(3, Math.round(land / 45)) }, () => ({
      dist: rand(220, 620),
      spread: rand(-150, 150),
      dt: rand(-60, 260),
      phase: rand(0, Math.PI * 2),
      freq: rand(1.2, 2.4),
      amp: rand(8, 30),
    }));

    const add = (g: Omit<Grain, 'tone' | 'size' | 'alpha'>) => {
      const c = sizeClass();
      grains.push({
        ...g,
        size: rand(c[1], c[2]),
        alpha: rand(c[3], c[4]),
        tone: toneBase + pickWeighted(spec.tones),
      });
    };

    for (let i = 0; i < land; i++) {
      const onEdge = edges.length > 0 && (texts.length === 0 || Math.random() < spec.edge);
      const p = onEdge ? pointOnOutline(edges) : pointInBoxes(texts, areas, textArea);
      const tx = p.x + ox;
      const ty = p.y + oy;
      const clustered = Math.random() < CLUSTER_SHARE;
      const c = clusters[Math.floor(Math.random() * clusters.length)]!;
      const dist = clustered ? c.dist + rand(-30, 30) : rand(160, 640);
      const spread = clustered ? c.spread + rand(-14, 14) : rand(-170, 170);
      const overshoot = Math.random() < OVERSHOOT_SHARE;
      add({
        sx: tx - dx * dist + nx * spread,
        sy: ty - dy * dist + ny * spread,
        tx,
        ty,
        nx,
        ny,
        amp: clustered ? c.amp : rand(6, 28),
        freq: clustered ? c.freq : rand(1.2, 2.6),
        phase: clustered ? c.phase + rand(-0.3, 0.3) : rand(0, Math.PI * 2),
        t0: startAt + (clustered ? c.dt + wave(p.x) * 0.5 + rand(0, 60) : wave(p.x) + rand(0, 220)),
        dur: rand(900, 1550),
        hold: rand(420, 900),
        drop: rand(0, 1.4),
        over: overshoot ? rand(1.1, 2.2) : 0,
        kind: overshoot ? Kind.Overshoot : Kind.Land,
      });
    }

    // A thin stream that blows past around the element and fades downwind.
    for (let i = 0; i < stream; i++) {
      const px = r.left - 40 + Math.random() * (width + 80);
      const py = top - 30 + Math.random() * Math.max(1, bottom - top + 60);
      const before = rand(220, 520);
      const after = rand(160, 420);
      const spread = rand(-40, 40);
      add({
        sx: px + ox - dx * before + nx * spread,
        sy: py + oy - dy * before + ny * spread,
        tx: px + ox + dx * after,
        ty: py + oy + dy * after,
        nx,
        ny,
        amp: rand(4, 16),
        freq: rand(0.8, 1.8),
        phase: rand(0, Math.PI * 2),
        t0: startAt + wave(px) * 0.8 + rand(-150, 320),
        dur: rand(1100, 1900),
        hold: 0,
        drop: 0,
        over: 0,
        kind: Kind.Stream,
      });
    }
    run();
  };

  // ---- Element state -------------------------------------------------------
  const timers = new Map<HTMLElement, number>();

  const settle = (el: HTMLElement) => {
    el.dataset.sandState = 'settled';
    el.removeAttribute('data-sand-quick');
    el.style.removeProperty('--sand-delay');
    const t = timers.get(el);
    if (t) clearTimeout(t);
    timers.delete(el);
  };

  /** Form without grains; `instant` skips the transition (element off-screen). */
  const formQuietly = (el: HTMLElement, instant: boolean) => {
    if (!pending.delete(el)) return;
    observer.unobserve(el);
    if (instant) return settle(el);
    el.setAttribute('data-sand-quick', '');
    el.dataset.sandState = 'forming';
    timers.set(
      el,
      window.setTimeout(() => settle(el), 400),
    );
  };

  const form = (el: HTMLElement, delay: number, withGrains: boolean) => {
    if (!pending.delete(el)) return;
    observer.unobserve(el);
    const now = performance.now();
    if (withGrains) spawn(el, now + delay); // measure before state changes
    el.style.setProperty('--sand-delay', `${delay + (withGrains ? LEAD : 0)}ms`);
    el.dataset.sandState = 'forming';
    timers.set(
      el,
      window.setTimeout(() => settle(el), delay + LEAD + FORM_MS + 120),
    );
  };

  const releaseAll = () => {
    for (const el of [...pending]) formQuietly(el, true);
    for (const el of [...timers.keys()]) settle(el);
    grains.length = 0;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    ctx?.clearRect(0, 0, canvas.width, canvas.height);
    root.classList.remove('sand');
  };

  // ---- Scroll speed (skip grains when flying past content) -----------------
  let lastY = scrollY;
  let lastT = performance.now();
  let speed = 0;
  let sweepQueued = false;

  /** Anything scrolled past unseen (fast scroll, in-page jump) forms at once. */
  const sweep = () => {
    sweepQueued = false;
    for (const el of pending) {
      if (el.getBoundingClientRect().bottom < 0) formQuietly(el, true);
    }
  };

  addEventListener(
    'scroll',
    () => {
      const t = performance.now();
      speed = Math.abs(scrollY - lastY) / Math.max(1, t - lastT);
      lastY = scrollY;
      lastT = t;
      if (!sweepQueued && pending.size) {
        sweepQueued = true;
        requestAnimationFrame(sweep);
      }
    },
    { passive: true },
  );

  // ---- Trigger -------------------------------------------------------------
  let nextSlot = 0;
  const observer = new IntersectionObserver(
    (entries) => {
      const hits = entries
        .filter((e) => e.isIntersecting)
        .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
      if (hits.length === 0) return;
      const fast = speed > FAST_SCROLL || document.hidden;
      const now = performance.now();
      for (const entry of hits) {
        const el = entry.target as HTMLElement;
        if (fast) {
          formQuietly(el, false);
          continue;
        }
        const delay = Math.min(MAX_DELAY, Math.max(0, nextSlot - now));
        nextSlot = now + delay + STAGGER;
        form(el, delay, !saveData);
      }
    },
    { rootMargin: '0px 0px -10% 0px', threshold: 0 },
  );

  for (const el of elements) observer.observe(el);
  sweep();

  // Keyboard users never wait for, or tab into, unformed content.
  document.addEventListener('focusin', (e) => {
    const target = e.target as Element | null;
    for (let p = target?.closest<HTMLElement>('[data-sand]'); p;) {
      formQuietly(p, false);
      p = p.parentElement?.closest<HTMLElement>('[data-sand]') ?? null;
    }
  });

  reduce.addEventListener('change', () => {
    if (reduce.matches) releaseAll();
  });

  let resizeTimer = 0;
  addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => ctx && sizeCanvas(), 150);
  });

  root.classList.add('sand-live');
}

if (root.classList.contains('sand')) {
  try {
    init();
  } catch (error) {
    // Never leave content hidden because the effect failed.
    root.classList.remove('sand');
    console.error('[sand] animation disabled:', error);
  }
}
