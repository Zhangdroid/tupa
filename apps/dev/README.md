# dev.tupa.one

The site for people who build on Tupa: first steps, the API with a server to try it on, tools for assistants, guides, and how everything is tested. [The developer site](../../docs/testing/dev-site.md#the-pages) says where each part comes from. The same guide explains where its films and numbers come from, and how to publish.

```sh
node scripts/dev-site.mjs start dist/report/<id>   # the Worker with a report, at http://127.0.0.1:8788
pnpm --filter @tupa/dev-site dev                   # beside it, for work on the pages
```

- `src/repository.ts` reads the guides, features and flows of this repository while the site is built.
- `src/api.ts` reads the API, the record types, the tools and the history of the code while the site is built.
- `src/live` holds the server that runs in the page. `server.ts` starts it, `world.ts` fills it with a made-up library, `samples.ts` has the example of each request and `record.ts` asks it everything for the build.
- `src/report.ts` describes a report and decides which one the pages show: the newest of `main`.
- `src/worker` answers every address and takes new reports. `publisher.ts` decides who may bring them.
- `src/content.ts` holds the words of the site in English and Chinese. Names of features, steps and guides stay as they are in the repository.
