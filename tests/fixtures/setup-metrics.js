// Runs before every test file. `observe` sends a duration and a count through
// the CDP metrics client, which in a test would print CloudWatch lines (or try
// to find the AWS environment). The tests that check what is sent give
// `observe` their own sink or spy on these.
import { Metrics } from '@defra/cdp-metrics'

vi.spyOn(Metrics.prototype, 'millis').mockResolvedValue()
vi.spyOn(Metrics.prototype, 'counter').mockResolvedValue()
