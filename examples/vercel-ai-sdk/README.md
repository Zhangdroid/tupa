# Contributor example

This example demonstrates how a maintainer can implement a task adapter with the Vercel AI SDK. Tupa's standard installer requires no SDK selection or installation by the user.

Run this integration test from the repository root with the normal workspace dependencies installed.

```sh
npm install --prefix examples/vercel-ai-sdk --no-package-lock --ignore-scripts
node examples/vercel-ai-sdk/test.mjs --wizard
```

The test uses a temporary data directory, a disposable owner and a local HTTP fixture. It supplies its own model profile and does not send prompts to an external provider. The SDK uses the host's destination-restricted fetch implementation and has retries disabled.
