import { describe, expect, it } from "vitest";

import { computeTooltipPosition } from "../lib/tooltip";

const viewport = { width: 1000, height: 800 };
const bubble = { width: 240, height: 90 };

describe("posicionamento de balões de informação", () => {
  it("posiciona acima do elemento quando há espaço", () => {
    const result = computeTooltipPosition({
      trigger: { top: 300, left: 400, width: 80, height: 20 },
      bubble,
      viewport,
    });
    expect(result.side).toBe("top");
    expect(result.top).toBe(202);
    expect(result.left).toBe(320);
  });

  it("troca para baixo quando não cabe acima", () => {
    const result = computeTooltipPosition({
      trigger: { top: 20, left: 400, width: 80, height: 20 },
      bubble,
      viewport,
    });
    expect(result.side).toBe("bottom");
    expect(result.top).toBe(48);
  });

  it("usa o lado direito em menus laterais e limita à viewport", () => {
    const result = computeTooltipPosition({
      trigger: { top: 200, left: 10, width: 100, height: 24 },
      bubble,
      viewport,
      side: "right",
      align: "start",
    });
    expect(result.side).toBe("right");
    expect(result.left).toBe(118);
    expect(result.left + bubble.width).toBeLessThanOrEqual(viewport.width);
  });

  it("faz flip para a esquerda quando o lado direito não cabe", () => {
    const result = computeTooltipPosition({
      trigger: { top: 200, left: 900, width: 80, height: 24 },
      bubble,
      viewport,
      side: "right",
    });
    expect(result.side).toBe("left");
    expect(result.left + bubble.width).toBeLessThanOrEqual(900);
  });

  it("mantém o balão sempre dentro da tela", () => {
    const result = computeTooltipPosition({
      trigger: { top: 700, left: 950, width: 40, height: 20 },
      bubble,
      viewport,
      side: "bottom",
      align: "start",
    });
    expect(result.left).toBeGreaterThanOrEqual(8);
    expect(result.top + bubble.height).toBeLessThanOrEqual(viewport.height - 8);
    expect(result.left + bubble.width).toBeLessThanOrEqual(viewport.width - 8);
  });
});
