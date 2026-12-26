// Line icons for Settings: 16×16, drawn with the current text color.

const P: Record<string, string> = {
  model: 'M5 2.5v2M8 2.5v2M11 2.5v2M5 11.5v2M8 11.5v2M11 11.5v2M2.5 5h2M2.5 8h2M2.5 11h2M11.5 5h2M11.5 8h2M11.5 11h2M5 4.5h6a.5.5 0 0 1 .5.5v6a.5.5 0 0 1-.5.5H5a.5.5 0 0 1-.5-.5V5a.5.5 0 0 1 .5-.5ZM6.5 6.5h3v3h-3z',
  sparkle: 'M7 2.6c.5 3.2 1.7 4.4 4.9 4.9-3.2.5-4.4 1.7-4.9 4.9-.5-3.2-1.7-4.4-4.9-4.9C5.3 7 6.5 5.8 7 2.6ZM12.4 10.6c.2 1.1.6 1.5 1.7 1.7-1.1.2-1.5.6-1.7 1.7-.2-1.1-.6-1.5-1.7-1.7 1.1-.2 1.5-.6 1.7-1.7Z',
  appearance: 'M8 2a6 6 0 1 0 0 12c.9 0 1.4-.6 1.4-1.3 0-.8-.7-1.1-.7-1.9 0-.7.6-1.2 1.3-1.2h1.7A2.3 2.3 0 0 0 14 7.3C14 4.4 11.3 2 8 2ZM5 8.6h.01M5.7 5.4h.01M9.2 4.6h.01M11.7 6.6h.01',
  safety: 'M8 1.8 13 3.6v4c0 3.2-2.2 5.5-5 6.6-2.8-1.1-5-3.4-5-6.6v-4L8 1.8ZM5.8 8l1.6 1.6L10.4 6.6',
  monitor: 'M2.5 3h11a.5.5 0 0 1 .5.5v7a.5.5 0 0 1-.5.5h-11a.5.5 0 0 1-.5-.5v-7a.5.5 0 0 1 .5-.5ZM6 13.5h4M8 11v2.5',
  usage: 'M2.5 13.5h11M4 11V8M7 11V4.5M10 11V6.5M13 11V3',
  tools: 'M10.2 2.6a3 3 0 0 0-3.4 4L2.6 10.8a1.3 1.3 0 0 0 1.9 1.9l4.2-4.2a3 3 0 0 0 4-3.4l-1.8 1.8-1.7-.4-.4-1.7 1.8-1.8Z',
  search: 'M7 2.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9ZM10.3 10.3 13.5 13.5',
  schedules: 'M3 2h3a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1ZM10 9h3a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1h-3a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1ZM4.5 7v2.8a1.7 1.7 0 0 0 1.7 1.7H9',
  download: 'M8 2.5v7.5M4.8 7 8 10.2 11.2 7M2.8 12.5v1h10.4v-1',
  upload: 'M8 10.5V3M4.8 6.2 8 3l3.2 3.2M2.8 12.5v1h10.4v-1',
  reset: 'M2.8 8a5.2 5.2 0 1 0 1.6-3.8M2.8 2.5v2.8h2.8',
  chevronRight: 'M6 3.5 10.5 8 6 12.5',
  chevronDown: 'M3.5 6 8 10.5 12.5 6',
  close: 'M3.5 3.5l9 9M12.5 3.5l-9 9',
  bot: 'M4 5.5h8a1.5 1.5 0 0 1 1.5 1.5v4.5A1.5 1.5 0 0 1 12 13H4a1.5 1.5 0 0 1-1.5-1.5V7A1.5 1.5 0 0 1 4 5.5ZM8 5.5V3M8 3h.01M6 9h.01M10 9h.01M6.5 11h3',
}

export type IconName = keyof typeof P

export function Icon({ name, size = 16, className }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg className={className} viewBox="0 0 16 16" width={size} height={size} aria-hidden fill="none" stroke="currentColor" strokeWidth={1.35} strokeLinecap="round" strokeLinejoin="round">
      <path d={P[name]} />
    </svg>
  )
}
