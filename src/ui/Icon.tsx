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
  hanger: (
    <>
      <path d="M9.3 6.7a2.7 2.7 0 1 1 4 2.4c-.9.5-1.3 1-1.3 2" />
      <path d="M12 11.1l8.8 6c1 .7.5 2.2-.7 2.2H3.9c-1.2 0-1.7-1.5-.7-2.2z" />
    </>
  ),
  person: (
    <>
      <circle cx="12" cy="7.2" r="3.9" />
      <path d="M4.5 20.5c0-4.3 3-6.6 7.5-6.6s7.5 2.3 7.5 6.6z" />
    </>
  ),
  comb: <path d="M3.5 11V7.5a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2V11zM5 11v7.5M9.7 11v7.5M14.3 11v7.5M19 11v7.5" />,
  cap: <path d="M3.5 15.5V13a7.5 7.5 0 0 1 15 0v2.5zM11 5.5V4M13 15.5h6.5c1.5 0 2.2 1 2 2.5-2.5-.9-5.5-1-8.5-2.5" />,
  shirt: <path d="M8.5 4L3 7l2 5 2.5-1v9.5h9V11l2.5 1 2-5-5.5-3a3.6 3.6 0 0 1-7 0z" />,
  trousers: <path d="M6.5 3.5h11l1.5 17h-5L12 10.5 10 20.5H5zM6.2 7.5h11.6" />,
  shoe: <path d="M3 7.5c1.5 1.3 4 1.3 5.5-.5l4.5 5 5.5 1.3c1.7.4 2.7 1.5 2.7 3.2H3zM3 16.5V20h18.2v-3.5M10 9.8l-1.8 1.4M12.2 12l-1.7 1.4" />,
  glove: <path d="M7.5 20.5v-5L4.2 11c-.8-1.3 1-2.7 2.1-1.5l1.7 2V5.5a1.3 1.3 0 0 1 2.6 0V4.3a1.3 1.3 0 0 1 2.6 0v1.2a1.3 1.3 0 0 1 2.6 0v1.8a1.3 1.3 0 0 1 2.6 0V14c0 1.6-.9 2.5-.9 4v2.5zM7.5 17.5h10" />,
  headcover: (
    <>
      <path d="M9 16.2C6.8 15.3 5.5 13.2 5.5 10.5V4l3.7 2.3a7.5 7.5 0 0 1 5.6 0L18.5 4v6.5c0 2.7-1.3 4.8-3.5 5.7V21H9zM9 18.5h6" />
      <path d="M9.4 10.3v.4M14.6 10.3v.4M11.3 13.2h1.4" />
    </>
  ),
  cart: (
    <>
      <path d="M4 4h13.5M5.5 4v10M15 4l2 7M2.5 16v-2.5h10V11H17c2.7.3 4.5 1.7 4.5 5h-2M9.5 16h5" />
      <circle cx="7" cy="17" r="2.5" />
      <circle cx="17" cy="17" r="2.5" />
    </>
  ),
  turn: <path d="M7 8.2C4.5 9 3 10.4 3 12c0 2.8 4 5 9 5s9-2.2 9-5c0-1.6-1.5-3-4-3.8M9.5 14.2L12.3 17l-2.8 2.8" />,
  lock: <path d="M5.5 11h13v9.5h-13zM8 11V8a4 4 0 0 1 8 0v3" />,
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
