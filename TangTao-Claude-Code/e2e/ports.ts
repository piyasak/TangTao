export const BASE_PORT = 3100
/** Each Playwright worker talks to its own server. */
export const ORIGIN = `http://localhost:${BASE_PORT + Number(process.env.TEST_PARALLEL_INDEX ?? 0)}`
