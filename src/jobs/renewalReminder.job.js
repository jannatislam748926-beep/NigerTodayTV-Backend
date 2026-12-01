const cron = require("node-cron");
const { Customer, ReminderLog } = require("../models");
const { sendReminderEmail } = require("../services/email.service");
const logger = require("../config/logger");

const APP_TIMEZONE = "Asia/Dhaka";
const NOTICE_THRESHOLDS = [7, 3, 1];
const LOCK_TIMEOUT_MS = 15 * 60 * 1000;
const DAY_IN_MS = 24 * 60 * 60 * 1000;

function formatLocalDate(targetDate) {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: APP_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const dateMap = {};
  for (const item of formatter.formatToParts(targetDate)) {
    dateMap[item.type] = item.value;
  }
  return `${dateMap.year}-${dateMap.month}-${dateMap.day}`;
}

function calculateRemainingDays(expiryDate, referenceDate = new Date()) {
  const startOfExpiry = Date.parse(`${formatLocalDate(expiryDate)}T00:00:00Z`);
  const startOfToday = Date.parse(`${formatLocalDate(referenceDate)}T00:00:00Z`);
  return Math.round((startOfExpiry - startOfToday) / DAY_IN_MS);
}

async function acquireDispatchSlot(member, tag, currentTime) {
  const filterKey = {
    customerId: member._id,
    expiresAt: member.expiresAt,
    reminderType: tag,
  };

  try {
    return await ReminderLog.create({
      ...filterKey,
      status: "pending",
    });
  } catch (err) {
    if (err.code !== 11000) {
      throw err;
    }

    const expiredLockCutoff = new Date(currentTime.getTime() - LOCK_TIMEOUT_MS);
    return ReminderLog.findOneAndUpdate(
      {
        ...filterKey,
        $or: [
          { status: "failed" },
          { status: "pending", updatedAt: { $lt: expiredLockCutoff } },
        ],
      },
      { $set: { status: "pending", error: null } },
      { new: true }
    );
  }
}

function buildNoticeContent(remainingDays, member) {
  const formattedExpiry = new Date(member.expiresAt).toLocaleDateString("en-BD", {
    timeZone: APP_TIMEZONE,
    year: "numeric",
    month: "long",
    day: "numeric",
  });

  if (remainingDays === -1) {
    return {
      tag: "expired",
      bodyText: `Hi ${member.fullName}, your subscription expired yesterday (${formattedExpiry}). Please contact us to renew your service.`,
    };
  }

  const unitLabel = remainingDays === 1 ? "day" : "days";
  return {
    tag: `${remainingDays}-${unitLabel}`,
    bodyText: `Hi ${member.fullName}, your subscription expires in ${remainingDays} ${unitLabel} on ${formattedExpiry}. Please renew to keep your service running.`,
  };
}

function wasEmailAccepted(deliveryResult, targetAddress) {
  const normalizedTarget = targetAddress.trim().toLowerCase();
  const acceptedList = Array.isArray(deliveryResult?.accepted) ? deliveryResult.accepted : [];
  const rejectedList = Array.isArray(deliveryResult?.rejected) ? deliveryResult.rejected : [];

  const isAccepted = acceptedList.some(
    (addr) => String(addr).toLowerCase() === normalizedTarget
  );
  const isRejected = rejectedList.some(
    (addr) => String(addr).toLowerCase() === normalizedTarget
  );

  return isAccepted && !isRejected;
}

async function executeExpiryNotifications(currentTime = new Date()) {
  const activeMembers = await Customer.find({
    expiresAt: { $ne: null },
    email: { $exists: true, $ne: "" },
  }).select("_id fullName email expiresAt");

  const stats = {
    matched: 0,
    skipped: 0,
    accepted: 0,
  };

  for (const member of activeMembers) {
    const remainingDays = calculateRemainingDays(member.expiresAt, currentTime);
    const isTargetDay = NOTICE_THRESHOLDS.includes(remainingDays) || remainingDays === -1;
    if (!isTargetDay) {
      continue;
    }

    stats.matched += 1;
    const notice = buildNoticeContent(remainingDays, member);
    const logEntry = await acquireDispatchSlot(member, notice.tag, currentTime);

    if (!logEntry) {
      stats.skipped += 1;
      continue;
    }

    try {
      const smtpResponse = await sendReminderEmail(member.email, notice.bodyText);
      if (!wasEmailAccepted(smtpResponse, member.email)) {
        throw new Error("SMTP server did not accept the reminder recipient.");
      }

      await ReminderLog.findByIdAndUpdate(logEntry._id, {
        $set: { status: "sent", sentAt: new Date() },
        $unset: { error: 1 },
      });

      stats.accepted += 1;
      logger.info(
        `SMTP accepted ${notice.tag} renewal reminder for customer ${member._id}; messageId=${smtpResponse.messageId}`
      );
    } catch (err) {
      await ReminderLog.findByIdAndUpdate(logEntry._id, {
        $set: { status: "failed", error: err.message },
      });
      logger.error(`Failed to send renewal reminder to customer ${member._id}: ${err.message}`);
    }
  }

  logger.info(
    `Renewal reminder job finished. Eligible: ${stats.matched}, duplicate skips: ${stats.skipped}, emails accepted: ${stats.accepted}`
  );
  return stats.accepted;
}

function scheduleExpiryNotifications() {
  const scheduledJob = cron.schedule(
    "0 9 * * *",
    () => {
      executeExpiryNotifications().catch((err) => {
        logger.error(`Renewal reminder job failed: ${err.message}`);
      });
    },
    { timezone: APP_TIMEZONE }
  );

  logger.info("Renewal reminder job scheduled daily at 09:00 Asia/Dhaka");
  return scheduledJob;
}

module.exports = {
  startRenewalReminderJob: scheduleExpiryNotifications,
  runRenewalReminderJob: executeExpiryNotifications,
};