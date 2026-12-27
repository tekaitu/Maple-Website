# Maple website-first design tokens

`maple-design-tokens.json` is the canonical shared visual contract for the Maple ecosystem. The Website owns colors, theme semantics, typeface identity, and interaction/motion principles. Numeric spacing, radii, control sizes, type scale, layout limits and surface effects are defined independently for Website, Launcher and Minecraft.

The generated CSS file is imported by `src/index.css`. Update the JSON first, then run:

```sh
npm run tokens:generate
npm run tokens:check
```

To refresh the checked-in platform consumers from this Website checkout:

```sh
node scripts/generate-design-tokens.mjs --client-dir ../Maple --ui-dir ../Maple-UI
```

The launcher maps its `light` theme to Website Light, its persisted `classic` identifier to Website Dark, and retains Forest as an optional palette. Java and Rust consume Minecraft-specific geometry directly; they do not scale Website dimensions or copy React/CSS implementation code.

Generated files are marked in their headers. Do not hand-edit them. Component layouts may adapt to platform constraints, but semantic colors, fonts, spacing, motion and control contracts should come from this source.
