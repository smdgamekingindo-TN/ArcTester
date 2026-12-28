type Subject = { subject: string; count: number; topics?: { topic: string; count: number }[] };
type Lesson = { id: string; title: string; subject: string; topic: string };

function matches(query: string, fields: string[]) {
  const haystack = fields.join(" ").toLowerCase();
  return query.trim().toLowerCase().split(/\s+/).every(word => haystack.includes(word));
}

export function searchSubjects<T extends Subject>(items: T[], query: string) {
  return items.filter(item => matches(query, [item.subject, ...(item.topics ?? []).map(t => t.topic)]));
}

export function poolSize(items: Subject[], selected: string[], topics: Record<string, string[]>) {
  return items.reduce((sum, item) => {
    if (!selected.includes(item.subject)) return sum;
    const filters = topics[item.subject] ?? [];
    if (!filters.length) return sum + item.count;
    return sum + (item.topics ?? []).reduce((n, t) => n + (filters.includes(t.topic) ? t.count : 0), 0);
  }, 0);
}

export function searchLessons<T extends Lesson>(items: T[], query: string, subject: string | null,
  offline: boolean, downloads: ReadonlySet<string>) {
  return items.filter(item => (subject === null || item.subject === subject) &&
    (!offline || downloads.has(item.id)) && matches(query, [item.title, item.subject, item.topic]));
}

export function accuracyLabel(ratio: number | null) {
  return ratio === null ? "No answers" : Math.round(ratio * 100) + "%";
}
