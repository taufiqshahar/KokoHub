// Where the E2E scripts save screenshots (git-ignored): E2E_SHOTS or e2e/shots/.
const fs = require('fs');
const path = require('path');
const dir = process.env.E2E_SHOTS || path.join(__dirname, 'shots');
fs.mkdirSync(dir, { recursive: true });
module.exports = dir.endsWith('/') ? dir : dir + '/';
