/** Arguments for `wrangler deploy` that write down the commit, so the next release knows what is live. */
export const note = (commit = process.env.TUPA_RELEASE_COMMIT) =>
  commit ? ['--message', `commit ${commit}`] : [];

/** The commit in such a message. A rollback and a deployment by hand have none. */
export const commitIn = (message) => /^commit ([0-9a-f]{40})$/.exec(message ?? '')?.[1];
