const { runRenewalReminderJob } = require("../jobs/renewalReminder.job");
const serverConfig = require("../config/config");

const runCronReminder = async (req, res, next) => {
  const cronKey = serverConfig.cronSecret;
  const authToken = req.get("authorization");

  if (!cronKey || authToken !== `Bearer ${cronKey}`) {
    return res.sendStatus(401);
  }

  try {
    const processedCount = await runRenewalReminderJob();
    return res.status(200).json({ sentCount: processedCount });
  } catch (err) {
    return next(err);
  }
};




module.exports = {
  runCronReminder,
};