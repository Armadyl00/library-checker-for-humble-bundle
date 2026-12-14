function normalizeTitle(title) {
  return title
    .replace(/™/g, '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[®©]/g, '')
    .replace(/&/g, 'and')
    .toLowerCase()
    // Keep distinct releases separate, even when both share the same base title.
    .replace(/['’‘]/g, '')
    .replace(/\bgame of the year(?: edition)?$/i, 'goty')
    .replace(/\bgoty edition$/i, 'goty')
    .replace(/[^\w\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
