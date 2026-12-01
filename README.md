# Desktop Pet (prototype)

Run `npm install` (again after updates that add packages), then `npm start`.

Pip is a small pixel creature that lives along the bottom of your screen.
Pip hatches from an egg and grows up in real time, and how well you feed it
decides what kind of adult it becomes. It wanders, hops, looks around, naps,
gets hungry, and eats when you click it. You can pick Pip up and toss it.

## Life cycle and evolution

| Stage | Starts at (age) | What happens |
| --- | --- | --- |
| Egg | 0 | Sits and wobbles, cracks as it gets close, then hatches with flying shell bits. Doesn't get hungry. |
| Baby | ~9 minutes | Small walker. How you play with it now picks its line. |
| Kid | 12 hours | Becomes the kid form of its line. |
| Adult | 48 hours | Becomes an adult of its line, picked by care score. |

**Lines** (decided when the baby becomes a kid; hover the baby to see the counts):

| Line | How to get it | Kid | Adults (by care) | How it moves |
| --- | --- | --- | --- | --- |
| Sky | Toss the baby `KID_SKY_TOSSES` (6) times: a fast throw or a drop from high up | Flit: small wings, flutters and glides down | Zephyr (care 50%+), Squall (grumpy) | Adults fly freely around the whole screen, hover when you point at them, and land now and then. Letting go of them mid-air just lets them fly off. |
| Sea | Give the baby `KID_SEA_SNACKS` (10) snacks (feeding while it isn't hungry) | Ripple: fin and tail | Tidal (care 50%+), Murk (grumpy) | Swims half underwater along the top of your taskbar, trailing bubbles, and leaps out with a splash. |
| Land | Anything else | Sprig: bud on top | Bloom (75%+), Sprout (40%+), Grumble | Walks, hops, gets dizzy from big drops. |

**Care score** is the share of Pip's life since hatching spent well fed, including
time while the app is closed. Hover over a kid to see it.

All of this lives in `src/config.js`: `LIFE_STAGES`, `LINES`, `FORMS` (names,
colours, body plan, which head/wings/tail sprite), and the mood weights per body
plan. The art for heads, wings and tails is in `src/sprite.js`.

Ripple, Tidal, Murk, Flit, Zephyr and Squall have their own hand-drawn sprites
in `src/art.js` (each with its own palette and frames). Zephyr and Squall flap,
then glide with wings spread, and sometimes fly to the top of the screen to sleep
hanging upside down (hover to wake them). Swimmers paddle their flippers.

**Testing:** buttons on the right edge of the screen: **Evolve**, **Devolve**, and
**Line** (cycles auto, land, sky, sea; a kid or adult switches line immediately).
Hide them with `SHOW_TEST_BUTTONS: false` or the tray's **Show/hide test buttons**.
The tray also has Evolve, Devolve, **Become form** (jump to any form) and
**Start over with a new egg**.

## Walking on windows

Pets treat the tops of your open windows as ledges. Walkers jump up onto a
window that's within reach (`CLIMB_CHANCE`, `CLIMB_HEIGHT`), walk along it, and
either turn around at the edge or walk off and drop (`WALK_OFF_CHANCE`). Move a
window and the pets on it ride along; minimise, close or cover it and they fall.
Adult flyers sometimes land on a window instead of the ground. You can also drop
a pet onto a window by throwing it. Swimmers stay on the taskbar.

Maximised windows, tiny windows and windows hugging the top of the screen are
ignored. This uses the `koffi` package to ask Windows where its windows are
(`src/windows.js`). If that fails for any reason, pets just stay on the taskbar.

## Multiple pets

Up to `MAX_PETS` (6) pets at once, each with its own name (`PET_NAMES`), age,
hunger, line and form. Add one with the **+ Egg** test button or the tray's
**Add another egg**. The pet you last hovered is the *selected* pet: the tray menu
and the test buttons act on it, and **Remove selected pet** removes it. When two
pets stand close together they turn to each other, hop and show a heart.

## How it works

| File | What it does |
| --- | --- |
| `src/main.js` | Electron setup: a see-through, always-on-top window across the whole screen, the tray menu, saving to disk, and sending window positions to the renderer. |
| `src/windows.js` | Reads where your open windows are (via `koffi`) and turns their visible top edges into ledges. |
| `src/renderer.js` | Pip's brain and drawing: walking, idling, sitting, blinking, hunger, feeding, the hover bar. |
| `src/sprite.js` | The pixel art as text rows. Edit the letters to change Pip's shape. |
| `src/config.js` | Every number worth tweaking: speeds, colours, hunger rates, size. |

- **Clicks pass through** the window everywhere except Pip, so you can keep using your desktop. The renderer turns click-through off only while the mouse is over Pip.
- **Hunger** (fullness 100 down to 0) drains over `HOURS_TO_EMPTY` hours, and keeps draining while the app is closed. It's saved in `%APPDATA%\desktop-pet\pet-state.json`.
- **Hungry look** (below `HUNGRY_BELOW`): greyer colours, tired eyes, a frown, slower walk, more sitting, and an apple thought bubble.
- **Feeding**: click Pip. It adds `FOOD_AMOUNT`, plays an eating animation and floats hearts. If Pip is already full, it shakes its head.
- **Hover** shows Pip's name and stage, a fullness bar (green, red when hungry), a gold bar for progress to the next stage, and the care score. Pip stops, turns toward your cursor, and its eyes follow it.
- **Moods**: Pip picks what to do next using `MOOD_WEIGHTS` (walk, idle, look around, hop, sit, yawn). Sitting can turn into a nap with floating Zzz; hovering wakes Pip with a startled hop, and naps end in a yawn. Hungry Pip uses `HUNGRY_MOOD_WEIGHTS` (no hopping, lots of sitting).
- **Pick up and throw**: press on Pip and drag. Pip dangles and wiggles, then falls with gravity when you let go, keeping some of your throw. Landings squash Pip and kick up dust; a drop from higher than `DIZZY_DROP` pixels leaves Pip dizzy with circling stars. A click without dragging still feeds.
- The window covers the whole screen, taskbar included, so Pip can fly anywhere and swim along the taskbar. It's still see-through and click-through.

## Quick tweaks

- Faster testing: set `HOURS_TO_EMPTY: 0.05` (3 minutes) in `src/config.js`.
- Bigger pet: raise the `scale` values in `LIFE_STAGES`.
- Faster life cycle for testing: shrink the `at` values (e.g. Kid at `0.25`, Adult at `0.5`).
- New colours: edit `COLORS` and `HUNGRY_COLORS`.
- Open DevTools: add `win.webContents.openDevTools({ mode: 'detach' })` after `loadFile` in `main.js`, then try `pet.fullness = 5` or `setMode('sleep')` in the console.
- Preview without Electron: open `src/index.html` in a browser (no click-through or saving there).

## Ideas for later

More forms (per-stage branches), happiness and play, sleep at night, growing up over days, sounds, multiple monitors.
