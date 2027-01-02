# Workshop explorer

Open `/?view=workshops` or choose **Workshops** in the main content menu.

The page lists products from the public AWS product directory, plus service/feature names in Builder Center's workshop catalog. Selecting a service shows its workshops. Search, category, level, language, duration, sandbox availability and sorting are supported; URL parameters retain selections on reload and when sharing. Service navigation supports browser back/forward. Services with no workshop stay visible, with an optional “Only services with workshops” filter.

## What learners can do

[Feedback from re:Invent attendees](https://www.reddit.com/r/aws/comments/186kzmh/) describes fast sessions where following commands can leave little room to understand the design. The three local quests let learners make each service choice, see why it works, retry mistakes at their own pace and change the sample inputs. Related workshops use the catalog's real service tags and favor matching topics.

[Workshop participants](https://www.reddit.com/r/AWSCertifications/comments/1gvsk1h/) also flag cleanup and unexpected bills. The catalog and the world both offer a sandbox filter and a setup note on each workshop. [AWS Builder Center’s FAQ](https://builder.aws.com/faq) explains eligibility, session limits, provisioning and possible personal-account charges. A workshop link opens AWS’s instructions. For eligible labs, **Copy workshop title** gives learners a search term to paste into Builder Center when requesting a sandbox. If the browser blocks the clipboard, the title appears in a selectable field. Recheck the FAQ when updating the access text.

**My workshops** shows saved labs, the 12 most recently opened labs, self-reported completions and a separate cleanup list. Marking a workshop complete leaves its cleanup entry alone. The list has no access to a learner’s AWS account. Following the workshop’s cleanup procedure and checking for running resources is still the learner’s responsibility.

The page stores only workshop IDs and earned quest IDs under `aws-community-world.workshops.v1` in local storage. The page validates IDs against the current catalog on read and synchronizes changes between tabs. Blocked storage leaves progress in memory until the page is closed or reloaded. Sharing the `browse=library` URL opens each visitor's own local list.

## Data refresh

Run `npm run update:workshops` to replace `src/data/workshops.json`. The existing community-feed workflow runs this alongside the other feed refreshes. The page reads the saved snapshot, so it does not depend on live cross-origin requests.

The [Builder Center workshops page](https://builder.aws.com/build/workshops) supplies the English catalog, public workshop URLs and metadata through its public `__bingo-ssr-query-state__`. The [AWS product directory](https://aws.amazon.com/products/) supplies product names, descriptions, categories and official links.

The importer checks directory completeness, duplicate identifiers and link hosts. It writes atomically and refuses to replace an existing snapshot when either catalog unexpectedly shrinks by more than half. If the source format changes, the last good catalog stays in place. Workshop URLs must use HTTPS on `workshops.aws` or a subdomain. Product links also support the exact project sites `kiro.dev` and [`strandsagents.com`](https://aws.amazon.com/blogs/opensource/introducing-strands-agents-an-open-source-ai-agents-sdk/).

Workshop service tags match product names and parenthetical abbreviations. Explicit aliases keep earlier names searchable when products are renamed, including [Amazon Quick Suite to AWS Quick](https://docs.aws.amazon.com/solutions/latest/distributed-load-testing-on-aws/mcp-server-integration.html). The URL reader preserves shared links with older product IDs. A small explicit parent map includes feature workshops under their parent service (for example, S3 Tables under S3) without duplicate counts. Unmatched service tags remain separate entries; no fuzzy matching is used. Product entries duplicated in the source are deduplicated by name. Source technology categories are normalized into readable labels, retaining multiple categories where supplied.

Counts cover Builder Center's catalog, not every AWS workshop on the internet. Some directory products are legacy entries. Sandbox availability is shown only when the source explicitly marks it available; it is not a claim that all resources are free.

## Service icons

Cards use locally served official AWS architecture icons, Kiro's brand icon, and the AWS SAM squirrel. `src/data/aws-service-icons.json` maps service IDs to their assets. Features may share a parent service’s icon. Services without dedicated artwork can use official category icons. Tooltips identify shared/category icons. New services that are not mapped yet display their initials so a future catalog refresh cannot introduce broken images or misleading logos.

Asset origins, archive entries and checksums are in `public/aws-service-icons/SOURCES.json`; attribution and usage notes are in `public/aws-service-icons/NOTICE.md`. Keep original artwork and colors when adding icons. The archive assets are from AWS's July 2026 pack, with January 2026 and pinned AWS Labs legacy icons for products missing from that release.

## 3D workshop world

The **3D world** poster opens `?view=workshops&mode=world` at the entrance to Cloud Carnival. Click or tap a storefront to enter directly. Use WASD to walk and strafe, arrow keys to walk or turn, Shift to run, drag to look, and E to interact. **Mouse look** captures the pointer. Escape releases it or closes the current dialog. On touchscreens, hold the movement buttons and drag the street to look around. The theme switch changes the sky and lighting in place.

**Quests** opens three builds. The gold token at the entrance and the E prompt lead to the same place. Choose each service, inspect the model by dragging or using the rotation buttons, and try sample runs after the final connection.

- **Photo booth** routes an [S3 upload through Lambda](https://docs.aws.amazon.com/lambda/latest/dg/with-s3-example.html) and displays sample [Rekognition labels](https://docs.aws.amazon.com/rekognition/latest/dg/labels-detect-labels-image.html).
- **Ticket booth** models an [HTTP API backed by Lambda and DynamoDB](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-dynamo-db.html). A second scan illustrates a [conditional update](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Expressions.ConditionExpressions.html) preventing duplicate admission.
- **Crowd counter** uses sample entry counts to show how [Glue and Athena](https://docs.aws.amazon.com/athena/latest/ug/schema-crawlers.html) work with logs stored in S3.

All three exercises run locally without AWS credentials. Earn all three stamps to unlock the sky show and launch fireworks above the carnival. Reduced motion shows static patterns. **Back to quest** returns from a related workshop preview to the same result. A stamp records the local exercise only.

Every service has one storefront on its primary category's street. The streets include AI & ML, Compute, Storage and Databases. Shops with more workshops appear near the start of a street. Kiro’s shop stays beside the guide at the entrance. Color, roof models and entrance signs help visitors recognize a district. Addresses stay fixed across directory filters. **Streets** jumps to a category, and a primary category in the URL sets the initial street. The directory can also fast-travel to a specific door. A closed shop means the snapshot has no workshops for that service. Open its sign for an AWS product link when available and nearby open alternatives.

**Find a workshop** searches across the catalog. **Workshops** inside a shop limits the results to that service. Filter by level, language, duration or sandbox, and use **Search all workshops** to broaden the search. While filtering a shop, nonmatching cabinet screens dim. Cabinets are numbered from the easiest workshop and display level, duration, sandbox and progress when available. Each cabinet opens a preview from the official catalog. Use the service links to visit related shops or open **Build My Path**. **Start workshop** uses the exact AWS URL in the same tab. A separate link opens it in a new tab.

The `service` URL restores the occupied shop on reload or history navigation. The preview, quest and sky show use separate camera views so closing them returns to the same walking position. The poster in `public/workshop-world.jpg` is a capture of the entrance at a 2:1 aspect ratio with the heads-up display hidden.

The world uses the existing Three.js dependency with a first-person camera, pointer-lock/drag look, collision checks, door triggers and [Raycaster](https://threejs.org/docs/pages/Raycaster.html) item picking. It is lazy loaded separately from the catalog. Nearby detailed storefronts stream in as the player walks; distant buildings use instancing. Rounded geometries are cached and static scenery is merged by material; the tiled floor texture is generated locally. A bounded shadow map follows the visitor and is reused while idle. Interior portals provide room for every workshop while retaining the exterior address. There is no street or shelf pagination. Official icon files remain unmodified.

Use **Call Kiro**, click the nearby 3D character, or press E at its prompt. Kiro comes over and opens a searchable service picker. Choosing a service draws a purple arrow trail on the floor and minimap. Follow with the ordinary walking controls: Kiro walks ahead, waits if the visitor falls behind, and comes back to replan if they stray from the trail. The route ends outside the selected shop, including clearly labelled closed shops. Kiro moves aside at arrival and fades when extremely close to the camera so the doorway stays visible. **Stop guidance**, entering a shop, and fast travel clear the route. Choosing a destination does not move the visitor automatically.

`kiroWorldModel.js` extrudes and bevels the ghost silhouette from the locally saved Kiro SVG, keeping the source icon unchanged. This is a model built for the world, not a downloaded official 3D asset. The guide uses a small street/crossing navigation graph and checks route segments against buildings. Route lines and arrows use instancing. The guide's geometry, SVG-derived meshes, materials and listeners are disposed with the world.

Rendering continues while moving, looking, opening doors or animating Kiro. Reduced-motion preferences freeze the Ferris wheel and balloons and disable idle roaming and bobbing; requested guide walks still work. There is no camera bob or auto-flight. Opening a panel, losing focus or hiding the page pauses movement and the guide; a panel releases mouse capture. Pixel ratio is capped, and sustained slow frames reduce rendering resolution and disable real-time shadows. Movement uses small collision-safe substeps so a slow frame does not reduce walking speed or let visitors pass through shutters. Streamed texture resources, event listeners and the WebGL context are disposed when no longer needed. The HTML directory and workshop links remain usable without WebGL. The minimap shows nearby shops, Kiro, the current trail and the player's heading.

## Validation

```sh
node --test scripts/test-workshops.mjs scripts/test-workshop-play.mjs scripts/test-learning-paths.mjs
node scripts/test-workshops-ui.mjs
node scripts/test-workshop-world-ui.mjs
node scripts/test-workshop-play-ui.mjs
node --test scripts/test-workshop-world-layout.mjs
node --test scripts/test-kiro-world-navigation.mjs
node scripts/test-kiro-world-ui.mjs
npm run build
```

The browser checks expect a dev server on port 5175. Set `COMMUNITY_TEST_URL` to use another port. Catalog screenshots are saved under the ignored `tmp/workshops/qa/` directory; world screenshots are in `tmp/workshops/walk-qa/`. Layout checks verify category grouping, unique storefronts, street arrivals, every shop entrance, connected cross paths, and clear aisles around every workshop display. Browser checks also cover category shortcuts from both outside and inside a shop.

The playthrough check uses real pointer and touch input on the rendered scene. It exercises correct and incorrect decisions, the final reward, the filter results, browser history, saved activity, the cleanup list and unavailable WebGL and storage. It intercepts an outbound workshop link locally. Screenshots are written to `tmp/workshops/play-qa/`.

Kiro checks cover routes to every shop from opposite sides of the world, building avoidance, summoning, waiting, walking the rendered route, arrival, cancellation, closed shops, pausing and motion preferences. Guide screenshots are saved in `tmp/workshops/kiro-qa/`.
