// What Nino can learn by herself: the reviewed skills, one per kind of job, in a few plain groups.
// Skills that teach the same thing count as one (`same`), so she never offers, lists or reads two
// ways to do a job. Kept apart from `catalog.ts`, which is generated.

/** The groups Settings shows, in order. */
export const SKILL_GROUPS = ['code', 'design', 'writing', 'documents', 'ai', 'apps', 'other'] as const
export type SkillGroup = (typeof SKILL_GROUPS)[number]

export interface LearnableSkill {
  /** The catalog skill or plugin she learns. */
  id: string
  group: SkillGroup
  /** What it's for, for the model: a few words. */
  hint: string
  /** Skills that teach the same and count as this one. */
  same?: string[]
  /** The plugin's own skill, for the apps on this computer. */
  plugin?: true
}

export const LEARNABLE: readonly LearnableSkill[] = [
  { id: 'writing-plans', group: 'code', hint: 'plan a big change to a program', same: ['executing-plans', 'spec-driven-development', 'brainstorming', 'grill-me'] },
  { id: 'systematic-debugging', group: 'code', hint: 'find the cause of a stubborn bug', same: ['debugging-and-error-recovery'] },
  { id: 'test-driven-development', group: 'code', hint: 'write tests first', same: ['tdd', 'verification-before-completion'] },
  { id: 'code-review-and-quality', group: 'code', hint: 'review code', same: ['code-review', 'requesting-code-review', 'receiving-code-review'] },
  { id: 'security-and-hardening', group: 'code', hint: 'find and close security holes' },
  { id: 'performance-optimization', group: 'code', hint: 'make a program faster' },
  { id: 'code-simplification', group: 'code', hint: 'clean up code without changing what it does', same: ['improve-codebase-architecture'] },
  { id: 'api-and-interface-design', group: 'code', hint: 'design an API' },
  { id: 'webapp-testing', group: 'code', hint: 'test a web app in a browser' },
  { id: 'git-workflow-and-versioning', group: 'code', hint: 'branches, commits, pull requests, releases', same: ['using-git-worktrees', 'finishing-a-development-branch', 'pr', 'setup-pre-commit'] },
  { id: 'vercel-react-best-practices', group: 'code', hint: 'React and Next.js', same: ['vercel-composition-patterns', 'vercel-react-view-transitions'] },
  { id: 'vercel-react-native-skills', group: 'code', hint: 'phone apps with React Native or Expo' },
  { id: 'deploy-to-vercel', group: 'code', hint: 'put a site online with Vercel' },
  { id: 'supabase', group: 'code', hint: 'Supabase' },
  { id: 'supabase-postgres-best-practices', group: 'code', hint: 'Postgres queries and schemas' },
  { id: 'mcp-builder', group: 'code', hint: 'build an MCP server' },
  { id: 'frontend-design', group: 'design', hint: 'design a website or app screen that looks good', same: ['web-artifacts-builder'] },
  { id: 'emil-design-eng', group: 'design', hint: 'polish or check an interface', same: ['web-design-guidelines', 'apple-design'] },
  { id: 'animate', group: 'design', hint: 'animations in an interface', same: ['improve-animations', 'review-animations', 'animation-performance'] },
  { id: 'canvas-design', group: 'design', hint: 'posters and other visual art as an image or PDF, drawn with code' },
  { id: 'algorithmic-art', group: 'design', hint: 'generative art with code' },
  { id: 'theme-factory', group: 'design', hint: 'colors and fonts for slides, documents or pages' },
  { id: 'humanizer', group: 'writing', hint: 'make text read like a person wrote it' },
  { id: 'internal-comms', group: 'writing', hint: 'status reports, newsletters and updates for a team' },
  { id: 'documentation-and-adrs', group: 'writing', hint: "a project's documentation", same: ['writing-guidelines'] },
  { id: 'teach', group: 'writing', hint: 'teach the user something step by step' },
  { id: 'handoff', group: 'writing', hint: 'hand work over in a note' },
  { id: 'docx', group: 'documents', hint: 'Word documents' },
  { id: 'xlsx', group: 'documents', hint: 'spreadsheets (Excel, CSV)' },
  { id: 'pptx', group: 'documents', hint: 'slide decks (PowerPoint)' },
  { id: 'pdf', group: 'documents', hint: 'read, fill, merge or make PDF files' },
  { id: 'claude-api', group: 'ai', hint: 'programs that use the Claude API' },
  { id: 'hf-cli', group: 'ai', hint: 'Hugging Face models, datasets and Spaces', same: ['huggingface-datasets', 'huggingface-spaces', 'huggingface-papers', 'huggingface-tool-builder', 'huggingface-local-models'] },
  { id: 'huggingface-gradio', group: 'ai', hint: 'Gradio apps' },
  { id: 'huggingface-llm-trainer', group: 'ai', hint: 'train or fine-tune a model', same: ['trl-training'] },
  { id: 'transformers-js', group: 'ai', hint: 'run models in JavaScript with Transformers.js' },
  { id: 'skill-creator', group: 'ai', hint: 'write a new skill', same: ['writing-skills', 'writing-for-agents'] },
  // Only while the app is on this computer.
  { id: 'blender', group: 'apps', hint: 'edit, inspect and render 3D scenes in Blender', same: ['blender-python'], plugin: true },
  { id: 'docker', group: 'apps', hint: 'containers, their logs and Compose projects in Docker', plugin: true },
]

const byName = new Map(LEARNABLE.flatMap((l) => [l.id, ...(l.same ?? [])].map((n) => [n, l] as const)))

/** The kind of job a skill is for, if it is one she can learn (by its name, or that of one that teaches the same). */
export const learnable = (name: string): LearnableSkill | undefined => byName.get(name)

/** Drops skills that teach what another on the list does, keeping the one she would learn. */
export function withoutDoubles<T extends { name: string }>(skills: T[]): T[] {
  const best = new Map<string, T>()
  for (const s of skills) {
    const l = learnable(s.name)
    if (l && (!best.has(l.id) || s.name === l.id)) best.set(l.id, s)
  }
  return skills.filter((s) => {
    const l = learnable(s.name)
    return !l || best.get(l.id) === s
  })
}

/** What she could still learn: nothing she has already (turned off counts too: that was the user's choice), and an app's skill only while the app is here. */
export function canLearn(have: { name: string }[], apps: readonly string[], skipped: ReadonlySet<string> = new Set()): LearnableSkill[] {
  const known = new Set(have.map((s) => learnable(s.name)?.id))
  return LEARNABLE.filter((l) => !known.has(l.id) && !skipped.has(l.id) && (!l.plugin || apps.includes(l.id)))
}

/** One line of "What Nino knows". */
export interface KnownSkill {
  /** The skill she learns, for its plain name; undefined for the user's own skills. */
  learned?: string
  /** What `/` and the switch use: every skill this line stands for. */
  names: string[]
  group: SkillGroup
  description: string
}

/** Skills on disk as Settings lists them: one line per kind of job, in groups. */
export function knownSkills(skills: { name: string; description: string }[]): KnownSkill[] {
  const lines = new Map<string, KnownSkill>()
  for (const s of skills) {
    const l = learnable(s.name)
    const key = l ? `:${l.id}` : s.name
    const line = lines.get(key)
    if (!line) lines.set(key, { ...(l && { learned: l.id }), names: [s.name], group: l?.group ?? 'other', description: s.description })
    else {
      if (s.name === l?.id) line.description = s.description
      line.names.push(s.name)
    }
  }
  return [...lines.values()].sort((a, b) => SKILL_GROUPS.indexOf(a.group) - SKILL_GROUPS.indexOf(b.group))
}
