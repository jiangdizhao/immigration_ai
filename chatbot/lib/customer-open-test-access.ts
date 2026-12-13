/** Server-side access policy for the temporary registered-customer test. */
export function customerOpenTestAccess(env: NodeJS.ProcessEnv = process.env) {
  return env.CUSTOMER_OPEN_TEST_ACCESS === "true";
}
