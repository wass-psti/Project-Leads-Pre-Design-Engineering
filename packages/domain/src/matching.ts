export function normalizeName(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export function similarityRatio(left: string, right: string): number {
  const a = normalizeName(left);
  const b = normalizeName(right);

  if (a === b) return 1;
  if (!a.length || !b.length) return 0;

  const previous: number[] = Array.from({ length: b.length + 1 }, (_, index) => index);

  for (let row = 1; row <= a.length; row += 1) {
    const current: number[] = [row];

    for (let column = 1; column <= b.length; column += 1) {
      const substitutionCost = a.charAt(row - 1) === b.charAt(column - 1) ? 0 : 1;
      const leftCost = current[column - 1] ?? column;
      const aboveCost = previous[column] ?? row;
      const diagonalCost = previous[column - 1] ?? Math.max(row, column);

      current[column] = Math.min(
        leftCost + 1,
        aboveCost + 1,
        diagonalCost + substitutionCost
      );
    }

    for (let column = 0; column <= b.length; column += 1) {
      previous[column] = current[column] ?? Math.max(row, column);
    }
  }

  const distance = previous[b.length] ?? Math.max(a.length, b.length);
  return 1 - distance / Math.max(a.length, b.length);
}
