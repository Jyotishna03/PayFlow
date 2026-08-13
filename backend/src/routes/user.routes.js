const express = require('express');
const controller = require('../controllers/user.controller');

const router = express.Router();

router.post('/users', controller.createUser);
router.get('/users', controller.listUsers);
router.get('/users/:userId', controller.getUser);

module.exports = router;