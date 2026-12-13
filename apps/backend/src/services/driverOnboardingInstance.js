'use strict';
// The one onboarding service the server uses, on the live database.
const { createDriverOnboarding } = require('./driverOnboarding');
module.exports = createDriverOnboarding({ db: require('../db/database') });
