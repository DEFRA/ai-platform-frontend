import { vi } from 'vitest'
import createFetchMock from 'vitest-fetch-mock'

const fetchMock = createFetchMock(vi)

fetchMock.enableMocks()
// Left set for every test in the file: Vitest isolates globals per test file.
global.fetch = fetchMock

vi.mock('ioredis')
