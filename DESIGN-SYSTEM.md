# Maple design system

## Shared source and platform surfaces

Maple Website owns the shared token source at src/design/maple-design-tokens.json. It expresses shared brand colors, typography identity, spacing, radii, control values, and motion values. Website CSS, Client CSS/Java values, and Maple-UI Rust values are related outputs, while the launcher and Minecraft also have platform-specific geometry and layout presets.

Maple-Website owns shared semantic values in `Maple-Website/src/design/maple-design-tokens.json`. The generator in `Maple-Website/scripts/generate-design-tokens.mjs` updates only the marked shared-token region in Website CSS, Client CSS/Java, and Maple-UI Rust outputs. Values outside those markers are platform extensions owned by the repository containing the output. The generator normalizes line endings for comparisons, refuses files with missing or malformed markers, and preflights all configured targets before writing.

From the Maple-Website root, update or check sibling Client and Maple-UI outputs with `bun run tokens:generate -- --client-dir ../Maple-Client --ui-dir ../Maple-UI` or `bun run tokens:check -- --client-dir ../Maple-Client --ui-dir ../Maple-UI`. When checkouts are elsewhere, pass their actual paths. Shared generation preserves every declaration outside the marker region; do not move platform extensions inside it.

## Preserve existing Maple decisions

- Keep Maple naming, leaf mark, brand voice, colors, and established screen composition.
- Preserve separate Website, desktop launcher, and Minecraft density/geometry. Similar semantics do not require identical pixel measurements.
- Reuse existing UI primitives, theme values, and asset catalogs before adding another token or component system.
- Keep focus, disabled, loading, empty, error, and reduced-motion behavior visible and testable.
- Do not use color alone for status. Maintain readable contrast and keyboard focus.
- Use existing fonts and icon/asset sources; do not add a dependency or substitute branding to solve a layout issue.
- Treat screenshots as evidence of a specific environment and state, not proof of behavior at every scale.

## Repository map

- Website: React components and generated CSS around src/design and the existing component styles.
- Launcher: React/Vite pages and src/styles; Tauri titlebar/window dimensions belong to desktop layout.
- Minecraft: Java screens and render adapter; HUD and menu geometry must account for GUI scale and game font metrics.
- Maple-UI: maple-ui-core Theme and components provide host-neutral layout and paint contracts; Minecraft render behavior remains in the host adapter.

## Review workflow

Inspect nearby screens, existing tokens, component APIs, interaction states, and supported viewport/GUI scales before changing UI. Use the actual Website or Minecraft host where practical. Verify keyboard navigation, clipping, scaling, text wrapping, asset fallback, and reduced motion relevant to the change. Explain intentional cross-surface differences instead of forcing pixel equality.

## Open decision

The shared-token ownership and generation boundary is explicit. Cross-repository API contract ownership remains unresolved; see API-CONTRACTS.md for the evidence needed before choosing a canonical representation.
