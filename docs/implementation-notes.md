# Implementation notes

Design and implementation notes collected during development. They describe intended behaviour in detail; the code and tests are the source of truth. Preview pages linked here live in [sandbox/](../sandbox/).

## Gameplay and layout

On mobile, the playing table gains roughly 70% of the Pass button's height from the action area's top spacing, without shrinking the button or hand. Suggest move and Auto-pass use matching on/off switches. The game log includes the cards played on finishing moves before the placement announcement, even when board messages are hidden.

Mandatory President/Boms and Vice President/Vice Boms exchanges complete independently. Each pair receives its cards and confirms its own summary without blocking the other pair's selections or delivery; normal play waits for both pairs. Concurrent confirmations are reapplied to the latest shared state to preserve both trades. Selected outgoing cards and received-card summaries use the sender's card design and foil, respecting the existing card-style visibility preference.

## Bot strategy

Each tier adds a kind of knowledge on top of one heuristic. Normal (stored ID `good`) has no memory of played cards. Good (`pro`) counts cards, remembers its own exchange, searches sampled endings exactly and uses rollouts. God (`god`) sees every hand and solves endings exactly. Strength was measured in paired games: identical deals, every seat rotation, with score 1 for always President and 0 for always Boms, so 0.5 is even.

- **Club three is held, not spent.** Leading it clears nothing and hands the lead straight back, so `moves` removes that option unless only one other combination remains, and then playing it wins by force: club three, then lead the last combination. Holding it lowers `handCost`, and its worth when stealing a pile falls as more combinations remain.
- **Passing is expensive.** A pass locks the bot out of the whole pile unless Åpent pass is on. Normal's pass margin (`passMargin`) went from 2 to 10, the largest single gain found: about 0.61 against the old value. Passing never is also better than 2, but worse than 10.
- **Rollouts follow the engine.** `simulationStep` keeps the engine's order of checks, including locked passes, four of a kind built on the table, and the custom rules. The old rollout let passed players back in and disagreed with the engine in up to 47% of mid-game positions; tests now require exact agreement across the rule sets.
- **Good departs from Normal only on clear evidence.** The older mix of score and noisy rollouts passed 3.6 times as often as Normal, and those passes lost value when checked on the true hands. `improvedMove` keeps Normal's move unless rollouts show at least 0.3 more value. Rollouts score the winning margin for this, because placement alone rates most moves equal.
- **Certain lines are proved.** `certainMove` plays a line only if the unseen cards show that every combination but the last is unbeatable. Tests confirm these claims with exact search on the real hands.
- **Exact search.** `search` explores the rest of the round, with each player picking what places them best. God searches its real view at up to 18 cards in play. Good averages over sampled hands at up to 12 cards, so it never reads hidden cards. Both have a node budget and fall back when it runs out.

Results from the final tuning run: Normal, Good and God scored 0.63, 0.62 and 0.67 heads-up against their old selves, 0.68, 0.60 and 0.65 with three players, and 0.63, 0.54 and 0.62 with four. In mixed games God, Good and Normal scored 0.77, 0.44 and 0.30 with three players. With four, Normal averaged 0.37 against 0.48 for Good and 0.78 for God. Heads-up, God beats Good 0.74 to 0.26. Good and Normal are level there, at 0.48 ± 0.03 for Good.

Changing which cards the President gives back made no measurable difference across a wide range of weights. Tuning Good's rollout count, finalist count and score weights also stayed within noise, so they were left alone.

## Card depth, landing and rendering

Cards use one shadow style: projected, blurred shadows with card-to-card shadowing. The **Card shadows** and **Idle foil animation** settings were removed in 1.4.3 to reduce clutter. Idle foil's main saving is now built in. Simple shadows shortened freezes by about 15% on an emulated phone, and were never measured on a real one, so slower phones may lose that. Saved choices are ignored.

Rendering optimizations keep the flight foil keyframes but calculate their exact pitch/yaw
without solving unused clearance heights. Full physics still drives every displayed flight pose.
Support and shadow tests reuse each plane's exact local axes; shadow bounds reject unreachable
receivers before calculating exposed samples, without changing the remaining visibility tests.

Unchanged table updates keep their connected card DOM, depth state and foil clocks. Appending a play
retains the existing cards while recalculating support-aware placement for the complete pile.
Each play keeps its own centered fan and landing bounds, so adding cards does not shift
cards already resting on the table.
Changes to the game/round, seating, artwork, foil, motion or layout-size class invalidate reuse.
Resizing still remeasures the pile; translated base bounds avoid accumulating subpixel offset errors.
New table cards collect animation references in one read batch before synchronizing their idle phase.
Flight reveal sampling likewise advances all destination foil clocks, reads their styles together,
then restores all clocks before constructing any flights.

Where IntersectionObserver is available, hand and table foil animations pause outside the
visible/clipped area, with a 128px viewport margin. On return their clocks advance by the time spent
offscreen, preserving the shimmer phase rather than restarting it. Observers disconnect when a hand
or pile is replaced. The foil color layer is static, so only the plain glare layer animates.

Multi-card pickup prepares the unchanged SVG drag previews during idle time, selected cards first.
Preparation stops during active gestures; an unprepared pickup still builds synchronously without
waiting for an idle callback. Preview dimensions and positions are remeasured at pickup, and artwork,
style or foil changes invalidate prepared previews. Drag translation, tilt and foil coordinates share
one display-frame update; release flushes the latest position before play or return. All pointer
samples still reach flick detection. SVG border metadata and the original full-resolution outline
samples are bounded caches; seven-layer edges, shadows, foil treatments and motion are unchanged.

Suggested-card auto-scroll keeps its original distance-based duration, easing and comfort margins.
Preview preparation waits until auto-scroll or hand inertia finishes instead of competing with it.
Hand scroll events no longer measure or reposition unrelated landing flights; page or table-ancestor
scrolls still update every flight immediately, with one table measurement before all position writes.

Idle foils use one six-second light drift, without moving the card or changing its tuned colors. Only the glare drifts, and only on hand cards and the top play; dragging, flights, hidden drag sources and reduced-motion preferences disable idle motion. The foil palette and full-resolution artwork remain unchanged.

The blended color layer never animates, because an animated blended layer needs off-screen render passes every time anything on the page moves, about three per card in Chromium. Still, it is painted once into its card's layer and costs what no foil costs (3.9 passes per frame either way). The glare uses a plain white gradient instead of soft-light, so it needs no pass of its own. It was first fitted to the old soft-light look by [perf/foil-model.cjs](../perf/foil-model.cjs); the redrawn foils use a smaller, brighter one, `--foil-glint`. The top table cards keep their layers so landings do not repaint their foil. [perf/phone-lab.cjs](../perf/phone-lab.cjs) measures this on a real phone.

Played cards carry their visible foil light position, eased pattern position and intensity from the hand or drag preview into flight. The light follows the same tilt/settling poses as the card face and blends into the destination's idle phase at the whole play's reveal, including staggered groups. Recreated native table cards share the document's six-second phase so a table refresh does not restart their shimmer. Flight foil keyframes are computed once; no additional frame loop is introduced.

A moving card's foil has its own layers, so tilting moves them without repainting the gradients. The tilt follows every frame, while the light updates at most about 30 times a second, held between samples: 17 samples per flight and one update per 33 ms during a drag, with the last frame always written so the light comes to rest exactly. A flight's foil properties are in an animation separate from its movement, because custom properties in the same animation are expected to keep its transform off the compositor in Chromium. On the first OnePlus 15 run these changes showed no clear gain over the still foil alone, so they are worth re-measuring in Chrome.

The seven laminated depth sheets derive their color from the card artwork's border, retaining subtle darker layers instead of using the same beige edge for every style.

Open [the theme, neon sign and UI preview](../sandbox/theme-neon-preview.html) to compare 20 proposed dark, high-contrast and light themes spanning the colour spectrum, with palettes inspired by popular VS Code, IntelliJ and Visual Studio themes. Each theme reports WCAG contrast checks and recolours a layered SVG neon-sign logo whose glow pulses using opacity only. Switches compare the current UI and logo with proposed panels, felt, buttons, seats and settings.

Production now ships 26 colour themes in [color-themes.css](../css/color-themes.css), grouped as Classic, Dark (including AMOLED Black), Mid-tones, Light and High contrast, with chromatic palettes ordered by accent hue within each group. Classic recreates a green felt table with warm gold accents. Sandstone, Sage, Slate and Lavender offer four softer mid-tone alternatives. Each theme decides dark or light mode, so the separate mode switch is gone; previously saved themes migrate to the closest new theme (light-mode users get a light theme). An inline script applies the saved theme before first paint. Every theme is tested for 7:1 primary text, 4.5:1 secondary and button text, 3:1 borders and focus, and readable status tints.

AMOLED Black uses flat, solid-colour controls and panels, a true-black table without felt texture or vignette, and no raised UI shadows or hover lifts. Focus outlines and selected/turn/pass colours remain visible; card depth, foil and the neon sign keep their effects.

Buttons across all themes use flat colours without glass highlights, gradients, shadows or glow. Primary actions retain their filled accent colour; secondary actions retain quieter theme-coloured fills and semantic action colours. Auto-pass, automatic suggestions and fast-forward remain discreet, borderless controls on a transparent background, with their original icons, state colours and hover opacity. Keyboard focus outlines remain visible.

The top-bar controls are icons without button backgrounds. Card style, foil and appearance scope can only be changed between games, not during trading or play; the shared game snapshot keeps active players' appearance stable across device updates. The PIN switch and input share a row. Only the splash profile's ID has a dotted underline; the entire name-and-ID line remains clickable and keyboard-accessible, opening a hint linking to settings for retaining progress with a name and PIN on other devices.

The table uses its theme's surface (AMOLED remains flat black); there is no separate Flat/Textured selector. The delayed outline around the table cards uses the selected theme's accent colour.

Long settings, rules, guide and appearance menus use up to 88% of viewport height (capped at 740px). Their titles scroll with the content while the close footer stays visible. The visual guide shortcut is centered and understated. Enabling Messages groups its duration, maximum-visible and timer-bar options in one box. The optional countdown bar defaults on and saves independently of whether messages are visible.

The neutral-round vote after three consecutive Bum finishes uses single-line choices: Fortsett / Alle nøytrale (Continue / All neutral in English). The existing vote and placement-reset rules are unchanged.

The splash initializes its neon after the complete page markup, before Firebase scripts. It remains hidden with animations paused until SVG measurement finishes and the next rendering frame begins. The menu uses stable top spacing rather than content-dependent vertical centering, and reserves profile space, so late profile and lobby updates cannot recenter the neon. No network readiness or fixed timeout is required.

The leaderboard keeps column headers visible during vertical scrolling, uses plain-looking clickable names with a separate ID popup, and offers a discreet Bots toggle on the title row (off by default, labelled Bots in both languages). Future named bot results are aggregated under stable `bot-` profile keys with `isBot: true`; existing human statistics and the 50-most-recent eligible profile limit are retained. Bot names display an `(AI)` suffix only in the leaderboard. Previous bot rounds were not saved and cannot be backfilled.

Rules include a bilingual illustrated play guide. Finished players are dimmed during play, and previous President/Bum icons disappear once another player claims that rank. When everyone passes after the last player to play has finished, the next active seat in turn order leads. Selected exchange cards stay in the hand rather than being duplicated in the outgoing trade panel; received-card previews remain.

In an open lobby, only the host can rearrange players by dragging the player blocks directly (mouse/touch), or focus a block and use arrow keys. There is no separate move icon. Remove buttons and player-name taps remain separate from dragging. The order is saved for everyone and retained when starting the game. Reordering is rejected if the lobby has already started or the host/connection changed.

Joining an active game explicitly says that the game is in progress and the newcomer is waiting for a seat next round. At the end-of-game vote, the Lobby choice is highlighted with an explanatory hint while players are waiting. Seats are only given in the lobby, so someone who arrives during a round or on the results screen keeps waiting, through further rounds if need be, until it opens. If the host has not voted when the time is up, a tie gives the lobby (a normal round in the neutral-round vote); with no votes at all the first vote decides. The repeated-single count sits in the same bottom-right status dock as the clock, immediately above it when visible and in its place otherwise; both move together around board messages.

The splash logo is a theme-coloured neon sign drawn by [neon-logo.js](../js/neon-logo.js): the original two cards and wordmark layout, tubes straight on the page with a soft shadow, and Norwegian or English text. Its SVG layers fit the actual artwork with equal glow padding, centring the visible sign in either language rather than the original canvas's empty space. On the first visit the two cards and text lines ignite independently over 2.5 seconds, using irregular stepped dimming with 50% shallower dips than the original B preview. The menu, profile line, footer and top-bar controls fade in together over 380ms starting at 420ms, without cascading or waiting for the flicker to finish. Afterwards the glow pulses, the lower line flickers and the whole sign occasionally flashes; the wait from startup completion to the first regular lower-line flicker is halved to 3.045 seconds, with subsequent cycles unchanged. Only opacity and transforms animate, and reduced motion keeps the sign lit and still with the UI immediately visible. [ui-refresh.css](../css/ui-refresh.css) restyles the existing top-bar buttons, primary and secondary actions, panels, felt table, segmented choices, switches, tabular numbers and theme-aware focus rings; player seats keep their green turn and yellow pass colours.

Open [the idle foil timing preview](../sandbox/foil-idle-preview.html) to compare subtle 4, 6, 8, 12 and 16-second light-drift/pulse cycles on light and dark cards using the approved foil treatments. Pause/restart controls, offscreen/hidden-page pausing and reduced-motion handling are included. This is a preview only, not a production idle-animation or GPU performance change.

Open [the five-renderer performance comparison](../sandbox/foil-performance-preview.html) to compare cached static cards, static full CSS, cached cards with a lightweight reflection, simpler CSS and the current animated renderer. Light/dark samples share pointer coordinates; a separate scrolling hand tests one renderer at a time, with configurable card count, idle motion and a live frame-interval results table. Recorded desktop CPU measurements and their limitations are included, with [raw measurements](../sandbox/foil-performance-results.json). Cached cards are self-contained static SVG images for browser raster caching, not PNGs; their foil pattern stays fixed. No production rendering or saved preferences change.

The comparison also includes an [iPhone 13-sized stress profile](../sandbox/foil-performance-mobile-results.json): 390 x 844 CSS pixels, DPR 3 and uncalibrated 4x CPU slowdown. This is desktop Chromium, not A15/Safari emulation or a phone FPS measurement; real-device GPU, touch/momentum scrolling and cached-image compatibility still need physical iPhone validation.

Use [per-foil settings](../sandbox/foil-settings-preview.html) to choose one shared treatment per foil while comparing Normal (light) and Cosmic (dark) cards against unfoiled references. Choices auto-save in browser-local storage and can be exported as JSON for later production integration; changing preview controls does not change production rendering.

Card faces and backs are drawn by [card-art.js](../js/card-art.js) as a traditional French-suited pack with double-ended engraved courts. A figure is engraved once, by paint name, and then only coloured per style, so a second style costs a fraction of the first; `Card.toImageDataUri` adds the printed foil and caches the finished image. The first `rect` in the SVG is the card outline: `card-depth.js` takes the 3D edge's corner radius and colour from it. Pixel has square corners, the other styles a radius of 8. The SVG states its own `width` and `height`; without them Firefox squeezes the face when `card-depth.js` draws it on a canvas. Tests hold courts and aces to 14 kB, number cards to 7 kB and backs to 10 kB. The style menu draws its previews when it is opened, not at page load.

Each foil has its own pattern, drawn twice in the same geometry: printed in the card's SVG by `FoilPrint` in [cards.js](../js/cards.js), and as a reflection by the gradients in [foil.css](../css/foil.css). Both fade out over the index columns, so a card art change that moves the index, or the faces that contrast and prism steer around, means moving those gaps too.

Production foil treatments use the approved per-foil opacity, saturation, blend and printed-layer choices in `Card.foilTreatments`, keyed by English foil names (stripes, stardust, prism, waves, facets, rings, weave, rainbow, contrast, gold-sheen, grid, iridescent, pearlescent, rays). Existing saved IDs remain compatible. CSS reflections apply the same reductions at rest, during dragging and in flight. Opacity applies to the print as well; saturation and blend only to the reflection, because the print is drawn in its final colours. Contrast has no print. The settings preview starts from these production choices when no local choices exist and exports English-named version-2 configuration. Preview images request untreated artwork so adjustments are not applied twice.

Production uses the full CSS foil with idle animation on by default. Idle foil animates only a translated plain glare layer inset by its travel distance, avoiding per-frame gradient recalculation; table cards, hand cards and flights share the same phase. Dragged cards ease their foil pattern in JavaScript rather than restarting CSS transitions each frame. Foil stays visible while scrolling, and pointer, drag and flight reflections remain.

The Messages setting is off by default and controls board messages, not the game log. Its switch is on when messages are enabled; message timing settings appear only while enabled. Errors and notices the player must see (a failed save, a refused lobby action, waiting for a seat) always show in their own box under the top buttons, and every board message is written for screen readers, whatever the setting. Existing saved visibility preferences are preserved.

Open [the foil transparency preview](../sandbox/foil-opacity-preview.html) to compare unfoiled designs and original untuned foils with 10-90% less opacity. It scales both the printed SVG foil and reflective CSS layers, offers saturation, blend-mode, static-foil, neutral-reflection, card-design and active-intensity controls, and does not alter production foil settings. Reduced-opacity examples use the selected treatment; unfoiled/untuned references remain unchanged.

Dragged cards, return glides, plays, exchanges, discards, and resting table cards use a 2.5px laminated edge following the actual SVG outline, reduced from 3px to lower stacked cards and shorten their shadows without changing artwork dimensions or flight lift. Desktop browsers with a fine pointer and hover, and no coarse touch pointer, render the face and seven paper slices into a Canvas 2D backing store at twice the device pixel density in each axis (2x supersampling, not MSAA). Decoded artwork is shared in a bounded 64-entry cache; unchanged poses are not redrawn and no extra animation loop is added. Mobile/touch devices retain native SVG, as do desktop cards while artwork loads or if rasterization fails (with a console warning). Shadows remain native SVG and existing designs, foil overlays and table guidance are retained; this does not restore the old WebGL renderer.

Card movement retains the timing and individual card splay from `1797a9b1dc07f8ae3a2737aff5b726937134af59`, without table-edge rebounds or shared fan trajectories. Slightly lower landing friction extends normal post-contact slides by 12%; short throws are capped to avoid acceleration. The central landing area is wider, and each new play's top card covers at least 10% of the previous top card's projected face. Whole-play translations preserve individual fan offsets and rotations; only edge-constrained fans tighten their horizontal spacing, retaining at least 18% of a card width between adjacent centers. Support-aware endpoints are fitted before flights start, without an endpoint snap. Landing offsets remain stable across refreshes and resizing.

Native rendering caches unchanged card geometry separately from shadow dependencies and avoids redundant shadow path, opacity, visibility, and blur writes. All seven paper layers, exact geometry, shadow softness, and foil transforms are preserved. Trading and other unrelated features retain their newer behavior.

Multi-card pickup and return measure all selected cards before making visual changes, avoiding interleaved layout reads/writes. Each drag card renders its initial depth pose once and skips redundant scale writes during pointer movement. Native drag cards suppress the generic button's duplicate rectangular shadow and request compositor layers only while their temporary previews exist. The tilt sandbox includes a four-card selection for checking this path; these optimizations do not reduce artwork, foil or shadow quality.

Resting pitch/yaw comes from sampled heights of the cards beneath each footprint, with the approved gentler lean on crossed piles. A fixed top-left light projects shorter, tighter shadows onto the felt and supporting card planes. Flight, first contact, sliding/spinning momentum, diminishing rebounds, and settlement share the same geometry and shadow model; the final flight pose matches the persistent table card. Thrown cards decelerate at one constant rate from release, through touchdown at 64% of the animation, to rest: they carry about a third of their launch speed into a slide of roughly 13% of the throw distance (capped at 45% of a card height) instead of braking in the air. This is an approximate support model, not a full rigid-body simulation.

Pairs, triples and quads keep their readable fan, which varies from play to play between 1 and 1.3 times its base width, and add a stable, random-looking per-card splay: up to about 4px sideways, 6.5px along the table and 3.5 degrees of extra rotation. Each card still slides into its own final pose. Fan and splay are derived from the deal, play and card identity so refreshes and other clients keep the same layout.

A sideways throw rotates its own way: left throws turn counter-clockwise and right throws clockwise, and the final angle leans the same way, with seeded variation and a limit of 42 degrees (52 on small boards). Pairs, triples and quads lean less, as a whole, with a limit of 36 degrees (46 on small boards), so their fan stays intact. A card only ever turns one way into its final angle, never back. A throw that fits inside the landing area, which reaches 220px sideways from the centre on large boards, keeps the plain flight with no swing. Only a hard throw sent sideways past that limit swings wide on its own side and hooks back in, up to about 86px (scaled with the card), and lands 3 to 10 degrees further turned. The swing is an arc laid over the normal flight, so speed, touchdown and slide are unchanged. Other players' cards get a random gentle, normal or hard flight and a random rotation direction on each client, only their hard ones swing, half as much, and they leave their player block at about a table card's size on every screen. All of this is local to the flight: resting poses still come only from synced data, and no synced field was added.

Unchanged poses are not redrawn, static table cards have no animation loop, and flight work is cancelled on cleanup. Invalid artwork retains the original image and logs a warning. Reduced-motion preferences skip flights and rebounds while retaining resting depth and contact shadows. Native SVG filters still have a rendering cost; this is not a phone benchmark.

Shadow rendering is bounded on large tables:

- A shadow is only drawn where some of it can be seen: receivers whose visible area (including the blur halo, and treating each card's 2.5px edge as cover) misses the shadow are skipped entirely. Partly covered shadows rely on normal paint order, so no masks are needed.
- Shadows sharper than 1.25px skip the blur filter.
- Tables with more than 12 cards keep full shadows on the top 8 cards only. Lower cards cast just a felt shadow, and those felt shadows share one blur filter. Landing cards only shadow the top cards, and cleared cards from deep in the pile fade out without a shadow.
- While cards land, the top cards and the felt shadows are cached as compositor layers, so the moving shadow does not repaint the whole pile.
- Cleared cards cast only their own felt shadow.
- Table layout measures every card before writing, so the browser lays out the pile once.

In a pair, triple or quad, later cards cast shadows onto the earlier cards while they are still flying. All animated cards update in one frame loop, in start order. If the page scrolls during a landing, the flying cards move with the table, so they and their shadows stay aligned.

Serve the repository as above and open [card drag and landing](../sandbox/card-tilt-sandbox.html) or [mouse drag and flick](../sandbox/mouse-drag-sandbox.html) to exercise the production interactions without Firebase.

The [contact and landing lab](../sandbox/landing-sandbox.html) uses the same support geometry in an isolated, inspectable scene. Try bare felt, a pile edge, or crossed cards; drag to choose a landing position, add cards, or scrub through first contact and rebound. The two interaction sandboxes above exercise the production renderer and game lifecycle.
