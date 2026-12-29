const HEX_COLOR_PATTERN = /^#([0-9a-fA-F]{6})$/;

export function parseHexColor(hex: string): readonly [number, number, number] {
  const match = HEX_COLOR_PATTERN.exec(hex.trim());
  const digits = match?.[1];
  if (digits === undefined) {
    throw new Error(`Invalid 6-digit hex color: "${hex}"`);
  }
  const r = Number.parseInt(digits.slice(0, 2), 16);
  const g = Number.parseInt(digits.slice(2, 4), 16);
  const b = Number.parseInt(digits.slice(4, 6), 16);
  return [r, g, b] as const;
}

function channelToLinear(channel: number): number {
  const normalized = channel / 255;
  return normalized <= 0.04045
    ? normalized / 12.92
    : ((normalized + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(
  rgb: readonly [number, number, number],
): number {
  const r = channelToLinear(rgb[0]);
  const g = channelToLinear(rgb[1]);
  const b = channelToLinear(rgb[2]);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(hexA: string, hexB: string): number {
  const lumA = relativeLuminance(parseHexColor(hexA));
  const lumB = relativeLuminance(parseHexColor(hexB));
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

export function extractThemeTokens(
  css: string,
  selector: ":root" | '[data-theme="light"]',
): Record<string, string> {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const blockRegex = new RegExp(`${escaped}[^{]*\\{([^}]*)\\}`, "m");
  const block = blockRegex.exec(css)?.[1];
  if (block === undefined) {
    return {};
  }

  const tokens: Record<string, string> = {};
  const declRegex = /(--color-[a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{6})\s*;/g;
  for (const match of block.matchAll(declRegex)) {
    const name = match[1];
    const value = match[2];
    if (name !== undefined && value !== undefined) {
      tokens[name] = value;
    }
  }
  return tokens;
}
