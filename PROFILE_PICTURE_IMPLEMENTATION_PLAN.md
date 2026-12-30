# Profile picture implementation plan

## Goal

Let a user select an image of up to 25 MiB, choose a square crop, and save it as
a 250 × 250 WebP profile picture. Cropping, resizing, and encoding happen on the
server. Profile pictures are visible only to the user and their list
collaborators.

## User flow

1. On Account Settings, choose a JPEG, PNG, or WebP image up to 25 MiB.
2. Display the original image with a square selection area. The user moves and
   zooms the image to choose what to keep; the browser does not crop, resize,
   compress, or generate a new image.
3. On confirmation, upload the original privately to temporary Supabase
   Storage and submit its identifier and crop coordinates to the server.
4. The server verifies the user and image, applies the crop, resizes to exactly
   250 × 250, and encodes a WebP. It stores the result and updates the profile.
5. Show the saved picture, with options to replace or remove it. Show the
   placeholder if none exists.

Provide accessible controls, clear validation and failure messages, upload and
processing progress, and a way to cancel before committing. Preview the selected
area visually without creating a cropped file or uploading until confirmation.

## Implementation order

Test each step as it is built. Do not ship until permissions, cleanup, and
account deletion are complete.

### 1. Prototype selection coordinates and server processing

- [X] Use `svelte-easy-crop` 5.x to visually select an area with `aspect` set
  to `1`. The browser does not create a cropped image.
- [ ] Send the original and selection coordinates for server processing.
- [X] Capture `oncropcomplete` percentage coordinates and retain them with the
  original file as `{ x, y, width, height }` fractions of the displayed image,
  each in the range 0–1. Width and height are relative to different image
  dimensions, so they need not be numerically equal for a square selection.
- [ ] Verify that the normalized coordinates correspond to the fully oriented
  source image for EXIF-rotated photos and define the server-side contract and
  rounding rules before connecting the upload.
- Prove that the server applies the same selection, including EXIF-rotated
  phone photos, different aspect ratios, and rounding at image boundaries.
  Verify that Sharp's native binary works in a Vercel preview deployment.
- Establish input validation, orientation, and rounding rules for the later
  production endpoint. Test the prototype before proceeding.

### 2. Storage and database

- Add a nullable `avatar_path` column to `public.profiles`. Keep the existing
  profile visibility rules; do not make profile images public.
- Add private staging and final avatar buckets. Configure the staging bucket
  for originals up to 25 MiB and accepted image types; configure the final
  bucket for small WebP outputs.
- Restrict authenticated staging uploads to unique object paths under the
  uploader's user ID. Never allow one user to upload, read, overwrite, or
  delete another user's staged original.
- Only trusted server code may write final avatar objects or change
  `avatar_path`. In particular, do not grant clients direct updates to that
  column: a client must not bypass processing or attach another user's image.
  Keep the existing `display_name` update permission.
- Permit authorized reads or signed URL creation for the owner and users who
  can read that owner's profile under the existing shared-list rules. Check
  Storage policies as well as profile RLS; private bucket paths alone are not
  authorization. Signed URLs expire and are bearer links until expiry, so use
  a short lifetime and do not treat revocation of collaboration as immediate
  revocation of already issued URLs.
- Version final object names to avoid stale cached images on replacement.

### 3. Server processing

- Add an authenticated SvelteKit endpoint or action. Verify the session with
  `getUser()`, derive the user ID server-side, and retrieve only that user's
  staged object.
- Decode and inspect the actual image, not just its extension or declared MIME
  type. Enforce the 25 MiB input limit, allowed decoded formats, sensible
  dimensions and decoded-pixel limits, and processing resource limits. Reject
  corrupt or unsupported files explicitly. Validate selection coordinates as
  finite, in bounds, and nonzero using the contract established in step 1.
- Use a server-side image library such as Sharp, after verifying native binary
  compatibility with the deployed Vercel runtime. Apply EXIF orientation,
  extract the validated square, resize to exactly 250 × 250, and encode WebP.
  Strip unnecessary metadata. Define and test behavior for transparency,
  animated images, and sources smaller than 250 × 250; for the initial
  implementation, use the first frame and upscale small images.
- Upload the output to a new unique final path, then update the profile using
  trusted server credentials. Never expose the service-role key to the client.
- Treat Storage and database operations as separate, non-atomic operations:
  preserve the previous avatar until the profile update succeeds; delete the
  newly uploaded output if the update fails; delete the old output only after
  the update succeeds. Use a conditional update or equivalent concurrency
  control so concurrent replacements or removal cannot delete the currently
  referenced picture. Surface errors and log cleanup failures.

### 4. Account UI and upload

- [X] Add a local-only image picker for JPEG, PNG, and WebP files up to
  25 MiB, with validation and an error for images that cannot be opened.
- [X] Add a square crop preview with drag, keyboard-accessible positioning and
  zoom controls, and cancellation. The preview is not uploaded or saved.
- [X] Show a disabled “Save picture (coming soon)” button in the picker.
- [X] Capture the original file and selected coordinates in client state, and
  test updates from positioning, dragging, and zoom.
- [ ] Submit the coordinates to the server and verify the submitted values.
- Upload the original directly to the private staging bucket with the user's
  session, then send only the staging identifier and coordinates to the
  authenticated processing endpoint. Do not send the 25 MiB file through a
  SvelteKit function: the project includes the Vercel adapter, whose function
  request limit is below 25 MiB.
- Use Supabase resumable uploads for larger files, including progress and
  retry handling. The staging object name must be unique and immutable during
  processing; enforce ownership server-side rather than trusting a supplied
  path.
- Extend the account page's server load to fetch the profile and an authorized
  short-lived image URL. Refresh expired URLs as needed and preserve a
  placeholder for missing or unavailable images.
- Implement removal by clearing the profile reference safely before deleting
  the old object, with the same concurrency and failure handling as
  replacement.

### 5. Collaborator display and lifecycle

- Extend the existing list-member profile query and UI to display collaborators'
  avatars under the same authorization rules. Do not expose originals.
- Delete staged originals after processing or cancellation. Add a reliable,
  documented scheduled cleanup mechanism for abandoned staging uploads and
  unreferenced final objects, including retries and a grace period that cannot
  remove in-flight uploads. Use the Storage API, not direct deletion of
  Storage metadata.
- Update account deletion to remove that user's staging and final objects using
  the Storage API. Handle cleanup and auth deletion failures explicitly so
  retries remain possible and users are not told deletion succeeded when
  required cleanup failed.

## Verification

- [X] Playwright covers selection, invalid/oversized/unopenable images, local
  preview, positioning, zoom, cancellation, and the disabled save button.
- [X] Browser component test covers normalized coordinates for landscape and
  portrait images, positioning, drag, zoom, replacement, and cancellation.
- [X] Ran the focused account Playwright tests, `npm run check`, and the
  production build for the UI-only implementation.
- Unit tests: crop coordinates and rounding, orientation, exact 250 × 250 WebP
  output, metadata stripping, transparency, first-frame behavior, small images,
  and invalid, oversized, malformed, or excessive-pixel inputs.
- Database and Storage integration tests: own versus other users' staging
  access, direct final writes and `avatar_path` updates denied, authorized
  collaborator reads, unrelated and anonymous reads denied, and permission
  changes.
- Integration tests: failed upload, processing, profile update, and cleanup;
  concurrent replacement/removal; expired URLs; abandoned files; and account
  deletion with retries.
- Playwright: select, crop, preview, confirm, replace, and remove; exercise
  touch/keyboard controls and error states. Verify a file close to 25 MiB works
  through the deployed upload path, not only local development.
- Run the relevant focused tests, `npm run check`, and the production build.
  Verify the image library and upload path in a Vercel preview deployment.

## References

- [Supabase resumable uploads](https://supabase.com/docs/guides/storage/uploads/resumable-uploads)
- [Vercel Functions limits](https://vercel.com/docs/functions/limitations)
- [svelte-easy-crop](https://github.com/ValentinH/svelte-easy-crop)
