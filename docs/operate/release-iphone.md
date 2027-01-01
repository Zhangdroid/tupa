# Release an iPhone app

Push a tag, and GitHub builds the app, signs it, uploads it and submits it for review. Nobody needs a Mac.

```sh
git tag trip-ios-v2.0.1 origin/main
git push origin trip-ios-v2.0.1
```

The tag is the folder in `apps`, then `-ios-v` and the version. The main app is `home`, so its tag looks like `home-ios-v1.0.1`. You can also make the tag on GitHub: Releases, Draft a new release, Choose a tag.

## Before the tag

1. Write what is new in `apps/<app>/store/texts`, in every language. The release stops when one still has the text of the version in the store.
2. Run `pnpm check:release trip ios` with your app ID. The tag workflow updates apps marked `released` in `store/release.json`.
3. Push it to `main`. Use the exact commit that passed Report. A later green commit cannot stand in for a cancelled or skipped run.

The version and the build number in Xcode can stay as they are. The version comes from the tag, and the build number is the next one that is free.

## What happens

The workflow [iPhone](../../.github/workflows/iphone.yml) runs [ios.mjs](../../scripts/release/ios.mjs):

1. It waits for the [Report](../../.github/workflows/report.yml) job “Release what passed” on this commit of main. A film can fail independently. [Websites](release.md) have separate checks.
2. It asks the App Store whether it takes this version. Apple allows one new version at a time, so an earlier one must be released or taken back first.
3. It builds and signs the app, lets Apple check it and uploads it.
4. When Apple has processed the build, it renews the example trips on the server for reviewers, fills in the store page and submits. The pictures and the reviewer's account stay those of the version before.

When a step fails, nothing after it happens. Open the run on GitHub to read why, and use Re-run failed jobs. A build that was uploaded is not uploaded again.

After approval a person releases the version in App Store Connect. To let an app release itself, change only `afterApproval` in the existing `apps/<app>/store/release.json` to `automatic`.

The first version of an app is [filled in and submitted by hand](../build/app-store.md). New pictures are filled in by hand too.

GitHub has few Macs with this version of Xcode. When none is free, the job gives up after some 15 minutes, and [another workflow](../../.github/workflows/iphone-again.yml) asks again until one is.

If the reviewer deleted the test account, the last step says so. Run `node scripts/deploy/review.mjs trips`, or `home` for the main app, on the computer that made that server, then run the job again.

## Try it without a release

A tag that ends in `-test`, such as `trip-ios-v2.0.1-test`, builds and signs the app and lets Apple check it. It uploads nothing and may sit on any commit. Delete the tag afterwards.

## The keys

The repository is public, so the keys are in the GitHub environment `app-store`. Release tags matching `*-ios-v*` can use them. The sole additional tag is `review-query-v1`, protected against edits and deletion. Its fixed workflow reads submission states and only receives the three App Store Connect variables. It installs no dependencies. The key still has its App Manager role. To update the reader, inspect and protect a new tag, allow that exact tag in the environment, update the pinned SHA in `scripts/release/guards.mjs` and retire the previous environment entry. A pull request, a fork and a push to a branch can't. Whoever may push to the repository can push such a tag, so give that right with care.

| Secret                                        | What it is                                                      |
| --------------------------------------------- | --------------------------------------------------------------- |
| `ASC_KEY`, `ASC_KEY_ID`, `ASC_ISSUER`         | The key for App Store Connect, with the role App Manager        |
| `IOS_CERTIFICATE`, `IOS_CERTIFICATE_PASSWORD` | A certificate that only GitHub signs with. It ends after a year |

[ios-connect.mjs](../../scripts/release/ios-connect.mjs) makes the certificate and sets all five. Run it again before the certificate ends or after you change the key. To stop releases at once, delete the environment and revoke the key and the certificate at Apple. Apps in the store stay there.

The workflow names one version of Xcode. Raise it on purpose, because a newer one can change how an app looks.
