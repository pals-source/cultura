import { describe, expect, it } from 'vitest';
import { cleanIsbn, mapGoogle, mapOpenLibrary } from './books';

describe('kitap bilgisi', () => {
  it('ISBN tanır', () => {
    expect(cleanIsbn('978-975-07-1938-7')).toBe('9789750719387');
    expect(cleanIsbn('975081095X')).toBe('975081095X');
    expect(cleanIsbn('Kürk Mantolu Madonna')).toBeNull();
  });
  it('Google Books yanıtını çevirir', () => {
    const [h] = mapGoogle({ items: [{ volumeInfo: {
      title: 'Kürk Mantolu Madonna', authors: ['Sabahattin Ali'], publishedDate: '2019-03-01', pageCount: 160,
      industryIdentifiers: [{ type: 'ISBN_10', identifier: '9750719387' }, { type: 'ISBN_13', identifier: '9789750719387' }],
      imageLinks: { thumbnail: 'http://books.google.com/x?id=1&edge=curl' },
    } }] });
    expect(h).toMatchObject({ title: 'Kürk Mantolu Madonna', authors: ['Sabahattin Ali'], year: 2019, pages: 160, isbn: '9789750719387', cover: 'https://books.google.com/x?id=1' });
  });
  it('Open Library yanıtını çevirir', () => {
    const [h] = mapOpenLibrary({ docs: [{ title: 'Tutunamayanlar', author_name: ['Oğuz Atay'], first_publish_year: 1972, cover_i: 42, isbn: ['975470', '9789754700114'] }] });
    expect(h).toMatchObject({ year: 1972, isbn: '9789754700114', cover: 'https://covers.openlibrary.org/b/id/42-M.jpg' });
  });
});
