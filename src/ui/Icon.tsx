/** Outline icons drawn for the game on a 24 px grid, all with the same round stroke. */
const PATHS = {
  back: <path d="M15 5l-7 7 7 7" />,
  home: <path d="M4 11.500L12 4.500l8 7M6.5 10v9.500h11V10M10 19.500v-5h4v5" />,
  search: (
    <>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="M15.5 15.500L20.5 20.5" />
    </>
  ),
  close: <path d="M6 6l12 12M18 6L6 18" />,
  flag: <path d="M8 20.500V3.500l10.5 4.200L8 12M4.5 20.500h8" />,
  card: (
    <>
      <rect x="5" y="4.5" width="14" height="16" rx="2.5" />
      <path d="M9 3h6v3H9zM8.5 11h2M8.5 15.500h2M13.5 11h2M13.5 15.500h2" />
    </>
  ),
  gear: (
    <>
      <path d="M10.1 5.300L10.4 2.500L13.6 2.500L13.9 5.300L15.5 5.900L17.5 4.200L19.8 6.500L18.1 8.500L18.7 10.100L21.5 10.400L21.5 13.600L18.7 13.900L18.1 15.500L19.8 17.500L17.5 19.800L15.5 18.100L13.9 18.700L13.6 21.500L10.4 21.500L10.1 18.700L8.5 18.100L6.5 19.800L4.2 17.500L5.9 15.500L5.3 13.900L2.5 13.600L2.5 10.400L5.3 10.100L5.9 8.500L4.2 6.500L6.5 4.200L8.5 5.900z" />
      <circle cx="12" cy="12" r="2.9" />
    </>
  ),
  map: (
    <>
      <path d="M3.5 6l5.5-2.5 6 2.5 5.5-2.500V18L15 20.5 9 18l-5.5 2.500z" />
      <path d="M9 3.500V18M15 6v14.5" />
    </>
  ),
  drop: <path d="M12 3.500c3.5 4.2 6 7.3 6 10.500a6 6 0 0 1-12 0c0-3.2 2.5-6.3 6-10.500zM9.5 14.500a2.7 2.7 0 0 0 2.2 2.5" />,
  fence: <path d="M5 20V7l2-2.500L9 7v13M15 20V7l2-2.500L19 7v13M3 11h18M3 16h18" />,
  trophy: <path d="M7 4h10v6a5 5 0 0 1-10 0zM7 6H4c0 3 1 4.5 3.2 5M17 6h3c0 3-1 4.5-3.2 5M12 15v3M8 20.500h8M9.5 18h5" />,
  again: <path d="M19.5 12a7.5 7.5 0 1 1-2.4-5.500M19.5 3.500v4h-4" />,
  wind: <path d="M12 20V4.500M6 10.500l6-6 6 6" />,
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 24, stroke = 2.3 }: { name: IconName; size?: number; stroke?: number }) {
  return (
    <svg
      className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
    >
      {PATHS[name]}
    </svg>
  );
}
