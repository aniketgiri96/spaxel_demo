const PATHS = {
  select: 'M3.5 2l8.5 5.2-3.8 1.1L6.6 13z',
  measure: 'M2 11l9-9 3 3-9 9zM5.6 8.4l1.3 1.3M7.6 6.4l1.3 1.3M9.6 4.4l1.3 1.3',
  jog: 'M8 1.5v13M1.5 8h13M8 1.5L6.3 3.2M8 1.5l1.7 1.7M14.5 8l-1.7-1.7M14.5 8l-1.7 1.7M8 14.5l-1.7-1.7M8 14.5l1.7-1.7M1.5 8l1.7-1.7M1.5 8l1.7 1.7',
  save: 'M3 2.5h8l2 2v9H3zM5.5 2.5V6h5V2.5M5.5 13.5v-4h5v4',
  table: 'M2.5 3h11v10h-11zM2.5 6.5h11M2.5 9.8h11M6.5 6.5V13',
  keyboard: 'M1.5 4.5h13v7h-13zM4 7h.01M6.5 7h.01M9 7h.01M11.5 7h.01M5 9.5h6',
  home: 'M2.5 8L8 3l5.5 5M4 7v6h8V7',
  play: 'M5 3l8 5-8 5z',
  pause: 'M5.5 3v10M10.5 3v10',
  stepBack: 'M10.5 3.5L5 8l5.5 4.5z',
  stepForward: 'M5.5 3.5L11 8l-5.5 4.5z',
  prevEvent: 'M4 3v10M12.5 3.5L7 8l5.5 4.5z',
  nextEvent: 'M12 3v10M3.5 3.5L9 8l-5.5 4.5z',
} as const;

export type IconName = keyof typeof PATHS;

/** 16 px stroke icon drawn with the current text colour. */
export function Icon({ name }: { readonly name: IconName }) {
  return (
    <svg className="icon" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}
