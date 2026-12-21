import type { DatabaseSync } from 'node:sqlite';
import type { DB } from './contracts';

export interface VectorStamp {
  epoch: number;
  external: number;
  inserts: number;
  resets: number;
}
type ReadStamp = () => VectorStamp | undefined;
type Observe = (zone: string) => ReadStamp;
const readers = new WeakMap<DB, Observe>();

// Only the built-in Node adapter guarantees that all calls on this exact
// DB object use the same SQLite connection. No guesswork for pooled adapters.
export function enableVectorClock(db: DB, sqlite: DatabaseSync) {
  readers.set(db, (zone) => {
    // TEMP state rolls back with failed local writes. Watch only selected
    // zones. Record edits and deletes cascade through memory_parts.
    sqlite.exec(`
      CREATE TEMP TABLE tupa_vector_clock (
        epoch INTEGER PRIMARY KEY AUTOINCREMENT, zone TEXT UNIQUE, inserts INTEGER DEFAULT 0,
        resets INTEGER DEFAULT 0, last INTEGER NOT NULL
      );
      CREATE TEMP TRIGGER tupa_vector_append AFTER INSERT ON main.memory_parts BEGIN
        UPDATE tupa_vector_clock SET inserts=inserts+1,
          resets=resets+(new.part_id<=last),last=max(last,new.part_id) WHERE zone=new.zone;
      END;
      CREATE TEMP TRIGGER tupa_vector_remove AFTER DELETE ON main.memory_parts BEGIN
        UPDATE tupa_vector_clock SET resets=resets+1 WHERE zone=old.zone;
      END;
      CREATE TEMP TRIGGER tupa_vector_replace AFTER UPDATE ON main.memory_parts BEGIN
        UPDATE tupa_vector_clock SET resets=resets+1 WHERE zone IN (old.zone,new.zone);
      END;
    `);
    // data_version detects commits through a different SQLite connection,
    // including replacements that preserve the part count and maximum ID.
    const statement = sqlite.prepare(
      'SELECT epoch,data_version AS external,inserts,resets FROM pragma_data_version,tupa_vector_clock WHERE zone=?',
    );
    const start = sqlite.prepare(
      'INSERT INTO tupa_vector_clock(zone,last) SELECT ?,coalesce(max(part_id),0) FROM main.memory_parts',
    );
    const prune = sqlite.prepare(
      'DELETE FROM tupa_vector_clock WHERE epoch<=(SELECT max(epoch)-512 FROM tupa_vector_clock)',
    );
    const observe: Observe = (selected) => {
      const read = () => statement.get(selected) as unknown as VectorStamp | undefined;
      if (!read()) {
        start.run(selected);
        // Eviction is safe because the new epoch cannot match a cached stamp.
        prune.run();
      }
      return read;
    };
    readers.set(db, observe);
    return observe(zone);
  });
}

export function vectorClock(db: DB, zone: string) {
  return readers.get(db)?.(zone);
}
