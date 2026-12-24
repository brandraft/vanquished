![VANQUISHED](docs/banner.jpg)

VANQUISHED is a third-person boss fight in the browser.

Play at [vanquished.brandraft.dev](https://vanquished.brandraft.dev).

One field, one captain. Three weapons: sword and shield, greatsword, or twin blades. Works on desktop and phone with keyboard and mouse, controller, or touch. No install, no account.

## Run locally

```sh
pnpm install
pnpm dev
```

`pnpm build` writes a static site to `dist/`.

## Code

Built with three.js, TypeScript, and Vite. No game engine. The fight runs at a fixed 60 ticks a second, separate from rendering.

- `src/core`: clock and moves
- `src/game`: rules, input, menus, and text
- `src/rig`: skeletons and motion
- `src/render`, `src/world`, `src/cloth`: rendering
- `src/audio`, `src/ui`: sound and UI
- `public/assets`: finished models, world, and sound

Some comments mention files in `tools/`. Those files built the assets and are not in this repository.

## Credits

Human bodies, recorded motion, and instrument samples come from open sources. See [docs/CREDITS.md](docs/CREDITS.md).
