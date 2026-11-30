# OLED Dark Mode Implementation Plan

> **For agentic workers:** Follow the shared Kyros theme conventions and preserve the light palette.

**Goal:** Give Kyros dark mode an OLED-style black page background with charcoal surfaces and readable text.

**Architecture:** Update the centralized `darkColors` tokens in `src/theme/theme.ts`. Preserve the light palette, theme selection, and semantic meaning of status colors. Extend `tests/theme.test.ts` to pin the black background and verify foreground contrast on each dark surface.

**Tech Stack:** TypeScript, Bun tests, existing WCAG contrast helper.

**Spec:** User approved OLED direction: pure-black page background, charcoal cards and raised surfaces, all dark-mode text properly visible; leave light mode unchanged.

## Global Constraints

- Keep the existing theme token set and runtime theme switch unchanged.
- Keep primary and secondary text contrast at WCAG AAA (7:1) on dark background and surfaces.
- Keep semantic amount text at WCAG AA (4.5:1) or better on dark surfaces.

## Review Focus

- Body/secondary text on black, card, and raised surfaces: each remains readable at the existing AAA target.
- Accent/status text on dark surfaces: retain at least AA contrast where rendered as text.
- Light mode: palette values remain unchanged.

---

### Task 1: Update and verify the shared dark palette

**Files:**
- Modify: `src/theme/theme.ts`
- Test: `tests/theme.test.ts`

- [x] Add assertions that the dark page background is `#000000`, surfaces are distinguishable charcoal tones, and contrast requirements hold against `background`, `surface`, and `surfaceElevated`.
- [x] Run `bun test tests/theme.test.ts` and verify the new palette assertions fail before the palette change.
- [x] Update only `darkColors`, selecting readable text, border, primary, income, expense, warning, and error colors for the charcoal surfaces.
- [x] Run `bun test tests/theme.test.ts` and `bun run typecheck`.
- [x] Commit as `Use OLED black for dark mode`.
