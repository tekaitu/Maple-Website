---
name: maple-ui-ux
description: Use when changing Maple visual hierarchy, layout, interaction, accessibility, responsive behavior, animation, UI assets, or design tokens.
---

# Maple UI/UX

## Scope and responsibilities
Improve the requested experience while preserving Maple branding, established composition, platform density, and accessibility.

## Maple context
Website token source is src/design/maple-design-tokens.json. Launcher uses React/Vite styles and Tauri window constraints. Minecraft has GUI-scale and host-font constraints. Maple-UI exposes host-neutral Theme, component, layout, and Painter APIs. Website, desktop, and Minecraft geometry are intentionally not identical.

## Required inspection
Read DESIGN-SYSTEM.md and inspect nearby screens/components, token consumers, asset sources, existing states, screenshots, supported viewports or GUI scales, and input/focus behavior. Verify token generation limitations before touching generated files.

## Workflow
Identify the user task and current interaction path. Reuse existing components/tokens. Preserve loading, empty, error, disabled, keyboard-focus, and reduced-motion states. Make layout responsive to the actual host metrics. Validate with screenshots or live host when available; compare semantics and behavior rather than forcing pixel identity.

## Quality and verification
Keep text readable, focus visible, keyboard and pointer paths usable, and state understandable without color alone. Ensure asset and font fallbacks work. Report the exact scales, viewport, appearance, and host verified.

## Common failure patterns
Creating duplicate button/card systems, hardcoding one viewport, changing brand color to hide contrast issues, applying Website dimensions directly to Minecraft, assuming screenshots prove interactions, editing shared token values outside their generated markers, or skipping the cross-repository token check.

## Required report
Screens/states changed, token/component reuse, accessibility and scale checks, visual evidence, and remaining host-specific differences.

## References
DESIGN-SYSTEM.md; Maple-Website repository: `src/design/maple-design-tokens.json`; Maple-UI repository: `docs/COMPONENTS.md` and `docs/website-first-design-system.md`.
