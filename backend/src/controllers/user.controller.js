const userService = require('../services/user.service');

function ok(res, data, status = 200) {
  return res.status(status).json({ success: true, data });
}

async function createUser(req, res, next) {
  try {
    const { name, email } = req.body;
    const user = await userService.createUser({ name, email });
    return ok(res, user, 201);
  } catch (err) {
    return next(err);
  }
}

async function getUser(req, res, next) {
  try {
    const user = await userService.getUser(req.params.userId);
    return ok(res, user);
  } catch (err) {
    return next(err);
  }
}

async function listUsers(req, res, next) {
  try {
    const users = await userService.listUsers();
    return ok(res, users);
  } catch (err) {
    return next(err);
  }
}

module.exports = { createUser, getUser, listUsers };