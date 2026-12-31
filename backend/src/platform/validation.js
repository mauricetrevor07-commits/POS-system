const { AppError } = require('../../middleware/errorHandler');

function parsePositiveInt(value, fieldName) {
  if (value === undefined || value === null || value === '') {
    throw new AppError(400, 'INVALID_INPUT', `${fieldName} is required.`);
  }
  const num = Number(value);
  if (!Number.isInteger(num) || num <= 0) {
    throw new AppError(400, 'INVALID_INPUT', `${fieldName} must be a positive integer.`);
  }
  return num;
}

function parsePositiveNumber(value, fieldName) {
  if (value === undefined || value === null || value === '') {
    throw new AppError(400, 'INVALID_INPUT', `${fieldName} is required.`);
  }
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) {
    throw new AppError(400, 'INVALID_INPUT', `${fieldName} must be greater than 0.`);
  }
  return num;
}

function parseNonNegativeNumber(value, fieldName, defaultValue = 0) {
  if (value === undefined || value === null || value === '') {
    return defaultValue;
  }
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) {
    throw new AppError(400, 'INVALID_INPUT', `${fieldName} must be a non-negative number.`);
  }
  return num;
}

module.exports = {
  parsePositiveInt,
  parsePositiveNumber,
  parseNonNegativeNumber
};
