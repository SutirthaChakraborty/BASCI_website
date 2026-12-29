/** Automatic teams: every position is shared out evenly, then players are swapped until the strengths match. */
const ORDER = ['GK', 'DEF', 'FWD', 'MID', 'ANY'];
const NAMES = ['Tigers', 'Panthers', 'Leopards', 'Lions'];
const strength = (t) => t.reduce((n, p) => n + p.rating, 0);
const spread = (teams) => { const s = teams.map(strength); return Math.max(...s) - Math.min(...s); };

export function autoTeams(players, count = 2, random = null) {
  const teams = Array.from({ length: count }, () => []);
  const jitter = new Map(players.map((p, i) => [p.id, random ? random() : i / 1000]));
  const sorted = [...players].sort((a, b) => ORDER.indexOf(a.position) - ORDER.indexOf(b.position) || b.rating - a.rating || jitter.get(a.id) - jitter.get(b.id));
  for (const p of sorted) {
    const size = Math.min(...teams.map((t) => t.length));
    // Fewest players first, then fewest in this position, then the weaker side.
    const same = (t) => t.filter((x) => x.position === p.position).length;
    teams.filter((t) => t.length === size).sort((a, b) => same(a) - same(b) || strength(a) - strength(b))[0].push(p);
  }
  // Swap players of the same position while that brings the strengths closer.
  for (let better = true; better;) {
    better = false;
    for (const a of teams) for (const b of teams) if (a !== b) for (let i = 0; i < a.length; i++) for (let j = 0; j < b.length; j++) {
      if (a[i].position !== b[j].position || a[i].rating === b[j].rating) continue;
      const was = spread(teams);
      [a[i], b[j]] = [b[j], a[i]];
      if (spread(teams) < was) better = true; else [a[i], b[j]] = [b[j], a[i]];
    }
  }
  return teams;
}

/** The teams for a session: the manager's saved ones kept up to date with the player list, or automatic ones. */
export function teamsFor(session, players, random = null) {
  const saved = session.teams ? JSON.parse(session.teams) : null;
  if (!saved) return { auto: true, teams: autoTeams(players, 2, random).map((list, i) => ({ name: NAMES[i], players: list })) };
  const byId = new Map(players.map((p) => [p.id, p]));
  const teams = saved.map((t) => ({ name: t.name, players: t.ids.map((x) => byId.get(x)).filter(Boolean) }));
  const placed = new Set(teams.flatMap((t) => t.players.map((p) => p.id)));
  // Anyone who joined after the teams were saved goes to the smallest, then weakest, side.
  for (const p of players) if (!placed.has(p.id)) [...teams].sort((a, b) => a.players.length - b.players.length || strength(a.players) - strength(b.players))[0].players.push(p);
  return { auto: false, teams };
}
export const teamNames = NAMES;
