type Props = {
  /** The value typed in the sheet, shown so the organizer can find and fix it. */
  raw: string;
};

/** Visible text, not only color: the audience is mostly older adults on phones. */
export default function InvalidResultNotice({ raw }: Props) {
  return (
    <p className="border-danger-border bg-danger-subtle text-danger mt-3 rounded-lg border px-3 py-2 text-sm font-semibold">
      Error de carga
      {raw && (
        <span className="ml-2 font-normal tabular-nums">
          (resultado: {raw})
        </span>
      )}
    </p>
  );
}
