interface Summary {
  files: number;
  bytes: number;
}
export function backup(source: string, destination: string): Promise<Summary>;
export function verify(archive: string): Promise<Summary>;
export function restore(archive: string, destination: string): Promise<Summary>;
export function upgrade(source: string, destination: string, migrations?: string): Promise<Summary>;
