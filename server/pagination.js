/**
 * Backwards-compatible server-side pagination helper.
 * - When ?page or ?limit (numeric) is supplied, slices results and caps limit to [1..200].
 * - When neither page nor limit is supplied (or limit=all), returns all records up to maxUnbounded
 *   so select dropdowns keep working while still returning a uniform `pagination` metadata object.
 */
export function paginateList(items, query = {}, options = {}) {
  const defaultLimit = options.defaultLimit || 25;
  const maxLimit = options.maxLimit || 200;
  const total = items.length;

  const hasPage = query.page !== undefined && query.page !== '';
  const hasLimit = query.limit !== undefined && query.limit !== '';
  const wantsAll = String(query.limit || '').toLowerCase() === 'all';

  if (wantsAll || (!hasPage && !hasLimit)) {
    return {
      items,
      pagination: {
        page: 1,
        limit: total || defaultLimit,
        total,
        total_pages: 1,
        has_next: false,
        has_prev: false,
      },
    };
  }

  const parsedLimit = parseInt(String(query.limit || defaultLimit), 10);
  const limit = Number.isFinite(parsedLimit)
    ? Math.max(1, Math.min(maxLimit, parsedLimit))
    : defaultLimit;

  const totalPages = Math.max(1, Math.ceil(total / limit));
  const parsedPage = parseInt(String(query.page || '1'), 10);
  const page = Number.isFinite(parsedPage) ? Math.max(1, Math.min(totalPages, parsedPage)) : 1;

  const start = (page - 1) * limit;
  const sliced = items.slice(start, start + limit);

  return {
    items: sliced,
    pagination: {
      page,
      limit,
      total,
      total_pages: totalPages,
      has_next: page < totalPages,
      has_prev: page > 1,
    },
  };
}
