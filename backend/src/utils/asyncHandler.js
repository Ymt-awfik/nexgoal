/**
 * Wraps an async route handler and forwards any unhandled rejections to Express's
 * next(err) — eliminating repetitive try/catch in every controller.
 *
 * Usage:
 *   router.get('/foo', asyncHandler(async (req, res) => { ... }));
 */
const asyncHandler = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);

module.exports = asyncHandler;
