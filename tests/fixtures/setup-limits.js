// Runs before every test file. The limits come from the backend's GET
// /v1/limits; a test answers them with the fixture rather than queueing a
// fetch for them, so it need not know where in a page's calls they are read.
// limits.test.js turns this off to test getLimits itself, and a test that needs
// other limits uses `getLimits.mockResolvedValueOnce(limitsWith({...}))`.
import { limitsFixture } from './limits.js'

vi.mock(
  '../../src/server/common/helpers/limits.js',
  async (importOriginal) => ({
    ...(await importOriginal()),
    getLimits: vi.fn(async () => limitsFixture),
    getResearchDays: vi.fn(async () => limitsFixture.research.credentialDays)
  })
)
