import Joi from 'joi'

/** A service code: three letters or numbers, in any case. */
function serviceCodeField (limits) {
  return Joi.string()
    .trim()
    .pattern(new RegExp(limits.team.serviceCodePattern))
    .required()
    .messages({
      'string.pattern.base':
        'Enter your service code in the right format, for example FRM',
      'string.empty': 'Enter your service code',
      'any.required': 'Enter your service code'
    })
}

/** What the team does: optional, and empty clears it. */
function descriptionField (limits) {
  return Joi.string()
    .trim()
    .max(limits.team.descriptionMax)
    .allow('')
    .default('')
    .messages({
      'string.max':
        `What the team does must be ${limits.team.descriptionMax} ` +
        'characters or fewer'
    })
}

export {
  serviceCodeField,
  descriptionField
}
