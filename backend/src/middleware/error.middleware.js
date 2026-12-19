function notFound(req, res) {
  res.status(404).json({ success: false, message: 'Route not found' });
}

function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);

  const status = error.status >= 400 && error.status < 500 && Number.isInteger(error.status)
    ? error.status : 500;
  const messages = {
    400: 'Bad request',
    413: 'Request body too large',
    415: 'Unsupported media type',
    500: 'Internal server error',
  };
  if (status === 500) console.error('Unhandled request error', req.method, error.name);
  res.status(status).json({ success: false, message: messages[status] || 'Request failed' });
}

module.exports = { notFound, errorHandler };
