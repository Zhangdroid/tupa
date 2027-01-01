# Scripts

Run these from the repository root. Most have a shorter `pnpm` alias in [package.json](../package.json).

| Path                                       | Use it to                                                                       |
| ------------------------------------------ | ------------------------------------------------------------------------------- |
| [build](build)                             | Shared Vite configuration, version information, demo libraries and web assets   |
| [release/store](release/store)             | Render store pictures from app captures and localized captions                  |
| `start.mjs`                                | Plan, install and check a deployment. [start](start) holds one file per target. |
| `setup.mjs`                                | Create the first account privately                                              |
| `build.mjs`                                | Bundle the server into `dist/`                                                  |
| `build-web.mjs`                            | Build the web apps for the server to host                                       |
| `deploy.mjs`                               | Update the development Worker                                                   |
| `deploy/demo.mjs`                          | Run or deploy the public demo, which has no server                              |
| `deploy/dev-site.mjs`                      | Run, publish or deploy dev.tupa.one, which shows how Tupa is tested             |
| `deploy/sandbox.mjs`                       | Deploy or erase a separate test server                                          |
| `deploy/review.mjs`                        | Deploy the server for reviewers of the App Store and renew its example trips    |
| `deploy/site.mjs`                          | Run or deploy the website, tupa.one                                             |
| `deploy/counts.mjs`                        | Run or deploy the public counters                                               |
| `deploy/relay.mjs`                         | Run or deploy the MCP relay                                                     |
| [new-app](new-app)                         | Generate a product from the template, including its platform projects           |
| `release.mjs`                              | Bring every site up to date. [release](release) says which files belong to it.  |
| `release/ios.mjs`                          | Release an iPhone app from a tag, on GitHub                                     |
| `release/play.mjs`, `release/sign-play.sh` | Sign Trip and submit a tagged Android bundle to Google Play                     |
| `tupa.mjs`                                 | Reach the operator tools from one command. Run it with `--help`.                |
| [ops](ops)                                 | Look after an installation: backup, recovery, export, diagnostics and upgrades  |
| [verify](verify)                           | Test a build end to end on disposable data, and measure performance             |
| [app-kit](app-kit)                         | Python templates that the [app starter](../docs/build/app-kit.md) copies out    |

Tests named `*.test.mjs` sit beside the code they cover. Never point anything in `verify` at a real installation.
