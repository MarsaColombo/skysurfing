import type { SVGProps } from "react"

export type IconName = "home" | "activity" | "models" | "settings" | "help" | "mic" | "send" | "lock" | "check" | "arrow" | "download" | "refresh" | "search" | "shield" | "external" | "chevron" | "spark" | "key" | "globe" | "stop" | "alert" | "bolt" | "memory" | "trash" | "link" | "coin" | "play" | "eye" | "window" | "pointer" | "text" | "folder" | "sun" | "sliders" | "clock" | "hand" | "info" | "plus"

const paths: Record<IconName, React.ReactNode> = {
  home: <><path d="m3 11 9-8 9 8" /><path d="M5 10v10h14V10M9 20v-6h6v6" /></>,
  activity: <path d="M3 12h4l2-7 4 14 2-7h6" />,
  models: <><path d="m12 3 8 4-8 4-8-4 8-4Z" /><path d="m4 12 8 4 8-4M4 17l8 4 8-4" /></>,
  settings: <><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-2.8 2.8-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6v.2h-4V21a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1L4.2 17l.1-.1a1.7 1.7 0 0 0 .3-1.9A1.7 1.7 0 0 0 3 14H2.8v-4H3a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9L4.2 7 7 4.2l.1.1a1.7 1.7 0 0 0 1.9.3A1.7 1.7 0 0 0 10 3v-.2h4V3a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1L19.8 7l-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.6 1h.2v4H21a1.7 1.7 0 0 0-1.6 1Z" /></>,
  help: <><circle cx="12" cy="12" r="9" /><path d="M9.5 9a2.6 2.6 0 1 1 4.2 2c-1 .7-1.7 1.2-1.7 2.5M12 17h.01" /></>,
  mic: <><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3M9 21h6" /></>,
  send: <><path d="m5 12 14-8-4 16-3-6-7-2Z" /><path d="m12 14 7-10" /></>,
  lock: <><rect x="4" y="10" width="16" height="11" rx="3" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></>,
  check: <path d="m5 12 4 4L19 6" />,
  arrow: <><path d="M5 12h14M14 7l5 5-5 5" /></>,
  download: <><path d="M12 3v12m-5-5 5 5 5-5" /><path d="M5 20h14" /></>,
  refresh: <><path d="M20 7v5h-5" /><path d="M19 12a7 7 0 1 0-2 5" /></>,
  search: <><circle cx="11" cy="11" r="7" /><path d="m16 16 4 4" /></>,
  shield: <><path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z" /><path d="m8.5 12 2.2 2.2 4.8-5" /></>,
  external: <><path d="M14 4h6v6M20 4l-9 9" /><path d="M18 13v7H4V6h7" /></>,
  chevron: <path d="m8 10 4 4 4-4" />,
  spark: <path d="m12 3 1.8 6.2L20 11l-6.2 1.8L12 19l-1.8-6.2L4 11l6.2-1.8z" />,
  key: <><circle cx="8" cy="15" r="4" /><path d="m11 12 9-9M16 7l2 2M14 9l2 2" /></>,
  globe: <><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18" /></>,
  alert: <><path d="M12 4 2.8 20h18.4z" /><path d="M12 10v4.5M12 17.2h.01" /></>,
  bolt: <path d="M13 3 5 13.5h6L10.500 21 19 10.500h-6z" />,
  memory: <path d="M6.500 4h11v16L12 15.800 6.500 20z" />,
  trash: <><path d="M4.500 7h15M9.500 7V4.500h5V7M6.500 7l.8 12.500h9.400L17.500 7" /><path d="M10.200 11v5M13.800 11v5" /></>,
  link: <><path d="M10 14a4 4 0 0 0 5.700 0l3-3A4 4 0 0 0 13 5.300l-1 1" /><path d="M14 10a4 4 0 0 0-5.700 0l-3 3a4 4 0 0 0 5.700 5.700l1-1" /></>,
  coin: <><circle cx="12" cy="12" r="9" /><path d="M14.800 9.200c-.6-1-1.600-1.400-2.800-1.400-1.600 0-2.800.8-2.800 2.100 0 3 5.800 1.300 5.800 4.200 0 1.300-1.300 2.100-3 2.100-1.300 0-2.500-.5-3-1.600M12 6v1.800M12 16.200V18" /></>,
  play: <path d="M8 5.500v13l10.500-6.500z" />,
  eye: <><path d="M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12Z" /><circle cx="12" cy="12" r="2.800" /></>,
  window: <><rect x="3" y="4.500" width="18" height="15" rx="2.500" /><path d="M3 9.500h18M6.500 7h.01M9 7h.01" /></>,
  pointer: <path d="M5.500 4 19 10.500l-5.700 2-2 5.700z" />,
  text: <path d="M5 7V5h14v2M12 5v14M9 19h6" />,
  folder: <path d="M3 6.500A1.500 1.500 0 0 1 4.500 5h4.700l2 2.500h8.300A1.500 1.500 0 0 1 21 9v8.500a1.500 1.500 0 0 1-1.500 1.500h-15A1.500 1.500 0 0 1 3 17.500z" />,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2.500v2M12 19.500v2M2.500 12h2M19.500 12h2M5.300 5.300l1.400 1.400M17.300 17.300l1.400 1.400M5.300 18.700l1.400-1.400M17.300 6.700l1.400-1.400" /></>,
  sliders: <><path d="M4 8h9M17 8h3M4 16h3M11 16h9" /><circle cx="15" cy="8" r="2" /><circle cx="9" cy="16" r="2" /></>,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5.300l3.300 2" /></>,
  hand: <path d="M7.500 12.500V6.200a1.400 1.400 0 0 1 2.800 0V11 4.700a1.400 1.400 0 0 1 2.800 0V11 6a1.400 1.400 0 0 1 2.800 0v6-2.500a1.400 1.400 0 0 1 2.800 0V15c0 3.500-2.500 6-6 6-2.700 0-4.200-1-5.500-3.300L4.500 13.600a1.400 1.400 0 0 1 2.300-1.500z" />,
  info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v5.500M12 7.700h.01" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  stop: <><rect x="6" y="6" width="12" height="12" rx="2" /></>,
}

export function Icon({ name, size = 20, ...props }: SVGProps<SVGSVGElement> & { name: IconName; size?: number }) {
  return <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>{paths[name]}</svg>
}
