import { useCallback, useEffect, useRef, useState } from "react";
import norwesterUrl from "../assets/fonts/norwester.otf";
import logoUrl from "../assets/logo.svg";

// ---- animation settings ----
const CELL = 28;
const WAVE_MS = 2600;
const FADE_MS = 1000;
const JITTER = 0.15;

const TITLE = "ScaleMAXXING";
const TAGLINE = "Scale up. Max out. Never mix units.";
const TAGLINE_COLOR = "#b7b2ca";
const ORANGE = "#f97316";
const BAND = "#363592";
const LOGO_ALPHA = 0.14;

function loadImage(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

async function loadFont() {
  try {
    const face = new FontFace("ScaleMaxxingCover", `url(${norwesterUrl})`);
    await face.load();
    document.fonts.add(face);
    return '"ScaleMaxxingCover"';
  } catch {
    return 'Impact, "Arial Narrow", sans-serif';
  }
}

function paintCover(ctx, W, H, logo, family) {
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, W, H);

  const nx = 0.744;
  const ny = 0.668;
  const half = (W * nx + H * ny) / 2;
  const cx = W * 0.53;
  const cy = H * 0.5;
  const band = ctx.createLinearGradient(
    cx - nx * half,
    cy - ny * half,
    cx + nx * half,
    cy + ny * half
  );
  band.addColorStop(0, "#000");
  band.addColorStop(0.3, "#04040d");
  band.addColorStop(0.5, BAND);
  band.addColorStop(0.7, "#04040d");
  band.addColorStop(1, "#000");
  ctx.fillStyle = band;
  ctx.fillRect(0, 0, W, H);

  if (logo && logo.width > 0 && logo.height > 0) {
    const lh = H * 0.98;
    const lw = lh * (logo.width / logo.height);
    ctx.globalAlpha = LOGO_ALPHA;
    ctx.drawImage(logo, -lw * 0.1, H * 0.24, lw, lh);
    ctx.globalAlpha = 1;
  }

  let size = Math.min(H * 0.14, H * 0.25);
  ctx.font = `${size}px ${family}`;
  size *= (W * 0.62) / ctx.measureText(TITLE).width;
  size = Math.min(size, H * 0.25);
  ctx.font = `${size}px ${family}`;
  ctx.fillStyle = ORANGE;
  ctx.textAlign = "right";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(TITLE, W * 0.955, H * 0.295);

  const tagSize = size * 0.26;
  ctx.font = `${tagSize}px ${family}`;
  ctx.fillStyle = TAGLINE_COLOR;
  ctx.fillText(TAGLINE, W * 0.955, H * 0.295 + tagSize * 1.9);
}

export default function CoverPage({ onFinish }) {
  const wrapRef = useRef(null);
  const canvasRef = useRef(null);
  const coverRef = useRef(null);
  const logoRef = useRef(null);
  const fontRef = useRef("sans-serif");
  const gridRef = useRef({ cell: 0, cols: 0, rows: 0, delays: null });
  const rafRef = useRef(0);
  const playingRef = useRef(false);
  const [ready, setReady] = useState(false);
  const [leaving, setLeaving] = useState(false);

  const drawCover = useCallback(() => {
    const canvas = canvasRef.current;
    const cover = coverRef.current;
    if (!canvas || !cover) return;
    const ctx = canvas.getContext("2d");
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(cover, 0, 0);
  }, []);

  const setup = useCallback(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = wrap.getBoundingClientRect();
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);

    const cover = document.createElement("canvas");
    cover.width = canvas.width;
    cover.height = canvas.height;
    paintCover(
      cover.getContext("2d"),
      cover.width,
      cover.height,
      logoRef.current,
      fontRef.current
    );
    coverRef.current = cover;

    const cell = Math.max(1, Math.round(CELL * dpr));
    const cols = Math.ceil(canvas.width / cell);
    const rows = Math.ceil(canvas.height / cell);
    const maxD = cols - 1 + (rows - 1);
    const delays = new Float32Array(cols * rows);

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const d = cols - 1 - c + (rows - 1 - r);
        const t = d / maxD + (Math.random() - 0.5) * JITTER;
        delays[r * cols + c] = Math.min(Math.max(t, 0), 1) * WAVE_MS;
      }
    }
    gridRef.current = { cell, cols, rows, delays };
  }, []);

  useEffect(() => {
    let cancelled = false;

    Promise.all([loadFont(), loadImage(logoUrl)]).then(([family, logo]) => {
      if (cancelled) return;
      fontRef.current = family;
      logoRef.current = logo;
      setup();
      drawCover();
      setReady(true);
    });

    const onResize = () => {
      if (playingRef.current || !coverRef.current) return;
      setup();
      drawCover();
    };
    window.addEventListener("resize", onResize);

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      cancelled = true;
      window.removeEventListener("resize", onResize);
      document.body.style.overflow = prevOverflow;
      cancelAnimationFrame(rafRef.current);
    };
  }, [setup, drawCover]);

  const enter = () => {
    if (playingRef.current || !ready) return;
    playingRef.current = true;
    setLeaving(true);

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      onFinish?.();
      return;
    }

    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    const { cell, cols, rows, delays } = gridRef.current;
    const total = WAVE_MS + FADE_MS;
    const start = performance.now();

    const frame = (now) => {
      const t = now - start;

      drawCover();
      ctx.globalCompositeOperation = "destination-out";
      ctx.fillStyle = "#000";
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const p = (t - delays[r * cols + c]) / FADE_MS;
          if (p <= 0) continue;
          ctx.globalAlpha = p >= 1 ? 1 : p;
          ctx.fillRect(c * cell, r * cell, cell, cell);
        }
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";

      if (t < total) rafRef.current = requestAnimationFrame(frame);
      else onFinish?.();
    };
    rafRef.current = requestAnimationFrame(frame);
  };

  return (
    <div
      ref={wrapRef}
      className="fixed inset-0 z-[9999]"
      style={{ background: ready ? "transparent" : "#000" }}
    >
      <canvas ref={canvasRef} className="block h-full w-full" />

      {}
      <div
        role="button"
        tabIndex={ready && !leaving ? 0 : -1}
        onClick={enter}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            enter();
          }
        }}
        aria-disabled={!ready || leaving}
        className={`absolute bottom-0 right-0 h-[12vw] min-h-[110px] w-[12vw] min-w-[110px] cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-400 ${
          leaving ? "pointer-events-none" : ""
        }`}
      />
    </div>
  );
}
