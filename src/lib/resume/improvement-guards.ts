import type {
  AiResumeImprovement,
  ResumeImprovementResult,
  ResumeImprovementSuggestion,
} from "@/lib/ai/schemas";
import { resumeImprovementResultSchema } from "@/lib/ai/schemas";
import {
  introducedTechnicalSkills,
  valueAppearsInText,
} from "@/lib/jobs/skill-matcher";

/**
 * Deterministic safety checks for AI resume rewrites.
 *
 * The prompt tells Gemini not to add facts. These checks add a second layer:
 *  - The "original" text must exist in the resume.
 *  - The rewrite must differ from the original.
 *  - No new number, percentage, money amount or metric may appear.
 *  - No known technical skill may appear unless it is in the original text.
 *  - No degree or certification word may be added.
 *  - The rewrite may not grow far beyond the original length.
 */

const CREDENTIAL_PATTERN =
  /\b(?:bachelor|master|phd|ph\.?\s?d|mba|b\.?\s?tech|m\.?\s?tech|b\.?\s?sc|m\.?\s?sc|b\.?\s?a\b|m\.?\s?a\b|diploma|degree|certificate|certification|certified|licen[cs]e)\b/gi;

function normalizeForCompare(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function normalizeNumbers(text: string): Set<string> {
  const result = new Set<string>();
  const matches = text.match(/\d[\d,]*(?:\.\d+)?/g) ?? [];
  for (const raw of matches) {
    const clean = raw.replace(/,/g, "").replace(/^0+(?=\d)/, "");
    result.add(clean);
  }
  return result;
}

function hasNewNumbers(original: string, improved: string): boolean {
  const originalNumbers = normalizeNumbers(original);
  for (const value of normalizeNumbers(improved)) {
    if (!originalNumbers.has(value)) return true;
  }
  return false;
}

function credentialTokens(text: string): Set<string> {
  const tokens = new Set<string>();
  for (const match of text.matchAll(CREDENTIAL_PATTERN)) {
    tokens.add(match[0].toLowerCase().replace(/[.\s]/g, ""));
  }
  return tokens;
}

function hasNewCredentials(original: string, improved: string): boolean {
  const originalTokens = credentialTokens(original);
  for (const token of credentialTokens(improved)) {
    if (!originalTokens.has(token)) return true;
  }
  return false;
}

/** Returns null when the suggestion is safe, or a short reason when it is rejected. */
export function improvementSuggestionProblem({
  resumeText,
  suggestion,
}: {
  resumeText: string;
  suggestion: ResumeImprovementSuggestion;
}): string | null {
  const original = suggestion.original.trim();
  const improved = suggestion.improved.trim();

  if (!original || !improved) return "empty text";
  if (!valueAppearsInText(original, resumeText)) return "original text not in resume";
  if (normalizeForCompare(original) === normalizeForCompare(improved)) {
    return "no change";
  }
  if (hasNewNumbers(original, improved)) return "new number or metric";
  if (hasNewCredentials(original, improved)) return "new degree or certification";

  const newSkills = introducedTechnicalSkills(original, improved);
  if (newSkills.length > 0) return `new skill: ${newSkills.join(", ")}`;

  if (improved.length > Math.max(original.length * 2 + 120, 400)) {
    return "rewrite is too long";
  }
  return null;
}

/** Filter AI output through the guards and validate the final stored shape. */
export function applyImprovementGuards({
  resumeText,
  analysis,
}: {
  resumeText: string;
  analysis: AiResumeImprovement;
}): ResumeImprovementResult {
  const suggestions: ResumeImprovementSuggestion[] = [];
  const seen = new Set<string>();

  for (const suggestion of analysis.suggestions) {
    if (suggestions.length >= 12) break;
    if (improvementSuggestionProblem({ resumeText, suggestion }) !== null) continue;
    const key = `${suggestion.section}:${normalizeForCompare(suggestion.original)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    suggestions.push(suggestion);
  }

  const actionVerbSuggestions: ResumeImprovementResult["actionVerbSuggestions"] = [];
  const seenPhrases = new Set<string>();
  for (const item of analysis.actionVerbSuggestions) {
    if (actionVerbSuggestions.length >= 8) break;
    // The weak phrase must come from the resume, not from the AI.
    if (!valueAppearsInText(item.phrase, resumeText)) continue;
    const key = normalizeForCompare(item.phrase);
    if (!key || seenPhrases.has(key)) continue;
    seenPhrases.add(key);
    actionVerbSuggestions.push(item);
  }

  return resumeImprovementResultSchema.parse({
    summary: analysis.summary,
    suggestions,
    actionVerbSuggestions,
    tips: analysis.tips.slice(0, 6),
  });
}
