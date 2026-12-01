import type { Player, PlayerStats, StaffRankingEntry } from "../types";
import {
  compareGoalkeeperScores, compareTiebreak, isGoalkeeperPosition, isStaffPosition,
  type CompetitionAwardScores,
} from "./awards";

/** Player rankings of the statistics pages (and of the monthly export). */
export type PlayerRankingKey = "goals" | "mvps" | "goalkeepers" | "clean_sheets";
export type RankablePlayer = Player & { stats: PlayerStats };

const isStaffPlayer = (player: Pick<Player, "position" | "role">) => isStaffPosition(player.position, player.role);

export function playerRankingScore(
  key: PlayerRankingKey, player: RankablePlayer, awards: CompetitionAwardScores | undefined,
): number {
  if (key === "goals") return player.stats.goals;
  if (key === "mvps") return awards?.mvpCounts[player.id] ?? 0;
  return awards?.goalkeepers[player.id]?.total ?? 0;
}

/** Same filters and order as the public ranking pages. */
export function rankPlayers<T extends RankablePlayer>(
  key: PlayerRankingKey, players: T[], awards: CompetitionAwardScores | undefined,
): T[] {
  const keeperRanking = key === "goalkeepers" || key === "clean_sheets";
  const score = (player: T) => playerRankingScore(key, player, awards);
  return [...players]
    // STAFF members only appear in the MVP ranking.
    .filter((player) => key === "mvps" || !isStaffPlayer(player))
    .filter((player) => !keeperRanking || isGoalkeeperPosition(player.position))
    .filter((player) => score(player) > 0)
    .sort((a, b) =>
      score(b) - score(a) ||
      // Tie: bonus for goals, penalty for cards (same rule on every ranking).
      compareTiebreak(a.stats, b.stats) ||
      (keeperRanking ? compareGoalkeeperScores(awards?.goalkeepers[a.id], awards?.goalkeepers[b.id]) : 0) ||
      (a.last_name + " " + a.first_name).localeCompare(b.last_name + " " + b.first_name, "it"));
}

/** Staff ranking: presidential goals, then the card malus. */
export function rankStaff(entries: StaffRankingEntry[]): StaffRankingEntry[] {
  return [...entries].sort((a, b) =>
    b.presidential_penalties - a.presidential_penalties ||
    compareTiebreak({ goals: a.presidential_penalties, yellow_cards: a.yellow_cards, red_cards: a.red_cards },
      { goals: b.presidential_penalties, yellow_cards: b.yellow_cards, red_cards: b.red_cards }) ||
    (a.player.last_name + " " + a.player.first_name).localeCompare(b.player.last_name + " " + b.player.first_name, "it"));
}
