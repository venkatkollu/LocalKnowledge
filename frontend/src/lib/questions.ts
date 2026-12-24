/** Lightweight question extraction from paper text for the folder detail view. */

export interface ExtractedQuestion {
  q: string;
  marks: string | null;
  count: number;
  years: string[];
  subjects: string[];
}

const QUESTION_VERB =
  /^(explain|write|compare|define|describe|discuss|derive|prove|solve|design|show|trace|list|state|differentiate|calculate|find|what|why|how|which|give|draw|apply|outline|illustrate|justify|evaluate|analy[sz]e|construct|develop|formulate|identify|mention|briefly|determine|compute|obtain|sketch|elaborate|enlist|summari[sz]e)\b/i;

const PREFIX =
  /^(?:Q(?:uestion)?\.?\s*)?(?:\d{1,2}[).:-]|[a-z][).]|[ivx]{1,3}[).])\s*/i;

function clean(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function candidateFromLine(line: string, nextLine?: string): { q: string; marks: string | null } | null {
  const raw = clean(line);
  if (raw.length < 10 || raw.length > 420) return null;

  const marksInline = raw.match(/(\d{1,2})\s*(?:marks?|m\b)/i)?.[1] ?? null;
  const nextMarks = nextLine?.match(/^(?:marks?|m)\s*[:.-]?\s*(\d{1,2})\b/i)?.[1] ?? null;
  const marks = marksInline ?? nextMarks;

  const hadPrefix = PREFIX.test(raw);
  let candidate = raw.replace(PREFIX, "").trim();
  candidate = candidate
    .replace(/[([]?\s*\d{1,2}\s*marks?\s*[)\]]?\.?$/i, "")
    .replace(/^[-•*–—]\s*/, "")
    .trim();

  if (candidate.length < 10 || candidate.length > 300) return null;
  if (
    !candidate.includes("?") &&
    /\b(page|semester|regulation|time|max\.? marks|total marks|section|answer all|note:|instructions)\b/i.test(
      candidate,
    )
  ) {
    return null;
  }

  const hasQuestionMark = candidate.includes("?");
  const isCommand = QUESTION_VERB.test(candidate);
  if (!hasQuestionMark && !isCommand) return null;
  if (!hasQuestionMark && !hadPrefix && candidate.split(/\s+/).length < 4) return null;

  return { q: candidate, marks };
}

/** Pull numbered and question-mark lines out of one document's text. */
export function extractQuestionsFromContent(content: string): { q: string; marks: string | null }[] {
  const lines = content.split(/\r?\n/).slice(0, 4000);
  const out: { q: string; marks: string | null }[] = [];
  const seen = new Set<string>();

  for (let index = 0; index < lines.length; index += 1) {
    const item = candidateFromLine(lines[index], lines[index + 1]);
    if (!item) continue;
    const key = item.q.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

const STOP_WORDS = new Set([
  "a",
  "an",
  "the",
  "and",
  "or",
  "of",
  "for",
  "to",
  "in",
  "on",
  "by",
  "with",
  "using",
  "suitable",
  "neat",
  "diagram",
  "diagrams",
  "example",
  "examples",
]);

function termsFor(question: string): Set<string> {
  return new Set(
    question
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .split(" ")
      .filter((term) => term && !STOP_WORDS.has(term)),
  );
}

function similarQuestions(a: Set<string>, b: Set<string>): boolean {
  if (a.size === 0 || b.size === 0) return false;
  let shared = 0;
  for (const term of a) if (b.has(term)) shared += 1;
  const union = a.size + b.size - shared;
  const jaccard = shared / union;
  const containment = shared / Math.min(a.size, b.size);
  return jaccard >= 0.65 || (Math.min(a.size, b.size) >= 4 && containment >= 0.85);
}

/** Combine extracted questions across a folder's documents and count repeats. */
export function aggregateQuestions(
  docs: {
    content: string;
    year?: string | number | null;
    subject?: string | null;
  }[],
): ExtractedQuestion[] {
  const buckets: {
    q: string;
    marks: string | null;
    count: number;
    years: Set<string>;
    subjects: Set<string>;
    terms: Set<string>;
  }[] = [];
  // Inverted index: only compare a question against buckets that share at
  // least one term, so large folders do not need a full quadratic scan.
  const index = new Map<string, number[]>();

  for (const doc of docs) {
    for (const item of extractQuestionsFromContent(doc.content)) {
      const terms = termsFor(item.q);
      if (terms.size === 0) continue;
      const candidateIds = new Set<number>();
      for (const term of terms) {
        const ids = index.get(term);
        if (ids) for (const id of ids) candidateIds.add(id);
      }
      let existingIndex = -1;
      for (const id of candidateIds) {
        const bucket = buckets[id];
        if (bucket && similarQuestions(bucket.terms, terms)) {
          existingIndex = id;
          break;
        }
      }
      const existing = existingIndex >= 0 ? buckets[existingIndex] : undefined;
      if (existing) {
        existing.count += 1;
        if (!existing.marks && item.marks) existing.marks = item.marks;
        if (item.q.length > existing.q.length) {
          existing.q = item.q;
          existing.marks = item.marks ?? existing.marks;
        }
        if (doc.year) existing.years.add(String(doc.year));
        if (doc.subject) existing.subjects.add(doc.subject);
      } else {
        const id = buckets.length;
        buckets.push({
          q: item.q,
          marks: item.marks,
          count: 1,
          years: new Set(doc.year ? [String(doc.year)] : []),
          subjects: new Set(doc.subject ? [doc.subject] : []),
          terms,
        });
        for (const term of terms) {
          const ids = index.get(term);
          if (ids) ids.push(id);
          else index.set(term, [id]);
        }
      }
    }
  }

  return buckets
    .map((item) => ({
      q: item.q,
      marks: item.marks,
      count: item.count,
      years: [...item.years].sort(),
      subjects: [...item.subjects],
    }))
    .sort((a, b) => b.count - a.count || a.q.localeCompare(b.q));
}
