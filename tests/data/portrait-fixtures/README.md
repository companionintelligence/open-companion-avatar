# Try the avatar editor on a Mac

Use Node 24, pnpm 10.28.2 and desktop Chrome with WebGL 2. From the root of the checkout, run the following in Terminal. Corepack can run the pinned pnpm directly.

```sh
corepack pnpm install --frozen-lockfile
corepack pnpm --filter @ci-avatar/creator build
open -a "Google Chrome" packages/creator/dist/index.html
open tests/data/portrait-fixtures
```

1. Select **Mei → Fit face from photos or video**. Choose **Fit from video** and open **acting.webm**. Select a timestamp to inspect that angle. Then choose **Fit from photos** and select **view0.jpg** through **view5.jpg** together. Keep view6 for comparison. Check the profile, clay and photo coverage. Try **Undo refit** to return to the video fit.
2. Choose **Track video** and open **acting.webm**. Look for a four-second take. Try the wind control, pause, scrub and switch between head and body.
3. Download **Animated GLB** and **Live HTML** before leaving the lab. Open the HTML locally in Chrome. Check the **Face capture** clip and wind control. Keep your files in a private folder when using personal photos.
4. To check the full app, run `corepack pnpm --filter @ci-avatar/web dev` and open the local Vite address with `/?gallery=people&env=none`. Select **Create avatar**, choose a human and repeat the fit. Use **Apply design**, change the hairstyle and export again.

[Offline browser check](../../../packages/creator/demo/check-face-lab.mjs) · [Studio test](../../scenarios/face-fit.spec.ts) · [Measurements and limits](../../../packages/creator/PHOTO-FACES.md)

## Sample provenance

These images and the silent video render the fictional Leila preset with the [creator](../../../packages/creator/LICENSE) and its [CC0 human assets](../../../packages/creator/real/SOURCES.md). The seven yaw angles in degrees are 0, −34, 34, −16, 16, −24 and 24. The video uses the [expression check](../../../packages/creator/demo/recordFace.ts) rendered at 24 fps. No personal photos or voice recordings are included.

To [build and test both fit paths offline](../../../packages/creator/demo/check-face-lab.mjs), install Playwright Chromium and run the following from the repository root. The check writes previews, an animated GLB and Live HTML to `packages/creator/dist/proof`.

```sh
corepack pnpm exec playwright install chromium
corepack pnpm --filter @ci-avatar/creator check:face
```
