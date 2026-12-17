/** Routes reachable without an account (signed out): the app's screens are out of reach there. */
export const AUTH_ROUTES: ReadonlySet<string> = new Set(['login', 'register'])
