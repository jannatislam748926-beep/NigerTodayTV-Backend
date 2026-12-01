const mongoose = require("mongoose");

const reminderLogSchema = new mongoose.Schema(
  {
    customerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Customers",
      required: true,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    reminderType: {
      type: String,
      enum: ["7-days", "3-days", "1-day", "expired"],
      required: true,
    },
    status: {
      type: String,
      enum: ["pending", "sent", "failed"],
      required: true,
    },
    sentAt: {
      type: Date,
      default: null,
    },
    error: {
      type: String,
      default: null,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

reminderLogSchema.index(
  { customerId: 1, expiresAt: 1, reminderType: 1 },
  { unique: true },
);

module.exports = mongoose.model("ReminderLog", reminderLogSchema);
