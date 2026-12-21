# Remote access for a home NAS

Keep the management surface on loopback. Publish only the guest listener when friends need browser access. Tupa never needs your NAS administrator password or a router port forward. Use a separate host for each listener. The examples assume Docker Compose and an operator who controls the NAS.

| Goal                                   | Connection                                                                               | Recipient                                                |
| -------------------------------------- | ---------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| Reach your own installation            | Tailscale Serve on the NAS to loopback port 8787                                         | Your private devices                                     |
| Share privately with a specific person | Tailscale on a dedicated guest node or a restricted tailnet policy to the guest listener | Tailscale users                                          |
| Share with friends in a browser        | A named Cloudflare Tunnel to the guest listener                                          | Anyone with a valid invitation and the required approval |
| Short demonstration                    | Tailscale Funnel to the guest listener                                                   | Public HTTPS, bandwidth limits apply                     |

## Owner access

Install Tailscale on the NAS. Use the current [Synology guidance](https://tailscale.com/docs/integrations/synology) for DSM. Enable HTTPS for the tailnet, select a stable device name, and copy the actual HTTPS origin shown by [Serve](https://tailscale.com/docs/reference/tailscale-cli/serve). Restrict access to your own devices with a tailnet policy. Use that origin for the first passkey enrollment.

```sh
export TUPA_ORIGIN=https://my-nas.example.ts.net
docker compose up --build -d
tailscale serve --bg http://127.0.0.1:8787
tailscale serve status
```

Open that address on a connected device. Read the setup key privately from /data/bootstrap inside the cloud container. Create the first owner, add a passkey and save recovery codes if enabling two-step sign-in. Remote browser access needs HTTPS. An IP address on a LAN is unsuitable for enrollment.

## Guest access with a public hostname

Create a [remotely managed tunnel](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/routing-to-tunnel/) in your own Cloudflare account. Map only the guest hostname to `http://cloud:8788`. Do not point it at port 8787, DSM, SSH, a subnet or a file share. Configure no cache for the hostname. Keep request headers and bodies out of logs. Cloudflare terminates HTTPS and can process this traffic.

Store only the tunnel token in a protected file outside the repository. The container must be able to read the [token file](https://developers.cloudflare.com/tunnel/reference/run-parameters/). Replace the sample domain, token path and private origin with your own values. Pin the cloudflared image to a reviewed digest for production.

```sh
export TUPA_SHARE_ORIGIN=https://share.example.com
export TUPA_TUNNEL_TOKEN_FILE=/private/path/tupa-tunnel-token
docker compose -f compose.yaml -f compose.tunnel.yaml up -d --build
```

Check that /share opens, that /, /v1/me, /v1/auth/login and /mcp return 404 through the guest hostname, and that a revoked grant stops working. The management interface stays on loopback. To disconnect the tunnel, stop the tunnel service and remove its hostname route. Do not remove the data volume.

## Other networks

To use an existing private reverse proxy or Tailscale on the NAS, set TUPA_SHARE_ORIGIN and start `docker compose -f compose.yaml -f compose.guest.yaml up -d --build`. Forward only 127.0.0.1:8788 to the guest hostname. When sharing a [Tailscale machine](https://tailscale.com/docs/features/sharing), limit the recipient to the guest service with access policies. Do not grant access to the whole NAS. Keep the owner and guest origins separate. [Funnel](https://tailscale.com/docs/features/tailscale-funnel) can publish the guest service on a separate HTTPS port such as 8443 where supported. Its ts.net name, policy requirements and bandwidth limits make it a poor default for large collections.

## Limits

Live access requires the NAS, tunnel and internet connection to be online. Download an independent copy before traveling. Confirm which data goes into a shared space. The entire space, including historical changes, is visible to recipients. The browser creates a resized JPEG without original metadata. A file deliberately uploaded using the SDK can contain metadata. A grant does not reach other spaces, even with an asset hash.
