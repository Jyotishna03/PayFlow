class AppError extends Error {
  constructor(message, statusCode = 500, code = 'INTERNAL_ERROR', details = undefined) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.isOperational = true;
    Error.captureStackTrace(this, this.constructor);
  }
}

class ValidationError extends AppError {
  constructor(message, details) {
    super(message, 400, 'VALIDATION_ERROR', details);
  }
}

class NotFoundError extends AppError {
  constructor(message = 'Resource not found') {
    super(message, 404, 'NOT_FOUND');
  }
}

class ConflictError extends AppError {
  constructor(message = 'Conflict') {
    super(message, 409, 'CONFLICT');
  }
}

class InvalidStateTransitionError extends AppError {
  constructor(from, to) {
    super(`Invalid payment state transition: ${from} -> ${to}`, 422, 'INVALID_STATE_TRANSITION');
  }
}

class LockUnavailableError extends AppError {
  constructor(message = 'Payment is currently being processed by another request') {
    super(message, 423, 'LOCK_UNAVAILABLE');
  }
}

module.exports = {
  AppError,
  ValidationError,
  NotFoundError,
  ConflictError,
  InvalidStateTransitionError,
  LockUnavailableError,
};
