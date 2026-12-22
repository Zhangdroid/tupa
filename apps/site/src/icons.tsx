/* Two-tone line icons. Phosphor, MIT. */
const files = import.meta.glob<string>(
  '../../../node_modules/@phosphor-icons/core/assets/duotone/{laptop,hard-drives,computer-tower,cloud,map-trifold,envelope-simple,image,receipt,sparkle,chat-circle-dots,cpu,moon,envelope-open,chats-circle,hammer,key,arrow-right,arrow-up}-duotone.svg',
  { query: '?raw', import: 'default', eager: true },
);
const icons = Object.fromEntries(
  Object.entries(files).map(([path, svg]) => [
    /([a-z-]+)-duotone\.svg$/.exec(path)![1]!,
    svg.replace(/^.*?<svg[^>]*>|<\/svg>\s*$/gs, ''),
  ]),
);
export const Picture = ({ name }: { name: string }) => (
  <svg
    className="picture"
    viewBox="0 0 256 256"
    fill="currentColor"
    aria-hidden="true"
    dangerouslySetInnerHTML={{ __html: icons[name]! }}
  />
);
