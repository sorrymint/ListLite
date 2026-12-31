# Landing page: rough plan

## Goal

Introduce LiteList to signed-out visitors at `/`, explain what it does, and
provide clear paths to sign in or sign up. Signed-in visitors to `/` should
continue to be redirected to `/lists`.

## Direction

- Keep the page simple: mostly semantic HTML and very little CSS (Tailwind).
- Use a small amount of color from the existing logo.
- Use the wireframe as a starting point, but the final layout may differ.
- Do not write new copy yet; use placeholder text (Lorem ipsum) until the copy
  is agreed on.

## Proposed content

- Navigation with the existing LiteList logo and sign-in and sign-up links,
  both leading to `/auth`.
- Hero and feature highlights, using placeholder copy.
- App screenshot carousel, with previous/next controls and slide indicators.
  Whether it advances automatically is still to be decided.
- Tech-stack section for Svelte and Supabase, with a placeholder for a Mermaid
  diagram image. The user will provide the diagram later.
- Collapsible FAQ in a mobile-friendly grid.
- Footer with GitHub and LinkedIn links and icons; destinations are still to be
  supplied.

## Rough implementation approach

- Update `src/routes/+page.server.ts` so an anonymous visitor can view `/`
  while an authenticated visitor still goes to `/lists`. Handle session
  verification errors explicitly rather than treating every error as sign-out.
- Add `src/routes/+page.svelte` for the landing page after the wireframe is
  agreed on.
- Link to the existing `/auth` flow.
- Preserve existing protected-page redirects and invitation return paths.
- Keep unavailable screenshot and diagram assets as placeholders without
  depending on nonexistent image files in the implemented page.
- Use small, locally stored SVGs for the footer icons, checking their brand
  usage terms. Give each link an accessible name; avoid a new icon library or
  externally hosted images.
- Add an appropriate page title and description, and use accessible headings,
  links, image alternatives and keyboard navigation. Keep the page usable on
  mobile and desktop.

## Verification when implemented

- Check that signed-out visitors can load and reload `/`, and signed-in
  visitors are redirected to `/lists`.
- Exercise both authentication links and confirm the existing sign-in, sign-up,
  protected-page and invitation flows still work.
- Update the existing root-route end-to-end expectation in
  `tests/e2e/auth.e2e.ts`, add focused landing-page coverage, and update
  `TESTING-PLAN.md` and `IMPLEMENTATION.md` to reflect the new behavior.
- Check the agreed content and layout at mobile and desktop widths and with a
  keyboard.

## Wireframe

We will use [Wiremd](https://wiremd.dev/) to create a wireframe for the landing page.

Draft: [LANDING_PAGE_WIREFRAME.md](./LANDING_PAGE_WIREFRAME.md).
The image paths and carousel controls are wireframe placeholders, not working
assets or interactions. On mobile, columns should stack into a single column.

![[LANDING_PAGE_WIREFRAME.md]]

## Screenshots

- Capture with `npm run screenshots` (Playwright, separate from the tests). It
  needs the local Supabase settings in `.env`.
- Three 390×844 mobile images at 2x scale, compressed to WebP: lists dashboard,
  list with tasks, and task editing with a Markdown preview. The carousel frame
  needs to change from 16:9 to portrait to fit them.
- Seeded with made-up users and data, which are deleted after capture.
- Saved to `src/lib/assets/screenshots/`. Still to do: show them in the carousel
  with `enhanced-img` and write alt text.

## Next steps

1. Implement and verify the wireframe using placeholder copy and assets.
2. Agree on final copy, screenshots, carousel behavior, FAQ and social URLs.
   The user will handle the diagram later.
