import type { NoteColor, NoteItem } from "@/api/types";

export interface NoteColorOption {
  key: NoteColor;
  label: string;
  value: string;
}

export const NOTE_COLORS: NoteColorOption[] = [
  { key: "paper", label: "Paper", value: "#FFFFFF" },
  { key: "rose", label: "Rose", value: "#F5E8E3" },
  { key: "sage", label: "Sage", value: "#E6EEE7" },
  { key: "lilac", label: "Lilac", value: "#EAE7F3" },
  { key: "sand", label: "Sand", value: "#F3ECDD" },
  { key: "sky", label: "Sky", value: "#E3EDF2" },
  { key: "blush", label: "Blush", value: "#F2E5EA" },
];

export function noteColorValue(key: NoteColor): string {
  return (NOTE_COLORS.find((color) => color.key === key) ?? NOTE_COLORS[0]).value;
}

/** Subtle card wash that adapts to the current light or dark theme. */
export function noteTint(key: NoteColor): string | undefined {
  if (key === "paper") return undefined;
  return `color-mix(in srgb, ${noteColorValue(key)} 46%, var(--card))`;
}

export function wordCount(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

export function noteExcerpt(body: string, length = 240): string {
  return body
    .replace(/[#*`>[\]-]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, length);
}

export function collectTags(notes: NoteItem[]): string[] {
  const tags: string[] = [];
  for (const note of notes) {
    for (const tag of note.tags) {
      if (!tags.includes(tag)) tags.push(tag);
    }
  }
  return tags.sort((a, b) => a.localeCompare(b));
}
