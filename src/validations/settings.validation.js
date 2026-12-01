const Joi = require('joi');

const updateSettings = {
  body: Joi.object()
    .keys({
      reminders: Joi.object()
        .pattern(
          Joi.string().trim().min(1),
          Joi.alternatives().try(Joi.boolean(), Joi.string(), Joi.number())
        )
        .min(1)
        .required(),
    })
    .unknown(true),
};

module.exports = {
  updateSettings,
};