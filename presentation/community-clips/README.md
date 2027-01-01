# Monthly AWS Globe clips

Run these commands in the repository root after the refresh. Use the same verified directory files for the build and the render. The renderer requires Node, the project's Playwright Chromium, and FFmpeg with H.264 and AAC encoders on PATH.

```powershell
npm run build
npm run video:community -- --proof
npm run video:community
```

The proof command writes a frame from each chapter to `tmp/community-clips/YYYY-MM`. Check the names, portrait crops and the captured browser view before exporting. Select individual outputs with `npm run video:community -- x linkedin`. Set `CLIP_MONTH` to `YYYY-MM` for a prior month and use the matching data snapshot. The renderer uses the Singapore calendar by default.

| Target | Layout | Size | Beats per chapter |
| --- | --- | --- | ---: |
| X | Landscape | 1600 × 900 | 4 |
| LinkedIn | Portrait | 1080 × 1350 | 5 |
| YouTube | Landscape | 1920 × 1080 | 6 |
| YouTube Shorts | Vertical | 1080 × 1920 | 5 |

The renderer reads all seven datasets, includes only entries with `isNew`, and counts entries by directory. It shows up to 15 profiles per people category and a representative campus or group from each new group category. Missing portraits get initials. It captures the actual local production build using the new arrivals filter. The globe uses the project’s geographic coordinates and textures. All text is visible without audio.

The MP4 files stay in the ignored `presentation/exports/YYYY-MM` folder unless `CLIP_OUT` points elsewhere. No video is automatically posted. For a new capture, leave `CLIP_CAPTURE` unset. For a rerender of the exact same dataset, it may point to your reviewed local screenshot.

## Credits

Portraits and listings come from the profile and source URLs in the directory data. The soundtrack is the project's [original procedural instrumental](../update-video/make-audio.mjs). Earth night lights are adapted from [Solar System Scope](https://www.solarsystemscope.com/textures/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), blended with the project’s day texture and reprojected onto the globe.
