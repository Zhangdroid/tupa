# Run the same backend on different hosts

The host supplies a runtime. Metadata, files and inference are separate decisions. Shared code uses web APIs and versioned contracts. Platform SDKs, process launchers and model libraries stay at the edges. [A test](../../server/core/portability.test.ts) checks shared modules for direct platform imports.

| Host                               | Metadata default   | File default | Background work                                     | Local media                                                                   |
| ---------------------------------- | ------------------ | ------------ | --------------------------------------------------- | ----------------------------------------------------------------------------- |
| Node.js on Linux, macOS or Windows | SQLite             | Disk         | Automatic queue                                     | Bundled Tesseract WASM. Optional FFmpeg on PATH.                              |
| NAS or Docker                      | SQLite in a volume | Volume       | Automatic queue                                     | Same OCR. Set `TUPA_FFMPEG=1` and rebuild for video.                          |
| Cloudflare Workers                 | D1                 | R2           | Owner process endpoint or a configured Cron Trigger | No binary execution. Use a reachable task endpoint or a custom media adapter. |

Use [the installer](setup.md) with the defaults unless you want a different combination. No Apple SDK, Rust toolchain, GPU or cloud account is needed for Node search. [Model tasks](../memory/search.md) are independent. A local app can use a hosted chat service and local OCR at the same time. A chat key does not enable remote background analysis.

## Worker or Node with Amazon S3

Use an existing private, dedicated general-purpose bucket. Choose the correct AWS region. Restrict credentials to the required objects and operations, including GetObject, PutObject and DeleteObject. ListBucket allows missing objects to return 404. Without it S3 may return 403, which the adapter treats as an error. See [AWS GetObject](https://docs.aws.amazon.com/AmazonS3/latest/API/API_GetObject.html).

```dotenv
TUPA_OBJECTS=s3
TUPA_S3_BUCKET=my-private-bucket
TUPA_S3_REGION=us-west-2
TUPA_S3_ACCESS_KEY_ID=
TUPA_S3_SECRET_ACCESS_KEY=
```

Fill the last two fields privately. Temporary credentials also need `TUPA_S3_SESSION_TOKEN` and renewal before expiry. The driver uses aws4fetch and path-style requests to the regional S3 endpoint. For Backblaze B2, follow [its own guide](file-stores.md). Another compatible provider may use `TUPA_S3_ENDPOINT=https://storage.example.org` with paths in the form `/bucket/key`. No redirects are followed. The only plain HTTP exception is loopback for local testing. Review bucket version retention, deletion policies, requests, storage and network charges separately.

Run `node scripts/start.mjs cloudflare --worker tupa --plan --json`. With S3 selected the new deployment skips all R2 calls, removes the R2 binding, keeps D1 and publishes the selected storage fields as Worker secrets. It does not create an AWS account or bucket. Use the same fields with `node scripts/start.mjs local --apply` or `nas --apply`. An existing deployment must have its bindings updated separately. A plan checks presence and syntax, not credentials or connectivity.

Set `TUPA_FILES_LIMIT_GB` to how many gigabytes of files the bucket may hold. Without it the administrator can keep 1 GiB, because a bucket cannot say how much room it has.

Changing stores does not move existing files. Back up and verify the [archive](cloud-archive.md) first. Restore to a fresh installation or copy every object under the same key and verify integrity before switching. To run the server itself at AWS, see [Tupa on AWS](aws.md).

## Verification

- `pnpm check` and `pnpm test` check types, adapter contracts, authorization and indexing.
- `node scripts/build.mjs` then `node scripts/verify/memory-smoke.mjs` starts an isolated Node service and recognizes a generated text card offline. Add `--video` with FFmpeg available to exercise frame decoding.
- `pnpm cloud:roundtrip` exercises local Workers, D1 and R2 and restores into Node. `node scripts/verify/roundtrip.mjs --s3` uses the same Worker with an isolated HTTP bucket fixture, checking signed requests, read, write and deletion. It does not validate real AWS permissions.
- [`pnpm verify --all`](../build/repository.md#check-a-change) runs all of these with the Node OCR, container and Worker checks.
