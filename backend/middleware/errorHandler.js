const { randomUUID } = require('crypto');

class AppError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.isOperational = true;
  }
}

const asyncHandler = (fn) => (req, res, next) => {
  Promise.resolve(fn(req, res, next)).catch(next);
};

const globalErrorHandler = (err, req, res, next) => {
  const requestId = req.requestId || randomUUID();

  if (err instanceof AppError || err.isOperational) {
    const status = err.status || 400;
    return res.status(status).json({
      error: err.message,
      code: err.code || 'BAD_REQUEST',
      request_id: requestId
    });
  }

  // Handle malformed JSON request bodies without leaking parser internals
  if (err.type === 'entity.parse.failed' || (err instanceof SyntaxError && err.status === 400 && 'body' in err)) {
    return res.status(400).json({
      error: 'Invalid JSON request body.',
      code: 'INVALID_JSON',
      request_id: requestId
    });
  }

  console.error(`[${requestId}] Unhandled server error:`, err.stack || err.message || err);
  return res.status(500).json({
    error: 'An unexpected internal server error occurred.',
    code: 'INTERNAL_ERROR',
    request_id: requestId
  });
};

module.exports = { AppError, asyncHandler, globalErrorHandler };