# Maple website-first design tokens

`maple-design-tokens.json` is the canonical shared visual contract for the Maple ecosystem. Its values were extracted from the production Website in `src/index.css`, the Navbar and form controls, Maple select/context-menu patterns, and the Website's light/dark component treatments.

The generated CSS file is imported by `src/index.css`. Update the JSON first, then run:

```sh
npm run tokens:generate
npm run tokens:check
```

To refresh the checked-in platform consumers from this Website checkout:

```sh
node scripts/generate-design-tokens.mjs --client-dir ../Maple --ui-dir ../Maple-UI
```

The launcher maps its `light` theme to Website Light, its persisted `classic` identifier to Website Dark, and retains Forest as an optional palette. Java and Rust adapt Website radii and control sizes to their logical coordinate systems; they do not copy React/CSS implementation code.

Generated files are marked in their headers. Do not hand-edit them. Component layouts may adapt to platform constraints, but semantic colors, fonts, spacing, motion and control contracts should come from this source.
