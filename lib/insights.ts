export type ActivityDay = { day: string; answers: number; upvotes: number; questions: number };
export type Comparison = { id: string; question_text: string; asked_on: string; choice: 'YES' | 'NO'; yes_count: number; no_count: number; total_votes: number; result: 'YES' | 'NO' | 'TIE' };
export type PulseInsights = {
  days: number; starts_on: string;
  answers: { yes: number; no: number; answered: number; eligible: number; aligned: number };
  totals: { upvotes: number; questions: number; selected: number };
  timeline: ActivityDay[]; comparisons: Comparison[];
};
export function activityBuckets(days: ActivityDay[]) {
  const width = days.length <= 14 ? 1 : 7;
  const buckets: (ActivityDay & { endsOn: string })[] = [];
  for (let offset = 0; offset < days.length; offset += width) {
    const group = days.slice(offset, offset + width);
    buckets.push({ day: group[0].day, endsOn: group[group.length - 1].day,
      answers: group.reduce((sum, d) => sum + d.answers, 0), upvotes: group.reduce((sum, d) => sum + d.upvotes, 0), questions: group.reduce((sum, d) => sum + d.questions, 0) });
  }
  return buckets;
}
export function ratio(count: number, total: number) { return total > 0 ? Math.max(0, Math.min(100, count * 100 / total)) : 0; }
