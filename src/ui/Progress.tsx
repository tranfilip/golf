/** Thick bar with its text inside. */
export function Progress({ value, max, text }: { value: number; max: number; text: string }) {
  return (
    <span className="progress" role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={max} aria-valuetext={text}>
      {value > 0 && <i style={{ width: `${(100 * value) / max}%` }} />}
      <span>{text}</span>
    </span>
  );
}
