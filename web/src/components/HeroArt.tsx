import { useEffect, useRef, useState } from "react";

import { Seal } from "./parts";

const CELLS = 24;        // across the square canvas
const WIDTH = 8;         // blocks side by side in a column
const FALL = 620;        // ms a block falls
const EVERY = 17;        // ms between two votes
const VOTES = { for: 104, against: 44 };
const NEEDED = 9;        // rows up to the dashed line

interface Vote { side: "for" | "against"; column: number; row: number; at: number }

/** The votes in the order they arrive, mixed the same way every time. */
function castVotes(): Vote[] {
  const counts = { for: 0, against: 0 };
  const total = VOTES.for + VOTES.against;
  return Array.from({ length: total }, (_, index) => {
    const wantsAgainst = (index * 0.618) % 1 < VOTES.against / total;
    const side = (wantsAgainst && counts.against < VOTES.against) || counts.for === VOTES.for ? "against" : "for";
    const number = counts[side]++;
    const row = Math.floor(number / WIDTH);
    // Fill each row in a scattered order, so the columns grow like votes and not like text.
    return { side, column: (number * 5 + row * 3) % WIDTH, row, at: index * EVERY };
  });
}

/** Two columns of votes. The one that passes the line gets the seal. */
export function HeroArt() {
  const art = useRef<HTMLDivElement>(null);
  const [passed, setPassed] = useState(false);

  useEffect(() => {
    const box = art.current!;
    const canvas = box.querySelector("canvas")!;
    const context = canvas.getContext("2d");
    if (!context) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const votes = castVotes();
    const end = votes.at(-1)!.at + FALL;
    let frame = 0;
    let start: number | undefined;
    let elapsed = still ? end : 0;

    function draw() {
      const size = box.clientWidth;
      const ratio = Math.min(devicePixelRatio || 1, 2);
      canvas.width = canvas.height = Math.round(size * ratio);
      context!.setTransform(ratio, 0, 0, ratio, 0, 0);
      const cell = size / CELLS;
      const floor = size - cell * 2.4;
      const color = getComputedStyle(box).color;
      context!.fillStyle = context!.strokeStyle = color;
      for (const { side, column, row, at } of votes) {
        const t = Math.min(1, Math.max(0, (elapsed - at) / FALL));
        if (t === 0) continue;
        const landed = floor - (row + 1) * cell;
        const y = -cell + (landed + cell) * (1 - (1 - t) ** 3);
        const x = ((side === "for" ? 2 : 14) + column) * cell;
        const edge = cell * 0.82;
        context!.globalAlpha = Math.min(1, t * 2);
        context!.beginPath();
        if (side === "for") {
          context!.roundRect(x, y, edge, edge, edge * 0.22);
          context!.fill();
        } else {
          context!.lineWidth = Math.max(1, cell * 0.09);
          context!.roundRect(x + cell * 0.05, y + cell * 0.05, edge - cell * 0.1, edge - cell * 0.1, edge * 0.2);
          context!.stroke();
        }
      }
      context!.globalAlpha = 0.45;
      context!.lineWidth = 1.5;
      context!.setLineDash([6, 6]);
      context!.beginPath();
      context!.moveTo(cell, floor - NEEDED * cell - cell * 0.1);
      context!.lineTo(size - cell, floor - NEEDED * cell - cell * 0.1);
      context!.stroke();
      context!.setLineDash([]);
      context!.globalAlpha = 1;
      context!.font = `600 ${Math.max(12, cell * 0.78)}px Archivo, sans-serif`;
      context!.fillText("For", cell * 2, size - cell * 0.7);
      context!.fillText("Against", cell * 14, size - cell * 0.7);
    }

    function step(now: number) {
      start ??= now;
      elapsed = now - start;
      draw();
      if (elapsed < end) frame = requestAnimationFrame(step);
      else setPassed(true);
    }

    // Redraw what is there when the size or the theme changes.
    const resize = new ResizeObserver(draw);
    const theme = new MutationObserver(draw);
    resize.observe(box);
    theme.observe(document.documentElement, { attributeFilter: ["class"] });
    if (still) setPassed(true);
    else frame = requestAnimationFrame(step);
    void document.fonts?.ready.then(draw);
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      theme.disconnect();
    };
  }, []);

  return (
    <div className={passed ? "hero-art passed" : "hero-art"} ref={art} aria-hidden="true">
      <canvas />
      <Seal />
    </div>
  );
}
