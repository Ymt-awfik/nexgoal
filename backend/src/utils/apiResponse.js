/**
 * Standardised API response helpers.
 *
 * All responses have the shape:
 *   { success: bool, data?: any, error?: string, meta?: object }
 *
 * Usage:
 *   res.success(data)          → 200  { success: true,  data }
 *   res.created(data)          → 201  { success: true,  data }
 *   res.noContent()            → 204
 *   res.badRequest(msg)        → 400  { success: false, error: msg }
 *   res.unauthorized(msg)      → 401  { success: false, error: msg }
 *   res.forbidden(msg)         → 403  { success: false, error: msg }
 *   res.notFound(msg)          → 404  { success: false, error: msg }
 *   res.conflict(msg)          → 409  { success: false, error: msg }
 *   res.serverError(msg)       → 500  { success: false, error: msg }
 */

function apiResponse(req, res, next) {
  res.success = (data, meta) => {
    const body = { success: true, data };
    if (meta) body.meta = meta;
    return res.json(body);
  };

  res.created = (data) => res.status(201).json({ success: true, data });
  res.noContent = () => res.status(204).send();

  res.badRequest   = (error = 'Bad request.')        => res.status(400).json({ success: false, error });
  res.unauthorized = (error = 'Unauthorized.')        => res.status(401).json({ success: false, error });
  res.forbidden    = (error = 'Forbidden.')           => res.status(403).json({ success: false, error });
  res.notFound     = (error = 'Not found.')           => res.status(404).json({ success: false, error });
  res.conflict     = (error = 'Conflict.')            => res.status(409).json({ success: false, error });
  res.serverError  = (error = 'Internal server error.') => res.status(500).json({ success: false, error });

  next();
}

module.exports = apiResponse;
