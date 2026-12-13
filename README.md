# Doc figures

A design language and a local renderer for agent-authored diagrams. The model draws; the renderer applies the palette, checks the layout and exports files. No template selection, diagram DSL or layout engine.

Requires Node 22.4+ and Chrome or Chromium. Set `CHROME_PATH` if needed. No npm dependencies.

```sh
cd skills/doc-figures
node render/render.mjs examples/orbit.svg examples/rhythm.html --out figures
```

- SVG: supply `xmlns="http://www.w3.org/2000/svg"` and a positive `viewBox`. Its dimensions set the canvas. Outputs themed SVG and PNG.
- HTML: supply a self-contained body or fragment, optionally with CSS and inline SVG. Outputs PNG. Use `--width 900` to set viewport width; the content determines height.
- Defaults: `--theme both` (`light` or `dark` for one), `--scale 2` for PNG density. Use distinct basenames in each batch.

See [the skill](skills/doc-figures/SKILL.md) for the visual vocabulary and [tokens.css](skills/doc-figures/render/tokens.css) for the palette. Each input can use its own geometry and styles. Both themes set `data-theme` on the root. Use trusted static markup only; the renderer is not a sanitizer. Use inline assets rather than remote dependencies. Review both exports: small-text, label-overlap and overflow warnings are heuristic.

This replaces the old JSON template renderer. Existing JSON drawings require the earlier version or conversion to SVG/HTML. MIT license.
