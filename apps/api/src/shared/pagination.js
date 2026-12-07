export const offsetFor = (request) => (request.page - 1) * request.pageSize;

/**
 * Total matching rows for a page read with `count(*) OVER () AS total`.
 * A page past the end has no rows to carry that count, so only then it is counted separately.
 */
export async function totalFor(rows, request, countAll) {
  if (rows.length > 0) return rows[0].total;
  return request.page > 1 ? countAll() : 0;
}

/** Wraps rows in the standard `{ data, page }` list shape. */
export function toPaged(data, totalItems, request) {
  return {
    data,
    page: {
      page: request.page,
      pageSize: request.pageSize,
      totalItems,
      totalPages: Math.max(1, Math.ceil(totalItems / request.pageSize)),
    },
  };
}
