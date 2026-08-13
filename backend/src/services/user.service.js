const { v4: uuidv4 } = require('uuid');
const User = require('../models/User');
const { ValidationError, NotFoundError } = require('../utils/errors');

async function createUser({ name, email }) {
  if (!name || !email) {
    throw new ValidationError('name and email are required');
  }
  const userId = `CUS-${uuidv4().split('-')[0].toUpperCase()}`;
  const user = await User.create({ userId, name, email });
  return user;
}

async function getUser(userId) {
  const user = await User.findOne({ userId });
  if (!user) throw new NotFoundError(`User ${userId} not found`);
  return user;
}

async function listUsers() {
  return User.find().sort({ createdAt: -1 });
}

module.exports = { createUser, getUser, listUsers };