# Glossary

- **Footer**: the terminal's one line of gauges, at the right of the row under the prompt, built by
  `footer()` in `hooks/format.ts` as a cell-counted row.
- **Card**: the bordered one-line band above the prompt, on every surface but the terminal
  (desktop, vscode, mobile).
- **Rail**: what the card shows at a given width, decided once by `rail()` in `hooks/format.ts`:
  parts that `hooks/register.tsx` lays out with flex at the pane's full width, leaving the
  surface's own layout to share out the room: one row, or two on a narrow pane.
- **Ends**: the rail's two outer items, the model on the left and `EFFORT / MODE` on the right.
- **Gauge**: one of CTX, 5H and 7D. On the card: a label, a bar, a percentage and an optional
  tail. In the footer only the context has a bar.
- **Fill**: how much of a gauge's bar is filled, in percent (at least 2% for any use).
- **Cap**: an auto-compact window smaller than the model's (say 400k on a 1M model). `/context`
  measures against it, and so does CTX. It is read with each prompt, for the model window it was
  read for.
- **`/gauge`**: the plugin's slash command, in `hooks/settings.ts`. It lists the settings by short
  name, or changes one through `/config`'s own writer.
- **Tail**: what follows a gauge's percentage: the token count for CTX, the reset countdown for 5H.
- **Reset**: when the 5-hour window starts over. From the notice level the footer says it twice:
  the **countdown** (`resets in 1:20`) and the **clock** time (`at 3:40pm`); a setting keeps either alone.
- **Level**: how loud a footer reading is: calm (grey), notice (from 75%: plain, its percentage
  bold) or alert (from 95%: its percentage Claude orange). Both thresholds are settings.
- **Hint**: Claude Code's own text at the left of the footer's row: the permission mode and a
  shortcut or two. The footer keeps clear of it.
- **Fit**: how much survives at a width, tried roomiest first. The card's fits choose the gap,
  token count, countdown and bars; the footer's choose the model, bar, clock, countdown, effort
  and how many gauges, within what the person's settings allow.
