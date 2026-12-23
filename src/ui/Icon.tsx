/** Outline icons drawn for the game on a 24 px grid. */
const PATHS = {
  back: <path d="M15 5l-7 7 7 7" />,
  next: <path d="M9 5l7 7-7 7" />,
  search: (
    <>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="M15.5 15.5L20.5 20.5" />
    </>
  ),
  close: <path d="M6 6l12 12M18 6L6 18" />,
  flag: <path d="M7 21V4l11 4.5L7 13M4 21h7" />,
  card: (
    <>
      <path d="M5 3.5h14v17H5z" />
      <path d="M5 8.5h14M10 8.5v12M5 12.5h14M5 16.5h14" />
    </>
  ),
  gear: (
    <>
      <path d="M10.1 5.3L10.4 2.5L13.6 2.5L13.9 5.3L15.5 5.9L17.5 4.2L19.8 6.5L18.1 8.5L18.7 10.1L21.5 10.4L21.5 13.6L18.7 13.9L18.1 15.5L19.8 17.5L17.5 19.8L15.5 18.1L13.9 18.7L13.6 21.5L10.4 21.5L10.1 18.7L8.5 18.1L6.5 19.8L4.2 17.5L5.9 15.5L5.3 13.9L2.5 13.6L2.5 10.4L5.3 10.1L5.9 8.5L4.2 6.5L6.5 4.2L8.5 5.9z" />
      <circle cx="12" cy="12" r="2.9" />
    </>
  ),
  map: (
    <>
      <path d="M3.5 6l5.5-2.5 6 2.5 5.5-2.5V18L15 20.5 9 18l-5.5 2.5z" />
      <path d="M9 3.5V18M15 6v14.5" />
    </>
  ),
  drop: <path d="M12 3.5c3.5 4.2 6 7.300 6 10.500a6 6 0 0 1-12 0c0-3.200 2.500-6.300 6-10.500z" />,
  fence: <path d="M5 20V7l2-2.500L9 7v13M15 20V7l2-2.500L19 7v13M3 11h18M3 16h18" />,
  soundOn: <path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM15.500 9a4.200 4.200 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11" />,
  soundOff: <path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM16 9.500l5 5M21 9.500l-5 5" />,
  trophy: <path d="M7 4h10v6a5 5 0 0 1-10 0zM7 6H4c0 3 1 4.500 3.200 5M17 6h3c0 3-1 4.500-3.200 5M12 15v3M8 20.500h8M9.500 18h5" />,
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 24 }: { name: IconName; size?: number }) {
  return (
    <svg
      className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
    >
      {PATHS[name]}
    </svg>
  );
}
