require('dotenv').config();
const path = require('path');

const seedPath = path.resolve(__dirname, '..', 'database', 'seed-admin.js');

require(seedPath);
