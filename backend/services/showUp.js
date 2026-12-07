function showUpRate(completed, noShow) {
  const done = Number(completed) || 0;
  const missed = Number(noShow) || 0;
  const denom = done + missed;
  if (denom <= 0) return null;
  return Math.round((done / denom) * 1000) / 10;
}

module.exports = { showUpRate };
