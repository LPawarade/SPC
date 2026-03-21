const path = require('path')
const cfg = require(path.join(__dirname, '..', 'config.json'))

module.exports = {
    // Network
    backendPort: cfg.backendPort,

    // Database
    db: cfg.db,

    // JWT
    jwt: cfg.jwt,

    // Users
    users: cfg.users,

    // Timezone
    timezone: cfg.timezone,
}