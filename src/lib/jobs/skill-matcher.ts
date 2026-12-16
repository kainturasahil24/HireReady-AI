/**
 * Deterministic skill matching.
 *
 * A skill counts as present only when its name (or a known alias) appears as a
 * whole term in the text. There is no AI in this file, so the AI can never
 * mark a missing skill as matched.
 */

/** Groups of names that mean the same skill. All entries are lower case. */
const SKILL_GROUPS: string[][] = [
  ["javascript", "js", "ecmascript"],
  ["typescript", "ts"],
  ["react", "react.js", "reactjs"],
  ["react native", "react-native"],
  ["next.js", "nextjs", "next js"],
  ["node.js", "nodejs", "node js"],
  ["express", "express.js", "expressjs"],
  ["vue.js", "vue", "vuejs", "vue js"],
  ["angular", "angularjs", "angular.js"],
  ["html", "html5"],
  ["css", "css3"],
  ["tailwind css", "tailwind", "tailwindcss"],
  ["postgresql", "postgres", "psql"],
  ["mongodb", "mongo"],
  ["mysql"],
  ["sqlite"],
  ["python", "python3"],
  ["java"],
  ["c++", "cpp"],
  ["c#", "csharp", "c sharp"],
  ["golang", "go"],
  ["c"],
  ["r"],
  ["rust"],
  ["php"],
  ["sql"],
  ["nosql"],
  ["rest apis", "rest api", "restful apis", "restful api", "restful"],
  ["graphql"],
  ["docker"],
  ["kubernetes", "k8s"],
  ["aws", "amazon web services"],
  ["azure", "microsoft azure"],
  ["google cloud", "gcp", "google cloud platform"],
  ["git"],
  ["github"],
  ["gitlab"],
  ["ci/cd", "ci cd", "cicd", "continuous integration"],
  ["linux"],
  ["agile"],
  ["scrum"],
  ["machine learning", "ml"],
  ["deep learning"],
  ["data analysis", "data analytics"],
  ["pandas"],
  ["numpy"],
  ["tensorflow"],
  ["pytorch"],
  ["power bi"],
  ["tableau"],
  ["excel", "microsoft excel"],
  ["figma"],
  ["jest"],
  ["cypress"],
  ["selenium"],
  ["jira"],
  ["communication", "communication skills"],
  ["problem solving", "problem-solving"],
  ["teamwork", "team work"],
  ["leadership"],
  ["time management"],
  ["critical thinking"],
  ["collaboration"],
];

/** Compact form used for comparison: lower case, letters, digits, + and # only. */
function compact(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9+#]/g, "");
}

/** Map every compact alias to the full list of variants in its group. */
const ALIAS_INDEX: Map<string, string[]> = (() => {
  const index = new Map<string, string[]>();
  for (const group of SKILL_GROUPS) {
    const variants = Array.from(new Set(group.map((name) => name.toLowerCase())));
    for (const name of variants) {
      index.set(compact(name), variants);
    }
  }
  return index;
})();

/**
 * Stable identity for a skill, used to remove duplicates.
 * "Node.js", "NodeJS" and "Node js" share one identity.
 */
export function skillIdentity(skill: string): string {
  const key = compact(skill);
  const group = ALIAS_INDEX.get(key);
  return group ? compact(group[0]) : key;
}

/** All known spellings of a skill, including the given name itself. */
export function skillVariants(skill: string): string[] {
  const base = skill.trim().toLowerCase().replace(/\s+/g, " ");
  if (!base) return [];
  const variants = new Set<string>([base]);
  const group = ALIAS_INDEX.get(compact(base));
  if (group) {
    for (const name of group) variants.add(name);
  } else {
    // Compound names such as "React.js" can still match a known alias.
    for (const known of SKILL_GROUPS) {
      if (known.some((name) => compact(name) === compact(base))) {
        for (const name of known) variants.add(name);
        break;
      }
    }
  }
  return Array.from(variants);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeSpaces(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function matchesVariant(text: string, originalText: string, variant: string): boolean {
  const term = normalizeSpaces(variant.toLowerCase());
  if (!term) return false;

  // Single letters (C, R) must be upper case and must not be part of C++ or C#.
  if (term.length === 1 && /[a-z]/.test(term)) {
    const upper = term.toUpperCase();
    return new RegExp(`(?<![A-Za-z0-9+#])${upper}(?![A-Za-z0-9+#])`).test(originalText);
  }

  // "Go" (the language) is matched only with a capital G. "golang" is
  // matched like any other word.
  if (term === "go") {
    return /(?<![A-Za-z0-9])Go(?![A-Za-z0-9])/.test(originalText);
  }

  const escaped = escapeRegExp(term);
  const startBoundary = /^[a-z0-9]/.test(term) ? "(?<![a-z0-9.])" : "";
  const endBoundary = /[a-z0-9]$/.test(term) ? "(?![a-z0-9])" : "";
  const pattern = new RegExp(`${startBoundary}${escaped}${endBoundary}`, "i");
  return pattern.test(text);
}

/** True when the skill or one of its known aliases appears in the text. */
export function skillAppearsInText(skill: string, text: string): boolean {
  if (!skill.trim() || !text.trim()) return false;
  const normalized = normalizeSpaces(text.toLowerCase());
  // Keep the original spacing for the capital-letter rules.
  const original = normalizeSpaces(text);
  return skillVariants(skill).some((variant) =>
    matchesVariant(normalized, original, variant),
  );
}

/** Keep only the skills that really appear in the text. */
export function filterSkillsInText(skills: string[], text: string): string[] {
  return dedupeSkills(skills.filter((skill) => skillAppearsInText(skill, text)));
}

/** Remove empty, duplicate and unknown values, keeping the first spelling. */
export function dedupeSkills(skills: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of skills) {
    const name = normalizeSpaces(raw);
    if (!name) continue;
    const identity = skillIdentity(name);
    if (!identity || seen.has(identity)) continue;
    seen.add(identity);
    result.push(name);
  }
  return result;
}

/** True when a value (role title, company or project name) appears in the resume text. */
export function valueAppearsInText(value: string | null | undefined, text: string): boolean {
  if (!value) return false;
  const needle = normalizeForPresence(value);
  if (!needle) return false;
  return normalizeForPresence(text).includes(needle);
}

function normalizeForPresence(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const SOFT_SKILL_KEYS = new Set([
  "communication",
  "problem solving",
  "teamwork",
  "leadership",
  "time management",
  "critical thinking",
  "collaboration",
]);

/**
 * Known skills that appear in `improved` but not in `original`.
 * Used to stop the AI from inventing skills in a rewrite.
 */
export function introducedTechnicalSkills(original: string, improved: string): string[] {
  const introduced: string[] = [];
  for (const group of SKILL_GROUPS) {
    const canonical = group[0];
    if (SOFT_SKILL_KEYS.has(canonical)) continue;
    if (skillAppearsInText(canonical, improved) && !skillAppearsInText(canonical, original)) {
      introduced.push(canonical);
    }
  }
  return introduced;
}
