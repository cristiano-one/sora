export function normalizeDecimal(value: string): string {
  const cleaned = value
    .replace(/R\$/gi, "")
    .replace(/\s/g, "")
    .replace(/[^0-9,.-]/g, "");
  if (!cleaned || cleaned === "-" || cleaned === "," || cleaned === ".") {
    return "0";
  }

  const lastComma = cleaned.lastIndexOf(",");
  const lastDot = cleaned.lastIndexOf(".");

  if (lastComma >= 0 && lastDot >= 0) {
    if (lastComma > lastDot) {
      return cleaned.replace(/\./g, "").replace(",", ".");
    }
    return cleaned.replace(/,/g, "");
  }

  if (lastComma >= 0) {
    const parts = cleaned.split(",");
    if (parts.length === 2) {
      return `${parts[0].replace(/\./g, "")}.${parts[1]}`;
    }
    return cleaned.replace(/,/g, "");
  }

  return cleaned;
}

export function normalizeMoneyInput(
  value: string,
  options: { allowZero?: boolean } = {},
): string | null {
  let normalized = normalizeDecimal(value);
  if (normalized.startsWith(".")) normalized = `0${normalized}`;
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null;
  const [whole, fraction = ""] = normalized.split(".");
  const cents =
    BigInt(whole || "0") * 100n +
    BigInt(`${fraction}00`.slice(0, 2));
  if (cents < 0n) return null;
  if (cents === 0n && !options.allowZero) return null;
  return `${BigInt(whole || "0")}.${fraction.padEnd(2, "0").slice(0, 2)}`;
}
