# UI discussion handoff

Read [priorities](priorities.md), [design language](../../packages/shared/design/language.md), [Home decisions](../../apps/home/APP.md) and [Trip decisions](../../apps/trip/APP.md) before suggesting changes.

Use real screens and agree on the first interaction to critique. Discuss tradeoffs before implementing a redesign. Review native feel, restrained use of system materials, motion, typography, legibility and consistency. Keep product choices open for discussion.

Start from the latest main branch. Check for concurrent Home work before editing shared files. Current clients use Web, Swift and Kotlin. Look at packages/shared/design/, packages/web, packages/apple/ui and packages/android/ui, and the apps' flows. The [engineering handoff](p0-handoff.md) separates available signals from proposed features.

## Questions to review with real examples

- What should Home show on first launch, after a year of use, and when a backup is stale? Separate finding personal information from managing the server. Keep routine success quiet.
- How does Trip feel from importing a booking, to opening a ticket offline at the gate, to settling expenses and revisiting the trip? What is the single next action in each context?
- How can someone tell the difference between saved here, waiting for sync, blocked, backed up and verified? How can they retry or recover without losing a draft or exposing revoked content?
- Check sign-in, onboarding, empty and loading states, errors, recovery, search, filters, form drafts, delete and undo, attachment preview, permissions, AI suggestions, context menus and bulk actions across both apps.
- Test large type, long translations, VoiceOver, reduced motion, dark mode, keyboard, scroll and focus, interruption and reversal. Compare phone, laptop and large screens. Keep shared tokens and controls, use platform conventions for system behavior. Agree on what is essential before restyling anything.

Record decisions in English with alternatives, rationale, the failure case and how to verify them. Keep evidence separate from proposed changes.
