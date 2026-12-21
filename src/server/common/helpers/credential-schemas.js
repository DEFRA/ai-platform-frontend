import Joi from 'joi'

function revealSchema ({ reasonMax }) {
  return Joi.object({
    reason: Joi.string().trim().min(1).max(reasonMax).required().messages({
      'string.empty': 'Enter why you need to see this',
      'any.required': 'Enter why you need to see this'
    })
  })
}

export {
  revealSchema
}
