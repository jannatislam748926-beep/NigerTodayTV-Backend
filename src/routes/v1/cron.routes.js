const express = require("express");
const {runCronReminder}  = require("../../controllers/cron.controller");
const { cronController } = require("../../controllers");

const router = express.Router();

router.get("/renewal-reminders", cronController.runCronReminder);
module.exports = router;