/** "PPL 4" (season 4) -> "PPL 5". A name that does not follow the "<name> <season number>" pattern is kept as it is. */
export function nextSeasonName(prevName: string, prevSeasonNo: number | null | undefined, nextNo: number): string {
  const m = prevSeasonNo ? prevName.match(/^(.*\S)\s+(\d+)$/) : null;
  return m && Number(m[2]) === prevSeasonNo ? `${m[1]} ${nextNo}` : prevName;
}

