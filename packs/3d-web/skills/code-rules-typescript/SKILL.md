---
name: code-rules-typescript
description: The TypeScript, React and React Three Fiber rules that add to the core code-rules skill in a 3D web or Node project, covering strict typing, components and stores, async and errors, file names, browser security, render-loop performance, tests and the self-review search. Preloaded into the 3D pack's developers; core roles load it when a task touches TypeScript, TSX, JavaScript or their tests.
user-invocable: false
---

# Code rules: TypeScript, React and React Three Fiber

These rules add to the core `code-rules` skill for TypeScript, TSX, JavaScript, GLSL, CSS and the project's Node config; they do not repeat it. Sections are numbered as in the core skill, so a finding can cite "(code-rules-typescript 2)". Where this skill is more specific, it wins for these files. Lines marked **(3D)** apply only in a 3D workspace; a plain TypeScript or Node workspace skips them.

## 1. TypeScript

- Keep `strict` on. No `any`: write the type, or use `unknown` and narrow it with a type guard
- No non-null assertion (`!`) unless the line above guarantees the value; prefer an early return
- Exported functions and hooks declare their parameter and return types. Components type their props with a named `Props` type
- Fetch responses, URL parameters, `localStorage`, `postMessage`, file contents and glTF `userData` are `unknown` until validated. A cast (`as Scene`) is not validation

## 2. Structure and React

- One component per file, named as the project-structure skill says
- Every effect that subscribes, listens, starts a timer or starts a request returns a cleanup
- Select single fields from stores, as the state-management skill shows. Never call a store hook without a selector
- Import across areas with the `@/` alias; use relative imports only inside the same folder

## 3. Errors and async code

- **(3D)** Scene failures go through `setSceneError`, as the react-ui-overlay skill describes
- Cancel requests started by a component or effect with an `AbortController` in the cleanup

## 4. File rules

- Never hand-edit `package-lock.json` (or the pnpm or yarn lockfile), `dist/`, `dist-test/`, `node_modules/`, `coverage/`, `playwright-report/` or `test-results/`

## 5. Security

- `VITE_` variables are bundled into the client and are public
- No `dangerouslySetInnerHTML`, `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval` or `new Function`. Render text through JSX, which escapes it
- **(3D)** Uploaded models: accept GLB only, or reject glTF files whose buffers or images point at external URLs. Treat node names and `userData` as untrusted text
- **(3D)** Self-host fonts, decoders (Draco, Basis) and environment maps; the 3d-tech-stack skill explains why
- The test hook (`window.__APP_TEST__`) exists only in development and test builds, guarded as the state-management skill shows. Never enable it, or a debug panel, from a URL parameter alone
- Backend code follows the api-conventions and auth-patterns skills

## 6. Performance habits (3D)

The budgets live in the webgl-performance skill. These habits keep code inside them, so the performance-optimiser's round is tuning, not rework.

- Allocate nothing in `useFrame`: create vectors, matrices and colours once (`useRef`, `useMemo` or module scope) and reuse them
- Never call `setState` or a store action every frame. Read stores in the loop with `getState()`, as the threejs-scene skill shows
- Keep imports from `three`, `@react-three/fiber` and `@react-three/drei` inside `src/scene/`, so the 3D stack stays in the lazy chunk (`React.lazy` or a dynamic `import()`)
- Memoise (`memo`, `useMemo`) where a re-render would rebuild scene objects; batch frequent pointer and resize updates to the next animation frame
- Share geometries and materials between meshes, and dispose of anything you create by hand

## 7. Tests

- Unit tests go in `tests/unit/<area>/`; end-to-end specs in `tests/e2e/`
- No `.only` in specs, and no `.skip` except a conditional skip with a reason, such as `test.skip(!process.env.PLAYWRIGHT_BASE_URL, "needs a deployed address")`. Wait for the test hook's `ready` flag, never a fixed delay
- Type the test hook once in a shared test helper and use that type. Do not reach it through `as any`

## Self-review search

The plugin's review hook runs the same search after each edit. Run it yourself before you report, and check every hit in a file you changed:

```bash
grep -rnE "console\.log|: any\b|as any|@ts-ignore|eslint-disable|dangerouslySetInnerHTML|innerHTML|eval\(|new Function|\.only\(|\.skip\(" src server tests 2>/dev/null
```

- [ ] No `any`, unjustified `!`, `@ts-ignore` or `eslint-disable` without a reason after `--`
- [ ] Every effect that needs one has a cleanup
- [ ] **(3D)** Nothing allocates or writes state inside `useFrame`, and no 3D import outside `src/scene/`
