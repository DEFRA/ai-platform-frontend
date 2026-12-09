// What GET /v1/limits answers, as the backend does.
const limitsFixture = {
  team: {
    nameMax: 60,
    descriptionMax: 500,
    serviceCodePattern: '^[A-Za-z0-9]{3}$'
  },
  reasonMax: 500,
  purposeMax: 500,
  search: { min: 2, max: 100 },
  modelsPerRequest: 20,
  research: { credentialDays: 7, renewalCap: 3 }
}

/**
 * The fixture with some values changed, for a test that needs other limits.
 * @param {object} [overrides] - Top-level keys replace the fixture's; nested
 *   objects are merged one level.
 */
function limitsWith (overrides = {}) {
  const merged = { ...limitsFixture }

  for (const [key, value] of Object.entries(overrides)) {
    merged[key] =
      value && typeof value === 'object'
        ? { ...limitsFixture[key], ...value }
        : value
  }

  return merged
}

export { limitsFixture, limitsWith }
