import Joi from 'joi'

const selectTeamSchema = Joi.object({
  team: Joi.string()
    .pattern(/^([a-z0-9-]+|\+create)$/)
    .required()
    .messages({
      'any.required': 'Select a team',
      'string.empty': 'Select a team',
      'string.pattern.base': 'Select a team from the list'
    })
})

// One ticked box posts a string, several post a list; both become a list.
function selectModelsSchema ({ modelsPerRequest }) {
  return Joi.object({
    modelSlugs: Joi.array()
      .items(Joi.string().pattern(/^[a-z0-9-]+$/))
      .single()
      .unique()
      .min(1)
      .max(modelsPerRequest)
      .required()
      .messages({
        'any.required': 'Select at least one model',
        'array.min': 'Select at least one model',
        'array.max': `Select no more than ${modelsPerRequest} models`,
        'array.unique': 'Select each model only once',
        'string.pattern.base': 'Select models from the list'
      })
  })
}

function detailsSchema ({ purposeMax }) {
  return Joi.object({
    purpose: Joi.string()
      .trim()
      .max(purposeMax)
      .allow('')
      .optional()
      .messages({
        'string.max': `Purpose must be ${purposeMax} characters or fewer`
      })
  })
}

export {
  selectTeamSchema,
  selectModelsSchema,
  detailsSchema
}
