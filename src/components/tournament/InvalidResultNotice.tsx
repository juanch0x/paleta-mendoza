type Props = {
  /** The value typed in the sheet, shown so the organizer can find and fix it. */
  raw: string;
};

/** Visible text, not only color: the audience is mostly older adults on phones. */
export default function InvalidResultNotice({ raw }: Props) {
  return (
    <p
      role="alert"
      className="mt-3 rounded-lg border border-red-600 bg-red-50 px-3 py-2 text-sm font-semibold text-red-700 dark:border-red-400 dark:bg-red-950 dark:text-red-200"
    >
      Error de carga
      {raw && (
        <span className="ml-2 font-normal tabular-nums">
          (resultado: {raw})
        </span>
      )}
    </p>
  );
}
