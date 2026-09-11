# Account landing menu

After Press Any Key, `play/account/react/AccountMainMenu.jsx` renders an
open-center menu fading to `play/assets/account/menu-yokosuka-harbor-sunset.png`
after the image loads (900ms; immediate with reduced motion). The splash retains
its existing animated background. Its composition and
navigation are adapted from TerraSunder's `ReachMainMenu.jsx`.
The New Yokosuka logo, existing accent color, and white brush highlight
avoid a dependency on TerraSunder's licensed Reach image/font exports.

`play/styles/account-main-menu.css` owns this screen's layout and presentation.
Menu colors are local tokens, with the accent inherited from the shared theme.
Menu labels, information panels, and the About dialog use Shippori Mincho,
self-hosted through the pinned `@fontsource/shippori-mincho` dependency. The
English menu imports Latin subsets at weights 400, 500, 600, and 700; Vite emits the
font files into the site's own assets. There are no Google Fonts/CDN requests.
The font's license is published at `/fonts/shippori-mincho/OFL.txt`. Other game
interfaces retain their existing typography.
Desktop navigation and information panels sit side by side; narrow/short
viewports stack them in a scrolling layout. Reduced motion disables transitions.

`play/assets/account/menu-brush-white.png` is a generated RGBA asset based on
the supplied menu reference. It replaces the glow for both hover and keyboard
focus, with dark foreground text. All navigation rows size to the longest label
plus slide space, so Create Account fits. Navigation is text-only, with a rightward
label slide on hover and keyboard focus. Its transparent margins are handled by
CSS mask sizing; the original alpha is preserved. Menu labels use real 700 bold.
The logo and brush are alpha masks tinted `#ceae86`. Idle labels use brighter
`#e7c797`; highlighted labels use `#201b19`. The active brush and text have full
CSS opacity. The background is left-anchored so narrow screens crop its right side.
A subtle dark left-side scrim follows the logo width and fades to transparent
just beyond the navigation, improving contrast without tinting the whole image.

The server card uses the `account-menu-card-parchment` visual variant, with
three independent layers: `menu-parchment-paper.png` tiled at 420px,
`button-frame.png` rendered as a real 15% nine-slice with fixed 12px corners,
and `menu-parchment-foliage.png` masked in muted ink behind live content.
The 724x2172 RGBA foliage renders at 200x600 CSS pixels, cropped to the panel;
extra-tall panels repeat it vertically without distortion. Status is live HTML text, dark brown when
online/checking and dark red when offline. No social icons or links are baked in.
The online card also displays the server's `/api/world-state` game time,
scheduled weather, and UTC game-calendar date, refreshed with status polling.
Missing clock data is omitted rather than replaced with a fictional date.
The More Info dialog reuses this parchment surface, with a brush-rule heading,
distressed olive Close button, and a dimmed, blurred backdrop. Radix retains
focus trapping, Escape dismissal, and return focus; no exit action is introduced.

The welcome card uses the generated `play/assets/account/menu-welcome-street.png`
background blended in luminosity mode over muted brown (`#514735`), with a
radial vignette darkening the edges, plus a charcoal-brown gradient darker at the top and bottom and lighter through the
scene. Warm `#dfc59d` text complements the image. Top anchoring crops the bottom
instead of the skyline when fitting the card. Its `menu-framed-surface`
class reuses the buttons' distress mask and nine-slice frame from
`menu-panel-button.css`. These decorative layers do not intercept clicks or
reduce the opacity of the live text and controls. The background fills the card
using `cover`, cropping as needed on narrow screens.

The separate paper and foliage were generated with the built-in image tool.
Final prompts:

> Generate a square seamless warm aged Japanese parchment paper texture for a game UI panel. Muted beige tan paper, fine natural fibers, subtle mottled antique grain, softly worn surface, evenly lit flat scan. Full bleed plain paper ONLY. No border, no frame, no flowers, no plants, no writing, no symbols, no shadows, no vignette. Low contrast so dark text remains legible. Opaque paper.

> Generate a tall narrow transparent PNG decorative Japanese botanical silhouette overlay for antique parchment game UI. Actual transparent RGBA background, no paper or painted checkerboard. Delicate muted dark brown ink branches with small leaves and occasional tiny blossoms, climbing vertically along the RIGHT edge, branches reaching gently leftwards. Portrait 1:3 composition, continuous foliage distributed along full height so any cropped segment is usable. Airy sparse design with plentiful transparent space; left half mostly empty. Flat antique ink print, subtle worn edges. ONLY foliage, no frame no text no border no background. This will overlay separately on panels behind live text.

Historical combined parchment background (superseded), generated using this prompt:

> Create a standalone flat UI panel background matching the supplied reference:
> warm aged beige parchment, subtle mottled paper grain, thin distressed charcoal
> double-line rectangular border with small angular ornamental corners, muted
> brown leafy branch silhouettes confined to the right edge and upper-right
> corner. Remove all lettering and ALL social icons. No text, logos, symbols,
> or scene outside the panel. Frame fills the canvas edge to edge, no outer
> margins. Very wide horizontal rectangle, 3:1 aspect ratio. Keep center and left
> clear and light for dark live server-status text. This is a background texture,
> not a screenshot or 3D object.

Generated with the built-in image tool. Final refinement prompt:

> Edit this into a production PNG cutout. REMOVE the entire gray checkerboard
> background and the faint decorative lines completely. Output genuinely
> transparent alpha outside the white brush stroke, not a painted checkerboard!
> Isolate ONLY the pure white horizontal brush mark. Crop close around the stroke
> leaving 2% transparent margins. Keep dense white middle and ragged bristly ends.
> No text. Transparent background required, RGBA PNG.

Account actions, `/api/status` polling, directional navigation, sound, Settings,
and character management retain their existing owners. Back/Escape returns to
the splash prompt; an open information dialog or Settings handles dismissal
before the landing screen does. Other account screens retain the shared Radix
presentation. Cutscene previews are still excluded from the public menu.

`tests/e2e/public-play-menu.spec.js` checks desktop/mobile presentation,
keyboard sign-in, dialog dismissal, Settings return focus, and splash return.

## Settings presentation

Settings adapts TerraSunder's `reach-settings.css` and settings-screen composition:
a category strip, independently scrolling options, and an adjacent contextual-help
panel. `play/styles/settings-menu.css` owns the charcoal, cream, and gold variant.
It uses New Yokosuka's own logo, harbor image, paper, brush, and nine-slice frame;
no Reach artwork or fonts are imported. Narrow screens move help above the options
and use the existing category select. Short screens omit the extra header logo.

`SettingsControls.jsx` shares dark framed rows and an On/Off toggle between
preference controls and the legacy input bridge, preserving Radix checkbox
semantics. Hovering a row or focusing its control updates the help panel;
`settingsHelp.js` supplies descriptions for ordinary settings, while binding
descriptions come from their control records. Descriptions are also associated
with rows and toggles for assistive technology. Settings remain
in their existing stores and runtime bridges. Key capture, reset confirmation,
modal focus trapping, Escape dismissal, and return focus retain their owners.
The browser menu checks exercise all five categories, changing and restoring a
checkbox, pointer and keyboard help, description coverage, canceling a reset,
and closing back to the focused menu action.

## Framed panel buttons

`MenuPanelButton` preserves Radix button/link and dialog-trigger semantics.
`menu-panel-button.css` owns burgundy and olive colors, hover/pressed/disabled
states, visible keyboard focus, and the two decorative layers. The navigation
brush remains separate. The frame uses CSS `border-image` with 15% source slices
and fixed 12px rendered corners; only the connecting edges stretch. The distress
image supplies an alpha mask tinted ivory at 50% opacity, behind the text.

Local assets: `play/assets/account/button-frame.png` and
`play/assets/account/button-distress.png`. Both were generated using the built-in
image tool from the supplied button reference designs; they are adaptations,
not pixel-identical crops of the annotated reference sheets.

Final frame prompt:

> A transparent PNG game UI border asset. Transparent background. Transparent
> empty center. ONLY a thin aged ivory square outline with small stepped
> ornamental inside corners, Japanese antique menu style. Continuous square
> border, no gaps. Flat 2D, no shadow or glow. The frame sits at the image edges
> with ornamental corners occupying 20% of each side. Lightly chipped speckled
> parchment coloring on the ivory lines. Absolutely no text, diagrams, grids,
> checkerboard or other background. Return with an actual alpha channel,
> transparent pixels around and inside the frame.

Final distress prompt:

> Transparent PNG texture overlay for antique game menu buttons. ONLY sparse
> tiny pale ivory scratches, worn paint speckles and delicate scuffs over a
> genuinely transparent RGBA background. Square texture, low coverage 10%, most
> pixels fully transparent, scratches randomly distributed but a little stronger
> near edges. No frame, no text, no solid surface, no shadows, no drawn
> checkerboard, no black background. Use as a subtle distress overlay on
> burgundy and olive backgrounds.
