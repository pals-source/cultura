import { describe, expect, it } from 'vitest';
import { CulturaDB, newId, now } from './db';

describe('database', () => {
  it('stores and reads back content', async () => {
    const db = new CulturaDB('test-' + newId());
    const id = newId();
    await db.contents.add({
      id, type: 'book', title: 'Kürk Mantolu Madonna', status: 'planned', progress: 0,
      createdAt: now(), updatedAt: now(),
    });
    expect((await db.contents.get(id))?.title).toBe('Kürk Mantolu Madonna');
    db.close();
  });
});
