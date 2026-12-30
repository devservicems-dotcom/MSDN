// Projection des seules informations explicitement publiées dans le classement.
// Les membres ayant demandé à quitter le classement sont exclus même si une
// ancienne entrée leaderboard subsiste encore dans la base.
export function publicLeaderboardRows(leaderboard, optOut, limit = 10) {
  const excluded = new Set(
    Object.entries(optOut && typeof optOut === "object" ? optOut : {})
      .filter(([, value]) => value === true)
      .map(([uid]) => uid),
  );
  return Object.entries(leaderboard && typeof leaderboard === "object" ? leaderboard : {})
    .filter(([uid, value]) => !excluded.has(uid) && value && typeof value === "object" && !Array.isArray(value) && value.name)
    .map(([, value]) => ({
      name: String(value.name).slice(0, 60),
      country: String(value.country || "").slice(0, 40),
      income: Math.max(0, Math.floor(Number(value.income) || 0)),
      avatar: /^https:\/\//.test(String(value.avatar || "")) ? String(value.avatar).slice(0, 500) : "",
    }))
    .sort((a, b) => b.income - a.income)
    .slice(0, Math.max(0, Math.min(50, Math.floor(Number(limit) || 10))));
}
