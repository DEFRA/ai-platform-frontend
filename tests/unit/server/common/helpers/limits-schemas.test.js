import { revealSchema } from
  '../../../../../src/server/common/helpers/credential-schemas.js'
import {
  detailsSchema,
  selectModelsSchema
} from '../../../../../src/server/routes/connect/team-schemas.js'
import { addMemberSchema } from
  '../../../../../src/server/routes/teams/members-schemas.js'
import {
  descriptionField,
  serviceCodeField
} from '../../../../../src/server/routes/teams/team-fields.js'
import { limitsWith } from '../../../../fixtures/limits.js'

// Each schema is built from the backend's limits, so a different limit gives a
// different answer to the same input.
describe('schemas built from the backend limits', () => {
  test('the team description takes its longest from the limits', () => {
    const field = descriptionField(limitsWith({ team: { descriptionMax: 10 } }))

    expect(field.validate('x'.repeat(10)).error).toBeUndefined()
    expect(field.validate('x'.repeat(11)).error).toBeDefined()
  })

  test('the service code takes its pattern from the limits', () => {
    const field = serviceCodeField(
      limitsWith({ team: { serviceCodePattern: '^[A-Z]{2}$' } })
    )

    expect(field.validate('AB').error).toBeUndefined()
    expect(field.validate('ABC').error.message).toBe(
      'Enter your service code in the right format, for example FRM'
    )
  })

  test('a member search takes its length from the limits', () => {
    const schema = addMemberSchema(limitsWith({ search: { min: 4, max: 6 } }))
    const check = (search) => schema.validate({ action: 'search', search })

    expect(check('abc').error).toBeDefined()
    expect(check('abcd').error).toBeUndefined()
    expect(check('abcdefg').error).toBeDefined()
  })

  test('the models in a request take their most from the limits', () => {
    const schema = selectModelsSchema(limitsWith({ modelsPerRequest: 2 }))

    expect(schema.validate({ modelSlugs: ['a', 'b'] }).error).toBeUndefined()
    expect(schema.validate({ modelSlugs: ['a', 'b', 'c'] }).error).toBeDefined()
  })

  test('a purpose takes its longest from the limits', () => {
    const schema = detailsSchema(limitsWith({ purposeMax: 5 }))

    expect(schema.validate({ purpose: 'x'.repeat(5) }).error).toBeUndefined()
    expect(schema.validate({ purpose: 'x'.repeat(6) }).error).toBeDefined()
  })

  test('a reason takes its longest from the limits', () => {
    const schema = revealSchema(limitsWith({ reasonMax: 5 }))

    expect(schema.validate({ reason: 'x'.repeat(5) }).error).toBeUndefined()
    expect(schema.validate({ reason: 'x'.repeat(6) }).error).toBeDefined()
  })
})
