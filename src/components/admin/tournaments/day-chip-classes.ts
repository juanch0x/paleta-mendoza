// The look of the day strip's chips, shared by "Todos" (MatchFilterBar) and
// each day (DayChip), so both stay one size and one style.

export const CHIP =
  "flex min-h-13 min-w-16 shrink-0 flex-col items-center justify-center rounded-lg border-2 px-3 leading-tight no-underline";
export const SELECTED_CHIP = "border-accent bg-accent text-background";
export const IDLE_CHIP = "border-foreground/40 bg-background hover:bg-muted";
