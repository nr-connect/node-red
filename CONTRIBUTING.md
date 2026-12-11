# Contributing to `@nr-connect/node-red`

Thank you for contributing to NR Connect for Node-RED!

## Prerequisites

- **Node.js:** `>= 18.0.0` (Node.js 22 LTS recommended)
- **npm:** `>= 9`

## Local Setup

```bash
npm install
```

## Development Commands

| Command | Description |
| :--- | :--- |
| `npm run lint` | Run ESLint across runtime, UI, and test files |
| `npm test` | Run all Node.js (`node:test`) and Dashboard UI (`vitest`) test suites |
| `npm run test:node` | Run runtime, node, and embedded Node-RED tests |
| `npm run test:ui` | Run editor HTML and Dashboard 2.0 profile widget tests |
| `npm run build:ui` | Rebuild the UMD Dashboard 2.0 widget bundle into `resources/` |

## Code Conventions

- **Zero runtime dependencies:** `package.json` must not introduce runtime `dependencies` (only `devDependencies` for build and testing). Keep all runtime code in `index.js`, `lib/`, and `nodes/` in plain, unminified JavaScript using Node.js built-in modules.
- **Documentation:** Add JSDoc comments for new exported functions and keep inline comments focused on *why* rather than *what*.
- **Formatting:** Follow `.editorconfig` (UTF-8, LF line endings, 2-space indentation, final newline).
- **Hygiene checks:** All changes must pass `npm run lint` and `npm test`, including the runtime log and documentation checks in `test/plugin.test.js`.
- **UI bundle:** If you edit files under `ui/`, run `npm run build:ui` and commit the rebuilt `resources/ui-nr-connect-profile.umd.js` along with your source changes.

## Pull Request Process

1. Create a focused branch for your change.
2. Add or update unit/integration tests covering your fix or feature.
3. Run `npm run lint` and `npm test` locally and confirm everything passes.
4. Open a Pull Request and complete the checklist in the PR template.

## Security Issues

Do **not** open public issues or pull requests for security vulnerabilities. See [SECURITY.md](./SECURITY.md) for private reporting instructions.
