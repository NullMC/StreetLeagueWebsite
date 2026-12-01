import type { PlayerOfMonth } from "../lib/playerOfMonth";
import type { Team } from "../types";
import { MonthlyAwardPost } from "./MonthlyAwardPost";

export function PlayerOfMonthCard({ item, teams }: { item: PlayerOfMonth | null; teams: Team[] }) {
  return <MonthlyAwardPost kind="player" item={item} teams={teams} />;
}
