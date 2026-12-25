/** A project's letter on a tile. Decorative: its name is always beside it. */
export function ProjectTile({ name, large }: { name: string; large?: boolean }) {
  // The first letter or digit, so "(old) site" shows O; whole characters, so emoji names work.
  const letter = [...name].find((c) => /[\p{L}\p{N}]/u.test(c)) ?? [...name][0] ?? '?'
  return (
    <span className={`project-tile ${large ? 'large' : ''}`} aria-hidden>
      {letter.toLocaleUpperCase()}
    </span>
  )
}
