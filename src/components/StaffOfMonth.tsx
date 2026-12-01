import type { StaffOfMonth } from "../lib/playerOfMonth";
import type { Team } from "../types";
import { MonthlyAwardPost } from "./MonthlyAwardPost";

// monthLabel is kept for compatibility with existing callers: the label comes from the award.
export function StaffOfMonthCard({ item, teams }: { item: StaffOfMonth | null; monthLabel?: string; teams?: Team[] }) {
  return <MonthlyAwardPost kind="staff" item={item} teams={teams} />;
}
