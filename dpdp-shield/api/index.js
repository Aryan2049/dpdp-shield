'use strict';

// Vercel serverless entry. One function handles every route.
const { createApp } = require('../src/server');

module.exports = createApp();
