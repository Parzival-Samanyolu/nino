// Line icons for the main window: 24×24, drawn with the current text color.

const P = {
  home: 'M4 11 12 4l8 7v8a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 19ZM9.5 20.5v-6h5v6',
  chats: 'M5 3h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9.5L5 19.8V16a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z',
  projects: 'M12 3 3 8l9 5 9-5-9-5ZM3 12l9 5 9-5M3 16l9 5 9-5',
  tasks: 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM7 8.5l1.3 1.3L10.8 7M13.5 8.5H17M7 15l1.3 1.3 2.5-2.8M13.5 15H17',
  bots: 'M7 8h10a3 3 0 0 1 3 3v6a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3v-6a3 3 0 0 1 3-3ZM12 8V4M9 13v2M15 13v2',
  // Two steps and the way from one to the next; a clock reads as history.
  automations: 'M4.5 3H9a1.5 1.5 0 0 1 1.5 1.5V9A1.5 1.5 0 0 1 9 10.5H4.5A1.5 1.5 0 0 1 3 9V4.5A1.5 1.5 0 0 1 4.5 3ZM15 13.5h4.5A1.5 1.5 0 0 1 21 15v4.5a1.5 1.5 0 0 1-1.5 1.5H15a1.5 1.5 0 0 1-1.5-1.5V15a1.5 1.5 0 0 1 1.5-1.5ZM6.75 10.5v4.25a2.5 2.5 0 0 0 2.5 2.5h4.25',
  media: 'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM10 9.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0ZM4 18l5-5 4 4 3-3 4 4',
  // A closed gear with eight teeth and a hole. Loose rays around a circle read as a sun.
  settings: 'M10.33 5.30L10.55 2.81A9.3 9.3 0 0 1 13.45 2.81L13.67 5.30A6.9 6.9 0 0 1 15.55 6.09L17.47 4.48A9.3 9.3 0 0 1 19.52 6.53L17.91 8.45A6.9 6.9 0 0 1 18.70 10.33L21.19 10.55A9.3 9.3 0 0 1 21.19 13.45L18.70 13.67A6.9 6.9 0 0 1 17.91 15.55L19.52 17.47A9.3 9.3 0 0 1 17.47 19.52L15.55 17.91A6.9 6.9 0 0 1 13.67 18.70L13.45 21.19A9.3 9.3 0 0 1 10.55 21.19L10.33 18.70A6.9 6.9 0 0 1 8.45 17.91L6.53 19.52A9.3 9.3 0 0 1 4.48 17.47L6.09 15.55A6.9 6.9 0 0 1 5.30 13.67L2.81 13.45A9.3 9.3 0 0 1 2.81 10.55L5.30 10.33A6.9 6.9 0 0 1 6.09 8.45L4.48 6.53A9.3 9.3 0 0 1 6.53 4.48L8.45 6.09A6.9 6.9 0 0 1 10.33 5.30ZM14.9 12a2.9 2.9 0 1 1-5.8 0 2.9 2.9 0 0 1 5.8 0Z',
  search: 'M17 11a6 6 0 1 1-12 0 6 6 0 0 1 12 0ZM16 16l4 4',
  plus: 'M12 5v14M5 12h14',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  down: 'M7 10l5 5 5-5',
  right: 'M10 7l5 5-5 5',
  left: 'M14 7l-5 5 5 5',
  close: 'M6 6l12 12M18 6 6 18',
  mic: 'M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3ZM6 11a6 6 0 0 0 12 0M12 17v4',
  terminal: 'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM7 9l3 3-3 3M13 15h4',
  folder: 'M4 6h6l2 2h8v11H4Z',
  file: 'M7 3h7l5 5v13H7ZM14 3v5h5',
  send: 'M12 19V5M6 11l6-6 6 6',
  stop: 'M7 7h10v10H7Z',
  clip: 'M16 7 8.5 14.5a2 2 0 0 0 3 3L19.5 9.5a4 4 0 0 0-6-5.5L5.5 12a6 6 0 0 0 8.5 8.5l6-6',
  headset: 'M4 15v-3a8 8 0 0 1 16 0v3M4 14h2.5a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1ZM20 14h-2.5a1 1 0 0 0-1 1v4a1 1 0 0 0 1 1H19a1 1 0 0 0 1-1Z',
  // Two lines that become one; crossing arrows read as shuffle.
  mix: 'M3 6h3.5c3 0 3.5 6 7 6H20M3 18h3.5c3 0 3.5-6 7-6M17 9l3 3-3 3',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  download: 'M12 4v11M7 10.5l5 5 5-5M5 20h14',
  archive: 'M4 5h16v4H4ZM5.5 9v10h13V9M10 13h4',
  shield: 'M12 3l7.5 3v5.5c0 4.6-3.2 8-7.5 9.5-4.3-1.5-7.5-4.9-7.5-9.5V6Z',
  pencil: 'M4 20l1-4.5L15.5 5a2.1 2.1 0 0 1 3 3L8 18.5ZM13.5 7l3 3',
  plan: 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01',
  bolt: 'M13 3 5 13.5h6L10 21l8-10.5h-6Z',
  speech: 'M4 10v4M8 7v10M12 4v16M16 8v8M20 10.5v3',
  video: 'M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM10 9l5 3-5 3Z',
  mail: 'M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM3.5 7l8.5 6.5L20.5 7',
  sunrise: 'M3 19h18M6.5 15.5a5.5 5.5 0 0 1 11 0M12 3v4M9.5 5 12 2.8 14.5 5M4 9.5l1.6 1.4M20 9.5l-1.6 1.4M2.5 15.5h1.2M20.3 15.5h1.2',
  bell: 'M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15ZM10 21h4',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l3.5 2',
  eye: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12ZM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  play: 'M8 5.5v13l10.5-6.5Z',
  pause: 'M8.5 6v12M15.5 6v12',
  music: 'M9 18V6l11-2.5v12M9 18a2.8 2.8 0 1 1-5.6 0A2.8 2.8 0 0 1 9 18ZM20 15.5a2.8 2.8 0 1 1-5.6 0 2.8 2.8 0 0 1 5.6 0Z',
  window: 'M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM3 9.5h18',
  power: 'M12 3.5v8M7.2 6.6a7.5 7.5 0 1 0 9.6 0',
  undo: 'M8 5 4 9l4 4M4 9h10a5 5 0 0 1 0 10h-3',
  pointer: 'M5 4l5.5 15 2.2-6.3L19 10.5ZM13.5 13.5 19 19',
  phone: 'M8.5 3h7A1.5 1.5 0 0 1 17 4.5v15a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 7 19.5v-15A1.5 1.5 0 0 1 8.5 3ZM11 18h2',
  reload: 'M19.5 12a7.5 7.5 0 1 1-2.2-5.3L19.5 9M19.5 4.5V9H15',
  out: 'M13.5 4.5h6v6M19.5 4.5 11 13M17.5 14v4a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 18V8A1.5 1.5 0 0 1 6 6.5h4',
} as const

export type AppIconName = keyof typeof P

export function AppIcon({ name, size = 20 }: { name: AppIconName; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden fill={name === 'stop' || name === 'play' ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={name === 'more' ? 2.6 : 1.7} strokeLinecap="round" strokeLinejoin="round">
      <path d={P[name]} />
    </svg>
  )
}
