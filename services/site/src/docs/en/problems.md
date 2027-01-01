---
name: Fix a problem
title: Something | *doesn’t work?*
lead: Start with *what you see*. Most problems have *one simple cause*.
about: The usual problems and what helps
---

## Is the server running? {#running}

Open the address of your server with `/health` at the end, such as `http://localhost:8787/health`. If nothing answers, start Tupa again. Or let it check itself:

```sh
node scripts/start.mjs local --check
```

If you still don’t know why, this prints a report without anything personal in it, which you can give to an AI:

```sh
node scripts/tupa.mjs doctor --agent --origin http://localhost:8787
```

## The setup link has expired {#link}

Make a new one in the folder of Tupa, with the line for your place:

| Place           | Command                                                  |
| --------------- | -------------------------------------------------------- |
| Computer        | `node scripts/setup.mjs --link`                          |
| NAS with Docker | `docker compose exec cloud node setup.mjs --here --link` |
| Cloudflare      | `node scripts/setup.mjs --worker --link`                 |
| AWS             | `node scripts/setup.mjs --aws --link`                    |

This works until the first account exists. After that the server has an owner, so sign in instead.

## The phone can’t reach the server {#phone}

![localhost on a phone is the phone itself. It needs a real address to find your server](draw:localhost)

`localhost` always means the device itself, so your phone looks for a server on the phone. Give the server [an address outside](docs:install#outside), and scan a new code from that address.

## I can’t sign in {#sign-in}

- **The passkey is not offered.** It works only at the address where it was made. Open that address, or choose **Lost your passkey?** and use a recovery code.
- **I forgot the password.** Use a passkey or a recovery code, then set a new one in the settings. No email can reset it.
- **Too many attempts.** Wait 15 minutes.

Without a passkey, a recovery code or a device that is still signed in, nobody can open the account. Make recovery codes in the settings now if you have none.

## My changes don’t arrive {#sync}

The settings of each app show whether everything has arrived. While they say **Offline**, your changes are kept on the device. Don’t clear the website data and don’t sign out until they say **Synced**.

## Claude or ChatGPT doesn’t connect {#ai}

- The address must be public, begin with `https://` and end with `/mcp`.
- The page for approving must be turned on. See [what you need](docs:ai#need).
- The connection may have ended by itself after the time you chose. Connect it again.
- If it is connected but doesn’t answer to @, [ask for Tupa in words](docs:ai#prompts) in a new chat.

## A trip has no photo {#photo}

![A trip without a photo. A drawing stands in its place](beside:trip-drawn)

Photos need [a key from Unsplash](docs:install#extras) on the server. Without one, Trip shows a drawing.

## Something else {#else}

Write to [support](page:support). Say how the server is hosted, what you did and what you saw. Leave out passwords, keys and links that sign someone in.
