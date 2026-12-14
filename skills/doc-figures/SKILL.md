---
name: doc-figures
description: Draw original diagrams, charts, and explanatory illustrations in SVG or HTML/CSS. Render light and dark versions locally.
---

# Doc figures

You own the drawing. Choose a composition that makes the idea visible. Use SVG for precise geometry, HTML/CSS for flowing text, or mix them with inline SVG. No presets or JSON schema.

## Design language

- Establish one focal point. Use space, alignment and scale before adding borders or color.
- Neutral background, crisp type, quiet secondary labels. Warm orange draws attention. Pair color with shape or words when it carries meaning.
- Label things near the marks they describe. Keep numbers, relationships and direction faithful to the source.
- Aim for 15–16px labels, 22px headings and 1–2px strokes at reading size. Adapt as needed.

The renderer injects CSS variables. Use them directly, e.g. `stroke="var(--line)"` or `color: var(--ink)`.

    --bg  --surface  --surface-alt  --edge  --grid  --line
    --ink  --body  --muted  --faint  --hilite  --ok  --fail
    --sans  --mono

## Render

From this skill directory:

    node render/render.mjs /path/to/drawing.svg --out /path/to/figures

SVG needs an xmlns and viewBox. HTML can be a fragment with a style block. Use self-contained static sources. HTML defaults to 900px wide; change with `--width`.

Both produce light and dark PNGs at 2×. SVG also produces themed vector files. Inspect the results at reading size. Warnings are hints, not proof the layout works.
